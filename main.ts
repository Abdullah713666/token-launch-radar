// Token launch radar (make.fun token-radar-01). Node 22, standard library only.
//
// The model lives in dashboard/core.js, which this program and the dashboard both run: the page recomputes
// every value from the snapshot and checks it against board.json. This file only reads the snapshot, runs
// the core, prices a farm plan per row (lib/plans.ts), checks the board against the gate, and writes:
//   /output/board.json   the ranked board (the gate reads it)
//   /output/data.js      the snapshot itself plus board.json's figures and the plans, for the dashboard
//   /output/dashboard/   the static page, copied from this repository
//   /output/screenshots/ the screenshots, copied from this repository
//   /output/dossier.json what the judge reads, written last with vendor/makefun-board.ts
//
// Locally: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOLD_DAYS, TICKET_USD, USER_SHARE, planFor } from './lib/plans.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const core = createRequire(import.meta.url)('./dashboard/core.js');

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 && at + 1 < process.argv.length ? process.argv[at + 1]! : fallback;
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snap = JSON.parse(readFileSync(inputFile, 'utf8'));
if (!Array.isArray(snap.protocols) || !Array.isArray(snap.watchlist)) {
  process.stderr.write('radar: the snapshot needs protocols and watchlist arrays\n');
  process.exit(2);
}

// --- the model, then a plan per row ---------------------------------------------------------------------
const R = core.run(snap);
type Row = { rank: number; slug: string; name: string; implied_value_usd: number; [k: string]: unknown };
const rows = (R.rows as Row[]).map((r) => {
  const { steps, ...plan } = planFor(r as never, r.implied_value_usd);
  return { rank: r.rank, slug: r.slug, name: r.name, implied_value_usd: r.implied_value_usd, farm_steps: steps, status: 'pre-token', ...r, plan };
});

// --- check the board against the gate before writing it ----------------------------------------------------
function gateIssue(): string | null {
  const known = new Set(snap.protocols.map((p: { slug: string }) => p.slug));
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

// --- write -------------------------------------------------------------------------------------------------
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ as_of: snap.as_of, model: 'size curve × token odds v2', rows })}\n`);
// The page gets the raw snapshot (it reruns the model on it) and, separately, what this run wrote to
// board.json, so it can show whether the two agree.
const written = rows.map((r) => ({ slug: r.slug, rank: r.rank, implied_value_usd: r.implied_value_usd, plan: r.plan }));
writeFileSync(join(out, 'data.js'), `window.SNAPSHOT = ${JSON.stringify(snap)};\nwindow.BOARD = ${JSON.stringify({ as_of: snap.as_of, ticket_usd: TICKET_USD, user_share: USER_SHARE, hold_days: HOLD_DAYS, rows: written })};\n`);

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
process.stdout.write(`radar: ${rows.length} rows (${R.ledger.ranked_watchlist} watchlist) of ${R.protocols}; value miss x${R.value.miss} (naive x${R.value.naive.miss}), value terms [${R.value.terms.map((t: { id: string }) => t.id).join(', ')}]; odds AUC ${R.odds.auc}, Brier ${R.odds.brier} (base ${R.odds.base_brier}), odds terms [${R.odds.kept.join(', ')}]\n`);
