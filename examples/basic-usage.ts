/**
 * Basic usage example — shows the primary SlimContext API.
 *
 * Run: ts-node examples/basic-usage.ts
 * (Set ANTHROPIC_API_KEY in your environment first.)
 */

import Anthropic from '@anthropic-ai/sdk';
import { SlimContext } from '../src';

async function main() {
  const client = new Anthropic(); // reads ANTHROPIC_API_KEY from env

  // Simulate a conversation history
  const conversationHistory = [
    { role: 'user' as const, content: 'What does the verifyToken function do?' },
    { role: 'assistant' as const, content: 'The verifyToken function validates JWT tokens by checking the signature and expiry.' },
    { role: 'user' as const, content: 'Can you show me how to add refresh token support?' },
    { role: 'assistant' as const, content: 'Sure! You need to check the exp claim and return a new token if it\'s within the refresh window.' },
  ];

  // Build slim context
  const ctx = new SlimContext({
    maxInputTokens: 40000,
    outputMode: 'code-only',                        // strips prose from Claude's response
    baseSystemPrompt: 'You are a TypeScript expert. Be concise and precise.',
  });

  // Add a file — optionally focus on just one function
  ctx.addContent('src/auth.ts', `
import jwt from 'jsonwebtoken';

const SECRET = process.env.JWT_SECRET ?? 'default-secret';

export function verifyToken(token: string): jwt.JwtPayload | null {
  try {
    return jwt.verify(token, SECRET) as jwt.JwtPayload;
  } catch {
    return null;
  }
}

export function generateToken(userId: string): string {
  return jwt.sign({ sub: userId }, SECRET, { expiresIn: '1h' });
}

export function hashPassword(password: string): string {
  // ... bcrypt logic
  return password;
}
  `.trim(), { focusSymbol: 'verifyToken' });

  // Add compressed history
  ctx.addHistory(conversationHistory);

  // Set the current prompt
  ctx.setPrompt('Fix the JWT expiry bug — tokens are not being rejected after expiry');

  // Build the optimized context
  const { messages, system, estimatedInputTokens, reductionStats } = await ctx.build();

  console.log('=== onepiecetoken Basic Example ===\n');
  console.log(`📊 Token reduction: ${reductionStats.savedPercent}% saved`);
  console.log(`   Original:  ~${reductionStats.originalTokens} tokens`);
  console.log(`   Optimized: ~${reductionStats.optimizedTokens} tokens`);
  console.log(`   Saved:     ~${reductionStats.savedTokens} tokens\n`);
  console.log(`📨 Sending ${estimatedInputTokens} input tokens to Claude\n`);

  // Send to Claude
  const response = await client.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 1024,
    system,
    messages,
  });

  const rawText = response.content[0].type === 'text' ? response.content[0].text : '';

  // Clean the response — strips filler phrases
  const cleaned = ctx.cleanResponse(rawText);

  console.log('=== Claude\'s Response (cleaned) ===\n');
  console.log(cleaned);
  console.log(`\n📊 Output tokens: ${response.usage.output_tokens}`);
}

main().catch(console.error);
