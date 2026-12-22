import { kassaAtLeast } from './version';

describe('kassa version gate', () => {
  it('compares versions as numbers: a 0.1.9 kassa is older than 0.1.13, a 0.1.13 or 0.2.0 one is not', () => {
    expect(kassaAtLeast('0.1.9', '0.1.13')).toBe(false);
    expect(kassaAtLeast('0.1.12', '0.1.13')).toBe(false);
    expect(kassaAtLeast('0.1.13', '0.1.13')).toBe(true);
    expect(kassaAtLeast('0.1.14', '0.1.13')).toBe(true);
    expect(kassaAtLeast('0.2.0', '0.1.13')).toBe(true);
  });

  it('keeps the old behaviour until the kassa says its version; the demo follows the newest contract', () => {
    expect(kassaAtLeast(undefined, '0.1.13')).toBe(false);
    expect(kassaAtLeast('0.1.0-demo', '0.1.13')).toBe(true);
  });
});
