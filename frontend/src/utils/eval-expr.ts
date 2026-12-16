/**
 * eval-expr — arithmetic in number fields, the Illustrator trick: type
 * `200-50%`, `*2`, `/3` or `(4+1)*8` and press Enter. Ported from yappydraw
 * (`utils/eval-expr.ts`) for the Pro workspace (docs/pro-workspace-spec.md,
 * phase 2).
 *
 * A tiny recursive-descent parser, NOT `eval` / `new Function`, so a field can
 * never run code. Grammar:
 *
 *   expr   := term (('+' | '-') term)*
 *   term   := factor (('*' | '/') factor)*
 *   factor := ('+' | '-') factor | '(' expr ')' '%'? | number '%'?
 *
 * `%` is a percentage of `base`, the field's current value: with base 200,
 * `50%` → 100 and `200-50%` → 100. A leading `*` or `/` works on the base
 * (`*2` → base × 2). A leading `+` / `-` is a sign, not "relative", so `-5`
 * in an X field means x = −5, as everywhere else.
 *
 * Returns the number, or null when the text is not a valid expression (or the
 * result is not finite — `1/0`); the caller then keeps the old value.
 */
export function evaluateNumericExpression(
  text: string | number | null | undefined,
  base = 0,
  /** A number may carry a unit (`10mm`, `2 in`, `12pt`, v0.252.0): this gives
   *  how many field units one of it is, or null when the field does not know
   *  it (the text is then not valid). Without it, units are not accepted. */
  unitFactor?: (unit: string) => number | null,
): number | null {
  if (text === null || text === undefined) return null;
  // Decimal commas: "12,5" is how half the world types 12.5.
  let src = String(text).trim().replace(/(\d),(\d)/g, '$1.$2');
  if (src === '') return null;
  if (/^[*/]/.test(src)) src = String(base) + src;

  let pos = 0;
  const peek = () => src[pos];
  const eof = () => pos >= src.length;
  const skipWs = () => {
    while (!eof() && /\s/.test(src[pos])) pos++;
  };

  const applyPercent = (v: number): number => {
    skipWs();
    if (peek() === '%') {
      pos++;
      return v * 0.01 * base;
    }
    return v;
  };

  const parseFactor = (): number => {
    skipWs();
    const c = peek();
    if (c === '+') {
      pos++;
      return parseFactor();
    }
    if (c === '-') {
      pos++;
      return -parseFactor();
    }
    if (c === '(') {
      pos++;
      const v = parseExpr();
      skipWs();
      if (peek() !== ')') throw new Error('unbalanced parens');
      pos++;
      return applyPercent(v);
    }
    const start = pos;
    while (!eof() && /[0-9.]/.test(src[pos])) pos++;
    if (pos === start) throw new Error('expected number');
    let num = Number(src.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('bad number');
    // A unit after the number (v0.252.0): `10mm`, `10 mm`.
    let at = pos;
    while (at < src.length && /\s/.test(src[at])) at++;
    const unit = /^[a-zA-Z"]+/.exec(src.slice(at))?.[0];
    if (unit) {
      const f = unitFactor?.(unit.toLowerCase());
      if (f === null || f === undefined || !Number.isFinite(f)) throw new Error('unknown unit');
      num *= f;
      pos = at + unit.length;
    }
    return applyPercent(num);
  };

  const parseTerm = (): number => {
    let value = parseFactor();
    for (;;) {
      skipWs();
      const op = peek();
      if (op !== '*' && op !== '/') break;
      pos++;
      const rhs = parseFactor();
      value = op === '*' ? value * rhs : value / rhs;
    }
    return value;
  };

  function parseExpr(): number {
    let value = parseTerm();
    for (;;) {
      skipWs();
      const op = peek();
      if (op !== '+' && op !== '-') break;
      pos++;
      const rhs = parseTerm();
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  }

  try {
    const result = parseExpr();
    skipWs();
    if (!eof()) return null; // trailing junk
    return Number.isFinite(result) ? result : null;
  } catch {
    return null;
  }
}
