import { ResponseCleaner } from '../src/output/ResponseCleaner';

const cleaner = new ResponseCleaner();

describe('ResponseCleaner', () => {
  describe('opening filler removal', () => {
    it('strips "Sure!"', () => {
      expect(cleaner.clean("Sure! Here's the answer.")).toBe("Here's the answer.");
    });

    it('strips "Of course!"', () => {
      expect(cleaner.clean("Of course! Let me explain.")).toBe("Let me explain.");
    });

    it('strips "Great question!"', () => {
      expect(cleaner.clean("Great question! The answer is 42.")).toBe("The answer is 42.");
    });

    it('strips "I\'d be happy to help"', () => {
      const input = "I'd be happy to help you with that. Here is the code.";
      expect(cleaner.clean(input)).toBe("Here is the code.");
    });

    it('strips "Absolutely!"', () => {
      expect(cleaner.clean("Absolutely! Here is how.")).toBe("Here is how.");
    });

    it('strips "Certainly!"', () => {
      expect(cleaner.clean("Certainly! Here is how.")).toBe("Here is how.");
    });

    it('strips "Happy to help!"', () => {
      expect(cleaner.clean("Happy to help! The function works like this.")).toBe("The function works like this.");
    });
  });

  describe('closing filler removal', () => {
    it('strips "Let me know if you need anything else!"', () => {
      const input = "Here is the fix.\n\nLet me know if you need anything else!";
      expect(cleaner.clean(input)).toBe("Here is the fix.");
    });

    it('strips "Hope this helps!"', () => {
      const input = "Use `npm install`.\n\nHope this helps!";
      expect(cleaner.clean(input)).toBe("Use `npm install`.");
    });

    it('strips "Feel free to ask"', () => {
      const input = "Done.\n\nFeel free to ask if you have more questions.";
      expect(cleaner.clean(input)).toBe("Done.");
    });
  });

  describe('code block preservation', () => {
    it('does not modify code inside fenced blocks', () => {
      const input = "Sure! Here is the code:\n\n```ts\nconst x = 'Sure!';\n```";
      const result = cleaner.clean(input);
      expect(result).toContain("const x = 'Sure!';");
    });

    it('does not modify inline code', () => {
      const input = "Sure! Call `greet('Sure!')` to start.";
      const result = cleaner.clean(input);
      expect(result).toContain("`greet('Sure!')`");
    });

    it('preserves code block content exactly', () => {
      const codeBlock = "```python\nprint('Hello')\n```";
      const input = `Sure! Here:\n\n${codeBlock}`;
      const result = cleaner.clean(input);
      expect(result).toBe(`Here:\n\n${codeBlock}`);
    });
  });

  describe('blank line collapsing', () => {
    it('collapses triple blank lines to double', () => {
      const input = "line1\n\n\n\nline2";
      expect(cleaner.clean(input)).toBe("line1\n\nline2");
    });
  });

  describe('edge cases', () => {
    it('returns empty string unchanged', () => {
      expect(cleaner.clean('')).toBe('');
    });

    it('handles content with no filler', () => {
      const input = "The answer is 42.";
      expect(cleaner.clean(input)).toBe("The answer is 42.");
    });

    it('preserves technical content', () => {
      const technical = "Use `jwt.verify(token, secret)` to validate the JWT.";
      expect(cleaner.clean(technical)).toBe(technical);
    });

    it('does not strip filler inside a sentence', () => {
      const input = "The function returns sure-fire results.";
      expect(cleaner.clean(input)).toBe(input);
    });
  });
});
