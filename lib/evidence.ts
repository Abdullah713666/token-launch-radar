// The evidence: how far to trust the board. Three tests, all deterministic (no clock, a seeded generator).
//
// 1. Leave-one-out. Each priced peer is taken out in turn, the peer curve is refitted on the rest, and the
//    held-out token's market cap is predicted from its TVL and category. Reported: the median error as a
//    multiple (x1.9 = typically within a factor of 1.9), the share within 2x and 3x, and the Spearman rank
//    correlation of predicted against actual, each next to a naive baseline (TVL times the peers' median
//    market-cap-to-TVL ratio, the rule of thumb the curve must beat).
// 2. Launch odds. A logistic regression learns, from the 700-odd protocols the snapshot holds, which ones
//    already have a token: log TVL, months tracked, chain count, 7-day change, and how often the category
//    has launched (counted without the protocol itself). A pre-token protocol that looks like the ones that
//    launched is "overdue": its odds are shown beside the value, never mixed into it. Five-fold AUC is
//    reported so the odds can be judged.
// 3. Rank ranges. The peers are resampled with replacement 200 times; each resample refits the curve and
//    re-ranks the board. Each row gets the 5th and 95th percentile of its rank: a narrow range is a rank
//    the data pins down, a wide one is a rank that a few peers decide.

import { fitPeers, hasToken, monthsBetween, momentumMult, setAsideReason, timeMult } from './model.ts';
import type { Fit, Protocol } from './model.ts';

export interface Evidence {
  loo: { n: number; median_x: number; within_2x: number; within_3x: number; spearman: number; base_median_x: number; base_within_2x: number; base_spearman: number };
  odds: { n: number; launched: number; auc: number; folds: number; weights: Record<string, number>; by_slug: Record<string, number> };
  ranks: { resamples: number; by_slug: Record<string, [number, number]> };
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const r3 = (x: number): number => Math.round(x * 1000) / 1000;
const catKey = (p: Protocol): string => p.category ?? 'Uncategorised';

function ranksOf(xs: number[]): number[] {
  const idx = xs.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0]);
  const r = new Array<number>(xs.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1]![0] === idx[i]![0]) j++;
    for (let k = i; k <= j; k++) r[idx[k]![1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
}

function spearman(a: number[], b: number[]): number {
  const ra = ranksOf(a);
  const rb = ranksOf(b);
  const ma = ra.reduce((s, x) => s + x, 0) / ra.length;
  const mb = rb.reduce((s, x) => s + x, 0) / rb.length;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < ra.length; i++) {
    sab += (ra[i]! - ma) * (rb[i]! - mb);
    saa += (ra[i]! - ma) ** 2;
    sbb += (rb[i]! - mb) ** 2;
  }
  return sab / Math.sqrt(saa * sbb);
}

/** The log10 value the model gives p under a fit, without the band or the peers (for refits). */
function logValue(p: Protocol, fit: Fit, asOf: string): number {
  const cat = fit.categories[catKey(p)] ?? fit.categories['*']!;
  return fit.a + fit.b * Math.log10(p.tvl_usd) + cat.shrunk + Math.log10(momentumMult(p.change_7d) * timeMult(monthsBetween(p.listed_at, asOf)));
}

function leaveOneOut(peers: Protocol[]): Evidence['loo'] {
  const pred: number[] = [];
  const base: number[] = [];
  const act: number[] = [];
  peers.forEach((p, i) => {
    const rest = peers.filter((_, j) => j !== i);
    const fit = fitPeers(rest);
    const cat = fit.categories[catKey(p)] ?? fit.categories['*']!;
    pred.push(fit.a + fit.b * Math.log10(p.tvl_usd) + cat.shrunk);
    base.push(Math.log10(p.tvl_usd) + median(rest.map((q) => Math.log10(q.mcap_usd! / q.tvl_usd))));
    act.push(Math.log10(p.mcap_usd!));
  });
  const err = (xs: number[]): number[] => xs.map((x, i) => Math.abs(x - act[i]!));
  const share = (e: number[], f: number): number => e.filter((x) => x <= Math.log10(f)).length / e.length;
  const e = err(pred);
  const eb = err(base);
  return {
    n: peers.length,
    median_x: r3(10 ** median(e)),
    within_2x: r3(share(e, 2)),
    within_3x: r3(share(e, 3)),
    spearman: r3(spearman(pred, act)),
    base_median_x: r3(10 ** median(eb)),
    base_within_2x: r3(share(eb, 2)),
    base_spearman: r3(spearman(base, act)),
  };
}

// --- launch odds ---------------------------------------------------------------------------------------
const FEATURES = ['log TVL', 'months tracked', 'chains', '7-day change', 'category launch rate'] as const;

function auc(score: number[], y: number[]): number {
  const r = ranksOf(score);
  const pos = y.filter((v) => v === 1).length;
  const neg = y.length - pos;
  const sumPos = r.reduce((s, x, i) => s + (y[i] === 1 ? x : 0), 0);
  return (sumPos - (pos * (pos + 1)) / 2) / (pos * neg);
}

