/**
 * SlimContext — the primary public API for onepiecetoken.
 * A chainable builder that assembles, compresses, and budgets context
 * before you send it to Claude.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  BuiltContext,
  CodeSliceOptions,
  FileEntry,
  GraphResolveOptions,
  Message,
  OutputMode,
  ReductionStats,
  SlimContextOptions,
} from './types';
import { CodeSlicer } from './input/CodeSlicer';
import { ContextScorer } from './input/ContextScorer';
import { HistoryCompressor } from './input/HistoryCompressor';
import { TokenBudget } from './input/TokenBudget';
import { RepoGraph } from './input/RepoGraph';
import { buildSystemPrompt } from './output/OutputModes';
import { ResponseCleaner } from './output/ResponseCleaner';
import { countTokens, estimateTokens } from './tokenCounter';

/**
 * Main entry point for onepiecetoken. Build context for Claude with a single fluent API.
 *
 * @example
 * ```ts
 * const ctx = new SlimContext({ maxInputTokens: 40000, outputMode: 'code-only' })
 * ctx.addFile('./src/auth.ts', { focusSymbol: 'verifyToken' })
 * ctx.addHistory(conversationHistory)
 * ctx.setPrompt('Fix the JWT expiry bug')
 * const { messages, system, reductionStats } = await ctx.build()
 * ```
 */
export class SlimContext {
  private readonly options: Required<SlimContextOptions>;
  private files: FileEntry[];
  private history: Message[];
  private prompt: string;
  private readonly slicer: CodeSlicer;
  private readonly compressor: HistoryCompressor;
  private readonly budget: TokenBudget;
  private readonly cleaner: ResponseCleaner;

  constructor(options: SlimContextOptions = {}) {
    this.options = {
      maxInputTokens: options.maxInputTokens ?? 40000,
      maxHistoryTokens: options.maxHistoryTokens ?? 10000,
      outputMode: options.outputMode ?? 'default',
      baseSystemPrompt: options.baseSystemPrompt ?? '',
    };

    this.files = [];
    this.history = [];
    this.prompt = '';

    this.slicer = new CodeSlicer();
    this.compressor = new HistoryCompressor(4, this.options.maxHistoryTokens);
    this.budget = new TokenBudget(this.options.maxInputTokens);
    this.cleaner = new ResponseCleaner();
  }

  /**
   * Adds a file to the context, optionally slicing it to a focused symbol.
   */
  addFile(filePath: string, options: CodeSliceOptions = {}): this {
    let content: string;
    try {
      content = fs.readFileSync(filePath, 'utf-8');
    } catch (err) {
      throw new Error(`[onepiecetoken] SlimContext.addFile: cannot read ${filePath}: ${String(err)}`);
    }

    const sliced = this.slicer.sliceContent(content, filePath, options);
    this.files.push({
      filePath: path.resolve(filePath),
      content: sliced,
      tokens: estimateTokens(sliced),
    });
    return this;
  }

  /**
   * Adds a raw content string as a named file entry (no disk I/O).
   */
  addContent(filePath: string, content: string, options: CodeSliceOptions = {}): this {
    const sliced = this.slicer.sliceContent(content, filePath, options);
    this.files.push({
      filePath,
      content: sliced,
      tokens: estimateTokens(sliced),
    });
    return this;
  }

  /**
   * Adds multiple files from a RepoGraph resolve() result.
   */
  addFromGraph(graph: RepoGraph, options: GraphResolveOptions): this {
    const entries = graph.resolve(options);
    for (const entry of entries) {
      if (options.focusSymbol) {
        const sliced = this.slicer.sliceContent(entry.content, entry.filePath, {
          focusSymbol: options.focusSymbol,
        });
        this.files.push({ ...entry, content: sliced, tokens: estimateTokens(sliced) });
      } else {
        this.files.push({ ...entry, tokens: estimateTokens(entry.content) });
      }
    }
    return this;
  }

  /**
   * Sets the conversation history to be compressed and included.
   */
  addHistory(history: Message[]): this {
    this.history = history;
    return this;
  }

  /**
   * Sets the current user prompt.
   */
  setPrompt(prompt: string): this {
    this.prompt = prompt;
    return this;
  }

  /**
   * Assembles and optimizes the full context.
   * Returns messages, system prompt, token estimates, and reduction statistics.
   */
  async build(): Promise<BuiltContext> {
    // 1. Count original tokens
    const originalTokens = await this.estimateOriginalTokens();

    // 2. Build system prompt
    const system = buildSystemPrompt(this.options.outputMode, this.options.baseSystemPrompt);
    const systemTokens = await countTokens(system);

    // 3. Compress history
    const { messages: compressedHistory } = this.compressor.compress(this.history);
    const historyText = compressedHistory.map(m => m.content).join('\n');
    const historyTokens = await countTokens(historyText);

    // 4. Count prompt tokens
    const promptTokens = await countTokens(this.prompt);

    // 5. Score and budget files
    const scorer = new ContextScorer(this.prompt);
    const scoredFiles = scorer.fitToBudget(
      this.files,
      this.budget.remainingBudget(systemTokens, historyTokens, promptTokens)
    );

    const { files: budgetedFiles } = this.budget.allocate(
      scoredFiles,
      systemTokens,
      historyTokens,
      promptTokens
    );

    // 6. Build the final messages array
    const fileContext = budgetedFiles
      .map(f => `\`\`\`\n// File: ${f.filePath}\n${f.content}\n\`\`\``)
      .join('\n\n');

    const userMessage =
      fileContext.length > 0
        ? `${fileContext}\n\n${this.prompt}`
        : this.prompt;

    const messages: Message[] = [
      ...compressedHistory,
      { role: 'user', content: userMessage },
    ];

    // 7. Compute stats
    const optimizedText = [system, ...messages.map(m => m.content)].join('\n');
    const optimizedTokens = await countTokens(optimizedText);
    const savedTokens = Math.max(0, originalTokens - optimizedTokens);
    const savedPercent =
      originalTokens > 0 ? Math.round((savedTokens / originalTokens) * 100) : 0;

    const reductionStats: ReductionStats = {
      originalTokens,
      optimizedTokens,
      savedTokens,
      savedPercent,
    };

    return {
      messages,
      system,
      estimatedInputTokens: optimizedTokens,
      reductionStats,
    };
  }

  /**
   * Cleans a model response by stripping filler phrases.
   */
  cleanResponse(response: string): string {
    return this.cleaner.clean(response);
  }

  /**
   * Resets all files, history, and prompt (keeps options).
   */
  reset(): this {
    this.files = [];
    this.history = [];
    this.prompt = '';
    return this;
  }

  private async estimateOriginalTokens(): Promise<number> {
    const parts = [
      this.options.baseSystemPrompt,
      ...this.history.map(m => m.content),
      ...this.files.map(f => f.content),
      this.prompt,
    ];
    const counts = await Promise.all(parts.map(p => countTokens(p)));
    return counts.reduce((sum, n) => sum + n, 0);
  }
}
