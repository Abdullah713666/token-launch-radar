// Pre-Token Radar page. Reads window.RADAR (written by main.ts into data.js) and renders, on one sheet:
// the numbered rules (the model, stated once), the board (sortable, filterable, each row's value drawn as
// a "core sample" of the layers that built it), a worked example per protocol, and two appendices.
// State lives in the URL hash (#cat=Lending&wl=1&p=slug) so any view can be linked or captured.
(function () {
  'use strict';
  const R = window.RADAR;
  const M = R.model;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function usd(x) {
    if (x == null) return '–';
    const a = Math.abs(x);
    if (a >= 1e9) return '$' + (x / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (x / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (x / 1e3).toFixed(1) + 'k';
    if (a >= 10) return '$' + Math.round(x);
    return '$' + x.toFixed(2);
  }
  const pct = (x) => (x == null ? '–' : Math.abs(x) < 0.05 ? '0.0%' : `<span class="${x > 0 ? 'up' : 'dn'}">${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}%</span>`);
  const age = (m) => (m == null ? '?' : m >= 12 ? (m / 12).toFixed(1) + ' y' : Math.round(m) + ' mo');
  const mult = (x) => `<span class="${x > 1.0005 ? 'up' : x < 0.9995 ? 'dn' : ''}">× ${x.toFixed(3)}</span>`;
  const VERDICT = { farm: 'Farm', marginal: 'Marginal', skip: 'Needs size' };

  for (const r of R.rows) {
    r.months = r.value.months_untokened;
    r.payoff = r.plan.payoff_usd;
    r.breakeven = r.plan.breakeven_ticket_usd;
    r.verdict = r.plan.verdict;
    r.band = r.value.high_usd / r.value.low_usd;
    r.spread = r.rank_range[1] - r.rank_range[0];
  }
  const E = R.evidence;
  const odds = (x) => `<span class="odds"><i style="width:${Math.round(x * 100)}%"></i></span>${Math.round(x * 100)}%`;

  // ---- the core sample scale: log10 dollars across every row's base, range and value ----
  const L = Math.log10;
  let lo = Infinity, hi = -Infinity;
  for (const r of R.rows) {
    const v = r.value;
    lo = Math.min(lo, L(v.low_usd), L(v.base_usd), L(r.implied_value_usd));
    hi = Math.max(hi, L(v.high_usd), L(v.base_usd), L(r.implied_value_usd));
  }
  lo = Math.floor(lo * 2) / 2 - 0.25;
  const X = (lg) => ((lg - lo) / (hi - lo)) * 100;

  /** The value as layers: peer-curve base (ink), then each multiplier as a teal gain or a hatched red loss. */
  function core(r) {
    const v = r.value;
    let cur = L(v.base_usd);
    let html = `<i class="shadow" style="left:${X(L(v.low_usd))}%;width:${X(L(v.high_usd)) - X(L(v.low_usd))}%"></i>`;
    html += `<i class="seg base" style="left:0;width:${X(cur)}%"></i>`;
    for (const m of [v.category_mult, v.momentum_mult, v.time_mult]) {
      const next = cur + L(m);
      const a = Math.min(cur, next), b = Math.max(cur, next);
      if (b - a > 1e-6) html += `<i class="seg ${next > cur ? 'gain' : 'loss'}" style="left:${X(a)}%;width:${Math.max(X(b) - X(a), 0.6)}%"></i>`;
      cur = next;
    }
    html += `<i class="pin" style="left:calc(${X(L(r.implied_value_usd))}% - 1px)"></i>`;
    return `<div class="core" title="${usd(v.base_usd)} base → ${usd(r.implied_value_usd)}; peer range ${usd(v.low_usd)} – ${usd(v.high_usd)}">${html}</div>`;
  }

  // ---- the rules ----
  const covered = R.rows.filter((r) => r.watchlist).length;
  $('#edition').textContent = `DefiLlama snapshot of ${R.as_of} · ${R.counts.protocols} protocols read`;
  // Each rule: a title, one plain sentence, and at most one formula set apart in mustard.
  const rules = [
    ['The board', `<em>${R.counts.board}</em> pre-token protocols, ranked by value. Watchlist <em>${covered}/${R.counts.watchlist}</em> covered, marked <span class="wdot"></span>.`, ''],
    ['Peer curve', `Priced from the <em>${R.counts.peers}</em> protocols whose token trades.`, `log mcap = ${M.a} + ${M.b} · log TVL`],
    ['Category', 'Its category’s premium or discount to that curve.', 'shrunk by n / (n + 4)'],
    ['Momentum', 'Money arriving this week lifts the value.', '× exp(7d change / 100)'],
    ['Time', 'Years of TVL with no token prove the base.', '× 0.80 → 1.10'],
    ['Payoff', `Your share of ${M.user_share * 100}% of supply, per $1k held ${M.hold_days} days.`, ''],
    ['Verdict', `<span class="v farm">Farm</span> clears $25/h. <span class="v marginal">Marginal</span> covers fees. <span class="v skip">Needs size</span> needs more capital.`, ''],
    ['Launch odds', 'How much it looks like the protocols that already launched. Shown, never priced in.', `logistic · AUC ${E.odds.auc.toFixed(2)}`],
    ['Rank range', `Its rank across ${E.ranks.resamples} resampled peer sets, 5th to 95th percentile.`, ''],
  ];
  $('#rulelist').innerHTML = rules.map(([t, d, f], i) => `<li><span class="rn">${i + 1}</span><div><b>${t}</b><p>${d}</p>${f ? `<code>${f}</code>` : ''}</div></li>`).join('') +
    `<li class="key"><span></span><div><b>Reading a bar</b><p><i class="k ink"></i>base <i class="k gain"></i>lift <i class="k loss"></i>cut <i class="k pin"></i>value <i class="k shade"></i>peer range</p></div></li>`;

  // ---- the proof: the peer curve drawn, and the three tests of it ----
  function proof() {
    const W = 300, H = 112, P = 6;
    const xs = R.trading.map((t) => L(t.tvl_usd)), ys = R.trading.map((t) => L(t.mcap_usd));
    const x0 = Math.floor(Math.min(...xs, ...R.rows.map((r) => L(r.tvl_usd)))), x1 = Math.ceil(Math.max(...xs));
    const y0 = Math.floor(Math.min(...ys)), y1 = Math.ceil(Math.max(...ys));
    const sx = (v) => P + ((v - x0) / (x1 - x0)) * (W - 2 * P), sy = (v) => H - 14 - ((v - y0) / (y1 - y0)) * (H - 22);
    let g = '';
    for (let t = x0; t <= x1; t++) g += `<line class="grid" x1="${sx(t)}" x2="${sx(t)}" y1="2" y2="${H - 14}"/><text x="${sx(t)}" y="${H - 2}" text-anchor="middle">${(t >= 12 ? '$' + 10 ** (t - 12) + 'T' : usd(10 ** t).replace('.00', '').replace('.0', ''))}</text>`;
    g += R.rows.map((r) => `<line class="rug" x1="${sx(L(r.tvl_usd)).toFixed(1)}" x2="${sx(L(r.tvl_usd)).toFixed(1)}" y1="${H - 19}" y2="${H - 14}"/>`).join('');
    g += R.trading.map((t, i) => `<circle cx="${sx(xs[i]).toFixed(1)}" cy="${sy(ys[i]).toFixed(1)}" r="2.6"/>`).join('');
    const ya = (x) => M.a + M.b * x;
    g += `<line class="fit" x1="${sx(x0)}" y1="${sy(ya(x0))}" x2="${sx(x1)}" y2="${sy(ya(x1))}"/>`;
    const L1 = E.loo;
    const card = (n, big, small, note) => `<div class="stat"><span class="rr">${n}</span><b>${big}</b><span>${small}</span><em>${note}</em></div>`;
    $('#proof').innerHTML = `
      <figure class="scatter"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Priced peers: market cap against TVL, with the fitted curve">${g}</svg>
        <figcaption><i class="k dot"></i>${R.counts.peers} priced peers <i class="k fitk"></i>curve <i class="k rugk"></i>board TVLs</figcaption></figure>
      ${card(2, '×' + L1.median_x.toFixed(1), 'typical miss, held out', `naive rule: ×${L1.base_median_x.toFixed(1)}`)}
      ${card(2, Math.round(L1.within_3x * 100) + '%', 'priced within 3×', `rank corr. ${L1.spearman.toFixed(2)}, TVL alone ${L1.base_spearman.toFixed(2)}`)}
      ${card(8, E.odds.auc.toFixed(2), 'launch-odds AUC', `${E.odds.folds}-fold, ${E.odds.n} protocols, ${E.odds.launched} launched`)}
      ${card(9, R.rows.filter((r) => r.rank_range[1] <= 50).length, 'sure top-50 picks', `top 50 in 95% of ${E.ranks.resamples} resamples`)}`;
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
  const TEXT_KEYS = ['q', 'cat', 'chain', 'verdict', 'tvl', 'sort', 'p'];

  function readHash() {
    const h = new URLSearchParams(location.hash.slice(1));
    for (const k of TEXT_KEYS) if (h.has(k)) state[k] = h.get(k);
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
    const q = state.q.trim().toLowerCase();
    const min = Number(state.tvl);
    const rows = R.rows.filter((r) =>
      (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q) || r.chains.some((c) => c.toLowerCase().includes(q))) &&
      (!state.cat || (r.category || 'Uncategorised') === state.cat) &&
      (!state.chain || r.chains.includes(state.chain)) &&
      (!state.verdict || r.verdict === state.verdict) &&
      r.tvl_usd >= min && (!state.wl || r.watchlist) && (!state.up || (r.change_7d ?? 0) > 0));
    const k = state.sort;
    const dir = state.asc ? 1 : -1;
    rows.sort((a, b) => {
      const x = a[k], y = b[k];
      if (x == null && y == null) return a.rank - b.rank;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir || a.rank - b.rank;
    });
    return rows;
  }

  function renderBoard() {
    const rows = visible();
    const parts = [];
    if (state.cat) parts.push(state.cat);
    if (state.chain) parts.push('on ' + state.chain);
    if (state.wl) parts.push('watchlist');
    if (state.up) parts.push('TVL rising');
    if (state.verdict) parts.push(VERDICT[state.verdict]);
    $('#count').textContent = `${rows.length} of ${R.rows.length} shown${parts.length ? ' · ' + parts.join(' · ') : ''}`;
    document.querySelectorAll('#tbl th').forEach((th) => {
      th.classList.toggle('sorted', th.dataset.k === state.sort);
      th.classList.toggle('asc', th.dataset.k === state.sort && state.asc);
    });
    $('#tbl tbody').innerHTML = rows.map((r) => `<tr data-slug="${esc(r.slug)}">
        <td class="num rank">${r.rank}</td>
        <td class="num rng">${r.rank_range[0]}–${r.rank_range[1]}</td>
        <td class="name">${r.watchlist ? '<span class="wdot" title="On the watchlist"></span>' : '<span class="wgap"></span>'}<span class="clip" title="${esc(r.name)}">${esc(r.name)}</span></td>
        <td class="cat"><span class="clip" title="${esc(r.category || 'Uncategorised')}">${esc(r.category || 'Uncategorised')}</span></td>
        <td class="num">${usd(r.tvl_usd)}</td>
        <td class="num">${pct(r.change_7d)}</td>
        <td class="num">${age(r.months)}</td>
        <td class="num val">${usd(r.implied_value_usd)}</td>
        <td>${core(r)}</td>
        <td class="num">${usd(r.payoff)}</td>
        <td><span class="v ${r.verdict}">${VERDICT[r.verdict]}</span></td>
        <td class="num">${odds(r.launch_odds)}</td>
      </tr>`).join('');
  }

  /** One farm step: its lead word ("Fund", "Enter"...) as a run-in head, and every dollar figure or duration in bold. */
  function step(s) {
    const at = s.indexOf(': ');
    const head = at > 0 && at < 40 ? s.slice(0, at) : '';
    const body = esc(head ? s.slice(at + 2) : s)
      .replace(/\$[\d,.]+[kMB]?|\b\d+(?:\.\d+)? (?:min|h|days)\b/g, (m) => `<strong>${m}</strong>`);
    return `<li>${head ? `<b>${esc(head)}</b> ` : ''}${body}</li>`;
  }

  // ---- the worked example ----
  function openDetail(slug) {
    const r = R.rows.find((x) => x.slug === slug);
    if (!r) return closeDetail();
    state.p = slug;
    const v = r.value, p = r.plan;
    const catName = r.category || 'Uncategorised';
    const cat = M.categories[catName];
    $('#dbody').innerHTML = `
      <p class="eyebrow">Worked example · rank ${r.rank} of ${R.rows.length}</p>
      <h2>${esc(r.name)}</h2>
      <p class="sub">${esc(catName)} · ${r.chains.length} chain${r.chains.length === 1 ? '' : 's'} · records no token${r.watchlist ? ' · on the watchlist' : ''}</p>
      <div class="facts">
        <div><span>TVL</span><b>${usd(r.tvl_usd)}</b></div>
        <div><span>7-day TVL</span><b>${pct(r.change_7d)}</b></div>
        <div><span>Tracked, no token</span><b>${age(v.months_untokened)}</b></div>
        <div><span>Implied value</span><b>${usd(r.implied_value_usd)}</b></div>
      </div>
      <p class="trust"><span><span class="rr">9</span> Rank ${r.rank_range[0]}–${r.rank_range[1]} in 90% of resamples${r.spread <= 10 ? ': pinned down' : r.spread >= 60 ? ': decided by a few peers' : ''}</span>
        <span><span class="rr">8</span> Launch odds <b>${Math.round(r.launch_odds * 100)}%</b>${r.launch_odds >= 0.6 ? ': looks like protocols that launched' : r.launch_odds < 0.3 ? ': unlike protocols that launched' : ''}</span></p>
      <h3><span class="rn">2</span>The value, rule by rule</h3>
      <table class="sum"><tbody>
        <tr><td><span class="rr">2</span>Peer curve at ${usd(r.tvl_usd)}: 10^(${M.a} + ${M.b} × ${L(r.tvl_usd).toFixed(2)})</td><td>${usd(v.base_usd)}</td></tr>
        <tr><td><span class="rr">3</span>${esc(catName)}: ${cat && cat.n >= 3 ? cat.n + ' priced peers' : 'under 3 priced peers, so none'}</td><td>${mult(v.category_mult)}</td></tr>
        <tr><td><span class="rr">4</span>Momentum: exp(${r.change_7d == null ? '0, unreported' : Math.max(-30, Math.min(30, r.change_7d)).toFixed(1)} / 100)</td><td>${mult(v.momentum_mult)}</td></tr>
        <tr><td><span class="rr">5</span>Time: ${v.months_untokened == null ? 'listing date unknown, counted as 12 months' : v.months_untokened.toFixed(1) + ' months with no token'}</td><td>${mult(v.time_mult)}</td></tr>
        <tr class="total"><td>Implied value (peer range ${usd(v.low_usd)} – ${usd(v.high_usd)})</td><td>${usd(r.implied_value_usd)}</td></tr>
      </tbody></table>
      <h3><span class="rn">3</span>Nearest priced peers${cat && cat.n >= 3 ? ' in ' + esc(catName) : ''}</h3>
      <table class="peers"><thead><tr><th>Peer</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Mcap / TVL</th></tr></thead><tbody>
        ${v.peers.map((q) => `<tr><td>${esc(q.name)}</td><td class="num">${usd(q.tvl_usd)}</td><td class="num">${usd(q.mcap_usd)}</td><td class="num">${q.ratio.toFixed(2)}×</td></tr>`).join('')}
      </tbody></table>
      <h3><span class="rn">6</span>How to farm it: ${esc(p.kind)} on ${esc(p.chain)} <span class="v ${p.verdict}">${VERDICT[p.verdict]}</span></h3>
      <div class="chips">
        <span>Setup ${usd(p.setup_cost_usd)} · ${p.setup_minutes} min</span>
        <span>${M.hold_days} days: ${usd(p.total_cost_usd)} · ${(p.total_minutes / 60).toFixed(1)} h</span>
        <span class="hot">Payoff ${usd(p.payoff_usd)} per $1k</span>
        <span>Pays from ${usd(p.breakeven_ticket_usd)}</span>
      </div>
      <ol class="steps">${r.farm_steps.map(step).join('')}</ol>`;
    $('#detail').hidden = false;
    $('#scrim').hidden = false;
    writeHash();
  }
  function closeDetail() {
    state.p = '';
    $('#detail').hidden = true;
    $('#scrim').hidden = true;
    writeHash();
  }

  function renderAppendices() {
    $('#ttbl tbody').innerHTML = R.trading.map((t) => `<tr><td class="name">${esc(t.name)}</td><td>${esc(t.symbol)}</td><td>${esc(t.category)}</td>
      <td class="num">${usd(t.tvl_usd)}</td><td class="num">${usd(t.mcap_usd)}</td><td class="num">${t.ratio.toFixed(2)}×</td><td class="num">${pct(t.change_7d)}</td></tr>`).join('');
    $('#atbl tbody').innerHTML = R.set_aside.map((t) => `<tr><td class="name">${esc(t.name)}</td><td>${esc(t.category)}</td><td class="num">${usd(t.tvl_usd)}</td><td>${esc(t.reason)}</td></tr>`).join('');
  }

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
    if (state.sort === k) state.asc = !state.asc; else { state.sort = k; state.asc = ['rank', 'spread', 'name', 'category', 'verdict'].includes(k); }
    renderBoard(); writeHash();
  });
  $('#tbl tbody').addEventListener('click', (e) => { const tr = e.target.closest('tr'); if (tr) openDetail(tr.dataset.slug); });
  $('#close').addEventListener('click', closeDetail);
  $('#scrim').addEventListener('click', closeDetail);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDetail(); });

  proof();
  readHash();
  renderBoard();
  renderAppendices();
  if (state.p) openDetail(state.p);
})();
