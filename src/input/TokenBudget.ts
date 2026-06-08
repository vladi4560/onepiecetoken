/**
 * Enforces a hard token cap across all context components.
 */

import { FileEntry } from '../types';
import { estimateTokens } from '../tokenCounter';

const TRUNCATION_COMMENT = '\n// [onepiecetoken] ... content truncated to fit token budget ...';

/** Result of a budget allocation. */
export interface BudgetResult {
  files: FileEntry[];
  /** True if all content fit within the budget without truncation. */
  fitsWithinBudget: boolean;
  /** Total estimated tokens used. */
  totalTokens: number;
}

/**
 * Allocates the token budget across system prompt, history, current prompt, and files.
 * Truncates the first file if necessary to fit.
 */
export class TokenBudget {
  private readonly maxInputTokens: number;

  constructor(maxInputTokens = 40000) {
    this.maxInputTokens = maxInputTokens;
  }

  /**
   * Given fixed costs (system, history, prompt), fits as many files as possible
   * into the remaining budget.
   *
   * @param files - Files sorted by relevance (most relevant first).
   * @param systemTokens - Estimated tokens for the system prompt.
   * @param historyTokens - Estimated tokens for compressed history.
   * @param promptTokens - Estimated tokens for the current prompt.
   */
  allocate(
    files: FileEntry[],
    systemTokens: number,
    historyTokens: number,
    promptTokens: number
  ): BudgetResult {
    const fixed = systemTokens + historyTokens + promptTokens;
    let remaining = this.maxInputTokens - fixed;

    if (remaining <= 0) {
      return { files: [], fitsWithinBudget: false, totalTokens: fixed };
    }

    const result: FileEntry[] = [];
    let totalTokens = fixed;
    let truncated = false;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const tokens = file.tokens ?? estimateTokens(file.content);

      if (tokens <= remaining) {
        result.push({ ...file, tokens });
        remaining -= tokens;
        totalTokens += tokens;
      } else if (result.length === 0 && i === 0) {
        // Always include at least the first file, truncated
        const truncatedContent = this.truncate(file.content, remaining);
        const truncatedTokens = estimateTokens(truncatedContent);
        result.push({ ...file, content: truncatedContent, tokens: truncatedTokens });
        totalTokens += truncatedTokens;
        truncated = true;
        break;
      } else {
        // Skip files that don't fit
        continue;
      }
    }

    return {
      files: result,
      fitsWithinBudget: !truncated && files.length === result.length,
      totalTokens,
    };
  }

  /**
   * Returns the remaining token budget after subtracting fixed costs.
   */
  remainingBudget(systemTokens: number, historyTokens: number, promptTokens: number): number {
    return Math.max(0, this.maxInputTokens - systemTokens - historyTokens - promptTokens);
  }

  private truncate(content: string, maxTokens: number): string {
    if (maxTokens <= 0) return TRUNCATION_COMMENT.trim();
    // Approximate: 4 chars per token
    const maxChars = maxTokens * 4 - TRUNCATION_COMMENT.length;
    if (content.length <= maxChars) return content;
    return content.slice(0, Math.max(0, maxChars)) + TRUNCATION_COMMENT;
  }
}
