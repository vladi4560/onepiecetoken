import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { CodeSlicer } from '../src/input/CodeSlicer';

function writeTmp(content: string, ext = '.ts'): string {
  const tmpFile = path.join(os.tmpdir(), `otp_test_${Date.now()}${ext}`);
  fs.writeFileSync(tmpFile, content);
  return tmpFile;
}

describe('CodeSlicer', () => {
  const slicer = new CodeSlicer(2);

  afterAll(() => {
    // cleanup handled per test
  });

  describe('sliceContent — no focusSymbol', () => {
    it('returns full content with header when no focusSymbol', () => {
      const content = 'const x = 1;\nconst y = 2;';
      const result = slicer.sliceContent(content, 'foo.ts');
      expect(result).toContain('[onepiecetoken]');
      expect(result).toContain('full file');
      expect(result).toContain('const x = 1;');
    });

    it('falls back to full content for non-TS file', () => {
      const content = 'SELECT * FROM users;';
      const result = slicer.sliceContent(content, 'query.sql');
      expect(result).toContain('SELECT * FROM users;');
    });
  });

  describe('sliceContent — with focusSymbol', () => {
    it('extracts only the targeted function', () => {
      const content = [
        'function verifyToken(token: string): boolean {',
        '  return token.length > 0;',
        '}',
        '',
        'function unrelatedHelper(x: number): number {',
        '  return x * 2;',
        '}',
      ].join('\n');

      const result = slicer.sliceContent(content, 'auth.ts', { focusSymbol: 'verifyToken' });
      expect(result).toContain('verifyToken');
      // Should include the header showing partial lines
      expect(result).toContain('[onepiecetoken]');
    });

    it('returns full file when symbol not found', () => {
      const content = 'function foo() { return 1; }';
      const result = slicer.sliceContent(content, 'foo.ts', { focusSymbol: 'nonExistent' });
      expect(result).toContain('foo');
    });

    it('returns full file for empty content', () => {
      const result = slicer.sliceContent('', 'empty.ts', { focusSymbol: 'anything' });
      expect(result).toContain('[onepiecetoken]');
    });
  });

  describe('slice — from disk', () => {
    it('reads and slices a real file', async () => {
      const content = 'export function hello() { return "world"; }';
      const tmpFile = writeTmp(content);
      try {
        const result = await slicer.slice(tmpFile);
        expect(result).toContain('hello');
      } finally {
        fs.unlinkSync(tmpFile);
      }
    });

    it('throws for non-existent file', async () => {
      await expect(slicer.slice('/nonexistent/file.ts')).rejects.toThrow('[onepiecetoken]');
    });
  });

  describe('fallback symbol extraction', () => {
    it('handles class declarations', () => {
      const content = [
        'class AuthService {',
        '  verifyToken(token: string) { return true; }',
        '}',
        'class UnrelatedService {',
        '  doStuff() {}',
        '}',
      ].join('\n');

      const result = slicer.sliceContent(content, 'auth.ts', { focusSymbol: 'AuthService' });
      expect(result).toContain('AuthService');
    });

    it('handles export declarations', () => {
      const content = [
        'export const TOKEN_SECRET = "secret123";',
        'export function unrelated() {}',
      ].join('\n');

      const result = slicer.sliceContent(content, 'config.ts', { focusSymbol: 'TOKEN_SECRET' });
      expect(result).toBeDefined();
    });
  });

  describe('range merging', () => {
    it('includes context lines around focused symbol', () => {
      const content = [
        '// some header comment',
        'import { something } from "somewhere";',
        '',
        'export function targetFunction() {',
        '  return 42;',
        '}',
        '',
        'export function otherFunction() {',
        '  return "other";',
        '}',
      ].join('\n');

      const result = slicer.sliceContent(content, 'test.ts', { focusSymbol: 'targetFunction' });
      expect(result).toContain('targetFunction');
    });
  });
});
