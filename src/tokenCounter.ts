/**
 * Token counting using tiktoken (cl100k_base), with a character-based fallback.
 */

let encoder: { encode: (text: string) => Uint32Array; free?: () => void } | null = null;
let encoderInitFailed = false;

/**
 * Lazily initializes and returns the tiktoken encoder.
 * Returns null if tiktoken is unavailable.
 */
async function getEncoder(): Promise<{ encode: (text: string) => Uint32Array } | null> {
  if (encoderInitFailed) return null;
  if (encoder) return encoder;

  try {
    const { encoding_for_model } = await import('tiktoken');
    encoder = encoding_for_model('gpt-4');
    return encoder;
  } catch {
    try {
      const { get_encoding } = await import('tiktoken');
      encoder = get_encoding('cl100k_base');
      return encoder;
    } catch {
      encoderInitFailed = true;
      return null;
    }
  }
}

/**
 * Counts tokens in a string using tiktoken cl100k_base.
 * Falls back to character/4 estimate if tiktoken is unavailable.
 */
export async function countTokens(text: string): Promise<number> {
  const enc = await getEncoder();
  if (enc) {
    try {
      return enc.encode(text).length;
    } catch {
      // fall through to estimate
    }
  }
  return estimateTokens(text);
}

/**
 * Synchronously estimates token count using the character/4 heuristic.
 * Use countTokens() for accuracy when async is acceptable.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Counts tokens for an array of strings and returns the total.
 */
export async function countTokensForStrings(parts: string[]): Promise<number> {
  const counts = await Promise.all(parts.map(countTokens));
  return counts.reduce((sum, n) => sum + n, 0);
}