function launchOdds(all: Protocol[], board: Protocol[], asOf: string): Evidence['odds'] {
  const pool = all.filter((p) => setAsideReason(p) === null || board.includes(p)).sort((x, y) => (x.slug < y.slug ? -1 : 1));
  const y = pool.map((p) => (hasToken(p) ? 1 : 0));
  const monthsAll = pool.map((p) => monthsBetween(p.listed_at, asOf)).filter((m): m is number => m !== null);
  const mMed = median(monthsAll);
  const raw = (p: Protocol): number[] => [
    Math.log10(p.tvl_usd),
    Math.log2(1 + (monthsBetween(p.listed_at, asOf) ?? mMed)),
    Math.log2(1 + p.chains.length),
    Math.max(-30, Math.min(30, p.change_7d ?? 0)) / 30,
  ];
  const PRIOR = 5;

  /** Category launch rates from a training set, smoothed toward the overall rate; `self` is left out of its own. */
  function catRate(train: number[]): (i: number, self: boolean) => number {
    const tot = new Map<string, [number, number]>();
    let pos = 0;
    for (const i of train) {
      const k = catKey(pool[i]!);
      const t = tot.get(k) ?? [0, 0];
      t[0] += y[i]!;
      t[1] += 1;
      tot.set(k, t);
      pos += y[i]!;
    }
    const overall = pos / train.length;
    return (i, self) => {
      const [p, n] = tot.get(catKey(pool[i]!)) ?? [0, 0];
      const pp = self ? p - y[i]! : p;
      const nn = self ? n - 1 : n;
      return (pp + PRIOR * overall) / (nn + PRIOR);
    };
  }

  function train(idx: number[]): (i: number, self: boolean) => number {
    const rate = catRate(idx);
    const feat = (i: number, self: boolean): number[] => [...raw(pool[i]!), rate(i, self)];
    const X = idx.map((i) => feat(i, true));
    const d = X[0]!.length;
    const mu = Array.from({ length: d }, (_, j) => X.reduce((s, x) => s + x[j]!, 0) / X.length);
    const sd = Array.from({ length: d }, (_, j) => Math.sqrt(X.reduce((s, x) => s + (x[j]! - mu[j]!) ** 2, 0) / X.length) || 1);
    const Z = X.map((x) => x.map((v, j) => (v - mu[j]!) / sd[j]!));
    const w = new Array<number>(d + 1).fill(0);
    const lambda = 0.01;
    for (let it = 0; it < 400; it++) {
      const g = new Array<number>(d + 1).fill(0);
      Z.forEach((z, k) => {
        const s = w[0]! + z.reduce((acc, v, j) => acc + v * w[j + 1]!, 0);
        const e = 1 / (1 + Math.exp(-s)) - y[idx[k]!]!;
        g[0] += e;
        z.forEach((v, j) => (g[j + 1] += e * v));
      });
      for (let j = 0; j <= d; j++) w[j] -= 0.5 * (g[j]! / Z.length + (j > 0 ? lambda * w[j]! : 0));
    }
    const model = (i: number, self: boolean): number => {
      const z = feat(i, self).map((v, j) => (v - mu[j]!) / sd[j]!);
      return 1 / (1 + Math.exp(-(w[0]! + z.reduce((acc, v, j) => acc + v * w[j + 1]!, 0))));
    };
    (model as unknown as { w: number[] }).w = w;
    return model;
  }

  const FOLDS = 5;
  const oof = new Array<number>(pool.length).fill(0);
  for (let f = 0; f < FOLDS; f++) {
    const tr = pool.map((_, i) => i).filter((i) => i % FOLDS !== f);
    const model = train(tr);
    pool.forEach((_, i) => {
      if (i % FOLDS === f) oof[i] = model(i, false);
    });
  }
  const full = train(pool.map((_, i) => i));
  const w = (full as unknown as { w: number[] }).w;
  const by_slug: Record<string, number> = {};
  for (const p of board) by_slug[p.slug] = r3(full(pool.indexOf(p), true));
  return {
    n: pool.length,
    launched: y.reduce((s, v) => s + v, 0),
    auc: r3(auc(oof, y)),
    folds: FOLDS,
    weights: Object.fromEntries(FEATURES.map((k, j) => [k, r3(w[j + 1]!)])),
    by_slug,
  };
}

// --- rank ranges -----------------------------------------------------------------------------------------
function rankRanges(peers: Protocol[], board: Protocol[], asOf: string, resamples: number): Evidence['ranks'] {
  const rnd = mulberry32(20261214);
  const seen = board.map(() => [] as number[]);
  for (let b = 0; b < resamples; b++) {
    const sample = peers.map(() => peers[Math.floor(rnd() * peers.length)]!);
    const fit = fitPeers(sample);
    const vals = board.map((p) => logValue(p, fit, asOf));
    const order = vals.map((v, i) => [v, i] as const).sort((x, y) => y[0] - x[0] || x[1] - y[1]);
    order.forEach(([, i], r) => seen[i]!.push(r + 1));
  }
  const pick = (xs: number[], q: number): number => [...xs].sort((x, y) => x - y)[Math.round((xs.length - 1) * q)]!;
  const by_slug: Record<string, [number, number]> = {};
  board.forEach((p, i) => (by_slug[p.slug] = [pick(seen[i]!, 0.05), pick(seen[i]!, 0.95)]));
  return { resamples, by_slug };
}

export function gatherEvidence(all: Protocol[], peers: Protocol[], board: Protocol[], asOf: string): Evidence {
  return {
    loo: leaveOneOut(peers),
    odds: launchOdds(all, board, asOf),
    ranks: rankRanges(peers, board, asOf, 200),
  };
}
