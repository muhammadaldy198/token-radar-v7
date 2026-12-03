'use strict';
// Firstlight Radar dashboard: renders window.RADAR (written by main.ts).
// Row tuple: [rank, slug, name, catIdx, tvl, change7d, ageDays, chains,
//   chainCount, watchlist, conditional, oddsPermille, expected,
//   verdict, capital, cost, minutes, netPerHour]
const D = window.RADAR;
const $ = (id) => document.getElementById(id);
const money = (v) => v >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B'
  : v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M'
  : v >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'K' : '$' + Math.round(v);
const full = (v) => '$' + Math.round(v).toLocaleString('en-US');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const ACTIONS = {
  'Dexs': 'provide liquidity in its deepest pool and route one real swap a week',
  'Lending': 'supply a blue-chip asset, borrow a small amount against it, repay monthly',
  'Yield': 'deposit into its main vault and let the position compound untouched',
  'Yield Aggregator': 'deposit into its flagship strategy vault and keep the receipt token',
  'Risk Curators': 'allocate to a curated vault it manages and hold through one rebalance',
  'Onchain Capital Allocator': 'deposit into its allocator vault on the chain with most TVL',
  'RWA': 'complete its onboarding, then hold its tokenised asset in your own wallet',
  'CDP': 'open a small collateral position and mint its stablecoin against it',
  'Derivatives': 'trade a small perpetual position weekly and keep margin posted',
  'Basis Trading': 'deposit into its basis vault and hold the hedged position',
  'Restaking': 'restake a modest amount through its operator set and delegate once',
  'Staking Pool': 'stake in its pool and claim rewards on a monthly cadence',
  'Chain': 'bridge a small amount in, transact weekly, keep a balance on-chain',
  'Payments': 'route real payments through it weekly from your own wallet',
  'Insurance': 'buy a small cover policy or underwrite its smallest risk pool',
  'Launchpad': 'join one launch allocation with a small ticket and hold the receipt',
  'Collateral Markets': 'supply collateral into its market and keep the position open',
  'CDP Manager': 'open a managed collateral position and keep its automation on',
  'Prediction Market': 'trade small positions in its liquid markets weekly',
  'Liquidity Manager': 'deposit into its managed liquidity vault and hold the receipt',
  'CeDeFi': 'deposit into its earn product and keep the balance through one cycle',
  'Leveraged Farming': 'open a small leveraged farm position and monitor liquidation monthly',
  'Farm': 'stake in its farm pool and compound rewards monthly',
  'Indexes': 'hold its index token in your own wallet through one rebalance',
  'Governance Incentives': 'lock a small amount for governance and vote once a month',
  'Uncollateralized Lending': 'supply to its credit pool and hold through one loan cycle',
  'Interest Rate Derivatives': 'trade a small rate position and keep margin posted',
  'Cross Chain Bridge': 'bridge a small amount across and back once a month',
};
function farmSteps(r) {
  const cat = D.cats[r[3]];
  const action = ACTIONS[cat] || 'use its core product with real funds and keep the position open';
  const chain = (r[7] || 'its main chain').split(', ')[0];
  const gasIn = 4 + Math.min(14, r[8] * 2);
  return [
    `Fund one wallet you control with ${full(r[14])} on ${chain}; one wallet only, no Sybil split. Cost ${full(gasIn)} gas, 25 min.`,
    `On ${r[2]}: ${action} with the ${full(r[14])}. Cost included above, 20 min to open.`,
    `Hold 8 weeks; one real transaction a week so the record shows use, not a parked deposit. Cost $2 a week ($16 total), 6 min each.`,
    'Monthly, check its official channels for a points or eligibility snapshot and confirm your wallet still qualifies. Cost $0, 10 min total.',
    'If a token launches, claim in the first window and sell into strength; if none in 8 weeks, withdraw and redeploy. Cost $5 gas, 15 min.',
  ];
}

