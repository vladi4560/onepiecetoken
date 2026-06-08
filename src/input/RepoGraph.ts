/**
 * Dependency graph builder and traversal for entire repositories.
 * Scans all TS/JS files, builds an import graph, and resolves only the
 * subgraph relevant to a given entry file — ignoring everything else.
 */

import * as fs from 'fs';
import * as path from 'path';
import { FileEntry, GraphNode, GraphResolveOptions, GraphStats, RepoGraphOptions } from '../types';

const DEFAULT_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx'];
const DEFAULT_IGNORE = ['node_modules', 'dist', '.git', 'coverage', '__pycache__'];
const DEFAULT_DEPTH = 2;
const DEFAULT_MAX_FILES = 20;

/** Regex patterns for extracting import paths from source files. */
const IMPORT_PATTERNS = [
  /import\s+(?:[\w*{},\s]+\s+from\s+)?['"]([^'"]+)['"]/g,
  /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /export\s+(?:[\w*{},\s]+\s+from\s+)?['"]([^'"]+)['"]/g,
];

/** Regex for extracting top-level symbol names. */
const SYMBOL_PATTERN =
  /^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function|class|const|let|var|type|interface|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/m;

/**
 * A repository dependency graph built from static import analysis.
 * Use RepoGraph.build() to construct one.
 */
export class RepoGraph {
  /** Map from absolute file path to its graph node. */
  private readonly graph: Map<string, GraphNode>;
  private readonly rootDir: string;
  private readonly extensions: string[];

  private constructor(graph: Map<string, GraphNode>, rootDir: string, extensions: string[]) {
    this.graph = graph;
    this.rootDir = rootDir;
    this.extensions = extensions;
  }

  /**
   * Scans `rootDir` recursively, parses all matching files, and builds the graph.
   * The result is cached inside the returned instance.
   */
  static async build(rootDir: string, options: RepoGraphOptions = {}): Promise<RepoGraph> {
    const absRoot = path.resolve(rootDir);
    const extensions = options.extensions ?? DEFAULT_EXTENSIONS;
    const ignore = options.ignore ?? DEFAULT_IGNORE;

    const files = RepoGraph.collectFiles(absRoot, extensions, ignore);
    const pathAliases = options.tsconfigPath
      ? RepoGraph.loadPathAliases(options.tsconfigPath, absRoot)
      : {};

    const graph = new Map<string, GraphNode>();

    // First pass: create nodes
    for (const file of files) {
      graph.set(file, {
        filePath: file,
        imports: [],
        importedBy: [],
        symbols: [],
      });
    }

    // Second pass: parse imports and symbols
    for (const file of files) {
      let content: string;
      try {
        content = fs.readFileSync(file, 'utf-8');
      } catch {
        continue;
      }

      const node = graph.get(file)!;
      node.symbols = RepoGraph.extractSymbols(content);

      const rawImports = RepoGraph.extractRawImports(content);
      for (const raw of rawImports) {
        const resolved = RepoGraph.resolveImport(raw, file, absRoot, extensions, pathAliases);
        if (!resolved || !graph.has(resolved)) continue;
        if (!node.imports.includes(resolved)) node.imports.push(resolved);
        const target = graph.get(resolved)!;
        if (!target.importedBy.includes(file)) target.importedBy.push(file);
      }
    }

    return new RepoGraph(graph, absRoot, extensions);
  }

  /**
   * BFS traversal starting from `entryFile` up to `depth` hops.
   * Returns FileEntry[] sorted by graph distance (ascending = more relevant).
   */
  resolve(options: GraphResolveOptions): FileEntry[] {
    const { depth = DEFAULT_DEPTH, maxFiles = DEFAULT_MAX_FILES } = options;
    let entryFile = options.entryFile;

    if (options.focusSymbol) {
      const found = this.findFileForSymbol(options.focusSymbol);
      if (found) entryFile = found;
    }

    const absEntry = this.resolveFilePath(entryFile);
    if (!absEntry || !this.graph.has(absEntry)) {
      // Try to find by partial match
      const match = this.findByPartialPath(entryFile);
      if (!match) return [];
      return this.bfsResolve(match, depth, maxFiles);
    }

    return this.bfsResolve(absEntry, depth, maxFiles);
  }

  /**
   * Finds which file defines `symbolName` and then resolves the subgraph from there.
   */
  resolveSymbol(symbolName: string, depth = DEFAULT_DEPTH, maxFiles = DEFAULT_MAX_FILES): FileEntry[] {
    const file = this.findFileForSymbol(symbolName);
    if (!file) return [];
    return this.bfsResolve(file, depth, maxFiles);
  }

  /**
   * Returns aggregate statistics about the dependency graph.
   */
  getStats(): GraphStats {
    const totalFiles = this.graph.size;
    let totalEdges = 0;
    for (const node of this.graph.values()) {
      totalEdges += node.imports.length;
    }
    const avgConnections = totalFiles === 0 ? 0 : totalEdges / totalFiles;
    return { totalFiles, totalEdges, avgConnections };
  }

  /**
   * Returns all nodes in the graph (for inspection/debugging).
   */
  getAllNodes(): GraphNode[] {
    return [...this.graph.values()];
  }

  /**
   * Returns the node for a specific file path, or undefined if not found.
   */
  getNode(filePath: string): GraphNode | undefined {
    const abs = this.resolveFilePath(filePath);
    return abs ? this.graph.get(abs) : undefined;
  }

