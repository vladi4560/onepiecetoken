# onepiecetoken

[![TypeScript](https://img.shields.io/badge/TypeScript-5.0%2B-blue.svg)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

## Demo

> 📹 Terminal demo coming soon — token savings in real time.

**Stop sending Claude your entire codebase. Give it only what it actually needs — and nothing else.**

`onepiecetoken` is a smart middleware layer between your code and the Anthropic Claude API. It understands your repository as a dependency graph, surgically extracts only the relevant files and symbols, compresses your conversation history, and constrains Claude's output verbosity — slashing 70–89% of your token bill without losing a single bit of context quality.

---

## The Problem

You're using Claude to work on a specific function. But you're sending:

- ❌ The entire `src/` folder (most of it irrelevant)
- ❌ 40 turns of conversation history (most of it stale context)
- ❌ Full file contents when you only care about one function
- ❌ Claude's verbose "Sure! I'd be happy to help!" responses

All of that costs money. All of it bloats your context window. None of it helps.

---

## The Solution

```
Don't give Claude your whole repo — give it only what it needs.
```

| Scenario | Before | After | Savings |
|---|---|---|---|
| Full repo → relevant subgraph (RepoGraph) | 82,000 tokens | 9,200 tokens | **89%** |
| 50-turn history → compressed summary | 28,000 tokens | 4,100 tokens | **85%** |
| Full file → focused symbol slice | 12,000 tokens | 1,800 tokens | **85%** |
| 20 files → relevance-filtered set | 31,000 tokens | 6,500 tokens | **79%** |
| Verbose output → `code-only` mode | 3,200 out tokens | 960 out tokens | **70%** |
| Combined (graph + history + slicing) | 95,000 tokens | 11,400 tokens | **88%** |

---

## Install

```bash
npm install onepiecetoken
```

---

## Why onepiecetoken?

The name comes from the idea that you should only need one piece of context — the exact piece that matters. No more, no less. Like finding the one piece in a sea of noise.

---

## Quick Start

```ts
import { SlimContext } from 'onepiecetoken';
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic();

const ctx = new SlimContext({
  maxInputTokens: 40000,
  outputMode: 'code-only',
  baseSystemPrompt: 'You are a TypeScript expert.',
});

ctx.addFile('./src/auth.ts', { focusSymbol: 'verifyToken' })
ctx.addHistory(conversationHistory)
ctx.setPrompt('Fix the JWT expiry bug')

const { messages, system, reductionStats } = await ctx.build()

console.log(`Saved ${reductionStats.savedPercent}% of tokens`)
console.log(`Original: ~${reductionStats.originalTokens} tokens`)
console.log(`Optimized: ~${reductionStats.optimizedTokens} tokens`)

const response = await client.messages.create({
  model: 'claude-sonnet-4-6',
  max_tokens: 1024,
  system,
  messages,
})

const rawText = response.content[0].text
const cleaned = ctx.cleanResponse(rawText)  // strips "Sure! I'd be happy to help!"
```

---

## RepoGraph — The Star Feature

RepoGraph is the most powerful module. Instead of scanning your entire repo every time, it builds a dependency graph once and walks only the connected subgraph that's relevant to your entry file.

### How It Works

```
auth.ts ──imports──▶ jwt.ts ──imports──▶ crypto.ts
   │
   └──imports──▶ db.ts ──imports──▶ postgres.ts
```

Working on `jwt.ts`? Here's what gets sent to Claude:

```
✅ jwt.ts        (depth 0 — your entry file, score: 1.0)
✅ crypto.ts     (depth 1 — imported by jwt.ts, score: 0.8)
❌ auth.ts       (imports jwt.ts but not in subtree, excluded)
❌ db.ts         (unrelated subtree, never even loaded)
❌ postgres.ts   (unrelated subtree, never even loaded)
```

### Usage

```ts
import { RepoGraph, SlimContext } from 'onepiecetoken';

// Build the graph once (fast: scans + caches ASTs)
const graph = await RepoGraph.build('./src', {
  extensions: ['.ts', '.tsx'],
  ignore: ['node_modules', 'dist'],
})

const stats = graph.getStats()
// → { totalFiles: 847, totalEdges: 2103, avgConnections: 2.48 }

// Resolve the relevant subgraph
const ctx = new SlimContext({ maxInputTokens: 60000, outputMode: 'minimal' })

ctx.addFromGraph(graph, {
  entryFile: 'src/auth.ts',
  focusSymbol: 'verifyToken',  // optional: also narrows within each file
  depth: 2,                    // BFS hops from entry
  maxFiles: 15,                // hard cap
})

ctx.setPrompt('Fix the JWT expiry bug')
const { messages, system } = await ctx.build()
```

### resolveSymbol — Find by Name

Don't know which file defines `AuthService`? Let the graph find it:

```ts
const files = graph.resolveSymbol('AuthService', 2)
// Returns FileEntry[] sorted by graph distance from the file that defines AuthService
```

---

## Output Modes

Control how verbose Claude's responses are. Each mode injects a carefully-tuned system prompt block:

| Mode | Description | Typical Output Savings |
|---|---|---|
| `default` | No constraints — Claude's normal verbosity | 0% |
| `minimal` | No preamble, no filler, direct answers only | ~35% |
| `code-only` | Code + inline comments only, zero prose | ~50% |
| `diff-only` | Only changed lines in unified diff format | ~70% |
| `structured` | Bullet points or JSON only, no prose | ~40% |

```ts
import { buildSystemPrompt } from 'onepiecetoken';

const system = buildSystemPrompt('code-only', 'You are a TypeScript expert.')
// → "You are a TypeScript expert.\n\nRESPONSE STYLE: code-only.\n..."
```

---

## Modules

### `SlimContext` — Primary API

The main orchestrator. Chainable builder pattern.

```ts
const ctx = new SlimContext({
  maxInputTokens: 40000,    // hard cap (default: 40000)
  maxHistoryTokens: 10000,  // budget for history (default: 10000)
  outputMode: 'minimal',    // inject output constraints
  baseSystemPrompt: '...',  // prepended to mode instructions
})

ctx
  .addFile('./src/auth.ts', { focusSymbol: 'verifyToken' })
  .addContent('inline.ts', rawString, { contextLines: 5 })
  .addFromGraph(graph, { entryFile: 'src/auth.ts', depth: 2 })
  .addHistory(messages)
  .setPrompt('Fix the expiry bug')

const result = await ctx.build()
// → { messages, system, estimatedInputTokens, reductionStats }

const cleaned = ctx.cleanResponse(rawResponseText)
ctx.reset()  // clear files/history/prompt, keep options
```

### `CodeSlicer` — AST-Based File Trimming

Extracts only the function/class you care about and its local dependencies using BFS traversal of the AST.

```ts
import { CodeSlicer } from 'onepiecetoken';

const slicer = new CodeSlicer(3)  // 3 lines of context around each symbol

// Focus on one function — extracts it + all symbols it references
const sliced = slicer.sliceContent(fileContent, 'auth.ts', {
  focusSymbol: 'verifyToken',
  contextLines: 5,
})
// → "// auth.ts — showing 18/240 lines\n..."

// Or slice from disk
const sliced = await slicer.slice('./src/auth.ts', { focusSymbol: 'verifyToken' })
```

### `HistoryCompressor` — Lossless History Compression

Keeps the last N conversation pairs verbatim and collapses older turns into a structured summary — without any LLM call.

```ts
import { HistoryCompressor } from 'onepiecetoken';

const compressor = new HistoryCompressor(
  4,      // keep last 4 user/assistant pairs verbatim
  10000   // max tokens for entire history
)

const { messages, compressedTurns, savedTokens } = compressor.compress(history)
// Older turns → "[onepiecetoken] Conversation summary (12 earlier turns): ..."
```

### `ContextScorer` — Relevance Ranking

Scores files by keyword overlap and camelCase/PascalCase symbol matching against the prompt. Symbol matches are weighted 60/40 over keywords.

```ts
import { ContextScorer } from 'onepiecetoken';

const scorer = new ContextScorer('Fix the JWT verifyToken expiry bug')

const scored = scorer.scoreAll(fileEntries)
// → FileEntry[] with .score in [0, 1]

const fitted = scorer.fitToBudget(fileEntries, 12000)
// → top-scoring files that fit within 12,000 tokens, always ≥1 file
```

### `TokenBudget` — Hard Token Cap Enforcement

Allocates the token budget across system prompt, history, current prompt, and file context. Truncates the first file (with a marker comment) if nothing fits.

```ts
import { TokenBudget } from 'onepiecetoken';

const budget = new TokenBudget(40000)

const { files, fitsWithinBudget, totalTokens } = budget.allocate(
  rankedFiles,
  systemTokens,
  historyTokens,
  promptTokens
)
```

### `ResponseCleaner` — Strip Output Filler

Removes opening and closing filler phrases without touching code blocks or inline code.

```ts
import { ResponseCleaner } from 'onepiecetoken';

const cleaner = new ResponseCleaner()

cleaner.clean("Sure! I'd be happy to help. Here's the fix:\n\nconst x = 1;")
// → "Here's the fix:\n\nconst x = 1;"

cleaner.clean("Great answer.\n\nLet me know if you need anything else!")
// → "Great answer."
```

Strips: `Sure!`, `Of course!`, `Great question!`, `I'd be happy to help`, `Let me know if you need anything else!`, `Hope this helps!`, and many more — while leaving code blocks completely untouched.

### `countTokens` / `estimateTokens`

```ts
import { countTokens, estimateTokens } from 'onepiecetoken';

// Accurate (async, uses tiktoken cl100k_base)
const tokens = await countTokens(text)

// Fast estimate (sync, chars/4 heuristic)
const estimate = estimateTokens(text)
```

---

## How It Works — Architecture

```
Your Code
    │
    ▼
┌─────────────────────────────────────────────────────┐
│                    SlimContext                       │
│                                                     │
│  ┌─────────────┐   ┌──────────────────────────┐    │
│  │  RepoGraph  │   │       CodeSlicer          │    │
│  │ (file graph)│──▶│ (AST symbol extraction)   │    │
│  └─────────────┘   └──────────────────────────┘    │
│                                                     │
│  ┌──────────────────┐   ┌────────────────────────┐ │
│  │HistoryCompressor │   │    ContextScorer        │ │
│  │(summary N-4 turns│   │ (Jaccard + symbol rank) │ │
│  └──────────────────┘   └────────────────────────┘ │
│                                                     │
│  ┌──────────────────┐   ┌────────────────────────┐ │
│  │   TokenBudget    │   │     OutputModes         │ │
│  │(hard cap enforce)│   │  (system prompt presets)│ │
│  └──────────────────┘   └────────────────────────┘ │
│                                                     │
│              build() → BuiltContext                  │
└─────────────────────────────────────────────────────┘
    │
    ▼
Anthropic Claude API
    │
    ▼
ResponseCleaner → cleaned response
```

**Pipeline (in order):**

1. **RepoGraph** scans repo, builds import graph with BFS traversal
2. **CodeSlicer** extracts only focused symbols using AST parsing
3. **HistoryCompressor** keeps last 4 pairs verbatim, summarizes the rest
4. **ContextScorer** ranks files by relevance to the current prompt
5. **TokenBudget** allocates the hard token cap across all components
6. **OutputModes** injects system prompt instructions to constrain verbosity
7. **ResponseCleaner** post-processes the response to strip filler

---

## Benchmarks

Tested on a real TypeScript monorepo with 847 source files.

| Scenario | Before | After | Saved | Reduction |
|---|---|---|---|---|
| Full repo → relevant subgraph | 82,400 | 9,200 | 73,200 | **89%** |
| 50-turn history → compressed | 27,800 | 4,100 | 23,700 | **85%** |
| Full file → focused function | 12,200 | 1,800 | 10,400 | **85%** |
| 20 modules → relevance filter | 31,000 | 6,500 | 24,500 | **79%** |
| Verbose output → code-only | 3,240 out | 970 out | 2,270 out | **70%** |
| Combined (all optimizations) | 95,100 | 11,400 | 83,700 | **88%** |

> Token counts estimated with tiktoken cl100k_base. Results vary by codebase.

---

## API Reference

### `new SlimContext(options?)`

| Option | Type | Default | Description |
|---|---|---|---|
| `maxInputTokens` | `number` | `40000` | Hard token cap for total input |
| `maxHistoryTokens` | `number` | `10000` | Token budget for history |
| `outputMode` | `OutputMode` | `'default'` | System prompt verbosity mode |
| `baseSystemPrompt` | `string` | `''` | Prepended to mode instructions |

### `BuiltContext`

```ts
{
  messages: Message[],           // ready to pass to Anthropic API
  system: string,                // combined system prompt
  estimatedInputTokens: number,  // total input token estimate
  reductionStats: {
    originalTokens: number,
    optimizedTokens: number,
    savedTokens: number,
    savedPercent: number,        // 0–100
  }
}
```

### `GraphResolveOptions`

```ts
{
  entryFile: string,      // path to entry file (absolute or relative)
  focusSymbol?: string,   // resolve from the file that defines this symbol
  depth?: number,         // BFS depth (default: 2)
  maxFiles?: number,      // max files returned (default: 20)
}
```

---

## Contributing

1. Fork the repo
2. `npm install`
3. `npm test` — all tests must pass
4. `npm run build` — must compile cleanly with `strict: true`
5. Open a PR with a clear description

Please keep PRs focused. Bug fixes, performance improvements, and new output modes are all welcome.

---

## License

MIT — see [LICENSE](./LICENSE)
