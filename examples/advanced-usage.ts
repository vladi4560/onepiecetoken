/**
 * Advanced usage example — RepoGraph for smart context resolution.
 *
 * Run: ts-node examples/advanced-usage.ts
 * (Set ANTHROPIC_API_KEY in your environment first.)
 */

import Anthropic from '@anthropic-ai/sdk';
import * as path from 'path';
import { SlimContext, RepoGraph } from '../src';

async function main() {
  const client = new Anthropic();

  console.log('=== onepiecetoken Advanced Example — RepoGraph ===\n');

  // ── Step 1: Build the dependency graph for the entire repository ──────────
  console.log('🔍 Scanning repository and building dependency graph...');
  const graph = await RepoGraph.build(path.resolve('./src'), {
    extensions: ['.ts', '.tsx'],
    ignore: ['node_modules', 'dist', 'coverage'],
  });

  const stats = graph.getStats();
  console.log(`   Found ${stats.totalFiles} files, ${stats.totalEdges} import edges`);
  console.log(`   Avg connections per file: ${stats.avgConnections.toFixed(2)}\n`);

  // ── Step 2: Resolve only the relevant subgraph ────────────────────────────
  //
  // Imagine you're working on SlimContext and want to fix a bug.
  // Instead of sending the entire src/ folder to Claude, we resolve only
  // SlimContext + its direct and transitive imports (depth: 2).
  //
  // Graph traversal visualisation:
  //
  //   SlimContext.ts
  //   ├── input/CodeSlicer.ts       (depth 1)
  //   ├── input/ContextScorer.ts    (depth 1)
  //   ├── input/HistoryCompressor.ts (depth 1)
  //   ├── input/TokenBudget.ts      (depth 1)
  //   ├── input/RepoGraph.ts        (depth 1)
  //   ├── output/OutputModes.ts     (depth 1)
  //   ├── output/ResponseCleaner.ts (depth 1)
  //   └── tokenCounter.ts           (depth 1)
  //
  // files NOT in this subtree (e.g. tests/, examples/) are never loaded.

  const ctx = new SlimContext({
    maxInputTokens: 60000,
    outputMode: 'minimal',
    baseSystemPrompt: 'You are a senior TypeScript engineer. Fix bugs precisely.',
  });

  ctx.addFromGraph(graph, {
    entryFile: 'SlimContext.ts',
    depth: 2,
    maxFiles: 15,
  });

  ctx.setPrompt(
    'The reductionStats.savedPercent is sometimes slightly over 100% due to overhead in ' +
    'the system prompt. Fix the build() method so that savedPercent is always clamped to [0, 100].'
  );

  const { messages, system, estimatedInputTokens, reductionStats } = await ctx.build();

  console.log('📊 Context optimization results:');
  console.log(`   Original:  ~${reductionStats.originalTokens} tokens`);
  console.log(`   Optimized: ~${reductionStats.optimizedTokens} tokens`);
  console.log(`   Saved:     ~${reductionStats.savedTokens} tokens (${reductionStats.savedPercent}%)\n`);
  console.log(`📨 Sending ${estimatedInputTokens} tokens to Claude\n`);

  // ── Step 3: Call Claude ───────────────────────────────────────────────────
  const response = await client.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 2048,
    system,
    messages,
  });

  const rawText = response.content[0].type === 'text' ? response.content[0].text : '';
  const cleaned = ctx.cleanResponse(rawText);

  console.log('=== Claude\'s Response (cleaned) ===\n');
  console.log(cleaned);
  console.log(`\n📊 Output tokens: ${response.usage.output_tokens}`);

  // ── Step 4: Show resolveSymbol in action ─────────────────────────────────
  console.log('\n=== resolveSymbol example ===\n');
  const symResults = graph.resolveSymbol('ContextScorer', 2);
  console.log(`Files relevant to "ContextScorer" symbol (depth 2):`);
  for (const entry of symResults) {
    console.log(`  [score=${entry.score?.toFixed(2)}] ${entry.filePath}`);
  }
}

main().catch(console.error);