  // ── Private helpers ──────────────────────────────────────────────────────────

  private bfsResolve(startFile: string, depth: number, maxFiles: number): FileEntry[] {
    const visited = new Map<string, number>(); // filePath → distance
    const queue: Array<{ file: string; dist: number }> = [{ file: startFile, dist: 0 }];

    while (queue.length > 0) {
      const { file, dist } = queue.shift()!;
      if (visited.has(file)) continue;
      visited.set(file, dist);

      if (visited.size >= maxFiles) break;
      if (dist >= depth) continue;

      const node = this.graph.get(file);
      if (!node) continue;

      for (const imp of node.imports) {
        if (!visited.has(imp)) {
          queue.push({ file: imp, dist: dist + 1 });
        }
      }
    }

    const results: FileEntry[] = [];
    for (const [filePath, distance] of visited) {
      let content: string;
      try {
        content = fs.readFileSync(filePath, 'utf-8');
      } catch {
        continue;
      }
      // score: 1.0 at distance 0, decreasing by 0.2 per hop
      const score = Math.max(0.1, 1.0 - distance * 0.2);
      results.push({ filePath, content, score });
    }

    // Sort by score descending (i.e. closest first)
    return results.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  }

  private findFileForSymbol(symbolName: string): string | null {
    for (const [filePath, node] of this.graph) {
      if (node.symbols.includes(symbolName)) return filePath;
    }
    return null;
  }

  private resolveFilePath(filePath: string): string | null {
    // Already absolute and exists in graph
    if (path.isAbsolute(filePath) && this.graph.has(filePath)) return filePath;

    // Relative to rootDir
    const abs = path.resolve(this.rootDir, filePath);
    if (this.graph.has(abs)) return abs;

    // Try adding extensions
    for (const ext of this.extensions) {
      const withExt = abs + ext;
      if (this.graph.has(withExt)) return withExt;
      const indexFile = path.join(abs, `index${ext}`);
      if (this.graph.has(indexFile)) return indexFile;
    }

    return null;
  }

  private findByPartialPath(partial: string): string | null {
    const norm = partial.replace(/\\/g, '/');
    for (const key of this.graph.keys()) {
      if (key.replace(/\\/g, '/').endsWith(norm)) return key;
    }
    return null;
  }

  // ── Static helpers ───────────────────────────────────────────────────────────

  private static collectFiles(rootDir: string, extensions: string[], ignore: string[]): string[] {
    const results: string[] = [];

    function walk(dir: string): void {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!ignore.some(ig => entry.name === ig || entry.name.startsWith(ig))) {
            walk(fullPath);
          }
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (extensions.includes(ext)) {
            results.push(fullPath);
          }
        }
      }
    }

    walk(rootDir);
    return results;
  }

  private static extractRawImports(content: string): string[] {
    const imports: string[] = [];
    for (const pattern of IMPORT_PATTERNS) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(content)) !== null) {
        imports.push(match[1]);
      }
    }
    return [...new Set(imports)];
  }

  private static extractSymbols(content: string): string[] {
    const symbols: string[] = [];
    const lines = content.split('\n');
    for (const line of lines) {
      const match = line.match(SYMBOL_PATTERN);
      if (match?.[1]) symbols.push(match[1]);
    }
    return [...new Set(symbols)];
  }

  private static resolveImport(
    raw: string,
    fromFile: string,
    rootDir: string,
    extensions: string[],
    aliases: Record<string, string>
  ): string | null {
    // Skip node_modules imports
    if (!raw.startsWith('.') && !raw.startsWith('/') && !Object.keys(aliases).some(a => raw.startsWith(a))) {
      return null;
    }

    let base: string;

    // Check path aliases
    const aliasMatch = Object.keys(aliases).find(a => raw.startsWith(a));
    if (aliasMatch) {
      base = path.resolve(rootDir, aliases[aliasMatch], raw.slice(aliasMatch.length));
    } else if (raw.startsWith('.')) {
      base = path.resolve(path.dirname(fromFile), raw);
    } else {
      base = path.resolve(rootDir, raw.slice(1));
    }

    // Try exact match first
    if (fs.existsSync(base) && fs.statSync(base).isFile()) return base;

    // Try adding extensions
    for (const ext of extensions) {
      const candidate = base + ext;
      if (fs.existsSync(candidate)) return candidate;
    }

    // Try index files
    for (const ext of extensions) {
      const candidate = path.join(base, `index${ext}`);
      if (fs.existsSync(candidate)) return candidate;
    }

    return null;
  }

  private static loadPathAliases(tsconfigPath: string, rootDir: string): Record<string, string> {
    try {
      const raw = fs.readFileSync(tsconfigPath, 'utf-8');
      // Strip JSON comments
      const clean = raw.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
      const tsconfig = JSON.parse(clean) as {
        compilerOptions?: { paths?: Record<string, string[]>; baseUrl?: string };
      };
      const paths = tsconfig.compilerOptions?.paths ?? {};
      const baseUrl = tsconfig.compilerOptions?.baseUrl ?? '.';
      const base = path.resolve(rootDir, baseUrl);

      const aliases: Record<string, string> = {};
      for (const [alias, targets] of Object.entries(paths)) {
        const cleanAlias = alias.replace(/\/\*$/, '');
        const cleanTarget = (targets[0] ?? '').replace(/\/\*$/, '');
        aliases[cleanAlias] = path.resolve(base, cleanTarget);
      }
      return aliases;
    } catch {
      return {};
    }
  }
}
