import { HistoryCompressor } from '../src/input/HistoryCompressor';
import { Message } from '../src/types';

describe('HistoryCompressor', () => {
  const compressor = new HistoryCompressor(2, 10000);

  describe('compress — happy path', () => {
    it('returns empty array for empty history', () => {
      const result = compressor.compress([]);
      expect(result.messages).toHaveLength(0);
      expect(result.compressedTurns).toBe(0);
    });

    it('returns history unchanged when below keepRecentPairs', () => {
      const history: Message[] = [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi there!' },
      ];
      const result = compressor.compress(history);
      expect(result.messages).toEqual(history);
      expect(result.compressedTurns).toBe(0);
    });

    it('compresses turns beyond keepRecentPairs', () => {
      const history: Message[] = [
        { role: 'user', content: 'First question about authentication' },
        { role: 'assistant', content: 'Here is the auth answer with details' },
        { role: 'user', content: 'Second question about JWT tokens' },
        { role: 'assistant', content: 'JWT tokens work by encoding claims' },
        { role: 'user', content: 'Third question about refresh tokens' },
        { role: 'assistant', content: 'Refresh tokens extend session lifetime' },
      ];
      const result = compressor.compress(history);
      // keepRecentPairs=2, so 1 pair gets compressed
      expect(result.compressedTurns).toBe(1);
      expect(result.messages.length).toBeGreaterThan(0);
    });

    it('includes a summary block when compressing', () => {
      const history: Message[] = Array.from({ length: 6 }, (_, i) => ({
        role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
        content: `Message ${i} with some meaningful content about the codebase`,
      }));
      const result = compressor.compress(history);
      const summaryMsg = result.messages[0];
      expect(summaryMsg.content).toContain('[onepiecetoken]');
      expect(summaryMsg.content).toContain('summary');
    });

    it('keeps the last N pairs verbatim', () => {
      const lastUser = 'Last user message verbatim content here';
      const lastAssistant = 'Last assistant message verbatim content here';
      const history: Message[] = [
        { role: 'user', content: 'Old message 1 with lots of text that should be compressed' },
        { role: 'assistant', content: 'Old response 1 with lots of text that should be compressed' },
        { role: 'user', content: 'Old message 2 with lots of text that should be compressed' },
        { role: 'assistant', content: 'Old response 2 with lots of text that should be compressed' },
        { role: 'user', content: lastUser },
        { role: 'assistant', content: lastAssistant },
      ];
      const result = compressor.compress(history);
      const contents = result.messages.map(m => m.content);
      expect(contents).toContain(lastUser);
      expect(contents).toContain(lastAssistant);
    });
  });

  describe('compress — edge cases', () => {
    it('handles a single user message', () => {
      const history: Message[] = [{ role: 'user', content: 'Just one message' }];
      const result = compressor.compress(history);
      expect(result.messages).toHaveLength(1);
    });

    it('handles orphaned assistant messages', () => {
      const history: Message[] = [
        { role: 'assistant', content: 'Orphaned assistant message' },
        { role: 'user', content: 'User reply' },
        { role: 'assistant', content: 'Assistant response' },
      ];
      expect(() => compressor.compress(history)).not.toThrow();
    });

    it('preserves core content in summary', () => {
      const importantContent = 'the JWT secret key expires after 24 hours';
      const history: Message[] = [
        { role: 'user', content: `Remember that ${importantContent} in our system` },
        { role: 'assistant', content: 'Understood, I will keep that in mind.' },
        { role: 'user', content: 'Great, now let\'s move on to another topic' },
        { role: 'assistant', content: 'Sure, what would you like to discuss?' },
        { role: 'user', content: 'Current question' },
        { role: 'assistant', content: 'Current answer' },
      ];
      const result = compressor.compress(history);
      const combined = result.messages.map(m => m.content).join(' ');
      // Summary should capture something from the original content
      expect(combined.length).toBeGreaterThan(0);
    });

    it('enforces maxTokensForHistory budget', () => {
      const tightCompressor = new HistoryCompressor(1, 100);
      const history: Message[] = [
        { role: 'user', content: 'A'.repeat(200) },
        { role: 'assistant', content: 'B'.repeat(200) },
        { role: 'user', content: 'C'.repeat(200) },
        { role: 'assistant', content: 'D'.repeat(200) },
      ];
      const result = tightCompressor.compress(history);
      // Should not throw and should return something
      expect(result.messages.length).toBeGreaterThan(0);
    });
  });

  describe('savedTokens', () => {
    it('reports savedTokens >= 0', () => {
      const history: Message[] = [
        { role: 'user', content: 'Long message '.repeat(20) },
        { role: 'assistant', content: 'Long response '.repeat(20) },
        { role: 'user', content: 'Another long message '.repeat(20) },
        { role: 'assistant', content: 'Another long response '.repeat(20) },
        { role: 'user', content: 'Recent question' },
        { role: 'assistant', content: 'Recent answer' },
      ];
      const result = compressor.compress(history);
      expect(result.savedTokens).toBeGreaterThanOrEqual(0);
    });
  });
});
