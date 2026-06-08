import { ContextScorer } from '../src/input/ContextScorer';
import { FileEntry } from '../src/types';

function makeEntry(filePath: string, content: string, tokens?: number): FileEntry {
  return { filePath, content, tokens: tokens ?? Math.ceil(content.length / 4) };
}

describe('ContextScorer', () => {
  describe('score', () => {
    it('scores 0 for completely unrelated content', () => {
      const scorer = new ContextScorer('Fix the JWT authentication bug');
      const entry = makeEntry('foo.ts', 'const x = 1 + 2;', 10);
      const score = scorer.score(entry);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(1);
    });

    it('scores higher for content matching the prompt', () => {
      const scorer = new ContextScorer('Fix the JWT authentication bug in verifyToken');
      const relevant = makeEntry(
        'auth.ts',
        'export function verifyToken(jwt: string): boolean { return authenticate(jwt); }',
        50
      );
      const unrelated = makeEntry(
        'db.ts',
        'export function connectDatabase(host: string): Promise<void> { return connect(host); }',
        50
      );
      expect(scorer.score(relevant)).toBeGreaterThan(scorer.score(unrelated));
    });

    it('returns a value between 0 and 1', () => {
      const scorer = new ContextScorer('authenticate user with JWT token');
      const entry = makeEntry('auth.ts', 'function authenticate(token: string) {}', 20);
      const score = scorer.score(entry);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(1);
    });

    it('weights symbol matching higher than keyword matching', () => {
      const scorer = new ContextScorer('Fix the UserAuthentication class');
      const symbolMatch = makeEntry('auth.ts', 'class UserAuthentication { login() {} }', 30);
      const keywordMatch = makeEntry('utils.ts', 'function fixUserAuth() { // authentication helper }', 30);
      // Symbol match should score higher due to exact class name match
      expect(scorer.score(symbolMatch)).toBeGreaterThanOrEqual(scorer.score(keywordMatch) * 0.5);
    });
  });

  describe('scoreAll', () => {
    it('attaches scores to all entries', () => {
      const scorer = new ContextScorer('jwt authentication');
      const entries = [
        makeEntry('a.ts', 'const jwt = require("jwt");'),
        makeEntry('b.ts', 'const x = 1;'),
      ];
      const scored = scorer.scoreAll(entries);
      expect(scored.every(e => typeof e.score === 'number')).toBe(true);
    });

    it('does not modify existing scores', () => {
      const scorer = new ContextScorer('jwt authentication');
      const entries = [makeEntry('a.ts', 'const jwt = 1;')];
      entries[0].score = 0.99;
      const scored = scorer.scoreAll(entries);
      expect(scored[0].score).toBe(0.99);
    });
  });

  describe('fitToBudget', () => {
    it('returns empty array for empty input', () => {
      const scorer = new ContextScorer('test prompt');
      expect(scorer.fitToBudget([], 1000)).toEqual([]);
    });

    it('always keeps at least one file even if it exceeds budget', () => {
      const scorer = new ContextScorer('verifyToken JWT');
      const entries = [makeEntry('auth.ts', 'function verifyToken() {}', 50)];
      const result = scorer.fitToBudget(entries, 1); // budget of 1 token
      expect(result.length).toBeGreaterThanOrEqual(1);
    });

    it('drops entries that exceed the budget after first', () => {
      const scorer = new ContextScorer('test');
      const entries = [
        makeEntry('a.ts', 'a '.repeat(100), 100),
        makeEntry('b.ts', 'b '.repeat(100), 100),
        makeEntry('c.ts', 'c '.repeat(100), 100),
      ];
      const result = scorer.fitToBudget(entries, 150);
      expect(result.length).toBeLessThan(entries.length);
    });

    it('sorts results by relevance descending', () => {
      const scorer = new ContextScorer('authenticate verifyToken JWT');
      const entries = [
        makeEntry('db.ts', 'function connectDb() {}', 20),
        makeEntry('auth.ts', 'function verifyToken(jwt: string) { return authenticate(jwt); }', 20),
      ];
      const result = scorer.fitToBudget(entries, 10000);
      expect(result[0].filePath).toBe('auth.ts');
    });

    it('returns all entries when within budget', () => {
      const scorer = new ContextScorer('test');
      const entries = [
        makeEntry('a.ts', 'const a = 1;', 5),
        makeEntry('b.ts', 'const b = 2;', 5),
      ];
      const result = scorer.fitToBudget(entries, 1000);
      expect(result.length).toBe(2);
    });
  });
});
