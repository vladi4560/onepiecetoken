/**
 * onepiecetoken — public API surface.
 */

// Main orchestrator
export { SlimContext } from './SlimContext';

// Input pipeline
export { RepoGraph } from './input/RepoGraph';
export { CodeSlicer } from './input/CodeSlicer';
export { HistoryCompressor } from './input/HistoryCompressor';
export { ContextScorer } from './input/ContextScorer';
export { TokenBudget } from './input/TokenBudget';

// Output pipeline
export { ResponseCleaner } from './output/ResponseCleaner';
export {
  buildSystemPrompt,
  getModeInstructions,
  getAvailableModes,
  MODE_SAVINGS,
} from './output/OutputModes';

// Token counting
export { countTokens, estimateTokens, countTokensForStrings } from './tokenCounter';

// Types
export type {
  Message,
  SlimContextOptions,
  OutputMode,
  BuiltContext,
  ReductionStats,
  FileEntry,
  CodeSliceOptions,
  GraphNode,
  RepoGraphOptions,
  GraphResolveOptions,
  GraphStats,
} from './types';
