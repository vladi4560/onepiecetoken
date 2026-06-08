import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { RepoGraph } from '../src/input/RepoGraph';

/** Creates a temporary directory with the given file tree. */
function createTmpRepo(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'otp_graph_'));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return root;
}

describe('RepoGraph', () => {
  describe('build', () => {
    it('builds a graph from a simple repo', async () => {
      const root = createTmpRepo({
        'src/auth.ts': `import { verify } from './jwt';\nexport function authenticate() {}`,
        'src/jwt.ts': `import { createHash } from './crypto';\nexport function verify() {}`,
        'src/crypto.ts': `export function createHash() {}`,
        'src/db.ts': `export function connect() {}`,
      });

      try {
        const graph = await RepoGraph.build(root);
        const stats = graph.getStats();
        expect(stats.totalFiles).toBe(4);
        expect(stats.totalEdges).toBeGreaterThanOrEqual(2);
      } finally {
        fs.rmSync(root, { recursive: true });
      }
    });

    it('ignores node_modules by default', async () => {
      const root = createTmpRepo({
        'src/index.ts': 'export function main() {}',
        'node_modules/pkg/index.ts': 'export function pkg() {}',
      });
      try {
        const graph = await RepoGraph.build(root);
        const stats = graph.getStats();
        expect(stats.totalFiles).toBe(1);
      } finally {
        fs.rmSync(root, { recursive: true });
      }
    });

    it('handles an empty directory', async () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'otp_empty_'));
      try {
        const graph = await RepoGraph.build(root);
        expect(graph.getStats().totalFiles).toBe(0);
      } finally {
        fs.rmSync(root, { recursive: true });
      }
    });
  });

  describe('resolve — depth limiting', () => {
    let root: string;
    let graph: RepoGraph;

    beforeAll(async () => {
      root = createTmpRepo({
        'src/entry.ts': `import { a } from './a';`,
        'src/a.ts': `import { b } from './b';\nexport function a() {}`,
        'src/b.ts': `import { c } from './c';\nexport function b() {}`,
        'src/c.ts': `export function c() {}`,
        'src/unrelated.ts': `export function unrelated() {}`,
      });
      graph = await RepoGraph.build(root);
    });

    afterAll(() => {
      fs.rmSync(root, { recursive: true });
    });

    it('returns only entry at depth 0', () => {
      const results = graph.resolve({ entryFile: 'src/entry.ts', depth: 0 });
      expect(results).toHaveLength(1);
    });

    it('returns entry + direct imports at depth 1', () => {
      const results = graph.resolve({ entryFile: 'src/entry.ts', depth: 1 });
      const paths = results.map(r => r.filePath);
      expect(paths.some(p => p.includes('entry'))).toBe(true);
      expect(paths.some(p => p.includes('/a'))).toBe(true);
      expect(paths.some(p => p.includes('/b'))).toBe(false);
    });

    it('follows imports transitively at depth 2', () => {
      const results = graph.resolve({ entryFile: 'src/entry.ts', depth: 2 });
      const paths = results.map(r => r.filePath);
      expect(paths.some(p => p.includes('/b'))).toBe(true);
    });

    it('excludes unrelated files', () => {
      const results = graph.resolve({ entryFile: 'src/entry.ts', depth: 3 });
      const paths = results.map(r => r.filePath);
      expect(results.some(r => r.filePath.includes('unrelated'))).toBe(false);
    });

    it('respects maxFiles limit', () => {
      const results = graph.resolve({ entryFile: 'src/entry.ts', depth: 10, maxFiles: 2 });
      expect(results.length).toBeLessThanOrEqual(2);
    });
  });

  describe('circular import handling', () => {
    it('does not cause infinite loops with circular imports', async () => {
      const root = createTmpRepo({
        'src/a.ts': `import { b } from './b';\nexport function a() {}`,
        'src/b.ts': `import { a } from './a';\nexport function b() {}`,
      });
      try {
        const graph = await RepoGraph.build(root);
        expect(() => graph.resolve({ entryFile: 'src/a.ts', depth: 10 })).not.toThrow();
        const results = graph.resolve({ entryFile: 'src/a.ts', depth: 10 });
        // Both files should appear exactly once
        const filePaths = results.map(r => r.filePath);
        const unique = new Set(filePaths);
        expect(unique.size).toBe(filePaths.length);
      } finally {
        fs.rmSync(root, { recursive: true });
      }
    });
  });

  describe('resolveSymbol', () => {
    it('finds the file that defines the symbol and resolves from there', async () => {
      const root = createTmpRepo({
        'src/auth.ts': `export function verifyToken(t: string): boolean { return true; }`,
        'src/unrelated.ts': `export function doSomethingElse() {}`,
      });
      try {
        const graph = await RepoGraph.build(root);
        const results = graph.resolveSymbol('verifyToken', 1);
        expect(results.length).toBeGreaterThanOrEqual(1);
        expect(results[0].filePath).toContain('auth');
      } finally {
        fs.rmSync(root, { recursive: true });
      }
    });

    it('returns empty array when symbol not found', async () => {
      const root = createTmpRepo({
        'src/foo.ts': `export function foo() {}`,
      });
      try {
        const graph = await RepoGraph.build(root);
        expect(graph.resolveSymbol('nonExistentSymbol123')).toEqual([]);
      } finally {
        fs.rmSync(root, { recursive: true });
      }
    });
  });

  describe('getStats', () => {
    it('returns accurate statistics', async () => {
      const root = createTmpRepo({
        'src/a.ts': `import { b } from './b';`,
        'src/b.ts': `import { c } from './c';`,
        'src/c.ts': `export function c() {}`,
      });
      try {
        const graph = await RepoGraph.build(root);
        const stats = graph.getStats();
        expect(stats.totalFiles).toBe(3);
        expect(stats.totalEdges).toBeGreaterThanOrEqual(2);
        expect(typeof stats.avgConnections).toBe('number');
      } finally {
        fs.rmSync(root, { recursive: true });
      }
    });
  });

  describe('getNode', () => {
    it('returns the node for a known file', async () => {
      const root = createTmpRepo({
        'src/index.ts': `export function main() {}`,
      });
      try {
        const graph = await RepoGraph.build(root);
        const node = graph.getNode('src/index.ts');
        expect(node).toBeDefined();
        expect(node?.symbols).toContain('main');
      } finally {
        fs.rmSync(root, { recursive: true });
      }
    });

    it('returns undefined for unknown file', async () => {
      const root = createTmpRepo({ 'src/a.ts': 'export function a() {}' });
      try {
        const graph = await RepoGraph.build(root);
        expect(graph.getNode('nonexistent.ts')).toBeUndefined();
      } finally {
        fs.rmSync(root, { recursive: true });
      }
    });
  });

  describe('score ordering', () => {
    it('returns entry file with highest score (score 1.0)', async () => {
      const root = createTmpRepo({
        'src/auth.ts': `import { verify } from './jwt';`,
        'src/jwt.ts': `export function verify() {}`,
      });
      try {
        const graph = await RepoGraph.build(root);
        const results = graph.resolve({ entryFile: 'src/auth.ts', depth: 2 });
        expect(results[0].score).toBeGreaterThan(results[1]?.score ?? 0);
      } finally {
        fs.rmSync(root, { recursive: true });
      }
    });
  });
});
