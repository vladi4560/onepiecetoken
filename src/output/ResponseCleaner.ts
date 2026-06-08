/**
 * Strips filler phrases from model responses without touching code blocks or technical content.
 */

/** Phrases that commonly open filler sentences at the start of a response. */
const OPENING_FILLER_PATTERNS: RegExp[] = [
  /^(Sure!?\s*)/i,
  /^(Of course!?\s*)/i,
  /^(Great(?: question)?!?\s*)/i,
  /^(Absolutely!?\s*)/i,
  /^(Certainly!?\s*)/i,
  /^(Happy to help!?\s*)/i,
  /^(I(?:'d| would) be happy to (?:help|assist)[^.\n]*[.!\n]?\s*)/i,
  /^(I(?:'ll| will) (?:help|assist) you[^.\n]*[.!\n]?\s*)/i,
  /^(Let me (?:help|assist) you[^.\n]*[.!\n]?\s*)/i,
  /^(No problem!?\s*)/i,
  /^(Thanks for (?:asking|your question|reaching out)[^.\n]*[.!\n]?\s*)/i,
  /^(Thank you for (?:asking|your question)[^.\n]*[.!\n]?\s*)/i,
  /^(That'?s a great (?:question|point)[^.\n]*[.!\n]?\s*)/i,
  /^(Excellent (?:question|point)[^.\n]*[.!\n]?\s*)/i,
];

/** Phrases that commonly appear at the end of a response as closing filler. */
const CLOSING_FILLER_PATTERNS: RegExp[] = [
  /(\n*Let me know if (?:you (?:need|have)|there(?:'s| is))[^.\n]*[.!]?\s*)$/i,
  /(\n*(?:Please )?[Ff]eel free to (?:ask|reach out)[^.\n]*[.!]?\s*)$/i,
  /(\n*[Hh]ope (?:this|that) (?:helps|answers)[^.\n]*[.!]?\s*)$/i,
  /(\n*[Ii]f you (?:have|need) (?:any )?(?:more|further|additional|other) (?:questions|help)[^.\n]*[.!]?\s*)$/i,
  /(\n*[Ii]s there (?:anything|something) (?:else|more)[^.\n]*[.!]?\s*)$/i,
  /(\n*[Dd]on'?t hesitate to (?:ask|reach out)[^.\n]*[.!]?\s*)$/i,
  /(\n*[Ll]et me know if you(?:'d like| want) (?:me to)?[^.\n]*[.!]?\s*)$/i,
];

/** Matches fenced code blocks so we never modify their content. */
const CODE_BLOCK_PATTERN = /```[\s\S]*?```/g;
const INLINE_CODE_PATTERN = /`[^`\n]+`/g;

/**
 * Cleans Claude responses by stripping filler without modifying technical content.
 */
export class ResponseCleaner {
  /**
   * Strips opening filler, closing filler, and collapses redundant blank lines.
   * Code blocks and inline code are never modified.
   */
  clean(response: string): string {
    if (!response?.trim()) return response ?? '';

    // Extract code blocks and replace with placeholders
    const placeholders: string[] = [];
    let protected_ = response;

    protected_ = protected_.replace(CODE_BLOCK_PATTERN, match => {
      const id = `\x00CODEBLOCK_${placeholders.length}\x00`;
      placeholders.push(match);
      return id;
    });

    protected_ = protected_.replace(INLINE_CODE_PATTERN, match => {
      const id = `\x00INLINE_${placeholders.length}\x00`;
      placeholders.push(match);
      return id;
    });

    // Apply cleaning to the non-code portion
    let cleaned = this.stripOpeningFiller(protected_);
    cleaned = this.stripClosingFiller(cleaned);
    cleaned = this.collapseBlankLines(cleaned);
    cleaned = cleaned.trim();

    // Restore code blocks
    for (let i = 0; i < placeholders.length; i++) {
      cleaned = cleaned.replace(`\x00CODEBLOCK_${i}\x00`, placeholders[i]);
      cleaned = cleaned.replace(`\x00INLINE_${i}\x00`, placeholders[i]);
    }

    return cleaned;
  }

  private stripOpeningFiller(text: string): string {
    let result = text;
    let changed = true;
    while (changed) {
      changed = false;
      for (const pattern of OPENING_FILLER_PATTERNS) {
        const before = result;
        result = result.replace(pattern, '');
        if (result !== before) {
          changed = true;
          break;
        }
      }
    }
    return result;
  }

  private stripClosingFiller(text: string): string {
    let result = text;
    let changed = true;
    while (changed) {
      changed = false;
      for (const pattern of CLOSING_FILLER_PATTERNS) {
        const before = result;
        result = result.replace(pattern, '');
        if (result !== before) {
          changed = true;
          break;
        }
      }
    }
    return result;
  }

  private collapseBlankLines(text: string): string {
    return text.replace(/\n{3,}/g, '\n\n');
  }
}