function renderStrip() {
  const [total, token, aside, board, watchTotal, watchCovered] = D.lanes;
  $('asof').innerHTML = `Snapshot <b>${D.asOf}</b><br>watchlist floor ${money(D.floor)} TVL`;
  const cells = [
    [total, 'protocols in snapshot', ''],
    [token, 'token already recorded', ''],
    [aside, 'wrapped / staked / bridge set aside', ''],
    [board, 'pre-token on this board', 'hot'],
    [`${watchCovered}/${watchTotal}`, 'watchlist covered', 'hot'],
    [D.peers, 'clean priced peers fitted', ''],
  ];
  $('integrity').innerHTML = cells.map(([n, l, c]) =>
    `<div class="cell ${c}"><div class="n">${n}</div><div class="l">${l}</div></div>`).join('');
}

function renderMethod() {
  const v = D.value, o = D.odds;
  const vChips = v.trials.map((t) =>
    `<span class="chip ${t.kept ? 'kept' : 'dropped'}">${t.term}: LOO ×${t.loo.toFixed(2)} · walk ×${t.walk.toFixed(2)} — ${t.kept ? 'kept' : 'dropped'}</span>`).join('');
  const oChips = o.trials.map((t) =>
    `<span class="chip ${t.kept ? 'kept' : 'dropped'}">−${t.term}: fold ${t.fold.toFixed(3)} · walk ${t.walk.toFixed(3)}</span>`).join('');
  $('method').innerHTML = `
    <div><h2>Value model — tested held-out twice</h2>
      <p>log₁₀(mcap) on log₁₀(TVL), fitted on <b>${D.peers} clean priced peers</b>
      (own token priced; wrapped, staked, bridge, CEX and version forms excluded).
      Median error <b>×${v.loo.toFixed(2)} leave-one-out</b>, <b>×${v.walk.toFixed(2)} walk-forward</b>.
      Shuffled-TVL noise control: ×${v.noise.toFixed(2)} — the curve is signal, not fit.</p>
      <p>Optional terms kept only if they improve <b>both</b> blind tests:</p>
      <div class="trials">${vChips}</div></div>
    <div><h2>Odds model — peer record, same two tests</h2>
      <p>Logistic odds that a like protocol records a token, from TVL, age,
      7-day growth and category record (chains failed the two-test rule and was dropped).
      Log-loss <b>${o.fold.toFixed(3)} 5-fold</b>,
      <b>${o.walk.toFixed(3)} walk-forward</b>; base rate alone is worse on both.
      Dropping any term worsens both tests:</p>
      <div class="trials">${oChips}</div>
      <p>Ranked value = conditional launch value × odds. “Records no token”
      is DefiLlama’s record, never proof none exists.</p></div>`;
}

