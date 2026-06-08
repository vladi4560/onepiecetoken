/**
 * All shared TypeScript interfaces and types for onepiecetoken.
 */

/** A single message in a conversation with an LLM. */
export interface Message {
  role: 'user' | 'assistant';
  content: string;
}

/** Output verbosity modes that control the system prompt injected before Claude responds. */
export type OutputMode = 'default' | 'minimal' | 'structured' | 'code-only' | 'diff-only';

/** Options for constructing a SlimContext instance. */
export interface SlimContextOptions {
  /** Maximum input tokens to send to the model (default: 40000). */
  maxInputTokens?: number;
  /** Maximum tokens to reserve for conversation history (default: 10000). */
  maxHistoryTokens?: number;
  /** Output verbosity mode injected into the system prompt (default: 'default'). */
  outputMode?: OutputMode;
  /** Base system prompt to prepend before mode instructions. */
  baseSystemPrompt?: string;
}

/** A single file entry with optional slice metadata. */
export interface FileEntry {
  /** Absolute or relative path to the file. */
  filePath: string;
  /** Raw file content. */
  content: string;
  /** Optional relevance score in [0, 1]. Higher = more relevant. */
  score?: number;
  /** Optional lines actually included (after slicing). */
  includedLines?: [number, number][];
  /** Estimated token count for this entry. */
  tokens?: number;
}

/** Options for slicing a file to a focused symbol. */
export interface CodeSliceOptions {
  /** The function/class/variable name to focus on. */
  focusSymbol?: string;
  /** Lines of surrounding context to include around each symbol range (default: 3). */
  contextLines?: number;
  /** Whether to include transitive dependencies of the focused symbol (default: true). */
  includeDeps?: boolean;
}

/** A node in the repository dependency graph. */
export interface GraphNode {
  /** Absolute file path. */
  filePath: string;
  /** Resolved absolute paths of files this file imports. */
  imports: string[];
  /** Resolved absolute paths of files that import this file. */
  importedBy: string[];
  /** Top-level exported or defined symbol names found in this file. */
  symbols: string[];
  /** BFS depth from the entry point during a resolve() call. */
  depth?: number;
}

/** Options for constructing a RepoGraph. */
export interface RepoGraphOptions {
  /** File extensions to scan (default: ['.ts', '.tsx', '.js', '.jsx']). */
  extensions?: string[];
  /** Glob-style directory names to ignore (default: ['node_modules', 'dist', '.git']). */
  ignore?: string[];
  /** Path to tsconfig.json for resolving path aliases. */
  tsconfigPath?: string;
}

/** Options for resolving a subgraph from an entry point. */
export interface GraphResolveOptions {
  /** Entry file path (absolute or relative to rootDir). */
  entryFile: string;
  /** If set, resolve starting from the file that defines this symbol. */
  focusSymbol?: string;
  /** BFS traversal depth (default: 2). */
  depth?: number;
  /** Maximum number of files to return (default: 20). */
  maxFiles?: number;
}

/** Statistics about the dependency graph. */
export interface GraphStats {
  totalFiles: number;
  totalEdges: number;
  avgConnections: number;
}

/** The final built context ready to send to an LLM. */
export interface BuiltContext {
  /** Optimized messages array. */
  messages: Message[];
  /** Combined system prompt (base + mode instructions). */
  system: string;
  /** Estimated total input tokens. */
  estimatedInputTokens: number;
  /** Token reduction statistics. */
  reductionStats: ReductionStats;
}

/** Before/after token statistics for a build() call. */
export interface ReductionStats {
  /** Tokens before optimization. */
  originalTokens: number;
  /** Tokens after optimization. */
  optimizedTokens: number;
  /** Tokens saved. */
  savedTokens: number;
  /** Percentage of tokens saved (0–100). */
  savedPercent: number;
}
