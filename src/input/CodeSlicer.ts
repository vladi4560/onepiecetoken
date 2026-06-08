/**
 * AST-based file trimming — extracts only the symbols and their dependencies you care about.
 */

import * as fs from 'fs';
import * as path from 'path';
import { CodeSliceOptions } from '../types';

interface LineRange {
  start: number;
  end: number;
}

interface SymbolInfo {
  name: string;
  start: number;
  end: number;
  referencedSymbols: string[];
}

/**
 * Parses a TypeScript/JavaScript file and extracts only the relevant symbol ranges.
 * Falls back to returning the full file content for unsupported file types.
 */
export class CodeSlicer {
  private readonly contextLines: number;

  constructor(contextLines = 3) {
    this.contextLines = contextLines;
  }

  /**
   * Slices file content to focus on the given symbol and its direct dependencies.
   * If no focusSymbol is provided, returns the full content with a header.
   */
  async slice(filePath: string, options: CodeSliceOptions = {}): Promise<string> {
    const { focusSymbol, contextLines = this.contextLines } = options;
    const ext = path.extname(filePath).toLowerCase();
    const supported = ['.ts', '.tsx', '.js', '.jsx'];

    let content: string;
    try {
      content = fs.readFileSync(filePath, 'utf-8');
    } catch (err) {
      throw new Error(`[onepiecetoken] CodeSlicer: cannot read file ${filePath}: ${String(err)}`);
    }

    if (!supported.includes(ext) || !focusSymbol) {
      return this.wrapWithHeader(content, filePath, null);
    }

    const symbols = this.extractSymbols(content, filePath);
    if (symbols.length === 0) {
      return this.wrapWithHeader(content, filePath, null);
    }

    const target = symbols.find(s => s.name === focusSymbol);
    if (!target) {
      return this.wrapWithHeader(content, filePath, null);
    }

    // BFS to collect all referenced symbols
    const visited = new Set<string>([focusSymbol]);
    const queue: string[] = [...target.referencedSymbols];
    while (queue.length > 0) {
      const sym = queue.shift()!;
      if (visited.has(sym)) continue;
      visited.add(sym);
      const dep = symbols.find(s => s.name === sym);
      if (dep) {
        dep.referencedSymbols.forEach(r => {
          if (!visited.has(r)) queue.push(r);
        });
      }
    }

    const relevantSymbols = symbols.filter(s => visited.has(s.name));
    const ranges = relevantSymbols.map(s => ({ start: s.start, end: s.end }));
    const merged = this.mergeRanges(ranges, contextLines, content);

    return this.buildSlicedContent(content, merged, filePath);
  }

  /**
   * Slices raw content string (no file I/O).
   */
  sliceContent(content: string, filePath: string, options: CodeSliceOptions = {}): string {
    const { focusSymbol, contextLines = this.contextLines } = options;
    const ext = path.extname(filePath).toLowerCase();
    const supported = ['.ts', '.tsx', '.js', '.jsx'];

    if (!supported.includes(ext) || !focusSymbol) {
      return this.wrapWithHeader(content, filePath, null);
    }

    const symbols = this.extractSymbols(content, filePath);
    if (symbols.length === 0) {
      return this.wrapWithHeader(content, filePath, null);
    }

    const target = symbols.find(s => s.name === focusSymbol);
    if (!target) {
      return this.wrapWithHeader(content, filePath, null);
    }

    const visited = new Set<string>([focusSymbol]);
    const queue: string[] = [...target.referencedSymbols];
    while (queue.length > 0) {
      const sym = queue.shift()!;
      if (visited.has(sym)) continue;
      visited.add(sym);
      const dep = symbols.find(s => s.name === sym);
      if (dep) {
        dep.referencedSymbols.forEach(r => {
          if (!visited.has(r)) queue.push(r);
        });
      }
    }

    const relevantSymbols = symbols.filter(s => visited.has(s.name));
    const ranges = relevantSymbols.map(s => ({ start: s.start, end: s.end }));
    const merged = this.mergeRanges(ranges, contextLines, content);

    return this.buildSlicedContent(content, merged, filePath);
  }

  private extractSymbols(content: string, filePath: string): SymbolInfo[] {
    try {
      // Dynamic require to avoid hard crash when package not installed
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { parse } = require('@typescript-eslint/typescript-estree') as {
        parse: (code: string, opts: Record<string, unknown>) => { body: ASTNode[] };
      };
      const ast = parse(content, {
        jsx: filePath.endsWith('.tsx') || filePath.endsWith('.jsx'),
        loc: true,
        range: true,
        tolerant: true,
      });
      return this.collectSymbols(ast.body, content);
    } catch {
      return this.fallbackExtractSymbols(content);
    }
  }

