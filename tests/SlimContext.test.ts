import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { SlimContext } from '../src/SlimContext';
import { Message } from '../src/types';

function writeTmp(content: string, ext = '.ts'): string {
  const tmpFile = path.join(os.tmpdir(), `slim_test_${Date.now()}${Math.random()}${ext}`);
  fs.writeFileSync(tmpFile, content);
  return tmpFile;
}

describe('SlimContext', () => {
  describe('construction', () => {
    it('creates with default options', () => {
      expect(() => new SlimContext()).not.toThrow();
    });

    it('accepts custom options', () => {
      expect(() =>
        new SlimContext({ maxInputTokens: 20000, outputMode: 'minimal' })
      ).not.toThrow();
    });
  });

  describe('setPrompt + build', () => {
    it('builds a context with just a prompt', async () => {
      const ctx = new SlimContext();
      ctx.setPrompt('Fix the bug');
      const result = await ctx.build();

      expect(result.messages.length).toBeGreaterThan(0);
      expect(result.messages[result.messages.length - 1].content).toContain('Fix the bug');
      expect(typeof result.estimatedInputTokens).toBe('number');
      expect(result.estimatedInputTokens).toBeGreaterThan(0);
    });

    it('includes system prompt for non-default mode', async () => {
      const ctx = new SlimContext({ outputMode: 'minimal' });
      ctx.setPrompt('Test');
      const result = await ctx.build();
      expect(result.system).toContain('minimal');
    });

    it('returns empty system for default mode without base prompt', async () => {
      const ctx = new SlimContext({ outputMode: 'default' });
      ctx.setPrompt('Test');
      const result = await ctx.build();
      expect(result.system).toBe('');
    });

    it('combines base system prompt with mode instructions', async () => {
      const ctx = new SlimContext({
        outputMode: 'code-only',
        baseSystemPrompt: 'You are a TypeScript expert.',
      });
      ctx.setPrompt('Test');
      const result = await ctx.build();
      expect(result.system).toContain('TypeScript expert');
      expect(result.system).toContain('code-only');
    });
  });

  describe('addContent', () => {
    it('adds content and includes it in messages', async () => {
      const ctx = new SlimContext();
      ctx.addContent('auth.ts', 'export function verifyToken(t: string) {}');
      ctx.setPrompt('Fix the token verification');
      const result = await ctx.build();
      const lastMsg = result.messages[result.messages.length - 1].content;
      expect(lastMsg).toContain('verifyToken');
    });

    it('slices content when focusSymbol is provided', async () => {
      const ctx = new SlimContext();
      ctx.addContent(
        'auth.ts',
        'export function verifyToken(t: string) { return true; }\nexport function unrelated() {}',
        { focusSymbol: 'verifyToken' }
      );
      ctx.setPrompt('Test');
      const result = await ctx.build();
      const lastMsg = result.messages[result.messages.length - 1].content;
      expect(lastMsg).toBeDefined();
    });
  });

  describe('addFile', () => {
    it('reads and includes a real file', async () => {
      const tmpFile = writeTmp('export function greet(name: string) { return `Hello ${name}`; }');
      try {
        const ctx = new SlimContext();
        ctx.addFile(tmpFile);
        ctx.setPrompt('What does this function do?');
        const result = await ctx.build();
        const lastMsg = result.messages[result.messages.length - 1].content;
        expect(lastMsg).toContain('greet');
      } finally {
        fs.unlinkSync(tmpFile);
      }
    });

    it('throws for non-existent file', () => {
      const ctx = new SlimContext();
      expect(() => ctx.addFile('/nonexistent/path/file.ts')).toThrow('[onepiecetoken]');
    });
  });

  describe('addHistory', () => {
    it('includes compressed history in messages', async () => {
      const history: Message[] = [
        { role: 'user', content: 'What is JWT?' },
        { role: 'assistant', content: 'JWT stands for JSON Web Token.' },
      ];
      const ctx = new SlimContext();
      ctx.addHistory(history);
      ctx.setPrompt('How do I verify a JWT?');
      const result = await ctx.build();
      expect(result.messages.length).toBeGreaterThanOrEqual(2);
    });

    it('compresses long history', async () => {
      const history: Message[] = Array.from({ length: 20 }, (_, i) => ({
        role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
        content: `Message ${i}: ${' some content '.repeat(10)}`,
      }));
      const ctx = new SlimContext({ maxHistoryTokens: 500 });
      ctx.addHistory(history);
      ctx.setPrompt('Continue');
      const result = await ctx.build();
      // Should not blow up, and messages should be reasonable
      expect(result.messages.length).toBeGreaterThan(0);
    });
  });

  describe('reductionStats', () => {
    it('reports reduction stats', async () => {
      const longContent = 'This is some code content.\n'.repeat(100);
      const ctx = new SlimContext();
      ctx.addContent('big.ts', longContent);
      ctx.addHistory([
        { role: 'user', content: 'Previous question '.repeat(50) },
        { role: 'assistant', content: 'Previous answer '.repeat(50) },
        { role: 'user', content: 'Another question '.repeat(50) },
        { role: 'assistant', content: 'Another answer '.repeat(50) },
        { role: 'user', content: 'Third question '.repeat(50) },
        { role: 'assistant', content: 'Third answer '.repeat(50) },
      ]);
      ctx.setPrompt('Fix it');
      const result = await ctx.build();

      expect(result.reductionStats.originalTokens).toBeGreaterThan(0);
      expect(result.reductionStats.optimizedTokens).toBeGreaterThan(0);
      expect(result.reductionStats.savedTokens).toBeGreaterThanOrEqual(0);
      expect(result.reductionStats.savedPercent).toBeGreaterThanOrEqual(0);
      expect(result.reductionStats.savedPercent).toBeLessThanOrEqual(100);
    });
  });

  describe('cleanResponse', () => {
    it('strips opening filler', () => {
      const ctx = new SlimContext();
      expect(ctx.cleanResponse("Sure! Here's the fix.")).toBe("Here's the fix.");
    });

    it('returns empty string for empty input', () => {
      const ctx = new SlimContext();
      expect(ctx.cleanResponse('')).toBe('');
    });
  });

  describe('reset', () => {
    it('resets files, history, and prompt', async () => {
      const ctx = new SlimContext();
      ctx.addContent('a.ts', 'const a = 1;');
      ctx.addHistory([{ role: 'user', content: 'test' }]);
      ctx.setPrompt('Something');
      ctx.reset();
      ctx.setPrompt('Clean slate');
      const result = await ctx.build();
      const lastMsg = result.messages[result.messages.length - 1].content;
      expect(lastMsg).toBe('Clean slate');
      expect(lastMsg).not.toContain('const a = 1');
    });
  });

  describe('chaining', () => {
    it('supports method chaining', () => {
      const ctx = new SlimContext();
      const result = ctx
        .addContent('a.ts', 'const a = 1;')
        .addHistory([])
        .setPrompt('test')
        .reset();
      expect(result).toBe(ctx);
    });
  });
});
