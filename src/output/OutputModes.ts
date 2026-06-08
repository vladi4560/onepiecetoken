/**
 * System prompt presets for controlling Claude's output verbosity.
 * Each mode injects carefully-tuned instructions to reduce output tokens.
 */

import { OutputMode } from '../types';

const MODE_INSTRUCTIONS: Record<OutputMode, string> = {
  default: '',

  minimal: [
    'RESPONSE STYLE: minimal.',
    'Rules:',
    '- No preamble. No filler. No pleasantries.',
    '- Answer directly and concisely.',
    '- Skip "I will", "Sure", "Of course", "Great question" and similar openers.',
    '- Omit closing statements like "Let me know if you need anything else".',
    '- If the answer is short, keep it short.',
  ].join('\n'),

  'code-only': [
    'RESPONSE STYLE: code-only.',
    'Rules:',
    '- Respond with code blocks and inline comments only.',
    '- Do NOT write prose paragraphs outside of code blocks.',
    '- Explanations go inside comments (// or /* */) within the code.',
    '- No preamble, no summary after the code.',
    '- If a non-code answer is truly required, use a single sentence maximum.',
  ].join('\n'),

  'diff-only': [
    'RESPONSE STYLE: diff-only.',
    'Rules:',
    '- Show ONLY the changed lines, not entire files.',
    '- Use unified diff format (--- a/file, +++ b/file, @@ context @@).',
    '- Include 2 lines of context around each change.',
    '- Do NOT reproduce unchanged code.',
    '- No prose outside of diff blocks.',
  ].join('\n'),

  structured: [
    'RESPONSE STYLE: structured.',
    'Rules:',
    '- Use bullet points or valid JSON only. No prose paragraphs.',
    '- If listing steps: numbered bullet points.',
    '- If returning data: JSON object or array.',
    '- No conversational filler. No closing pleasantries.',
    '- Headings are allowed if the response has multiple sections.',
  ].join('\n'),
};

/**
 * Typical output token savings relative to an unconstrained response.
 */
export const MODE_SAVINGS: Record<OutputMode, string> = {
  default: '0%',
  minimal: '~35%',
  'code-only': '~50%',
  'diff-only': '~70%',
  structured: '~40%',
};

/**
 * Builds the full system prompt by combining an optional base prompt
 * with mode-specific instructions.
 */
export function buildSystemPrompt(mode: OutputMode, basePrompt?: string): string {
  const modeInstructions = MODE_INSTRUCTIONS[mode];
  const parts: string[] = [];

  if (basePrompt?.trim()) parts.push(basePrompt.trim());
  if (modeInstructions) parts.push(modeInstructions);

  return parts.join('\n\n');
}

/**
 * Returns the raw mode instruction block for a given mode (without base prompt).
 */
export function getModeInstructions(mode: OutputMode): string {
  return MODE_INSTRUCTIONS[mode];
}

/**
 * Returns all available output modes.
 */
export function getAvailableModes(): OutputMode[] {
  return Object.keys(MODE_INSTRUCTIONS) as OutputMode[];
}