let selected = null;
function visibleRows() {
  const q = $('q').value.trim().toLowerCase();
  const cat = $('cat').value, verdict = $('verdict').value;
  const watchOnly = $('watch').checked, sort = $('sort').value;
  let rows = D.rows.filter((r) =>
    (!q || r[2].toLowerCase().includes(q) || r[1].includes(q))
    && (!cat || D.cats[r[3]] === cat)
    && (!verdict || r[13] === verdict)
    && (!watchOnly || r[9] === 1));
  const key = { rank: (r) => r[0], cond: (r) => -r[10], odds: (r) => -r[11],
    tvl: (r) => -r[4], net: (r) => -r[17] }[sort];
  rows = [...rows].sort((a, b) => key(a) - key(b));
  return rows;
}
function renderBoard() {
  const rows = visibleRows();
  $('count').textContent = `${rows.length} of ${D.rows.length} protocols`;
  $('rows').innerHTML = rows.map((r) => {
    const chg = r[5] === null ? '—'
      : `<span class="${r[5] >= 0 ? 'pos' : 'neg'}">${r[5] >= 0 ? '+' : ''}${r[5].toFixed(1)}%</span>`;
    return `<tr data-slug="${esc(r[1])}" class="${selected === r[1] ? 'sel' : ''}">
      <td class="r">${r[0]}</td>
      <td><span class="name">${esc(r[2])}</span> ${r[9] ? '<span class="watch">WATCHLIST</span>' : ''}
        <br><span class="slug">${esc(r[1])}</span> · <span class="cat">${esc(D.cats[r[3]])}</span></td>
      <td class="r">${money(r[4])}</td><td class="r">${chg}</td>
      <td class="r">${money(r[10])}</td><td class="r">${(r[11] / 10).toFixed(0)}%</td>
      <td class="r exp">${money(r[12])}</td>
      <td class="r">${r[17] >= 0 ? '' : '−'}$${Math.abs(r[17]).toFixed(0)}</td>
      <td><span class="badge b-${r[13]}">${r[13]}</span></td></tr>`;
  }).join('');
  for (const tr of $('rows').querySelectorAll('tr')) {
    tr.addEventListener('click', () => select(tr.dataset.slug));
  }
}
function select(slug) {
  selected = slug;
  const r = D.rows.find((x) => x[1] === slug) || D.rows[0];
  const loo = D.value.loo;
  const age = r[6] === null ? 'not recorded' : `${r[6].toLocaleString('en-US')} days tracked, no token recorded`;
  $('detail').innerHTML = `
    <h2>#${r[0]} ${esc(r[2])}</h2>
    <div class="meta">${esc(r[1])} · ${esc(D.cats[r[3]])} · ${esc(r[7] || '—')}${r[8] > 3 ? ` +${r[8] - 3} more chains` : ''}
      ${r[9] ? '· <span class="watch">WATCHLIST</span>' : ''}</div>
    <dl class="kv">
      <dt>TVL</dt><dd>${full(r[4])}</dd>
      <dt>7-day change</dt><dd>${r[5] === null ? 'not reported' : r[5].toFixed(2) + '%'}</dd>
      <dt>Age</dt><dd>${age}</dd>
      <dt>Conditional launch value</dt><dd>${full(r[10])}</dd>
      <dt>Range (LOO ×${loo.toFixed(2)})</dt><dd>${money(r[10] / loo)} – ${money(r[10] * loo)}</dd>
      <dt>Peer-record odds</dt><dd>${(r[11] / 10).toFixed(1)}%</dd>
      <dt>Expected value</dt><dd>${full(r[12])}</dd>
    </dl>
    <div class="bar"><i style="width:${(r[11] / 10).toFixed(0)}%"></i></div>
    <h3>Farm plan — <span class="badge b-${r[13]}">${r[13]}</span></h3>
    <dl class="kv">
      <dt>Capital</dt><dd>${full(r[14])}</dd>
      <dt>Total cost</dt><dd>${full(r[15])}</dd>
      <dt>Total time</dt><dd>${r[16]} min over 8 weeks</dd>
      <dt>Net per hour</dt><dd>${r[17] < 0 ? '−' : ''}$${Math.abs(r[17]).toFixed(2)}</dd>
    </dl>
    <ol class="steps">${farmSteps(r).map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    <p class="note">Assumptions, stated: a launch allocates 5% of conditional value to
    early users; farmed capital totals 5% of TVL; your share is capital over that,
    weighted by the odds above. FARM ≥ $15/h net, THIN ≥ $5/h, else SKIP.</p>`;
  renderBoard();
}

function init() {
  renderStrip();
  renderMethod();
  const catSel = $('cat');
  for (const c of D.cats) {
    const opt = document.createElement('option');
    opt.value = c; opt.textContent = c;
    catSel.appendChild(opt);
  }
  const params = new URLSearchParams(location.search);
  if (params.get('verdict')) $('verdict').value = params.get('verdict');
  if (params.get('cat')) $('cat').value = params.get('cat');
  if (params.get('watch')) $('watch').checked = true;
  for (const id of ['q', 'cat', 'verdict', 'watch', 'sort']) {
    $(id).addEventListener('input', renderBoard);
  }
  $('foot').textContent =
    `Board: all ${D.rows.length} protocols that record no token and are not a wrapped, staked, `
    + `bridged or exchange product of one that trades — the ${D.lanes[4]}-protocol watchlist `
    + `(TVL ≥ ${money(D.floor)}) plus ${D.rows.length - D.lanes[4]} below the floor. `
    + 'Implied value is this entry’s own claim from the sealed snapshot, not a prediction '
    + 'that a token will launch. Farming carries smart-contract and market risk; '
    + 'never farm with funds you cannot lose.';
  const firstVisible = visibleRows()[0];
  select(params.get('detail') || (firstVisible ? firstVisible[1] : D.rows[0][1]));
}
init();