  private collectSymbols(body: ASTNode[], content: string): SymbolInfo[] {
    const lines = content.split('\n');
    const symbols: SymbolInfo[] = [];

    for (const node of body) {
      const name = this.getNodeName(node);
      if (!name) continue;

      const start = node.loc?.start.line ?? 1;
      const end = node.loc?.end.line ?? start;

      // Collect identifiers referenced in this node
      const referenced = this.collectIdentifiers(node, lines.slice(start - 1, end).join('\n'));

      symbols.push({ name, start, end, referencedSymbols: referenced.filter(r => r !== name) });
    }

    return symbols;
  }

  private getNodeName(node: ASTNode): string | null {
    if (node.type === 'FunctionDeclaration' && node.id?.name) return node.id.name;
    if (node.type === 'ClassDeclaration' && node.id?.name) return node.id.name;
    if (node.type === 'TSTypeAliasDeclaration' && node.id?.name) return node.id.name;
    if (node.type === 'TSInterfaceDeclaration' && node.id?.name) return node.id.name;
    if (node.type === 'TSEnumDeclaration' && node.id?.name) return node.id.name;
    if (node.type === 'ExportNamedDeclaration' && node.declaration) {
      return this.getNodeName(node.declaration);
    }
    if (node.type === 'ExportDefaultDeclaration' && node.declaration) {
      return this.getNodeName(node.declaration) ?? 'default';
    }
    if (node.type === 'VariableDeclaration') {
      const decl = node.declarations?.[0];
      if (decl?.id?.name) return decl.id.name;
    }
    return null;
  }

  private collectIdentifiers(node: ASTNode, snippet: string): string[] {
    // Simple regex extraction of CamelCase / PascalCase identifiers
    const matches = snippet.match(/\b([A-Z][a-zA-Z0-9]+|[a-z][a-zA-Z0-9]+)\b/g) ?? [];
    return [...new Set(matches)];
  }

  private fallbackExtractSymbols(content: string): SymbolInfo[] {
    const symbols: SymbolInfo[] = [];
    const lines = content.split('\n');
    const pattern = /^(?:export\s+)?(?:async\s+)?(?:function|class|const|let|var|type|interface|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/;

    let i = 0;
    while (i < lines.length) {
      const match = lines[i].match(pattern);
      if (match) {
        const name = match[1];
        const start = i + 1;
        // Find end by looking for next top-level declaration
        let end = start;
        let braceDepth = 0;
        for (let j = i; j < lines.length; j++) {
          for (const ch of lines[j]) {
            if (ch === '{') braceDepth++;
            if (ch === '}') braceDepth--;
          }
          end = j + 1;
          if (j > i && braceDepth <= 0) break;
        }
        const snippet = lines.slice(start - 1, end).join('\n');
        const refs = (snippet.match(/\b([A-Z][a-zA-Z0-9]+)\b/g) ?? []).filter(r => r !== name);
        symbols.push({ name, start, end, referencedSymbols: [...new Set(refs)] });
        i = end;
      } else {
        i++;
      }
    }
    return symbols;
  }

  private mergeRanges(ranges: LineRange[], context: number, content: string): LineRange[] {
    const totalLines = content.split('\n').length;
    const expanded = ranges.map(r => ({
      start: Math.max(1, r.start - context),
      end: Math.min(totalLines, r.end + context),
    }));
    expanded.sort((a, b) => a.start - b.start);

    const merged: LineRange[] = [];
    for (const r of expanded) {
      if (merged.length === 0 || r.start > merged[merged.length - 1].end + 1) {
        merged.push({ ...r });
      } else {
        merged[merged.length - 1].end = Math.max(merged[merged.length - 1].end, r.end);
      }
    }
    return merged;
  }

  private buildSlicedContent(content: string, ranges: LineRange[], filePath: string): string {
    const lines = content.split('\n');
    const totalLines = lines.length;
    const includedLines = ranges.reduce((sum, r) => sum + (r.end - r.start + 1), 0);
    const parts: string[] = [
      `// [onepiecetoken] ${path.basename(filePath)} — showing ${includedLines}/${totalLines} lines`,
    ];

    for (let i = 0; i < ranges.length; i++) {
      const { start, end } = ranges[i];
      if (i > 0) parts.push('// ...');
      parts.push(lines.slice(start - 1, end).join('\n'));
    }

    return parts.join('\n');
  }

  private wrapWithHeader(content: string, filePath: string, _ranges: LineRange[] | null): string {
    const lines = content.split('\n').length;
    return `// [onepiecetoken] ${path.basename(filePath)} — ${lines} lines (full file)\n${content}`;
  }
}

// Minimal AST node shape we need
interface ASTNode {
  type: string;
  loc?: { start: { line: number }; end: { line: number } };
  id?: { name: string };
  declaration?: ASTNode;
  declarations?: Array<{ id: { name: string } }>;
  body?: ASTNode[];
}
