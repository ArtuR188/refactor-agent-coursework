import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('data/sample Python baseline suite', () => {
  it('проходить вбудований unittest без зовнішніх залежностей', () => {
    const out = execFileSync(
      'python',
      ['-m', 'unittest', 'discover', '-s', 'data/sample/tests', '-p', 'test_*.py'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    expect(out).toBeDefined();
  });
});
