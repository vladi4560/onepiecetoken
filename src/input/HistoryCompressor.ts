/**
 * Compresses conversation history deterministically — no LLM calls required.
 * Keeps recent turns verbatim and summarizes older ones into a structured block.
 */

import { Message } from '../types';
import { estimateTokens } from '../tokenCounter';

/** Result of a compression operation. */
export interface CompressionResult {
  messages: Message[];
  /** Number of turns that were summarized. */
  compressedTurns: number;
  /** Approximate tokens saved by compression. */
  savedTokens: number;
}

/**
 * Compresses a conversation history to fit within a token budget.
 * Keeps the last `keepRecentPairs` message pairs verbatim;
 * older pairs are collapsed into a single plaintext summary block.
 */
export class HistoryCompressor {
  private readonly keepRecentPairs: number;
  private readonly maxTokensForHistory: number;

  constructor(keepRecentPairs = 4, maxTokensForHistory = 10000) {
    this.keepRecentPairs = keepRecentPairs;
    this.maxTokensForHistory = maxTokensForHistory;
  }

  /**
   * Compresses history and returns the result with statistics.
   * The returned messages array is ready to be passed to the Anthropic API.
   */
  compress(history: Message[]): CompressionResult {
    if (history.length === 0) {
      return { messages: [], compressedTurns: 0, savedTokens: 0 };
    }

    // Pair up user/assistant turns
    const pairs = this.buildPairs(history);
    const cutoff = Math.max(0, pairs.length - this.keepRecentPairs);
    const toCompress = pairs.slice(0, cutoff);
    const toKeep = pairs.slice(cutoff);

    const originalTokens = estimateTokens(history.map(m => m.content).join('\n'));

    if (toCompress.length === 0) {
      return { messages: history, compressedTurns: 0, savedTokens: 0 };
    }

    const summary = this.buildSummary(toCompress);
    const summaryMessage: Message = { role: 'user', content: summary };

    // Reconstruct flat message array: summary block + kept turns
    const kept: Message[] = toKeep.flatMap(p => {
      const msgs: Message[] = [{ role: 'user', content: p.user }];
      if (p.assistant) msgs.push({ role: 'assistant', content: p.assistant });
      return msgs;
    });

    // Enforce maxTokensForHistory
    const messages = this.enforceTokenBudget([summaryMessage, ...kept]);
    const optimizedTokens = estimateTokens(messages.map(m => m.content).join('\n'));

    return {
      messages,
      compressedTurns: toCompress.length,
      savedTokens: Math.max(0, originalTokens - optimizedTokens),
    };
  }

  private buildPairs(messages: Message[]): Array<{ user: string; assistant: string | null }> {
    const pairs: Array<{ user: string; assistant: string | null }> = [];
    let i = 0;
    while (i < messages.length) {
      const msg = messages[i];
      if (msg.role === 'user') {
        const next = messages[i + 1];
        pairs.push({
          user: msg.content,
          assistant: next?.role === 'assistant' ? next.content : null,
        });
        i += next?.role === 'assistant' ? 2 : 1;
      } else {
        // Orphaned assistant message — wrap it
        pairs.push({ user: '[continuation]', assistant: msg.content });
        i++;
      }
    }
    return pairs;
  }

  private buildSummary(pairs: Array<{ user: string; assistant: string | null }>): string {
    const lines: string[] = [
      `[onepiecetoken] Conversation summary (${pairs.length} earlier turn${pairs.length === 1 ? '' : 's'}):`,
    ];

    for (let i = 0; i < pairs.length; i++) {
      const { user, assistant } = pairs[i];
      lines.push(`  Turn ${i + 1}:`);
      lines.push(`    User: ${this.extractMeaningfulLine(user)}`);
      if (assistant) {
        lines.push(`    Assistant: ${this.extractMeaningfulLine(assistant)}`);
      }
    }

    lines.push('[End of summary — continue from here]');
    return lines.join('\n');
  }

  private extractMeaningfulLine(text: string): string {
    const cleaned = text.trim().replace(/\s+/g, ' ');
    // Prefer lines that are not too short and not pure code
    const candidates = cleaned
      .split(/\n|\.(?=\s)/)
      .map(l => l.trim())
      .filter(l => l.length > 20 && !/^[{}[\];]/.test(l));

    const best = candidates[0] ?? cleaned;
    return best.length > 120 ? best.slice(0, 117) + '...' : best;
  }

  private enforceTokenBudget(messages: Message[]): Message[] {
    let tokens = estimateTokens(messages.map(m => m.content).join('\n'));
    if (tokens <= this.maxTokensForHistory) return messages;

    // Drop oldest messages (after summary) one by one until within budget
    const result = [...messages];
    while (result.length > 1 && tokens > this.maxTokensForHistory) {
      const removed = result.splice(1, 1)[0];
      tokens -= estimateTokens(removed.content);
    }
    return result;
  }
}
