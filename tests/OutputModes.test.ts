import {
  buildSystemPrompt,
  getModeInstructions,
  getAvailableModes,
  MODE_SAVINGS,
} from '../src/output/OutputModes';
import { OutputMode } from '../src/types';

describe('OutputModes', () => {
  describe('buildSystemPrompt', () => {
    it('returns empty string for default mode with no base prompt', () => {
      expect(buildSystemPrompt('default')).toBe('');
    });

    it('returns base prompt alone for default mode', () => {
      expect(buildSystemPrompt('default', 'You are a helpful assistant.')).toBe(
        'You are a helpful assistant.'
      );
    });

    it('combines base prompt with mode instructions', () => {
      const result = buildSystemPrompt('minimal', 'You are a helpful assistant.');
      expect(result).toContain('You are a helpful assistant.');
      expect(result).toContain('RESPONSE STYLE: minimal.');
    });

    it('builds minimal mode prompt', () => {
      const result = buildSystemPrompt('minimal');
      expect(result).toContain('No preamble');
      expect(result).toContain('No filler');
    });

    it('builds code-only mode prompt', () => {
      const result = buildSystemPrompt('code-only');
      expect(result).toContain('code-only');
      expect(result).toContain('prose');
    });

    it('builds diff-only mode prompt', () => {
      const result = buildSystemPrompt('diff-only');
      expect(result).toContain('diff');
    });

    it('builds structured mode prompt', () => {
      const result = buildSystemPrompt('structured');
      expect(result).toContain('bullet points');
    });

    it('handles undefined base prompt', () => {
      const result = buildSystemPrompt('minimal', undefined);
      expect(result).toContain('RESPONSE STYLE');
    });

    it('trims whitespace from base prompt', () => {
      const result = buildSystemPrompt('default', '   You are helpful.   ');
      expect(result).toBe('You are helpful.');
    });
  });

  describe('getModeInstructions', () => {
    it('returns empty string for default mode', () => {
      expect(getModeInstructions('default')).toBe('');
    });

    it('returns non-empty string for all other modes', () => {
      const modes: OutputMode[] = ['minimal', 'code-only', 'diff-only', 'structured'];
      for (const mode of modes) {
        expect(getModeInstructions(mode).length).toBeGreaterThan(0);
      }
    });
  });

  describe('getAvailableModes', () => {
    it('returns all 5 modes', () => {
      const modes = getAvailableModes();
      expect(modes).toHaveLength(5);
      expect(modes).toContain('default');
      expect(modes).toContain('minimal');
      expect(modes).toContain('code-only');
      expect(modes).toContain('diff-only');
      expect(modes).toContain('structured');
    });
  });

  describe('MODE_SAVINGS', () => {
    it('has savings defined for all modes', () => {
      const modes = getAvailableModes();
      for (const mode of modes) {
        expect(MODE_SAVINGS[mode]).toBeDefined();
      }
    });

    it('default mode has 0% savings', () => {
      expect(MODE_SAVINGS['default']).toBe('0%');
    });
  });
});
