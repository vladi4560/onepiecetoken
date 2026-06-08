/**
 * Relevance scoring and filtering for file entries.
 * Uses keyword overlap + camelCase/PascalCase symbol matching against the prompt.
 */

import { FileEntry } from '../types';
import { estimateTokens } from '../tokenCounter';

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
  'of', 'with', 'by', 'from', 'is', 'was', 'are', 'were', 'be', 'been',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
  'should', 'may', 'might', 'can', 'shall', 'this', 'that', 'these',
  'those', 'it', 'its', 'i', 'you', 'we', 'they', 'he', 'she', 'not',
  'no', 'if', 'else', 'then', 'return', 'new', 'class', 'function',
  'const', 'let', 'var', 'import', 'export', 'from', 'type', 'interface',
]);

const KEYWORD_WEIGHT = 0.4;
const SYMBOL_WEIGHT = 0.6;

/**
 * Scores and filters FileEntry objects by relevance to a prompt.
 */
export class ContextScorer {
  private readonly prompt: string;
  private readonly promptKeywords: Set<string>;
  private readonly promptSymbols: Set<string>;

  constructor(prompt: string) {
    this.prompt = prompt;
    this.promptKeywords = this.extractKeywords(prompt);
    this.promptSymbols = this.extractSymbols(prompt);
  }

  /**
   * Scores a single FileEntry against the current prompt.
   * Returns a value in [0, 1].
   */
  score(entry: FileEntry): number {
    const contentKeywords = this.extractKeywords(entry.content);
    const contentSymbols = this.extractSymbols(entry.content);

    const keywordScore = this.jaccardSimilarity(this.promptKeywords, contentKeywords);
    const symbolScore = this.jaccardSimilarity(this.promptSymbols, contentSymbols);

    return KEYWORD_WEIGHT * keywordScore + SYMBOL_WEIGHT * symbolScore;
  }

  /**
   * Scores and sorts entries by relevance, then drops low-relevance entries to
   * fit within `tokenBudget`. Always keeps at least one entry.
   */
  fitToBudget(entries: FileEntry[], tokenBudget: number): FileEntry[] {
    if (entries.length === 0) return [];

    const scored = entries
      .map(e => ({ entry: e, score: e.score ?? this.score(e) }))
      .sort((a, b) => b.score - a.score);

    const result: FileEntry[] = [];
    let used = 0;

    for (const { entry, score } of scored) {
      const tokens = entry.tokens ?? estimateTokens(entry.content);
      if (result.length > 0 && used + tokens > tokenBudget) continue;
      result.push({ ...entry, score, tokens });
      used += tokens;
      if (result.length === 1 && used >= tokenBudget) break; // always include at least one
    }

    return result.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  }

  /**
   * Scores all entries and attaches `.score` to each one.
   */
  scoreAll(entries: FileEntry[]): FileEntry[] {
    return entries.map(e => ({ ...e, score: e.score ?? this.score(e) }));
  }

  private jaccardSimilarity(a: Set<string>, b: Set<string>): number {
    if (a.size === 0 && b.size === 0) return 0;
    const intersection = [...a].filter(x => b.has(x)).length;
    const union = new Set([...a, ...b]).size;
    return union === 0 ? 0 : intersection / union;
  }

  private extractKeywords(text: string): Set<string> {
    return new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(w => w.length > 2 && !STOP_WORDS.has(w))
    );
  }

  private extractSymbols(text: string): Set<string> {
    const matches = text.match(/\b[A-Z][a-zA-Z0-9]+|[a-z][a-z0-9]*[A-Z][a-zA-Z0-9]*/g) ?? [];
    return new Set(matches);
  }
}
