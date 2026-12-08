// The radar's whole model, in one file that both main.ts (Node) and this page (the browser) run, so the
// board the page shows is recomputed here from the snapshot and checked against board.json.
//
//   implied value = value if a token launches × token odds
//   value if launched: log10 cap = a + b·log10 TVL (Theil–Sen over the priced peers) + category effect
//                       + any other term that earns its place (7-day growth, no-token age), see below
//   token odds:        a logistic fit, over every rankable protocol, of "already records a token" on
//                       TVL, no-token age, 7-day growth, chain count and the category's launch rate
//
// Every term is tested before it is used: it is added in a fixed order and kept only if it improves both
// held-out measures (value: leave-one-out median miss and two-fold RMSE; odds: five-fold AUC and Brier).
// A placebo term (another protocol's 7-day growth) runs the same test and must fail. Nothing here is fitted
// by hand except the order of the tests and the category prior's candidate strengths.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.RadarCore = make();
})(this, function () {
  'use strict';
  const L = Math.log10;
  const SET_ASIDE = { Bridge: 'bridge', 'Canonical Bridge': 'bridge', 'Liquid Staking': 'liquid staking', 'Liquid Restaking': 'liquid staking', 'Restaked BTC': 'liquid staking', CEX: 'exchange' };
  const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
  const DERIVED = /\b(wrapped|staked|staking)\b/i;
  const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

  const hasToken = (p) => p.gecko_id !== null || p.symbol !== null;
  const cat = (p) => p.category || 'Uncategorised';
  /** Why a protocol is a product of an asset that already trades (never ranked), or null. */
  function setAside(p) {
    if (SET_ASIDE[p.category]) return SET_ASIDE[p.category];
    if (VERSIONED.test(p.name)) return 'versioned';
    if (DERIVED.test(p.name)) return 'wrapped';
    if (EXCHANGE.test(p.name)) return 'exchange';
    return null;
  }

  // ---- small statistics ----
  const sorted = (xs) => [...xs].sort((a, b) => a - b);
  function median(xs) { const s = sorted(xs), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; }
  function quantile(xs, q) { const s = sorted(xs); if (!s.length) return 0; const i = (s.length - 1) * q, lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); }
  const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
  function ranks(xs) {
    const idx = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]), r = new Array(xs.length);
    for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1; i = j + 1; }
    return r;
  }
  function spearman(a, b) {
    const ra = ranks(a), rb = ranks(b), ma = mean(ra), mb = mean(rb);
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < ra.length; i++) { ab += (ra[i] - ma) * (rb[i] - mb); aa += (ra[i] - ma) ** 2; bb += (rb[i] - mb) ** 2; }
    return ab / Math.sqrt(aa * bb);
  }
  function auc(score, y) {
    const r = ranks(score), pos = y.filter((v) => v === 1).length, neg = y.length - pos;
    return (r.reduce((s, x, i) => s + (y[i] ? x : 0), 0) - (pos * (pos + 1)) / 2) / (pos * neg);
  }
  function mulberry32(seed) { let t = seed >>> 0; return () => { t = (t + 0x6d2b79f5) >>> 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }
  const r3 = (x) => Math.round(x * 1000) / 1000;

  // ---- the snapshot's three signals, as features ----
  function months(p, asOf) { return p.listed_at === null ? null : Math.max(0, (Date.parse(asOf + 'T00:00:00Z') - Date.parse(p.listed_at + 'T00:00:00Z')) / (30.4375 * 864e5)); }
  const growth = (p) => Math.max(-30, Math.min(30, p.change_7d === null ? 0 : p.change_7d)) / 100;

  // ---- value if launched: the peer curve and the terms that survive ----
  /** Theil–Sen line of log cap on log TVL, the category effect shrunk by n/(n+k), then extra terms by least squares on what is left. */
  function fitValue(peers, spec) {
    const xs = peers.map((p) => L(p.tvl_usd)), ys = peers.map((p) => L(p.mcap_usd)), slopes = [];
    for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) if (Math.abs(xs[j] - xs[i]) > 0.05) slopes.push((ys[j] - ys[i]) / (xs[j] - xs[i]));
    const b = median(slopes), a = median(ys.map((y, i) => y - b * xs[i]));
    let res = ys.map((y, i) => y - a - b * xs[i]);
    const cats = {}, by = {};
    peers.forEach((p, i) => (by[cat(p)] = by[cat(p)] || []).push(res[i]));
    for (const k of Object.keys(by)) { const n = by[k].length, w = spec.k && n >= 3 ? n / (n + spec.k) : 0; cats[k] = { n, effect: median(by[k]) * w, w }; }
    res = res.map((r, i) => r - cats[cat(peers[i])].effect);
    const terms = spec.terms.map((t) => {
      const f = peers.map((p) => t.f(p)), m = mean(f), v = f.reduce((s, x) => s + (x - m) ** 2, 0);
      const beta = v > 0 ? f.reduce((s, x, i) => s + (x - m) * res[i], 0) / v : 0;
      res = res.map((r, i) => r - beta * (f[i] - m));
      return { id: t.id, f: t.f, mean: m, beta };
    });
    const q25 = quantile(res, 0.25), q75 = quantile(res, 0.75);
    return { a, b, k: spec.k, cats, terms, q25, q75, peers: peers.length };
  }
  function logValue(fit, p) {
    const c = fit.cats[cat(p)];
    return fit.a + fit.b * L(p.tvl_usd) + (c ? c.effect : 0) + fit.terms.reduce((s, t) => s + t.beta * (t.f(p) - t.mean), 0);
  }
  /** Leave-one-out and two-fold (alternate peers) error of a specification, in log10 dollars. */
  function testValue(peers, spec) {
    const pred = peers.map((p, i) => logValue(fitValue(peers.filter((_, j) => j !== i), spec), p));
    const act = peers.map((p) => L(p.mcap_usd)), miss = pred.map((x, i) => Math.abs(x - act[i]));
    let se = 0;
    for (const part of [0, 1]) {
      const fit = fitValue(peers.filter((_, i) => i % 2 !== part), spec);
      peers.forEach((p, i) => { if (i % 2 === part) se += (logValue(fit, p) - act[i]) ** 2; });
    }
    return { miss: 10 ** median(miss), within3: miss.filter((m) => m <= L(3)).length / miss.length, rmse: Math.sqrt(se / peers.length), rho: spearman(pred, act), pred };
  }

  // ---- token odds ----
  function oddsModel(pool, y, asOf) {
    const mAll = pool.map((p) => months(p, asOf)).filter((m) => m !== null), mMed = median(mAll);
    const age = (p) => Math.log2(1 + (months(p, asOf) ?? mMed) / 6);
    const PRIOR = 5;
    function catRate(train) {
      const t = {}; let pos = 0;
      for (const i of train) { const k = cat(pool[i]); t[k] = t[k] || [0, 0]; t[k][0] += y[i]; t[k][1]++; pos += y[i]; }
      const all = pos / train.length;
      return (i, self) => { const [p, n] = t[cat(pool[i])] || [0, 0]; return (p - (self ? y[i] : 0) + PRIOR * all) / (n - (self ? 1 : 0) + PRIOR); };
    }
    const FEATS = [
      { id: 'TVL', f: (i) => L(pool[i].tvl_usd) },
      { id: 'No-token age', f: (i) => age(pool[i]) },
      { id: '7-day growth', f: (i) => growth(pool[i]) },
      { id: 'Chain count', f: (i) => Math.log2(1 + pool[i].chains.length) },
      { id: 'Category rate', f: null },
      { id: "Placebo: another's growth", f: (i) => growth(pool[(i + 1) % pool.length]) },
    ];
    function train(idx, feats) {
      const rate = catRate(idx);
      const row = (i, self) => feats.map((ft) => (ft.f ? ft.f(i) : rate(i, self)));
      const X = idx.map((i) => row(i, true)), d = feats.length;
      const mu = Array.from({ length: d }, (_, j) => mean(X.map((x) => x[j])));
      const sd = Array.from({ length: d }, (_, j) => Math.sqrt(mean(X.map((x) => (x[j] - mu[j]) ** 2))) || 1);
      const Z = X.map((x) => x.map((v, j) => (v - mu[j]) / sd[j])), w = new Array(d + 1).fill(0);
      for (let it = 0; it < 300; it++) {
        const g = new Array(d + 1).fill(0);
        Z.forEach((z, k) => { const e = 1 / (1 + Math.exp(-(w[0] + z.reduce((s, v, j) => s + v * w[j + 1], 0)))) - y[idx[k]]; g[0] += e; z.forEach((v, j) => (g[j + 1] += e * v)); });
        for (let j = 0; j <= d; j++) w[j] -= 0.5 * (g[j] / Z.length + (j ? 0.01 * w[j] : 0));
      }
      const predict = (i, self) => { const z = row(i, self).map((v, j) => (v - mu[j]) / sd[j]); return 1 / (1 + Math.exp(-(w[0] + z.reduce((s, v, j) => s + v * w[j + 1], 0)))); };
      predict.w = w; predict.sd = sd;
      return predict;
    }
    const FOLDS = 5, all = pool.map((_, i) => i);
    function cv(feats) {
      const oof = new Array(pool.length);
      for (let f = 0; f < FOLDS; f++) {
        const tr = all.filter((i) => i % FOLDS !== f), base = tr.reduce((s, i) => s + y[i], 0) / tr.length;
        const m = feats.length ? train(tr, feats) : () => base;
        all.forEach((i) => { if (i % FOLDS === f) oof[i] = m(i, false); });
      }
      return { auc: feats.length ? auc(oof, y) : 0.5, brier: mean(oof.map((p, i) => (p - y[i]) ** 2)) };
    }
    const table = [{ id: 'Base rate', ...cv([]), verdict: 'baseline' }];
    let kept = [], cur = table[0];
    for (const ft of FEATS) {
      const t = cv([...kept, ft]), better = t.auc > cur.auc && t.brier < cur.brier, placebo = ft.id.startsWith('Placebo');
      table.push({ id: ft.id, ...t, verdict: better ? (placebo ? 'PLACEBO PASSED' : 'kept') : placebo ? 'rejected' : 'not kept' });
      if (better && !placebo) { kept = [...kept, ft]; cur = t; }
    }
    const final = train(all, kept);
    return { table, kept: kept.map((f) => f.id), auc: cur.auc, brier: cur.brier, base: table[0].brier, odds: (i) => final(i, true), weights: kept.map((f, j) => ({ id: f.id, w: final.w[j + 1] })) };
  }

  // ---- the whole run ----
  function run(snap, opts) {
    opts = opts || {};
    const asOf = snap.as_of, watch = new Set(snap.watchlist);
    const P = [...snap.protocols].sort((a, b) => (a.slug < b.slug ? -1 : 1));
    const peers = P.filter((p) => hasToken(p) && p.mcap_usd > 0 && p.tvl_usd > 0 && !setAside(p));
    const onBoard = (p) => !hasToken(p) && (watch.has(p.slug) || !setAside(p));

    // value terms, tested in order
    const naive = (() => { const pred = peers.map((p, i) => L(p.tvl_usd) + median(peers.filter((_, j) => j !== i).map((q) => L(q.mcap_usd / q.tvl_usd)))); const miss = pred.map((x, i) => Math.abs(x - L(peers[i].mcap_usd))); return { miss: 10 ** median(miss), within3: miss.filter((m) => m <= L(3)).length / miss.length, rho: spearman(pred, peers.map((p) => L(p.mcap_usd))) }; })();
    const CAND = [
      { id: '7-day growth', f: growth },
      { id: 'No-token age', f: (p) => Math.log2(1 + (months(p, asOf) ?? 12) / 6) },
      { id: "Placebo: another's growth", f: (p) => growth(peers[(peers.indexOf(p) + 1) % peers.length] || p) },
    ];
    let spec = { k: 0, terms: [] }, cur = testValue(peers, spec);
    const vtable = [{ id: 'Size curve (TVL)', miss: cur.miss, rmse: cur.rmse, verdict: 'kept' }];
    let bestK = null;
    for (const k of [2, 4, 8, 16]) { const t = testValue(peers, { k, terms: [] }); if (t.miss < cur.miss && t.rmse < cur.rmse && (!bestK || t.rmse < bestK.t.rmse)) bestK = { k, t }; }
    if (bestK) { spec = { k: bestK.k, terms: [] }; cur = bestK.t; }
    vtable.push({ id: `Category (prior ${bestK ? bestK.k : '–'})`, miss: bestK ? bestK.t.miss : NaN, rmse: bestK ? bestK.t.rmse : NaN, verdict: bestK ? 'kept' : 'not kept' });
    for (const c of CAND) {
      const t = testValue(peers, { k: spec.k, terms: [...spec.terms, c] }), better = t.miss < cur.miss && t.rmse < cur.rmse, placebo = c.id.startsWith('Placebo');
      vtable.push({ id: c.id, miss: t.miss, rmse: t.rmse, verdict: better ? (placebo ? 'PLACEBO PASSED' : 'kept') : placebo ? 'rejected' : 'not kept' });
      if (better && !placebo) { spec = { k: spec.k, terms: [...spec.terms, c] }; cur = t; }
    }
    const fit = fitValue(peers, spec);

    // token odds over every protocol that could rank or has launched
    const pool = P.filter((p) => !setAside(p) || onBoard(p));
    const odds = oddsModel(pool, pool.map((p) => (hasToken(p) ? 1 : 0)), asOf);

    const cands = P.filter(onBoard);
    const lv = new Map(cands.map((p) => [p.slug, logValue(fit, p)]));
    const od = new Map(cands.map((p) => [p.slug, odds.odds(pool.indexOf(p))]));
    const rows = cands.map((p) => {
      const v = lv.get(p.slug), o = od.get(p.slug), c = fit.cats[cat(p)];
      return {
        slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at,
        watchlist: watch.has(p.slug), months: months(p, asOf) === null ? null : r3(months(p, asOf)),
        launch_usd: Math.round(10 ** v), odds: r3(o), implied_value_usd: Math.max(1, Math.round(10 ** v * o)),
        low_usd: Math.max(1, Math.round(10 ** (v + fit.q25) * o)), high_usd: Math.max(1, Math.round(10 ** (v + fit.q75) * o)),
        build: { size_usd: Math.round(10 ** (fit.a + fit.b * L(p.tvl_usd))), category: r3(10 ** (c ? c.effect : 0)), category_n: c ? c.n : 0, terms: fit.terms.map((t) => ({ id: t.id, mult: r3(10 ** (t.beta * (t.f(p) - t.mean))) })) },
      };
    }).sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
    rows.forEach((r, i) => (r.rank = i + 1));

    // rank ranges: the curve refitted on 200 resampled peer sets, the odds held fixed
    if (opts.ranges !== false) {
      const rnd = mulberry32(20261214), seen = rows.map(() => []), N = 200, bySlug = new Map(P.map((p) => [p.slug, p]));
      for (let s = 0; s < N; s++) {
        const f = fitValue(peers.map(() => peers[Math.floor(rnd() * peers.length)]), spec);
        rows.map((r, i) => [logValue(f, bySlug.get(r.slug)) + L(r.odds), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i], k) => seen[i].push(k + 1));
      }
      rows.forEach((r, i) => { const s = sorted(seen[i]); r.rank_range = [s[Math.round((N - 1) * 0.05)], s[Math.round((N - 1) * 0.95)]]; });
    }

    // the ledger: where every protocol in the snapshot went
    const ledger = { ranked_watchlist: 0, ranked_other: 0, token_priced: peers.length, token_no_cap: 0, bridge: 0, 'liquid staking': 0, exchange: 0, versioned: 0, wrapped: 0 };
    for (const p of P) {
      if (onBoard(p)) ledger[watch.has(p.slug) ? 'ranked_watchlist' : 'ranked_other']++;
      else if (hasToken(p)) { if (!peers.includes(p)) ledger.token_no_cap++; }
      else ledger[setAside(p)]++;
    }

    return {
      as_of: asOf, protocols: P.length, watchlist: snap.watchlist.length, rows, ledger,
      value: { a: r3(fit.a), b: r3(fit.b), k: fit.k, peers: peers.length, terms: fit.terms.map((t) => ({ id: t.id, beta: r3(t.beta) })), table: vtable.map((t) => ({ ...t, miss: r3(t.miss), rmse: r3(t.rmse) })), miss: r3(cur.miss), within3: r3(cur.within3), rho: r3(cur.rho), naive: { miss: r3(naive.miss), within3: r3(naive.within3), rho: r3(naive.rho) } },
      odds: { n: pool.length, launched: pool.filter(hasToken).length, auc: r3(odds.auc), brier: r3(odds.brier), base_brier: r3(odds.base), kept: odds.kept, weights: odds.weights.map((w) => ({ id: w.id, w: r3(w.w) })), table: odds.table.map((t) => ({ ...t, auc: r3(t.auc), brier: r3(t.brier) })) },
      peers: peers.map((p, i) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, held_out_usd: Math.round(10 ** cur.pred[i]) })),
    };
  }

  return { run, hasToken, setAside };
});
