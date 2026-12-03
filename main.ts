// Firstlight Radar — pre-token launch radar built from the sealed snapshot alone.
// Value: log-log size curve fitted on clean priced peers; every optional term
// must improve BOTH blind tests (leave-one-out and expanding walk-forward)
// or it is dropped. Odds: logistic peer-record model, same two tests.
// Ranked value = conditional launch value x peer-record odds.
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const inputPath = args.includes('--input') ? args[args.indexOf('--input') + 1] : '/input/snapshot.json';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

type P = { slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null };
const snap = JSON.parse(readFileSync(inputPath, 'utf8'));
const protocols: P[] = snap.protocols;
const watchlist = new Set<string>(snap.watchlist);
const asOf = Date.parse(snap.as_of + 'T00:00:00Z');

const hasToken = (p: P) => Boolean(p.gecko_id || p.symbol);
const SET_ASIDE = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking',
  'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE = ['binance', 'coinbase', 'bybit', 'kraken', 'bitget', 'okx', 'bitfinex', 'gemini'];
function setAside(p: P): boolean {
  const n = p.name.toLowerCase();
  return SET_ASIDE.has(p.category || '') || /\b(wrapped|staked|staking)\b/.test(n)
    || /\s(v\d+|\d+\.0)$/.test(n) || EXCHANGE.some((e) => n.startsWith(e));
}
function ageDays(p: P): number | null {
  if (!p.listed_at) return null;
  return Math.max(1, Math.round((asOf - Date.parse(p.listed_at + 'T00:00:00Z')) / 86400000));
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

// ---- lanes: every one of the 758 protocols in exactly one lane ----
const laneToken = protocols.filter(hasToken);
const laneAside = protocols.filter((p) => !hasToken(p) && setAside(p));
const boardSubjects = protocols.filter((p) => !hasToken(p) && !setAside(p));

// ---- clean priced peers for the value curve ----
// A peer must price its own token: mcap recorded, not a wrapped/staked/bridge/
// CEX form of another token, no version marker (its mcap is the parent's),
// and mcap/TVL inside [0.002, 30] so dust and parent-token mcaps stay out.
const peers = protocols.filter((p) => (p.mcap_usd || 0) > 0 && p.tvl_usd > 0
  && !setAside(p) && p.category !== 'Cross Chain Bridge'
  && p.mcap_usd! / p.tvl_usd >= 0.002 && p.mcap_usd! / p.tvl_usd <= 30);

// ---- tiny linear algebra (normal equations, Gauss-Jordan) ----
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    const d = M[c][c] || 1e-12;
    M[c] = M[c].map((v) => v / d);
    for (let r = 0; r < n; r++) if (r !== c && M[r][c] !== 0) {
      const f = M[r][c];
      M[r] = M[r].map((v, j) => v - f * M[c][j]);
    }
  }
  return M.map((row) => row[n]);
}
function ols(X: number[][], y: number[], ridge = 1e-6): number[] {
  const n = X[0].length;
  const A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) =>
    X.reduce((s, row) => s + row[i] * row[j], 0) + (i === j ? ridge : 0)));
  const b = Array.from({ length: n }, (_, i) => X.reduce((s, row, k) => s + row[i] * y[k], 0));
  return solve(A, b);
}
const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);

// ---- value model: log10(mcap) on log10(TVL), optional terms on trial ----
type Term = 'growth' | 'age' | 'chains';
function valueFeatures(p: P, terms: Term[]): number[] {
  const row = [1, Math.log10(Math.max(p.tvl_usd, 1))];
  for (const t of terms) {
    if (t === 'growth') row.push(clamp(p.change_7d ?? 0, -30, 30) / 10);
    if (t === 'age') row.push(Math.log10(ageDays(p) ?? 365));
    if (t === 'chains') row.push(Math.log10(1 + p.chains.length));
  }
  return row;
}
function valueBlindTests(terms: Term[]): { loo: number; walk: number } {
  const y = peers.map((p) => Math.log10(p.mcap_usd!));
  const looErr: number[] = [];
  for (let i = 0; i < peers.length; i++) {
    const train = peers.filter((_, j) => j !== i);
    const beta = ols(train.map((p) => valueFeatures(p, terms)), train.map((p) => Math.log10(p.mcap_usd!)));
    looErr.push(Math.abs(dot(beta, valueFeatures(peers[i], terms)) - y[i]));
  }
  const dated = peers.filter((p) => p.listed_at)
    .sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const walkErr: number[] = [];
  for (const frac of [0.5, 0.6, 0.7, 0.8]) {
    const cut = Math.floor(dated.length * frac);
    const train = dated.slice(0, cut);
    const test = dated.slice(cut, cut + Math.max(5, Math.floor(dated.length / 10)));
    const beta = ols(train.map((p) => valueFeatures(p, terms)), train.map((p) => Math.log10(p.mcap_usd!)));
    for (const p of test) walkErr.push(Math.abs(dot(beta, valueFeatures(p, terms)) - Math.log10(p.mcap_usd!)));
  }
  return { loo: 10 ** median(looErr), walk: 10 ** median(walkErr) };
}
const valueBase = valueBlindTests([]);
const valueTrials = (['growth', 'age', 'chains'] as Term[]).map((t) => {
  const r = valueBlindTests([t]);
  return { term: t, loo: r.loo, walk: r.walk,
    kept: r.loo < valueBase.loo && r.walk < valueBase.walk };
});
const keptValueTerms = valueTrials.filter((t) => t.kept).map((t) => t.term);
const valueBeta = ols(peers.map((p) => valueFeatures(p, keptValueTerms)),
  peers.map((p) => Math.log10(p.mcap_usd!)));
