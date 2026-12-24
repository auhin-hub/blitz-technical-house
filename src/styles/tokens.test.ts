import { describe, it, expect } from 'vitest';
// @ts-expect-error the project has no Node typings, and vitest blanks out .css imports
import { readFileSync } from 'node:fs';

// The dark palette is written twice (system setting, and the toggle). They had
// drifted apart, so the toggle gave text that was too faint to pass AA.
const css = (readFileSync('src/styles/tokens.css', 'utf8') as string).replace(/\/\*[\s\S]*?\*\//g, '');
const block = (selector: string) => {
  const i = css.indexOf(selector);
  const body = css.slice(css.indexOf('{', i) + 1, css.indexOf('}', i));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+|color-scheme):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
};
const light = block(":root,\n:root[data-theme='light']".replace(/\n/g, css.includes('\r\n') ? '\r\n' : '\n'));
const system = block(":root:not([data-theme='light'])");
const toggle = block("\n:root[data-theme='dark']");

const lum = (h: string) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe('colour tokens', () => {
  it('dark is the same however you got there', () => {
    expect(Object.keys(system).length).toBeGreaterThan(15);
    expect(toggle).toEqual(system);
  });
  it('text colours reach AA on every surface', () => {
    for (const t of [light, system]) for (const bg of ['--bg', '--surface', '--surface-2']) for (const fg of ['--ink', '--ink-2', '--ink-3', '--state-linked']) {
      expect(contrast(t[fg], t[bg]), `${fg} ${t[fg]} on ${bg} ${t[bg]}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(light['--state-linked'], light['--state-linked-fill'])).toBeGreaterThanOrEqual(4.5);
    for (const bg of ['--bg', '--surface', '--surface-2']) expect(contrast(system['--heritage'], system[bg])).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#ffffff', system['--heritage-fill'])).toBeGreaterThanOrEqual(4.5);
  });
});
