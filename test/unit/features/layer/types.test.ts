import { BlendMode } from '@sledge-pdm/engine';
import { describe, expect, it } from 'vitest';

describe('layer types', () => {
  it('keeps BlendMode labels stable', () => {
    expect(BlendMode.normal).toBe('Normal');
    expect(BlendMode.softLight).toBe('Soft Light');
  });
});