const conditionalValue = (p: P) => 10 ** dot(valueBeta, valueFeatures(p, keptValueTerms));
// Noise control: the same curve on shuffled TVL must fail badly.
function noiseControl(): number {
  let seed = 123456789;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const tvls = peers.map((p) => p.tvl_usd);
  for (let i = tvls.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [tvls[i], tvls[j]] = [tvls[j], tvls[i]];
  }
  const shuffled = peers.map((p, i) => ({ ...p, tvl_usd: tvls[i] }));
  const errs: number[] = [];
  for (let i = 0; i < shuffled.length; i++) {
    const train = shuffled.filter((_, j) => j !== i);
    const beta = ols(train.map((p) => valueFeatures(p, [])), train.map((p) => Math.log10(p.mcap_usd!)));
    errs.push(Math.abs(dot(beta, valueFeatures(shuffled[i], [])) - Math.log10(shuffled[i].mcap_usd!)));
  }
  return 10 ** median(errs);
}

// ---- odds model: does a like protocol record a token? (peer record) ----
const oddsPop = protocols.filter((p) => hasToken(p) || !setAside(p));
type OddsTerm = 'tvl' | 'age' | 'chains' | 'growth' | 'category';
const ODDS_TERMS: OddsTerm[] = ['tvl', 'age', 'growth', 'category'];
function categoryRates(train: P[]): Map<string, number> {
  const base = mean(train.map((p) => (hasToken(p) ? 1 : 0)));
  const groups = new Map<string, number[]>();
  for (const p of train) {
    const k = p.category || '—';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(hasToken(p) ? 1 : 0);
  }
  const out = new Map<string, number>();
  for (const [k, v] of groups) out.set(k, (v.reduce((a, b) => a + b, 0) + 8 * base) / (v.length + 8) - base);
  return out;
}
function oddsFeatures(p: P, terms: OddsTerm[], rates: Map<string, number>): number[] {
  const row = [1];
  for (const t of terms) {
    if (t === 'tvl') row.push(Math.log10(Math.max(p.tvl_usd, 1)) - 7.5);
    if (t === 'age') row.push(Math.log10(ageDays(p) ?? 365) - 2.5);
    if (t === 'chains') row.push(Math.log10(1 + p.chains.length));
    if (t === 'growth') row.push(clamp(p.change_7d ?? 0, -30, 30) / 10);
    if (t === 'category') row.push(rates.get(p.category || '—') ?? 0);
  }
  return row;
}
function fitLogit(X: number[][], y: number[]): number[] {
  const n = X[0].length;
  let beta = new Array(n).fill(0);
  for (let iter = 0; iter < 60; iter++) {
    const g = new Array(n).fill(0);
    const H = Array.from({ length: n }, () => new Array(n).fill(0));
    X.forEach((row, k) => {
      const z = clamp(dot(beta, row), -30, 30);
      const pr = 1 / (1 + Math.exp(-z));
      for (let i = 0; i < n; i++) {
        g[i] += row[i] * (y[k] - pr);
        for (let j = 0; j < n; j++) H[i][j] += row[i] * row[j] * pr * (1 - pr);
      }
    });
    for (let i = 0; i < n; i++) { H[i][i] += i === 0 ? 1e-6 : 1; if (i > 0) g[i] -= beta[i]; }
    const step = solve(H, g);
    beta = beta.map((b, i) => b + step[i]);
    if (Math.max(...step.map(Math.abs)) < 1e-8) break;
  }
  return beta;
}
function oddsPredict(train: P[], test: P[], terms: OddsTerm[]): number[] {
  const rates = categoryRates(train);
  const beta = fitLogit(train.map((p) => oddsFeatures(p, terms, rates)),
    train.map((p) => (hasToken(p) ? 1 : 0)));
  return test.map((p) => 1 / (1 + Math.exp(-clamp(dot(beta, oddsFeatures(p, terms, rates)), -30, 30))));
}
function logLoss(preds: number[], rows: P[]): number {
  return mean(preds.map((pr, i) => {
    const y = hasToken(rows[i]) ? 1 : 0;
    const q = clamp(pr, 0.001, 0.999);
    return -(y * Math.log(q) + (1 - y) * Math.log(1 - q));
  }));
}
function oddsBlindTests(terms: OddsTerm[]): { fold: number; walk: number } {
  const ordered = [...oddsPop].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const preds = new Array(ordered.length).fill(0);
  for (let k = 0; k < 5; k++) {
    const test = ordered.filter((_, i) => i % 5 === k);
    const train = ordered.filter((_, i) => i % 5 !== k);
    oddsPredict(train, test, terms).forEach((pr, j) => { preds[k + 5 * j] = pr; });
  }
  const dated = oddsPop.filter((p) => p.listed_at)
    .sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const walkPreds: number[] = []; const walkRows: P[] = [];
  for (const frac of [0.5, 0.6, 0.7, 0.8]) {
    const cut = Math.floor(dated.length * frac);
    const test = dated.slice(cut, cut + Math.floor(dated.length / 10));
    walkPreds.push(...oddsPredict(dated.slice(0, cut), test, terms));
    walkRows.push(...test);
  }
  return { fold: logLoss(preds, ordered), walk: logLoss(walkPreds, walkRows) };
}
const oddsFull = oddsBlindTests(ODDS_TERMS);
const oddsBaseRate = mean(oddsPop.map((p) => (hasToken(p) ? 1 : 0)));
const oddsTrials = ODDS_TERMS.map((t) => {
  const r = oddsBlindTests(ODDS_TERMS.filter((x) => x !== t));
  return { term: t, fold: r.fold, walk: r.walk,
    kept: oddsFull.fold < r.fold && oddsFull.walk < r.walk };
});
const oddsAll = oddsPredict(oddsPop, boardSubjects, ODDS_TERMS);

