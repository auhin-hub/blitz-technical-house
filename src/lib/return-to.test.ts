import { describe, it, expect, vi } from 'vitest';
vi.mock('./supabase', () => ({ siteUrl: (p = '') => `https://x.test/base/${p}` }));
import { usablePath } from './return-to';

const B = '/blitz-technical-house';
const at = 1_000_000;
const kept = (path: unknown, when = at) => usablePath(JSON.stringify({ path, at: when }), B, at + 60_000);

describe('going back to the page that asked for a sign-in', () => {
  it('returns one of our own pages, with its anchor', () => {
    expect(kept(`${B}/vehicle-dynamics/#vd-loadtransfer`)).toBe(`${B}/vehicle-dynamics/#vd-loadtransfer`);
    expect(kept(`${B}/`)).toBe(`${B}/`);
  });
  it('never leaves the site', () => {
    for (const p of ['//evil.test/x', 'https://evil.test', `${B}.evil.test/`, '/other-project/', `${B}/\\evil`, 5, null]) expect(kept(p)).toBeNull();
  });
  it('never loops back to the sign-in pages', () => {
    for (const p of ['/login', '/login/', '/auth/callback', '/auth/callback/?x=1']) expect(kept(B + p)).toBeNull();
  });
  it('forgets after an hour, and survives rubbish', () => {
    expect(usablePath(JSON.stringify({ path: `${B}/gg/`, at }), B, at + 3_600_001)).toBeNull();
    expect(kept(`${B}/gg/`, at + 9e9)).toBeNull();
    for (const r of [null, '', '{', '[]', 'null', '{"path":1}']) expect(usablePath(r, B, at)).toBeNull();
  });
});
