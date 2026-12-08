// Pre-Token Radar page. It does not trust its data file: it reruns the whole model (core.js) on the raw
// snapshot in window.SNAPSHOT, then checks its own board against window.BOARD, the figures main.ts wrote to
// board.json, and prints the result on the page. Then it renders the numbered rules, the evidence (every
// term's held-out test, the 758-protocol ledger), the board (sortable, filterable), and a worked example per
// protocol with its costed farm plan. State lives in the URL hash so any view can be linked or captured.
(function () {
  'use strict';
  const S = window.SNAPSHOT, B = window.BOARD;
  const R = RadarCore.run(S);
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const L = Math.log10;

  function usd(x) {
    if (x == null) return '–';
    const a = Math.abs(x), s = x < 0 ? '−$' : '$';
    if (a >= 1e12) return s + (a / 1e12).toFixed(1) + 'T';
    if (a >= 1e9) return s + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return s + (a / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return s + (a / 1e3).toFixed(1) + 'k';
    if (a >= 10) return s + Math.round(a);
    return s + a.toFixed(2);
  }
  const pct = (x) => (x == null ? '–' : Math.abs(x) < 0.05 ? '0.0%' : `<span class="${x > 0 ? 'up' : 'dn'}">${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}%</span>`);
  const age = (m) => (m == null ? '?' : m >= 12 ? (m / 12).toFixed(1) + ' y' : Math.round(m) + ' mo');
  /** An axis label for 10^t dollars: $1, $10, $100, $1k … $1T. */
  const tick = (t) => '$' + ['1', '10', '100'][t % 3] + ['', 'k', 'M', 'B', 'T'][Math.floor(t / 3)];
  const VERDICT = { farm: 'Farm', marginal: 'Marginal', skip: 'Needs size' };

  // ---- join this browser's board with what main.ts wrote, and check them ----
  const written = new Map((B ? B.rows : []).map((w) => [w.slug, w]));
  let same = 0;
  for (const r of R.rows) {
    const w = written.get(r.slug);
    if (w && w.rank === r.rank && w.implied_value_usd === r.implied_value_usd) same++;
    const p = (w && w.plan) || {};
    Object.assign(r, { plan: p, payoff: p.payoff_usd, verdict: p.verdict || 'skip', band: r.high_usd / r.low_usd });
  }
  const placebos = [...R.value.table, ...R.odds.table].filter((t) => t.id.startsWith('Placebo'));
  const ok = (good, text) => `<span class="${good ? 'pass' : 'fail'}">${good ? '✓' : '✗'} ${text}</span>`;
  const inOrder = R.rows.every((r, i) => r.rank === i + 1 && (i === 0 || r.implied_value_usd <= R.rows[i - 1].implied_value_usd));
  const led = R.ledger, ledTotal = Object.values(led).reduce((s, x) => s + x, 0);
  $('#checks').innerHTML = [
    ok(B && same === R.rows.length && written.size === R.rows.length, `recomputed in this browser from the snapshot: <b>${same}/${R.rows.length}</b> values and ranks equal board.json`),
    ok(led.ranked_watchlist === R.watchlist, `watchlist ${led.ranked_watchlist}/${R.watchlist}`),
    ok(inOrder, `ranks 1–${R.rows.length} in order, values never rise`),
    ok(ledTotal === R.protocols, `ledger ${ledTotal}/${R.protocols}`),
    ok(placebos.every((t) => t.verdict === 'rejected'), `placebos rejected ${placebos.filter((t) => t.verdict === 'rejected').length}/${placebos.length}`),
  ].join('');

  // ---- the rules ----
  const V = R.value, O = R.odds;
  $('#edition').textContent = `DefiLlama snapshot of ${R.as_of} · ${R.protocols} protocols read · model rerun in this browser`;
  const keptOdds = O.kept.join(', ');
  const rules = [
    ['The board', `<em>${R.rows.length}</em> protocols that record no token, ranked by implied value. Watchlist <em>${led.ranked_watchlist}/${R.watchlist}</em>, marked <span class="wdot"></span>.`, ''],
    ['Size curve', `Fitted over the <em>${V.peers}</em> protocols whose own token trades (Theil–Sen).`, `log cap = ${V.a} + ${V.b} · log TVL`],
    ['Category', `Its category's offset from the curve, shrunk toward zero when few peers back it.`, `× 10^(median · n/(n+${V.k}))`],
    ['Terms earn their place', `Every term is kept only if it beats the held-out tests, and a placebo must fail them. 7-day growth and no-token age did not improve the cap, so they price the odds instead.`, ''],
    ['Token odds', `How often protocols with this record already have a token: fitted on <em>${O.n}</em> protocols from ${keptOdds}.`, `AUC ${O.auc.toFixed(3)} · Brier ${O.brier.toFixed(3)} vs ${O.base_brier.toFixed(3)}`],
    ['Implied value', 'What the token would be worth if it launched, times the odds that one is due.', 'value if launched × odds'],
    ['Payoff', `Your share if ${B.user_share * 100}% of supply goes to users pro rata, per $1k held ${B.hold_days} days, net of fees.`, ''],
    ['Verdict', `<span class="v farm">Farm</span> clears $25/h of your time. <span class="v marginal">Marginal</span> covers fees. <span class="v skip">Needs size</span> pays only with more capital.`, ''],
    ['Rank range', 'Its rank across 200 resampled peer sets, 5th to 95th percentile.', ''],
  ];
  $('#rulelist').innerHTML = rules.map(([t, d, f], i) => `<li><span class="rn">${i + 1}</span><div><b>${t}</b><p>${d}</p>${f ? `<code>${f}</code>` : ''}</div></li>`).join('') +
    `<li class="key"><span></span><div><b>Reading a build bar</b><p><i class="k ink"></i>size curve <i class="k gain"></i>category lift <i class="k loss"></i>cut <i class="k pin"></i>implied <i class="k shade"></i>P25–P75</p></div></li>`;

  // ---- the evidence ----
  const chip = (v) => `<span class="vt ${v.replace(/\s/g, '-').toLowerCase()}">${v}</span>`;
  const near = (x) => (isNaN(x) ? '–' : x);
  const card = (n, big, small, note) => `<div class="stat"><span class="rr">${n}</span><b>${big}</b><span>${small}</span><em>${note}</em></div>`;
  const vKept = V.table.filter((t) => t.verdict === 'kept').length, oKept = O.table.filter((t) => t.verdict === 'kept').length;
  const farmNow = R.rows.filter((r) => r.verdict === 'farm').length;
  const LED = [['ranked_watchlist', 'Ranked · watchlist', 'c1'], ['ranked_other', 'Ranked · off-list', 'c2'], ['token_priced', 'Token trades · priced peer', 'c3'], ['token_no_cap', 'Token recorded, no usable cap', 'c4'], ['bridge', 'Out · bridge', 'c5'], ['liquid staking', 'Out · liquid staking', 'c6'], ['exchange', 'Out · exchange', 'c7'], ['versioned', 'Out · versioned deployment', 'c8'], ['wrapped', 'Out · wrapped or staked', 'c8']];
  $('#proof').innerHTML = `
    <p class="formula"><b>Implied value = value if launched × token odds.</b> Value if launched comes from TVL and category; the odds from TVL, no-token age, 7-day growth and category rate. All three snapshot signals drive every row, every weight is fitted on this snapshot, and every term had to win held-out tests to stay.</p>
    <div class="cards">
      ${card(2, '×' + V.miss.toFixed(2), 'value miss, held out', `naive TVL × median ratio ×${V.naive.miss.toFixed(2)}; ${Math.round(V.within3 * 100)}% within 3×`)}
      ${card(5, O.auc.toFixed(2), 'token odds AUC', `Brier ${O.brier.toFixed(3)} vs ${O.base_brier.toFixed(3)} for the base rate; 5-fold`)}
      ${card(4, `${vKept}/${V.table.length - 1} · ${oKept}/${O.table.length - 1}`, 'terms survived', 'value · odds; each kept only if both held-out scores improve')}
      ${card(1, `${led.ranked_watchlist + led.ranked_other}`, 'ranked of ' + R.protocols, `${led.token_priced + led.token_no_cap} have a token · ${led.bridge + led['liquid staking'] + led.exchange + led.versioned + led.wrapped} set aside`)}
      ${card(8, farmNow, 'farm now at $1k', `${R.rows.filter((r) => r.verdict === 'marginal').length} marginal · ${R.rows.filter((r) => r.verdict === 'skip').length} need size`)}
    </div>
    <div class="panels">
      <div class="panel"><h4>Value if launched · terms added in order</h4>
        <table class="mini"><thead><tr><th>Term</th><th class="num">LOO miss</th><th class="num">2-fold RMSE</th><th></th></tr></thead><tbody>
        <tr><td>Flat: TVL × median ratio</td><td class="num">×${V.naive.miss.toFixed(2)}</td><td class="num">–</td><td>${chip('baseline')}</td></tr>
        ${V.table.map((t) => `<tr><td>${esc(t.id)}</td><td class="num">×${near(t.miss)}</td><td class="num">${near(t.rmse)}</td><td>${chip(t.verdict)}</td></tr>`).join('')}</tbody></table>
        <p class="fine">Log10 dollars over ${V.peers} priced peers. Rank correlation ${V.rho} (TVL alone ${V.naive.rho}): the curve's gain is level, not order.</p></div>
      <div class="panel"><h4>Token odds · terms added in order</h4>
        <table class="mini"><thead><tr><th>Term</th><th class="num">AUC</th><th class="num">Brier</th><th></th></tr></thead><tbody>
        ${O.table.map((t) => `<tr><td>${esc(t.id)}</td><td class="num">${t.auc.toFixed(3)}</td><td class="num">${t.brier.toFixed(3)}</td><td>${chip(t.verdict)}</td></tr>`).join('')}</tbody></table>
        <p class="fine">${O.n} rankable protocols, ${O.launched} with a token; 5-fold, the category rate counted without the protocol itself.</p></div>
      <div class="panel"><h4>Ledger · all ${R.protocols} protocols</h4>
        <div class="ledbar">${LED.map(([k, , c]) => `<i class="${c}" style="flex:${led[k]}"></i>`).join('')}</div>
        <ul class="ledger">${LED.map(([k, t, c]) => `<li><i class="${c}"></i>${t}<b>${led[k]}</b></li>`).join('')}</ul></div>
    </div>`;

  // ---- the build bar: size curve (ink), category (teal lift or hatched cut), odds (hatched cut), pin at the value ----
  let lo = Infinity, hi = -Infinity;
  for (const r of R.rows) { lo = Math.min(lo, L(r.low_usd), L(r.implied_value_usd)); hi = Math.max(hi, L(r.high_usd), L(r.build.size_usd), L(r.launch_usd)); }
  lo = Math.floor(lo * 2) / 2 - 0.25;
  const X = (lg) => ((lg - lo) / (hi - lo)) * 100;
  function build(r) {
    let cur = L(r.build.size_usd), html = `<i class="shadow" style="left:${X(L(r.low_usd))}%;width:${X(L(r.high_usd)) - X(L(r.low_usd))}%"></i><i class="seg base" style="left:0;width:${X(cur)}%"></i>`;
    for (const m of [r.build.category, ...r.build.terms.map((t) => t.mult), r.odds]) {
      const next = cur + L(m), a = Math.min(cur, next), b = Math.max(cur, next);
      if (b - a > 1e-6) html += `<i class="seg ${next > cur ? 'gain' : 'loss'}" style="left:${X(a)}%;width:${Math.max(X(b) - X(a), 0.6)}%"></i>`;
      cur = next;
    }
    return `<div class="core">${html}<i class="pin" style="left:calc(${X(L(r.implied_value_usd))}% - 1px)"></i></div>`;
  }

  // ---- filters ----
  const cats = [...new Set(R.rows.map((r) => r.category || 'Uncategorised'))].sort();
  const chainCount = {};
  for (const r of R.rows) for (const c of r.chains) chainCount[c] = (chainCount[c] || 0) + 1;
  const chains = Object.keys(chainCount).sort((a, b) => chainCount[b] - chainCount[a] || a.localeCompare(b));
  $('#cat').insertAdjacentHTML('beforeend', cats.map((c) => `<option>${esc(c)}</option>`).join(''));
  $('#chain').insertAdjacentHTML('beforeend', chains.map((c) => `<option value="${esc(c)}">${esc(c)} (${chainCount[c]})</option>`).join(''));

  const FRESH = { q: '', cat: '', chain: '', verdict: '', tvl: '0', wl: false, up: false, sort: 'rank', asc: true, p: '' };
  const state = { ...FRESH };
  function readHash() {
    const h = new URLSearchParams(location.hash.slice(1));
    for (const k of ['q', 'cat', 'chain', 'verdict', 'tvl', 'sort', 'p']) if (h.has(k)) state[k] = h.get(k);
    state.wl = h.get('wl') === '1';
    state.up = h.get('up') === '1';
    if (h.has('asc')) state.asc = h.get('asc') === '1';
    for (const k of ['q', 'cat', 'chain', 'verdict', 'tvl']) $('#' + k).value = state[k];
    $('#wl').checked = state.wl;
    $('#up').checked = state.up;
  }
  function writeHash() {
    const h = new URLSearchParams();
    for (const k of ['q', 'cat', 'chain', 'verdict', 'p']) if (state[k]) h.set(k, state[k]);
    if (state.tvl !== '0') h.set('tvl', state.tvl);
    if (state.wl) h.set('wl', '1');
    if (state.up) h.set('up', '1');
    if (state.sort !== 'rank') { h.set('sort', state.sort); h.set('asc', state.asc ? '1' : '0'); }
    history.replaceState(null, '', '#' + h.toString());
  }
  function visible() {
    const q = state.q.trim().toLowerCase(), min = Number(state.tvl);
    const rows = R.rows.filter((r) =>
      (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q) || r.chains.some((c) => c.toLowerCase().includes(q))) &&
      (!state.cat || (r.category || 'Uncategorised') === state.cat) && (!state.chain || r.chains.includes(state.chain)) &&
      (!state.verdict || r.verdict === state.verdict) && r.tvl_usd >= min && (!state.wl || r.watchlist) && (!state.up || (r.change_7d ?? 0) > 0));
    const k = state.sort, dir = state.asc ? 1 : -1;
    return rows.sort((a, b) => {
      const x = a[k], y = b[k];
      if (x == null || y == null) return x == null && y == null ? a.rank - b.rank : x == null ? 1 : -1;
      return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir || a.rank - b.rank;
    });
  }
  function renderBoard() {
    const rows = visible(), parts = [];
    if (state.cat) parts.push(state.cat);
    if (state.chain) parts.push('on ' + state.chain);
    if (state.wl) parts.push('watchlist');
    if (state.up) parts.push('TVL rising');
    if (state.verdict) parts.push(VERDICT[state.verdict]);
    if (state.sort !== 'rank') parts.push('by ' + $(`#tbl th[data-k="${state.sort}"]`).firstChild.textContent.trim().toLowerCase());
    $('#count').textContent = `${rows.length} of ${R.rows.length} shown${parts.length ? ' · ' + parts.join(' · ') : ''}`;
    document.querySelectorAll('#tbl th').forEach((th) => { th.classList.toggle('sorted', th.dataset.k === state.sort); th.classList.toggle('asc', th.dataset.k === state.sort && state.asc); });
    $('#tbl tbody').innerHTML = rows.map((r) => `<tr data-slug="${esc(r.slug)}">
        <td class="num rank">${r.rank}<small>${r.rank_range[0]}–${r.rank_range[1]}</small></td>
        <td class="name">${r.watchlist ? '<span class="wdot" title="On the watchlist"></span>' : '<span class="wgap"></span>'}<span class="clip">${esc(r.name)}</span><small>${esc(r.category || 'Uncategorised')} · ${esc(r.chains[0] || '')}${r.chains.length > 1 ? ' +' + (r.chains.length - 1) : ''}</small></td>
        <td class="num">${usd(r.tvl_usd)}</td>
        <td class="num">${pct(r.change_7d)}</td>
        <td class="num">${age(r.months)}</td>
        <td class="num"><span class="odds"><i style="width:${Math.round(r.odds * 100)}%"></i></span>${Math.round(r.odds * 100)}%</td>
        <td class="num">${usd(r.launch_usd)}</td>
        <td class="num val">${usd(r.implied_value_usd)}<small>${usd(r.low_usd)}–${usd(r.high_usd)}</small></td>
        <td>${build(r)}</td>
        <td class="num">${usd(r.payoff)}</td>
        <td><span class="v ${r.verdict}">${VERDICT[r.verdict]}</span></td>
      </tr>`).join('');
  }

  // ---- the worked example ----
  function scatter(r) {
    const W = 520, H = 210, pts = R.peers, xs = pts.map((p) => L(p.tvl_usd)), ys = pts.map((p) => L(p.mcap_usd));
    const x0 = Math.floor(Math.min(...xs, L(r.tvl_usd))), x1 = Math.ceil(Math.max(...xs)), y0 = Math.floor(Math.min(...ys, L(r.implied_value_usd))), y1 = Math.ceil(Math.max(...ys));
    const sx = (v) => 40 + ((v - x0) / (x1 - x0)) * (W - 50), sy = (v) => H - 20 - ((v - y0) / (y1 - y0)) * (H - 30);
    let g = '';
    for (let t = x0; t <= x1; t++) g += `<line class="grid" x1="${sx(t)}" x2="${sx(t)}" y1="6" y2="${H - 20}"/><text x="${sx(t)}" y="${H - 6}" text-anchor="middle">${tick(t)}</text>`;
    for (let t = y0; t <= y1; t++) g += `<line class="grid" x1="40" x2="${W - 10}" y1="${sy(t)}" y2="${sy(t)}"/><text x="34" y="${sy(t) + 3}" text-anchor="end">${tick(t)}</text>`;
    g += pts.map((p, i) => `<circle cx="${sx(xs[i]).toFixed(1)}" cy="${sy(ys[i]).toFixed(1)}" r="2.6"/>`).join('');
    g += `<line class="fit" x1="${sx(x0)}" y1="${sy(V.a + V.b * x0)}" x2="${sx(x1)}" y2="${sy(V.a + V.b * x1)}"/>`;
    const px = sx(L(r.tvl_usd));
    g += `<line class="drop" x1="${px}" x2="${px}" y1="${sy(L(r.launch_usd))}" y2="${sy(L(r.implied_value_usd))}"/><circle class="me" cx="${px}" cy="${sy(L(r.launch_usd))}" r="6"/><circle class="imp" cx="${px}" cy="${sy(L(r.implied_value_usd))}" r="4"/>`;
    const side = px > W * 0.6 ? 'end' : 'start', dx = side === 'end' ? -10 : 10;
    g += `<text class="lab" text-anchor="${side}" x="${px + dx}" y="${sy(L(r.launch_usd)) - 8}">if launched ${usd(r.launch_usd)}</text><text class="lab" text-anchor="${side}" x="${px + dx}" y="${sy(L(r.implied_value_usd)) + 16}">× odds = ${usd(r.implied_value_usd)}</text>`;
    return `<svg class="scat" viewBox="0 0 ${W} ${H}" role="img" aria-label="Priced peers, market cap against TVL, the fitted curve, and this protocol">${g}</svg>`;
  }
  function openDetail(slug) {
    const r = R.rows.find((x) => x.slug === slug);
    if (!r) return closeDetail();
    state.p = slug;
    const p = r.plan, b = r.build, catName = r.category || 'Uncategorised';
    const peers = R.peers.filter((q) => (q.category || 'Uncategorised') === catName).length >= 3 ? R.peers.filter((q) => (q.category || 'Uncategorised') === catName) : R.peers;
    const nearest = [...peers].sort((x, y) => Math.abs(L(x.tvl_usd) - L(r.tvl_usd)) - Math.abs(L(y.tvl_usd) - L(r.tvl_usd))).slice(0, 5);
    const run = [
      ['TVL', '', usd(r.tvl_usd), 'snapshot figure'],
      [`Size curve`, '2', usd(b.size_usd), `10^(${V.a} + ${V.b} × ${L(r.tvl_usd).toFixed(2)})`],
      [`Category: ${esc(catName)}`, '3', '× ' + b.category.toFixed(3), b.category_n >= 3 ? `${b.category_n} priced peers, shrunk by ${b.category_n}/(${b.category_n}+${V.k})` : `${b.category_n} priced peers: under 3, no effect`],
      ...b.terms.map((t) => [esc(t.id), '4', '× ' + t.mult.toFixed(3), 'kept term']),
    ];
    $('#dbody').innerHTML = `
      <p class="eyebrow">Worked example · rank ${r.rank} of ${R.rows.length} · ${r.rank_range[0]}–${r.rank_range[1]} in 90% of resamples</p>
      <h2>${esc(r.name)}${r.watchlist ? ' <span class="wl">WATCHLIST</span>' : ''}</h2>
      <p class="sub">${esc(catName)} · ${r.chains.length} chain${r.chains.length === 1 ? '' : 's'} (${esc(r.chains.slice(0, 4).join(', '))}${r.chains.length > 4 ? '…' : ''}) · records no token · recomputed in this browser</p>
      <div class="facts"><div><span>TVL</span><b>${usd(r.tvl_usd)}</b></div><div><span>7-day TVL</span><b>${pct(r.change_7d)}</b></div><div><span>No token for</span><b>${age(r.months)}</b></div><div><span>Token odds</span><b>${Math.round(r.odds * 100)}%</b></div><div><span>If launched</span><b>${usd(r.launch_usd)}</b></div><div class="hot"><span>Implied value</span><b>${usd(r.implied_value_usd)}</b></div></div>
      <div class="two">
        <div><h3><span class="rn">6</span>How the figure is made</h3>
          <table class="sum"><tbody>${run.map(([a, n, v, e]) => `<tr><td>${n ? `<span class="rr">${n}</span>` : ''}${a}<small>${e}</small></td><td>${v}</td></tr>`).join('')}
            <tr class="sub"><td>= Value if a token launches<small>P25–P75 ${usd(r.low_usd / r.odds)} – ${usd(r.high_usd / r.odds)}</small></td><td>${usd(r.launch_usd)}</td></tr>
            <tr><td><span class="rr">5</span>Token odds<small>${O.kept.join(' · ')}; AUC ${O.auc}</small></td><td>× ${r.odds.toFixed(3)}</td></tr>
            <tr class="total"><td>= Implied value<small>band ${usd(r.low_usd)} – ${usd(r.high_usd)}</small></td><td>${usd(r.implied_value_usd)}</td></tr></tbody></table></div>
        <div><h3><span class="rn">2</span>On the size curve</h3>${scatter(r)}</div>
      </div>
      <h3><span class="rn">3</span>Nearest priced peers${peers.length < R.peers.length ? '' : ' (all categories)'}</h3>
      <table class="peers"><thead><tr><th>Peer</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Model, held out</th><th class="num">Miss</th></tr></thead><tbody>
        ${nearest.map((q) => { const m = q.held_out_usd / q.mcap_usd; return `<tr><td>${esc(q.name)}</td><td>${esc(q.category)}</td><td class="num">${usd(q.tvl_usd)}</td><td class="num">${usd(q.mcap_usd)}</td><td class="num">${usd(q.held_out_usd)}</td><td class="num">×${(m >= 1 ? m : 1 / m).toFixed(2)} ${m >= 1 ? 'over' : 'under'}</td></tr>`; }).join('')}</tbody></table>
      <h3><span class="rn">7</span>Farm plan: ${esc(p.kind)} on ${esc(p.chain)} <span class="v ${r.verdict}">${VERDICT[r.verdict]}</span></h3>
      <div class="chips"><span>At risk ${usd(B.ticket_usd)}</span><span>Fees ${usd(p.total_cost_usd)}</span><span class="hot">Payoff ${usd(p.payoff_usd)}</span><span>Net ${usd(p.payoff_usd - p.total_cost_usd)}</span><span>Hands-on ${(p.total_minutes / 60).toFixed(1)} h</span><span class="hot">Net/hour ${usd(p.per_hour_usd)}</span><span>Pays from ${usd(p.breakeven_ticket_usd)}</span></div>
      <table class="plan"><thead><tr><th>#</th><th>When</th><th>What to do</th><th class="num">Cost</th><th class="num">Time</th><th class="num">Tx</th></tr></thead><tbody>
        ${(p.table || []).map((s, i) => `<tr><td>${i + 1}</td><td>${esc(s.when)}</td><td class="what">${esc(s.what)}</td><td class="num">${usd(s.cost_usd)}</td><td class="num">${s.minutes} min</td><td class="num">${s.tx}</td></tr>`).join('')}
        <tr class="total"><td></td><td colspan="2">Total over ${B.hold_days} days</td><td class="num">${usd(p.total_cost_usd)}</td><td class="num">${p.total_minutes} min</td><td class="num">${(p.table || []).reduce((s, x) => s + x.tx, 0)}</td></tr></tbody></table>`;
    $('#detail').hidden = false;
    $('#scrim').hidden = false;
    writeHash();
  }
  function closeDetail() { state.p = ''; $('#detail').hidden = true; $('#scrim').hidden = true; writeHash(); }

  $('#ttbl tbody').innerHTML = [...R.peers].sort((a, b) => b.mcap_usd - a.mcap_usd).map((q) => { const m = q.held_out_usd / q.mcap_usd; return `<tr><td class="name">${esc(q.name)}</td><td>${esc(q.category)}</td><td class="num">${usd(q.tvl_usd)}</td><td class="num">${usd(q.mcap_usd)}</td><td class="num">${usd(q.held_out_usd)}</td><td class="num">×${(m >= 1 ? m : 1 / m).toFixed(2)}</td></tr>`; }).join('');

  // ---- wiring ----
  $('#filters').addEventListener('input', () => {
    for (const k of ['q', 'cat', 'chain', 'verdict', 'tvl']) state[k] = $('#' + k).value;
    state.wl = $('#wl').checked;
    state.up = $('#up').checked;
    renderBoard(); writeHash();
  });
  $('#reset').addEventListener('click', () => { Object.assign(state, FRESH); history.replaceState(null, '', '#'); readHash(); renderBoard(); });
  $('#tbl thead').addEventListener('click', (e) => {
    const k = e.target.closest('th')?.dataset.k;
    if (!k) return;
    if (state.sort === k) state.asc = !state.asc; else { state.sort = k; state.asc = ['rank', 'name'].includes(k); }
    renderBoard(); writeHash();
  });
  $('#tbl tbody').addEventListener('click', (e) => { const tr = e.target.closest('tr'); if (tr) openDetail(tr.dataset.slug); });
  $('#close').addEventListener('click', closeDetail);
  $('#scrim').addEventListener('click', closeDetail);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDetail(); });

  readHash();
  renderBoard();
  if (state.p) openDetail(state.p);
})();
