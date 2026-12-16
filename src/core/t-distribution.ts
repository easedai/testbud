/**
 * Student's t two-sided p-value, from the regularized incomplete beta. Pure
 * numerics shared by the app-layer A/B comparison (`src/stats.ts`) and the
 * eval kit's `welch` (`./eval-kit/welch.ts`). The numerics (log-gamma, incomplete
 * beta) are specialized to the argument range these tests produce (a, b ≥
 * 0.5; x ∈ (0,1)); they are not a general library.
 */
// Lanczos coefficients (g = 7) for log-gamma; sufficient for the beta args here.
const LANCZOS = [
  676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012,
  9.9843695780195716e-6, 1.5056327351493116e-7,
];

/** Log-gamma via Lanczos. Valid for x ≥ 0.5 (all args used below satisfy this). */
function lgamma(x: number): number {
  const g = 7;
  const xm1 = x - 1;
  const base = LANCZOS.reduce(
    (acc, c, i) => acc + c / (xm1 + i + 1),
    0.99999999999980993,
  );
  const tt = xm1 + g + 0.5;
  return (
    0.5 * Math.log(2 * Math.PI) +
    (xm1 + 0.5) * Math.log(tt) -
    tt +
    Math.log(base)
  );
}

const MAXIT = 200;
const EPS = 1e-12;

/** The arguments of one incomplete beta. */
type Beta = { readonly a: number; readonly b: number; readonly x: number };
/** Lentz's state: the running fraction `h` and its two convergents. */
type Lentz = { readonly c: number; readonly d: number; readonly h: number };

/** One Lentz step with coefficient `aa`; `del` is how far it moved `h`. */
function step(s: Lentz, aa: number): Lentz & { readonly del: number } {
  const d = 1 / (1 + aa * s.d);
  const c = 1 + aa / s.c;
  return { c, d, h: s.h * d * c, del: d * c };
}

/** Steps m, m+1, … until the fraction settles (or MAXIT). */
function lentz(p: Beta, s: Lentz, m: number): number {
  const m2 = 2 * m;
  const even = step(s, (m * (p.b - m) * p.x) / ((p.a - 1 + m2) * (p.a + m2)));
  const odd = step(
    even,
    (-(p.a + m) * (p.a + p.b + m) * p.x) / ((p.a + m2) * (p.a + 1 + m2)),
  );
  return Math.abs(odd.del - 1) < EPS || m >= MAXIT
    ? odd.h
    : lentz(p, odd, m + 1);
}

/** Continued fraction for the incomplete beta (Numerical Recipes betacf). */
function betacf(p: Beta): number {
  const d = 1 / (1 - ((p.a + p.b) * p.x) / (p.a + 1));
  return lentz(p, { c: 1, d, h: d }, 1);
}

/** Regularized incomplete beta I_x(a, b) ∈ [0, 1]. */
export function regularizedIncompleteBeta(
  a: number,
  b: number,
  x: number,
): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(
    lgamma(a + b) -
      lgamma(a) -
      lgamma(b) +
      a * Math.log(x) +
      b * Math.log(1 - x),
  );
  return x < (a + 1) / (a + b + 2)
    ? (front * betacf({ a, b, x })) / a
    : 1 - (front * betacf({ a: b, b: a, x: 1 - x })) / b;
}

/** Two-sided p-value for Student's t with `df` degrees of freedom. */
export function tPValueTwoSided(t: number, df: number): number {
  if (df <= 0) return 1;
  return regularizedIncompleteBeta(df / 2, 0.5, df / (df + t * t));
}
