// The value model: what a protocol's token would be worth if it launched with its record as it stands.
//
// 1. Peer curve. Every protocol in the snapshot whose token already trades (a market cap and a TVL) is a
//    data point. A Theil-Sen line fits log10(market cap) against log10(TVL): the median of every pairwise
//    slope, robust to the handful of memecoin-priced outliers an ordinary least-squares fit would chase.
// 2. Category residual. Lending tokens and DEX tokens do not trade at the same multiple of TVL, so each
//    category's median residual from the line is added, shrunk toward zero by how few peers it has
//    (n / (n + 4)): a category with two priced peers moves the value a little, one with forty a lot.
// 3. Momentum. The snapshot's 7-day TVL change, clamped to +/-30%, scales the value by exp(change / 100):
//    money arriving now is a better launch than money leaving.
// 4. Time without a token. Months since DefiLlama began tracking it; a protocol that has held its TVL for
//    two years with no token has proven its base, one listed last month has not. 0.80 at launch,
//    0.90 at six months, 1.00 at eighteen, 1.10 from forty-two.
//
// implied value = 10^(a + b * log10(TVL) + category residual) * momentum * time
// The band (low, high) is the same value at the category's 25th and 75th residual percentiles.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface Fit {
  a: number;
  b: number;
  peers: number;
  global_mad: number;
  categories: Record<string, { n: number; residual: number; shrunk: number; q25: number; q75: number }>;
}

export interface Valuation {
  base_usd: number;
  category_mult: number;
  momentum_mult: number;
  time_mult: number;
  months_untokened: number | null;
  implied_usd: number;
  low_usd: number;
  high_usd: number;
  peers: { slug: string; name: string; tvl_usd: number; mcap_usd: number; ratio: number }[];
}

const SET_ASIDE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const DERIVED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

export function parseSnapshot(text: string): Snapshot {
  const s = JSON.parse(text) as Snapshot;
  if (!Array.isArray(s.protocols) || !Array.isArray(s.watchlist)) throw new Error('snapshot: protocols and watchlist must be arrays');
  return s;
}

export const hasToken = (p: Protocol): boolean => p.gecko_id !== null || p.symbol !== null;

/** Why a protocol with no recorded token is still not a launch to wait for, or null when it is one. */
export function setAsideReason(p: Protocol): string | null {
  if (p.category !== null && SET_ASIDE_CATEGORIES.has(p.category)) return `${p.category}: a product of an asset that already trades`;
  if (VERSIONED.test(p.name)) return 'a versioned deployment of a protocol tracked under another name';
  if (DERIVED_WORD.test(p.name)) return 'a wrapped or staked product of a token that trades';
  if (EXCHANGE_PREFIX.test(p.name)) return "an exchange's product";
  return null;
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function quantile(xs: number[], q: number): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((x, y) => x - y);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

const catKey = (p: Protocol): string => p.category ?? 'Uncategorised';

/**
 * The peers: protocols whose own token trades with a market cap, leaving out exchanges, bridges and
 * staking wrappers, whose token (BNB, a bridged asset, an LST) is priced on something other than the
 * protocol's TVL.
 */
export function pricedPeers(protocols: Protocol[]): Protocol[] {
  return protocols.filter((p) => hasToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && setAsideReason(p) === null);
}

/** Theil-Sen fit of log10(mcap) on log10(TVL) over every priced peer, then each category's residual. */
export function fitPeers(protocols: Protocol[]): Fit {
  const priced = pricedPeers(protocols);
  const xs = priced.map((p) => Math.log10(p.tvl_usd));
  const ys = priced.map((p) => Math.log10(p.mcap_usd!));
  const slopes: number[] = [];
  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) {
      const dx = xs[j]! - xs[i]!;
      if (Math.abs(dx) > 0.05) slopes.push((ys[j]! - ys[i]!) / dx);
    }
  }
  const b = median(slopes);
  const a = median(ys.map((y, i) => y - b * xs[i]!));
  const resid = ys.map((y, i) => y - (a + b * xs[i]!));
  const byCat = new Map<string, number[]>();
  priced.forEach((p, i) => {
    const k = catKey(p);
    if (!byCat.has(k)) byCat.set(k, []);
    byCat.get(k)!.push(resid[i]!);
  });
  const globalQ25 = quantile(resid, 0.25);
  const globalQ75 = quantile(resid, 0.75);
  const categories: Fit['categories'] = {};
  for (const [k, r] of [...byCat.entries()].sort(([x], [y]) => (x < y ? -1 : 1))) {
    // Fewer than three priced peers is an anecdote, not a category: those fall back to the line alone.
    const w = r.length < 3 ? 0 : r.length / (r.length + 4);
    const residual = median(r);
    categories[k] = {
      n: r.length,
      residual,
      shrunk: residual * w,
      q25: quantile(r, 0.25) * w + globalQ25 * (1 - w),
      q75: quantile(r, 0.75) * w + globalQ75 * (1 - w),
    };
  }
  categories['*'] = { n: priced.length, residual: 0, shrunk: 0, q25: globalQ25, q75: globalQ75 };
  return { a, b, peers: priced.length, global_mad: median(resid.map(Math.abs)), categories };
}

export function monthsBetween(from: string | null, to: string): number | null {
  if (from === null) return null;
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.max(0, ms / (30.4375 * 86_400_000));
}

export function momentumMult(change7d: number | null): number {
  const c = Math.max(-30, Math.min(30, change7d ?? 0));
  return Math.exp(c / 100);
}

/** 0.80 when new, rising with log2 of half-years untokened, capped at 1.10; an unknown listing date counts as a year. */
export function timeMult(months: number | null): number {
  const m = months ?? 12;
  return Math.max(0.8, Math.min(1.1, 0.8 + 0.1 * Math.log2(1 + m / 6)));
}

export function valueOf(p: Protocol, fit: Fit, asOf: string, priced: Protocol[]): Valuation {
  const cat = fit.categories[catKey(p)] ?? fit.categories['*']!;
  const logBase = fit.a + fit.b * Math.log10(p.tvl_usd);
  const base = 10 ** logBase;
  const months = monthsBetween(p.listed_at, asOf);
  const mm = momentumMult(p.change_7d);
  const tm = timeMult(months);
  const implied = 10 ** (logBase + cat.shrunk) * mm * tm;
  const sameCat = priced.filter((q) => catKey(q) === catKey(p));
  const pool = sameCat.length >= 3 ? sameCat : priced;
  const lt = Math.log10(p.tvl_usd);
  const peers = [...pool]
    .sort((x, y) => Math.abs(Math.log10(x.tvl_usd) - lt) - Math.abs(Math.log10(y.tvl_usd) - lt) || (x.slug < y.slug ? -1 : 1))
    .slice(0, 4)
    .map((q) => ({ slug: q.slug, name: q.name, tvl_usd: q.tvl_usd, mcap_usd: q.mcap_usd!, ratio: round(q.mcap_usd! / q.tvl_usd, 3) }));
  return {
    base_usd: Math.round(base),
    category_mult: round(10 ** cat.shrunk, 3),
    momentum_mult: round(mm, 3),
    time_mult: round(tm, 3),
    months_untokened: months === null ? null : round(months, 1),
    implied_usd: Math.max(1, Math.round(implied)),
    low_usd: Math.max(1, Math.round(10 ** (logBase + cat.q25) * mm * tm)),
    high_usd: Math.max(1, Math.round(10 ** (logBase + cat.q75) * mm * tm)),
    peers,
  };
}

export function round(x: number, d: number): number {
  const f = 10 ** d;
  return Math.round(x * f) / f;
}