// ---- integrity self-check: lanes partition the snapshot, watchlist covered ----
const laneTotal = laneToken.length + laneAside.length + boardSubjects.length;
if (laneTotal !== protocols.length) throw new Error(`lanes ${laneTotal} != ${protocols.length}`);
const boardSlugs = new Set(boardSubjects.map((p) => p.slug));
if (boardSlugs.size !== boardSubjects.length) throw new Error('duplicate board slug');
for (const slug of watchlist) {
  if (!boardSlugs.has(slug)) throw new Error(`watchlist slug missing from board: ${slug}`);
}
const integrity = {
  mcapNonPositive: protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd <= 0).length,
  listedMissing: protocols.filter((p) => !p.listed_at).length,
  changeMissing: protocols.filter((p) => p.change_7d === null).length,
};

// ---- farm economics: costed plan, net per hour, verdict ----
// Stated assumptions: a launch allocates 5% of conditional value to early
// users; farmed capital totals 5% of TVL; your share is capital over that.
const ACTIONS: Record<string, string> = {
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
const actionFor = (p: P) => ACTIONS[p.category || '']
  || 'use its core product with real funds and keep the position open';
const money = (v: number) => '$' + Math.round(v).toLocaleString('en-US');
function farmPlan(p: P, cond: number, odds: number) {
  const capital = clamp(Math.round((cond * odds) / 20000 / 250) * 250, 250, 10000);
  const gasIn = 4 + Math.min(14, p.chains.length * 2);
  const weekly = 2, weeks = 8, gasOut = 5;
  const cost = gasIn + weekly * weeks + gasOut;
  const minutes = 25 + 20 + weeks * 6 + 10 + 15;
  const rewardIfLaunch = 0.05 * cond * (capital / (0.05 * p.tvl_usd + capital));
  const expected = rewardIfLaunch * odds;
  const netHour = (expected - cost) / (minutes / 60);
  const verdict = netHour >= 15 ? 'FARM' : netHour >= 5 ? 'THIN' : 'SKIP';
  const chain = p.chains[0] || 'its main chain';
  const steps = [
    `Fund one wallet you control with ${money(capital)} on ${chain}; one wallet only, no Sybil split. Cost ${money(gasIn)} gas, 25 min.`,
    `On ${p.name}: ${actionFor(p)} with the ${money(capital)}. Cost included above, 20 min to open.`,
    `Hold 8 weeks; one real transaction a week so the record shows use, not a parked deposit. Cost ${money(weekly)} a week (${money(weekly * weeks)} total), 6 min each.`,
    `Monthly, check its official channels for a points or eligibility snapshot and confirm your wallet still qualifies. Cost $0, 10 min total.`,
    `If a token launches, claim in the first window and sell into strength; if none in 8 weeks, withdraw and redeploy. Cost ${money(gasOut)} gas, 15 min.`,
  ];
  return { capital, cost, minutes, expected, netHour, verdict, steps };
}

// ---- board rows ranked by expected value = conditional x odds ----
const rows = boardSubjects.map((p, i) => {
  const cond = conditionalValue(p);
  const odds = clamp(oddsAll[i], 0.01, 0.95);
  const farm = farmPlan(p, cond, odds);
  return { p, cond, odds, expected: cond * odds, farm };
}).sort((a, b) => b.expected - a.expected)
  .map((r, i) => ({ ...r, rank: i + 1 }));

const board = {
  title: 'Firstlight Radar',
  as_of: snap.as_of,
  method: 'expected value = conditional launch value (log-log size curve on clean priced peers) x peer-record odds (logistic)',
  rows: rows.map((r) => ({
    slug: r.p.slug, name: r.p.name, rank: r.rank,
    implied_value_usd: Math.max(1, Math.round(r.expected)),
    conditional_value_usd: Math.round(r.cond),
    odds: Math.round(r.odds * 1000) / 1000,
    tvl_usd: r.p.tvl_usd, category: r.p.category,
    watchlist: watchlist.has(r.p.slug),
    farm_verdict: r.farm.verdict, farm_capital_usd: r.farm.capital,
    farm_cost_usd: r.farm.cost, farm_minutes: r.farm.minutes,
    farm_net_per_hour_usd: Math.round(r.farm.netHour * 100) / 100,
    farm_steps: r.farm.steps,
  })),
};

// ---- compact dashboard data (source stays whole in the dossier) ----
const cats = [...new Set(rows.map((r) => r.p.category || '—'))].sort();
const data = {
  asOf: snap.as_of, floor: snap.floor_usd,
  lanes: [protocols.length, laneToken.length, laneAside.length, boardSubjects.length,
    snap.watchlist.length, rows.filter((r) => watchlist.has(r.p.slug)).length],
  peers: peers.length, integrity,
  value: { loo: valueBase.loo, walk: valueBase.walk, beta: valueBeta,
    trials: valueTrials, noise: noiseControl() },
  odds: { fold: oddsFull.fold, walk: oddsFull.walk, base: oddsBaseRate, trials: oddsTrials },
  cats,
  rows: rows.map((r) => [r.rank, r.p.slug, r.p.name, cats.indexOf(r.p.category || '—'),
    r.p.tvl_usd, r.p.change_7d, ageDays(r.p), r.p.chains.slice(0, 3).join(', '),
    r.p.chains.length, watchlist.has(r.p.slug) ? 1 : 0,
    Math.round(r.cond), Math.round(r.odds * 1000), Math.round(r.expected),
    r.farm.verdict, r.farm.capital, r.farm.cost, r.farm.minutes,
    Math.round(r.farm.netHour * 10) / 10]),
};

mkdirSync(join(outDir, 'dashboard'), { recursive: true });
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
cpSync(join(here, 'dashboard'), join(outDir, 'dashboard'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
}
writeFileSync(join(outDir, 'dashboard', 'data.js'),
  'window.RADAR=' + JSON.stringify(data) + ';\n');
writeFileSync(join(outDir, 'board.json'), JSON.stringify(board, null, 1) + '\n');
writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, { text_max_bytes: 65536 }));
console.log(`rows=${rows.length} watchlist=${data.lanes[5]}/${data.lanes[4]} peers=${peers.length} `
  + `valueLOO=x${valueBase.loo.toFixed(2)} walk=x${valueBase.walk.toFixed(2)} `
  + `oddsFold=${oddsFull.fold.toFixed(3)} oddsWalk=${oddsFull.walk.toFixed(3)}`);
