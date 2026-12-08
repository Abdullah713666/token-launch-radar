// Pre-Token Radar page. Reads window.RADAR (written by main.ts into data.js) and renders the board,
// its filters and sorting, a detail drawer per protocol, and the trading / set-aside / model tabs.
// State lives in the URL hash (#cat=Lending&wl=1&p=slug) so any view can be linked or captured.
(function () {
  'use strict';
  const R = window.RADAR;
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
  const pct = (x) => (x == null ? '<span class="muted">–</span>' : `<span class="${x >= 0 ? 'up' : 'dn'}">${x >= 0 ? '+' : ''}${x.toFixed(1)}%</span>`);
  const months = (m) => (m == null ? '<span class="muted">unknown</span>' : m >= 12 ? (m / 12).toFixed(1) + ' y' : Math.round(m) + ' mo');

  // Derived fields the table sorts on.
  for (const r of R.rows) {
    r.months = r.value.months_untokened;
    r.payoff = r.plan.payoff_usd;
    r.cost = r.plan.total_cost_usd;
    r.chain = r.plan.chain;
    r.band = r.value.high_usd / r.value.low_usd;
    r.breakeven = r.plan.breakeven_ticket_usd;
    r.verdict = r.plan.verdict;
  }
  const VERDICT = { farm: ['Farm', 'up'], marginal: ['Marginal', 'amb'], skip: ['Needs size', 'muted'] };
  const maxHigh = Math.max(...R.rows.map((r) => r.value.high_usd));
  const logMax = Math.log10(maxHigh);
  const logMin = Math.log10(Math.min(...R.rows.map((r) => r.value.low_usd)));
  const xpos = (v) => ((Math.log10(v) - logMin) / (logMax - logMin)) * 100;

  // ---- header ----
  $('#sub').textContent = `${R.source.replace(/,.*/, '')} snapshot of ${R.as_of} · ${R.counts.protocols} protocols read · values are this board's claim, not a forecast`;
  const covered = R.rows.filter((r) => r.watchlist).length;
  $('#stats').innerHTML = [
    [R.counts.board, 'pre-token ranked'],
    [`${covered}/${R.counts.watchlist}`, 'watchlist covered', covered === R.counts.watchlist],
    [R.counts.peers, 'priced peers'],
    [R.counts.trading, 'already trade'],
    [R.counts.set_aside, 'set aside'],
  ].map(([b, s, ok]) => `<div class="stat${ok ? ' ok' : ''}"><b>${b}</b><span>${s}</span></div>`).join('');

  // ---- filters ----
  const cats = [...new Set(R.rows.map((r) => r.category || 'Uncategorised'))].sort();
  const chainCount = {};
  for (const r of R.rows) for (const c of r.chains) chainCount[c] = (chainCount[c] || 0) + 1;
  const chains = Object.keys(chainCount).sort((a, b) => chainCount[b] - chainCount[a] || a.localeCompare(b));
  $('#cat').insertAdjacentHTML('beforeend', cats.map((c) => `<option>${esc(c)}</option>`).join(''));
  $('#chain').insertAdjacentHTML('beforeend', chains.map((c) => `<option value="${esc(c)}">${esc(c)} (${chainCount[c]})</option>`).join(''));

  const state = { q: '', cat: '', chain: '', verdict: '', tvl: '0', wl: false, up: false, sort: 'rank', asc: true, p: '', tab: 'board' };

  function readHash() {
    const h = new URLSearchParams(location.hash.slice(1));
    for (const k of ['q', 'cat', 'chain', 'verdict', 'tvl', 'sort', 'p', 'tab']) if (h.has(k)) state[k] = h.get(k);
    for (const k of ['wl', 'up']) state[k] = h.get(k) === '1';
    if (h.has('asc')) state.asc = h.get('asc') === '1';
    $('#q').value = state.q; $('#cat').value = state.cat; $('#chain').value = state.chain; $('#verdict').value = state.verdict;
    $('#tvl').value = state.tvl; $('#wl').checked = state.wl; $('#up').checked = state.up;
  }
  function writeHash() {
    const h = new URLSearchParams();
    for (const k of ['q', 'cat', 'chain', 'verdict', 'p']) if (state[k]) h.set(k, state[k]);
    if (state.tvl !== '0') h.set('tvl', state.tvl);
    if (state.wl) h.set('wl', '1');
    if (state.up) h.set('up', '1');
    if (state.sort !== 'rank') { h.set('sort', state.sort); h.set('asc', state.asc ? '1' : '0'); }
    if (state.tab !== 'board') h.set('tab', state.tab);
    history.replaceState(null, '', '#' + h.toString());
  }

  function visible() {
    const q = state.q.trim().toLowerCase();
    const min = Number(state.tvl);
    const rows = R.rows.filter((r) =>
      (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q) || r.chains.some((c) => c.toLowerCase().includes(q))) &&
      (!state.cat || (r.category || 'Uncategorised') === state.cat) &&
      (!state.chain || r.chains.includes(state.chain)) &&
      r.tvl_usd >= min && (!state.wl || r.watchlist) && (!state.up || (r.change_7d ?? 0) > 0) &&
      (!state.verdict || r.verdict === state.verdict));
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
    $('#count').textContent = `${rows.length} of ${R.rows.length} shown`;
    document.querySelectorAll('#tbl th').forEach((th) => {
      th.classList.toggle('sorted', th.dataset.k === state.sort);
      th.classList.toggle('asc', th.dataset.k === state.sort && state.asc);
    });
    $('#tbl tbody').innerHTML = rows.map((r) => {
      const v = r.value;
      return `<tr data-slug="${esc(r.slug)}">
        <td class="num muted">${r.rank}</td>
        <td class="name">${esc(r.name)}${r.watchlist ? '<span class="tag wl">WATCH</span>' : ''}</td>
        <td>${esc(r.category || 'Uncategorised')}</td>
        <td class="num">${usd(r.tvl_usd)}</td>
        <td class="num">${pct(r.change_7d)}</td>
        <td class="num">${months(r.months)}</td>
        <td class="num val">${usd(r.implied_value_usd)}</td>
        <td><div class="band" title="${usd(v.low_usd)} – ${usd(v.high_usd)}"><i style="left:${xpos(v.low_usd)}%;right:${100 - xpos(v.high_usd)}%"></i><b style="left:calc(${xpos(r.implied_value_usd)}% - 1px)"></b></div></td>
        <td class="num">${usd(r.payoff)}</td>
        <td class="num">${usd(r.cost)}</td>
        <td class="num">${usd(r.breakeven)}</td>
        <td class="${VERDICT[r.verdict][1]}">${VERDICT[r.verdict][0]}</td>
        <td>${esc(r.chain)}</td>
      </tr>`;
    }).join('');
  }

  // ---- detail drawer ----
  function openDetail(slug) {
    const r = R.rows.find((x) => x.slug === slug);
    if (!r) return closeDetail();
    state.p = slug;
    const v = r.value, p = r.plan;
    const catName = r.category || 'Uncategorised';
    const cat = R.model.categories[catName];
    $('#dbody').innerHTML = `
      <p class="muted">Rank ${r.rank} of ${R.rows.length} · ${esc(catName)} · ${r.chains.length} chain${r.chains.length === 1 ? '' : 's'}</p>
      <h2>${esc(r.name)} <span class="tag pt">PRE-TOKEN</span>${r.watchlist ? '<span class="tag wl">WATCHLIST</span>' : ''}</h2>
      <div class="kv">
        <div><span>Implied value</span><b style="color:var(--value)">${usd(r.implied_value_usd)}</b></div>
        <div><span>TVL</span><b>${usd(r.tvl_usd)}</b></div>
        <div><span>7-day TVL</span><b>${pct(r.change_7d)}</b></div>
        <div><span>Tracked, no token</span><b>${months(v.months_untokened)}</b></div>
      </div>
      <h3>How the value is built</h3>
      <div class="chain">
        <div><span>Peer curve at ${usd(r.tvl_usd)} TVL: 10^(${R.model.a} + ${R.model.b} × log TVL)</span><b>${usd(v.base_usd)}</b></div>
        <div><span>× ${esc(catName)} multiple (${cat && cat.n >= 3 ? cat.n + ' priced peers, shrunk' : 'under 3 peers: none applied'})</span><b>× ${v.category_mult.toFixed(3)}</b></div>
        <div><span>× momentum, exp(7d change / 100), clamped ±30%</span><b>× ${v.momentum_mult.toFixed(3)}</b></div>
        <div><span>× time without a token (${v.months_untokened == null ? 'listing date unknown: counted as 1 year' : months(v.months_untokened)})</span><b>× ${v.time_mult.toFixed(3)}</b></div>
        <div class="total"><span>Implied value · peer range ${usd(v.low_usd)} – ${usd(v.high_usd)}</span><b>${usd(r.implied_value_usd)}</b></div>
      </div>
      <h3>Nearest priced peers${cat && cat.n >= 3 ? ' in ' + esc(catName) : ''}</h3>
      <table class="peers"><thead><tr><th>Peer</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Mcap / TVL</th></tr></thead><tbody>
        ${v.peers.map((q) => `<tr><td>${esc(q.name)}</td><td class="num">${usd(q.tvl_usd)}</td><td class="num">${usd(q.mcap_usd)}</td><td class="num">${q.ratio.toFixed(2)}×</td></tr>`).join('')}
      </tbody></table>
      <h3>Farm plan · ${esc(p.kind)} on ${esc(p.chain)}</h3>
      <div class="costs">
        <span>Setup ${usd(p.setup_cost_usd)} · ${p.setup_minutes} min</span>
        <span>${R.model.hold_days}-day total ${usd(p.total_cost_usd)} · ${(p.total_minutes / 60).toFixed(1)} h</span>
        <span>Worth ${usd(p.payoff_usd)} per $1k if it launches here</span>
        <span class="${VERDICT[p.verdict][1]}">${VERDICT[p.verdict][0]} · pays from ${usd(p.breakeven_ticket_usd)}</span>
        <span>${usd(p.per_hour_usd)} / hour of your time</span>
      </div>
      <ol class="steps">${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
      <h3>Chains</h3><p class="muted">${r.chains.map(esc).join(' · ')}</p>`;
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

  // ---- other tabs ----
  function renderTrading() {
    $('#ttbl tbody').innerHTML = R.trading.map((t) => `<tr><td class="name">${esc(t.name)}</td><td>${esc(t.symbol)}</td><td>${esc(t.category)}</td>
      <td class="num">${usd(t.tvl_usd)}</td><td class="num">${usd(t.mcap_usd)}</td><td class="num">${t.ratio.toFixed(2)}×</td><td class="num">${pct(t.change_7d)}</td></tr>`).join('');
    $('#atbl tbody').innerHTML = R.set_aside.map((t) => `<tr><td class="name">${esc(t.name)}</td><td>${esc(t.category)}</td><td class="num">${usd(t.tvl_usd)}</td><td class="muted">${esc(t.reason)}</td></tr>`).join('');
  }
  function renderModel() {
    const m = R.model;
    const cats = Object.entries(m.categories).filter(([k, c]) => k !== '*' && c.n >= 3).sort((a, b) => b[1].mult - a[1].mult);
    $('#modeltext').innerHTML = `
      <h2>How values are set</h2>
      <p>Every value comes from the snapshot's own figures. No protocol is named in the model.</p>
      <ol>
        <li><b>Peer curve.</b> The ${R.counts.peers} protocols whose own token trades (exchanges, bridges and staking wrappers left out) give a Theil–Sen line of log market cap on log TVL: <code>log10(mcap) = ${m.a} + ${m.b} × log10(TVL)</code>. A slope under 1 means a token's value grows slower than its TVL: a $1B protocol is not worth ten $100M ones.</li>
        <li><b>Category multiple.</b> Each category's median distance from that line, shrunk toward zero by n / (n + 4) and dropped under 3 peers.</li>
        <li><b>Momentum.</b> exp(7-day TVL change / 100), the change clamped to ±30%.</li>
        <li><b>Time without a token.</b> 0.8 + 0.1 × log2(1 + months / 6), from 0.80 when new to 1.10 at 3.5 years: TVL held for years with no token is a proven base.</li>
        <li><b>Range.</b> The same value at the category's 25th and 75th percentile distances: where its peers actually trade.</li>
      </ol>
      <p>Farm plans assume a $${m.ticket_usd.toLocaleString('en-US')} ticket on the cheapest of the protocol's three main chains, held ${m.hold_days} days. The payoff is ${m.user_share * 100}% of the implied value shared by TVL; fees use typical per-chain transaction costs.</p>
      <h3>Category multiples in use</h3>
      <table><thead><tr><th>Category</th><th class="num">Peers</th><th class="num">Multiple</th></tr></thead><tbody>
      ${cats.map(([k, c]) => `<tr><td>${esc(k)}</td><td class="num">${c.n}</td><td class="num">× ${c.mult.toFixed(3)}</td></tr>`).join('')}</tbody></table>`;
  }

  function setTab(t) {
    state.tab = t;
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('on', p.id === t));
    writeHash();
  }

  // ---- wiring ----
  $('#filters').addEventListener('input', () => {
    state.q = $('#q').value; state.cat = $('#cat').value; state.chain = $('#chain').value; state.verdict = $('#verdict').value;
    state.tvl = $('#tvl').value; state.wl = $('#wl').checked; state.up = $('#up').checked;
    renderBoard(); writeHash();
  });
  $('#reset').addEventListener('click', () => { location.hash = ''; Object.assign(state, { q: '', cat: '', chain: '', verdict: '', tvl: '0', wl: false, up: false, sort: 'rank', asc: true }); readHash(); renderBoard(); writeHash(); });
  $('#tbl thead').addEventListener('click', (e) => {
    const k = e.target.closest('th')?.dataset.k;
    if (!k) return;
    if (state.sort === k) state.asc = !state.asc; else { state.sort = k; state.asc = ['rank', 'name', 'category', 'chain'].includes(k); }
    renderBoard(); writeHash();
  });
  $('#tbl tbody').addEventListener('click', (e) => { const tr = e.target.closest('tr'); if (tr) openDetail(tr.dataset.slug); });
  $('#close').addEventListener('click', closeDetail);
  $('#scrim').addEventListener('click', closeDetail);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDetail(); });
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));

  readHash();
  renderBoard();
  renderTrading();
  renderModel();
  setTab(state.tab);
  if (state.p) openDetail(state.p);
})();
