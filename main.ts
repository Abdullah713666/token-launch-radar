// Token launch radar (make.fun token-radar-01). Node 22, standard library only.
//
// Reads the sealed DefiLlama snapshot, values every protocol that records no token with the peer model in
// lib/model.ts, prices a farm plan for each with lib/plans.ts, and writes:
//   /output/board.json   the ranked board (the gate reads it)
//   /output/data.js      the same board plus the model's working, for the dashboard
//   /output/dashboard/   the static page, copied from this repository
//   /output/screenshots/ the three screenshots, copied from this repository
//   /output/dossier.json what the judge reads, written last with vendor/makefun-board.ts
//
// Locally: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fitPeers, hasToken, parseSnapshot, pricedPeers, round, setAsideReason, valueOf } from './lib/model.ts';
import type { Protocol, Snapshot } from './lib/model.ts';
import { gatherEvidence } from './lib/evidence.ts';
import { HOLD_DAYS, TICKET_USD, USER_SHARE, planFor } from './lib/plans.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  return fallback;
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snap: Snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));

// --- the board ------------------------------------------------------------------------------------
const watch = new Set(snap.watchlist);
const fit = fitPeers(snap.protocols);
const peers = pricedPeers(snap.protocols);

/** On the board: every protocol recording no token that is not a product of one that trades, and the whole watchlist. */
const candidates = snap.protocols.filter((p) => !hasToken(p) && (watch.has(p.slug) || setAsideReason(p) === null));
const setAside = snap.protocols.filter((p) => !hasToken(p) && !watch.has(p.slug) && setAsideReason(p) !== null);

const scored = candidates
  .map((p) => ({ p, v: valueOf(p, fit, snap.as_of, peers) }))
  .sort((x, y) => y.v.implied_usd - x.v.implied_usd || (x.p.slug < y.p.slug ? -1 : 1));

const evidence = gatherEvidence(snap.protocols, peers, scored.map((s) => s.p), snap.as_of);

const rows = scored.map(({ p, v }, i) => {
  const plan = planFor(p, v.implied_usd);
  return {
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    implied_value_usd: v.implied_usd,
    farm_steps: plan.steps,
    status: 'pre-token',
    watchlist: watch.has(p.slug),
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    launch_odds: evidence.odds.by_slug[p.slug]!,
    rank_range: evidence.ranks.by_slug[p.slug]!,
    value: v,
    plan: { ...plan, steps: undefined },
  };
});

// --- check the board against the gate before writing it ---------------------------------------------
function gateIssue(): string | null {
  const known = new Set(snap.protocols.map((p) => p.slug));
  if (rows.length < 100 || rows.length > 4000) return `${rows.length} rows`;
  const seen = new Set<string>();
  for (const [i, r] of rows.entries()) {
    if (!known.has(r.slug) || seen.has(r.slug)) return `slug ${r.slug}`;
    seen.add(r.slug);
    if (r.rank !== i + 1) return `rank ${r.rank}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd < 1) return `value ${r.slug}`;
    if (i > 0 && r.implied_value_usd > rows[i - 1]!.implied_value_usd) return `order at ${r.slug}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `steps ${r.slug}`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `step length ${r.slug}: ${s.length}`;
  }
  for (const w of snap.watchlist) if (!seen.has(w)) return `watchlist ${w} missing`;
  if (new Set(rows.map((r) => r.implied_value_usd)).size < 2) return 'all values equal';
  return null;
}
const issue = gateIssue();
if (issue !== null) {
  process.stderr.write(`radar: the board would fail the gate: ${issue}\n`);
  process.exit(1);
}

// --- the dashboard's data ---------------------------------------------------------------------------
const trading = peers
  .map((p: Protocol) => ({ slug: p.slug, name: p.name, symbol: p.symbol, category: p.category, chains: p.chains.length, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d, ratio: round(p.mcap_usd! / p.tvl_usd, 3) }))
  .sort((x, y) => y.mcap_usd! - x.mcap_usd!);

const radar = {
  as_of: snap.as_of,
  source: snap.source,
  floor_usd: snap.floor_usd,
  counts: { protocols: snap.protocols.length, watchlist: snap.watchlist.length, board: rows.length, trading: snap.protocols.filter(hasToken).length, peers: peers.length, set_aside: setAside.length },
  model: {
    a: round(fit.a, 4),
    b: round(fit.b, 4),
    mad: round(fit.global_mad, 4),
    categories: Object.fromEntries(Object.entries(fit.categories).map(([k, c]) => [k, { n: c.n, mult: round(10 ** c.shrunk, 3) }])),
    ticket_usd: TICKET_USD,
    user_share: USER_SHARE,
    hold_days: HOLD_DAYS,
  },
  evidence: { loo: evidence.loo, odds: { ...evidence.odds, by_slug: undefined }, ranks: { resamples: evidence.ranks.resamples } },
  rows: rows.map((r) => ({ ...r, plan: { ...r.plan }, farm_steps: r.farm_steps })),
  trading,
  set_aside: setAside.map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: setAsideReason(p) })).sort((x, y) => y.tvl_usd - x.tvl_usd),
};

mkdirSync(out, { recursive: true });
const boardRows = rows.map(({ plan, ...r }) => ({ ...r, plan }));
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ as_of: snap.as_of, model: 'peer-curve v1', rows: boardRows })}\n`);
writeFileSync(join(out, 'data.js'), `window.RADAR = ${JSON.stringify(radar)};\n`);

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.') || !statSync(join(from, name)).isFile()) continue;
    copyFileSync(join(from, name), join(to, name));
    names.push(name);
  }
  return names;
}
copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`radar: screenshots/ holds ${shots.length} images; the gate wants 3 or 4\n`);
  process.exit(1);
}

writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));
process.stdout.write(`radar: ${rows.length} board rows (${snap.watchlist.length} watchlist), ${peers.length} priced peers, ${setAside.length} set aside; slope ${fit.b.toFixed(3)}; LOO x${evidence.loo.median_x} (naive x${evidence.loo.base_median_x}), rho ${evidence.loo.spearman}; odds AUC ${evidence.odds.auc}\n`);
