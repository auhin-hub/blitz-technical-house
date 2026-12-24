/**
 * Reading and writing number boxes. `Number('')` is 0, which is how an emptied
 * box used to compute as a real zero; here a blank is NaN, so results that need
 * it show "—", and it is stored as null (JSON has no NaN).
 */
export const numVal = (el: Element | null | undefined): number => {
  const raw = (el as HTMLInputElement | null | undefined)?.value;
  return raw === undefined || raw === null || raw.trim() === '' ? NaN : Number(raw);
};

/** Put a stored value back. A stored null is a box somebody emptied on purpose. */
export const setNum = (el: Element | null | undefined, v: unknown): void => {
  if (!el || v === undefined) return;
  (el as HTMLInputElement).value = v === null || (typeof v === 'number' && !Number.isFinite(v)) ? '' : String(v);
};

/** A shared value that may be null/blank, as a number: missing is NaN, never 0. */
export const toNum = (v: unknown): number =>
  (v === null || v === undefined || (typeof v === 'string' && v.trim() === '') ? NaN : Number(v));
