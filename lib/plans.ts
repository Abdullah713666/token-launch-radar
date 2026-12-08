// Farm plans: concrete steps for one protocol, priced on the cheapest chain it runs on.
//
// Every plan is sized for a $1,000 ticket so plans compare. The payoff line is arithmetic on the board's
// own claim, never a promise: if the token launched at its implied value and gave 10% of supply to users
// pro rata to TVL, a $1,000 position held through the snapshot is worth 0.10 * implied * 1,000 / TVL.

/** The snapshot fields a plan reads. */
export interface Protocol { slug: string; name: string; category: string | null; chains: string[]; tvl_usd: number }

export const TICKET_USD = 1000;
export const USER_SHARE = 0.1;
export const HOLD_DAYS = 90;

/** Typical cost of one transaction in USD, and minutes to bridge in from a CEX or mainnet. */
const CHAIN_COST: Record<string, { tx: number; bridge: number; minutes: number }> = {
  Ethereum: { tx: 3, bridge: 0, minutes: 5 },
  Bitcoin: { tx: 2, bridge: 0, minutes: 60 },
  Solana: { tx: 0.01, bridge: 1, minutes: 5 },
  Base: { tx: 0.03, bridge: 1, minutes: 5 },
  Arbitrum: { tx: 0.05, bridge: 1, minutes: 5 },
  'OP Mainnet': { tx: 0.05, bridge: 1, minutes: 5 },
  Optimism: { tx: 0.05, bridge: 1, minutes: 5 },
  Polygon: { tx: 0.02, bridge: 1, minutes: 10 },
  BSC: { tx: 0.08, bridge: 1, minutes: 5 },
  Binance: { tx: 0.08, bridge: 1, minutes: 5 },
  Monad: { tx: 0.02, bridge: 1, minutes: 5 },
  'Robinhood Chain': { tx: 0.02, bridge: 1, minutes: 10 },
  Flare: { tx: 0.02, bridge: 2, minutes: 10 },
  Arc: { tx: 0.02, bridge: 1, minutes: 10 },
  'Plume Mainnet': { tx: 0.02, bridge: 1, minutes: 10 },
  Ink: { tx: 0.02, bridge: 1, minutes: 5 },
  Hemi: { tx: 0.05, bridge: 2, minutes: 15 },
  Starknet: { tx: 0.05, bridge: 2, minutes: 15 },
  Sei: { tx: 0.01, bridge: 1, minutes: 10 },
  'World Chain': { tx: 0.02, bridge: 1, minutes: 5 },
  'zkSync Era': { tx: 0.05, bridge: 1, minutes: 10 },
  Celo: { tx: 0.01, bridge: 1, minutes: 10 },
  Ripple: { tx: 0.01, bridge: 1, minutes: 5 },
  Avalanche: { tx: 0.05, bridge: 1, minutes: 5 },
  Hyperliquid: { tx: 0.01, bridge: 1, minutes: 5 },
  'Hyperliquid L1': { tx: 0.01, bridge: 1, minutes: 5 },
  Sui: { tx: 0.01, bridge: 2, minutes: 10 },
  Aptos: { tx: 0.01, bridge: 2, minutes: 10 },
  Sonic: { tx: 0.02, bridge: 1, minutes: 5 },
  Linea: { tx: 0.05, bridge: 1, minutes: 10 },
  Scroll: { tx: 0.05, bridge: 1, minutes: 10 },
  Mantle: { tx: 0.02, bridge: 1, minutes: 10 },
  Unichain: { tx: 0.02, bridge: 1, minutes: 5 },
  Plasma: { tx: 0.01, bridge: 1, minutes: 5 },
  Katana: { tx: 0.02, bridge: 1, minutes: 10 },
  Berachain: { tx: 0.02, bridge: 1, minutes: 10 },
  Tron: { tx: 1, bridge: 1, minutes: 5 },
  TON: { tx: 0.05, bridge: 2, minutes: 10 },
  Stellar: { tx: 0.01, bridge: 1, minutes: 5 },
  Algorand: { tx: 0.01, bridge: 1, minutes: 10 },
  XRPL: { tx: 0.01, bridge: 1, minutes: 5 },
  Bittensor: { tx: 0.05, bridge: 2, minutes: 15 },
};
const OTHER_CHAIN = { tx: 0.25, bridge: 3, minutes: 20 };

export interface Route { chain: string; tx: number; bridge: number; minutes: number }

/**
 * The cheapest of the protocol's first three listed chains (DefiLlama lists a protocol's main deployments
 * first, so a small side deployment is never where we send a farmer), by six transactions' fees plus the
 * bridge; ties keep the listed order.
 */
export function bestRoute(p: Protocol): Route {
  const chains = p.chains.length > 0 ? p.chains.slice(0, 3) : ['Ethereum'];
  let best: Route | null = null;
  for (const chain of chains) {
    const c = CHAIN_COST[chain] ?? OTHER_CHAIN;
    const r = { chain, ...c };
    if (best === null || r.tx * 6 + r.bridge < best.tx * 6 + best.bridge) best = r;
  }
  return best!;
}

/** What farming looks like in each category: the action, its count of transactions, minutes, and a recurring task. */
interface Playbook { kind: string; act: string; txs: number; minutes: number; keep: string; risk: string; minTicket?: number }

const PLAYBOOKS: Record<string, Playbook> = {
  'Risk Curators': { kind: 'curated vault', act: "deposit USDC into the largest of {name}'s curated lending vaults (its site lists them by chain and market); approve plus deposit", txs: 2, minutes: 10, keep: "once a month, move to whichever {name} vault pays the best net APY; curators tend to credit deposit-days, so time in the vault matters more than size", risk: 'curator vaults carry the bad-debt risk of the markets they allocate to' },
  'Onchain Capital Allocator': { kind: 'strategy vault', act: "deposit USDC or ETH into a {name} vault that lists points or 'boosted' rewards; approve plus deposit", txs: 2, minutes: 10, keep: 'check the vault page weekly for new boosted vaults and move into them, since allocators reward early capital in new strategies', risk: 'strategies route through several protocols, so one exploit downstream hits the vault' },
  Lending: { kind: 'lending market', act: 'supply USDC on {name}, then borrow up to 30% of it in ETH or a stablecoin so you register as both lender and borrower', txs: 4, minutes: 15, keep: 'repay and re-borrow once a month (2 transactions) so activity shows across epochs; keep the health factor above 2', risk: 'a borrow can be liquidated if collateral falls; at 30% loan-to-value that takes a drop of more than half' },
  Dexs: { kind: 'DEX', act: "swap $100 across two of {name}'s busiest pairs, then add the rest as liquidity to a stablecoin or major pair", txs: 5, minutes: 15, keep: "swap a few times a week ($50 or less) and rebalance the LP range every two weeks if it's concentrated", risk: 'impermanent loss on volatile pairs; stay in a stable pair unless you mean to trade' },
  Derivatives: { kind: 'perps venue', act: 'deposit USDC margin on {name} and open small hedged positions (long and short of the same size) to build volume without market exposure', txs: 4, minutes: 20, keep: 'roll the hedged pair weekly; fees are the cost, so track volume per dollar of fees on the points page', risk: 'trading fees are the real spend here: budget about 0.05% of notional per side' },
  'Basis Trading': { kind: 'basis vault', act: "mint or deposit into {name}'s delta-neutral yield product with USDC; approve plus deposit", txs: 2, minutes: 10, keep: 'hold; check the funding rate weekly, since a negative funding stretch cuts the yield', risk: 'funding can turn negative for weeks, and the product depends on the exchanges it hedges on' },
  Yield: { kind: 'yield product', act: "deposit USDC into {name}'s main yield product; approve plus deposit", txs: 2, minutes: 10, keep: 'hold and claim any points or rewards once a month', risk: 'yield sources are often off-chain or leveraged; read where the yield comes from before sizing up' },
  'Yield Aggregator': { kind: 'yield aggregator', act: "deposit into {name}'s largest stablecoin vault; approve plus deposit", txs: 2, minutes: 10, keep: 'hold; move once a quarter if a new vault launches with boosted rewards', risk: 'aggregators stack the risk of every protocol under them' },
  RWA: { kind: 'tokenised fund', act: "pass {name}'s KYC, then subscribe to its main tokenised fund (many have $1,000 to $100,000 minimums; use the smallest open to you)", txs: 2, minutes: 45, keep: 'hold; redemptions often take 1 to 5 days, so plan exits early', risk: 'KYC and minimums gate it, and redemptions are not instant', minTicket: 1000 },
  CDP: { kind: 'stablecoin', act: "mint {name}'s stablecoin against collateral, or buy it on a DEX, and deposit it in {name}'s savings or staking module", txs: 3, minutes: 15, keep: 'hold; if you minted, keep the collateral ratio above 250%', risk: 'stablecoins can lose their peg; check its depth on DEXs before buying size' },
  'Stablecoin Wrapper': { kind: 'yield stablecoin', act: "convert USDC into {name}'s yield-bearing stablecoin and hold or LP it where {name} lists points", txs: 2, minutes: 10, keep: 'hold; LP it on the pool {name} promotes if the points rate is higher', risk: 'the wrapper is only as sound as the assets behind it' },
  Restaking: { kind: 'restaking pool', act: 'restake ETH or BTC (or their liquid versions) into {name}; approve plus deposit', txs: 2, minutes: 10, keep: 'delegate to an active operator and check monthly that it is still live', risk: 'slashing risk and withdrawal queues of 7 days or more' },
  'Staking Pool': { kind: 'staking pool', act: "stake the chain's native token in {name}'s pool", txs: 2, minutes: 10, keep: 'hold; restake rewards monthly', risk: 'unbonding periods lock funds for days' },
  Chain: { kind: 'chain', act: 'bridge to {name} with its official bridge, then use 3 of its largest apps (a swap, a lend, an LP)', txs: 6, minutes: 30, keep: 'make a few transactions every week across different apps; chains reward breadth of use over size', risk: 'new chains have thin liquidity and bridge delays' },
  Payments: { kind: 'payment network', act: 'open a {name} wallet or channel and make a handful of real payments with it', txs: 4, minutes: 30, keep: 'use it for small payments weekly', risk: 'channel and custody setups vary; keep balances small' },
  Insurance: { kind: 'cover pool', act: "deposit USDC into {name}'s underwriting or cover pool; approve plus deposit", txs: 2, minutes: 10, keep: 'hold; buy a small cover policy once to register as a user on both sides', risk: 'underwriters pay out claims; a covered hack can take part of the pool' },
  'Prediction Market': { kind: 'prediction market', act: 'fund a {name} account with USDC and trade small positions on several markets', txs: 6, minutes: 20, keep: 'trade weekly across different markets; volume and markets traded both tend to count', risk: 'positions can go to zero; trade small and spread out' },
  'Governance Incentives': { kind: 'incentive market', act: "lock or deposit into {name}'s main incentive product", txs: 2, minutes: 10, keep: 'vote or re-lock each epoch', risk: 'locks can last months' },
  'Collateral Markets': { kind: 'collateral market', act: "deposit collateral (ETH, a stablecoin or an LST) into one of {name}'s vaults", txs: 2, minutes: 10, keep: 'hold; check monthly that the network you back is still live', risk: 'restaked collateral can be slashed' },
  CeDeFi: { kind: 'CeDeFi product', act: "deposit into {name}'s earn product with USDC or its native asset", txs: 2, minutes: 15, keep: 'hold and claim rewards monthly', risk: 'part of the product is held off-chain' },
};
const DEFAULT_PLAYBOOK: Playbook = { kind: 'protocol', act: "deposit into {name}'s main product with USDC; approve plus deposit", txs: 2, minutes: 15, keep: 'use the product at least once a month so activity shows across epochs', risk: 'read the docs and audits before sizing up' };

export function playbookFor(p: Protocol): Playbook {
  return PLAYBOOKS[p.category ?? ''] ?? DEFAULT_PLAYBOOK;
}

export interface Plan {
  chain: string;
  kind: string;
  setup_cost_usd: number;
  hold_cost_usd: number;
  total_cost_usd: number;
  setup_minutes: number;
  total_minutes: number;
  payoff_usd: number;
  payoff_per_cost: number;
  per_hour_usd: number;
  breakeven_ticket_usd: number;
  verdict: 'farm' | 'marginal' | 'skip';
  exit_tvl_usd: number;
  /** The plan as a costed table: when, what, dollars, minutes and transactions for each step. */
  table: { when: string; what: string; cost_usd: number; minutes: number; tx: number }[];
  steps: string[];
}

const usd = (x: number): string =>
  x >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${Math.round(x).toLocaleString('en-US')}` : x >= 10 ? `$${Math.round(x)}` : `$${x.toFixed(2)}`;

export function planFor(p: Protocol, implied: number): Plan {
  const r = bestRoute(p);
  const pb = playbookFor(p);
  const fill = (s: string): string => s.replaceAll('{name}', p.name);
  const months = Math.round(HOLD_DAYS / 30);
  const setupCost = r.bridge + r.tx * pb.txs;
  const holdCost = r.tx * 2 * months + r.tx * pb.txs; // two upkeep transactions a month, then the exit
  const total = setupCost + holdCost;
  const setupMin = r.minutes + pb.minutes;
  const totalMin = setupMin + 10 * months + 10 + 10; // upkeep, the exit, and the 10-minute check before you start
  const payoff = (USER_SHARE * implied * TICKET_USD) / p.tvl_usd;
  // The payoff scales with the ticket and the fees barely do, so the ticket at which the payoff covers the
  // fees plus your hours at $25 is the size this protocol is worth farming with.
  const hourly = 25;
  const breakeven = Math.ceil((total + (totalMin / 60) * hourly) / (payoff / TICKET_USD) / 100) * 100;
  const perHour = (payoff - total) / (totalMin / 60);
  const verdict: Plan['verdict'] = perHour >= hourly ? 'farm' : payoff > total ? 'marginal' : 'skip';
  const verdictLine =
    verdict === 'farm'
      ? `Verdict: farm it. At ${usd(TICKET_USD)} it already pays about ${usd(perHour)} an hour after fees, and more capital scales the payoff almost linearly.`
      : verdict === 'marginal'
        ? `Verdict: marginal at ${usd(TICKET_USD)} (${usd(perHour)} an hour after fees). It is worth your time from about ${usd(breakeven)} in, counting your hours at $${hourly}.`
        : `Verdict: skip at ${usd(TICKET_USD)}, where fees outweigh the payoff. It pays from about ${usd(breakeven)} in, counting your hours at $${hourly}: farm it only with size, or for the product itself.`;
  const steps = [
    `Fund: move ${usd(TICKET_USD)} of USDC to ${r.chain}${r.bridge > 0 ? ` (bridge or CEX withdrawal, about ${usd(r.bridge)} and ${r.minutes} min)` : ` (about ${r.minutes} min)`}. ${p.chains.length <= 1 ? `${p.name} counts TVL on ${r.chain} alone, at about ${usd(r.tx)} a transaction.` : `${p.name} counts TVL on ${p.chains.length} chains; ${r.chain} is the cheapest of its main ones at about ${usd(r.tx)} a transaction.`}`,
    `Enter: ${fill(pb.act)}. About ${pb.txs} transactions, ${usd(r.tx * pb.txs)} in fees and ${pb.minutes} min.`,
    `Keep it active for ${HOLD_DAYS} days: ${fill(pb.keep)}. Budget about ${usd(r.tx * 2 * months)} in fees and 10 min a month.`,
    `The payoff, if the board is right: at an implied ${usd(implied)} and ${Math.round(USER_SHARE * 100)}% of supply to users pro rata, your ${usd(TICKET_USD)} of ${usd(p.tvl_usd)} TVL is worth about ${usd(payoff)}, against ${usd(total)} of fees and ${Math.round(totalMin / 60 * 10) / 10} h of your time.`,
    `Exit: withdraw (about ${usd(r.tx * pb.txs)}) if TVL falls 30% below ${usd(p.tvl_usd)}, if 7-day flows stay negative three weeks running, or once a token or points snapshot is announced. Main risk: ${pb.risk}.`,
    verdictLine,
    `Check first: DefiLlama records no token for ${p.name}, which is not proof it has none. Confirm on its own site and channels that no token trades and that a points or rewards page exists before you deposit.`,
  ];
  const table: Plan['table'] = [
    { when: 'Before', what: `Confirm on ${p.name}'s own site that no token trades and that a points or rewards page exists; DefiLlama recording no token is not proof.`, cost_usd: 0, minutes: 10, tx: 0 },
    { when: 'Day 1', what: `Move ${usd(TICKET_USD)} of USDC to ${r.chain}${r.bridge > 0 ? ' (bridge or CEX withdrawal)' : ''}.`, cost_usd: round2(r.bridge), minutes: r.minutes, tx: 1 },
    { when: 'Day 1', what: `${fill(pb.act).replace(/^./, (c) => c.toUpperCase())}.`, cost_usd: round2(r.tx * pb.txs), minutes: pb.minutes, tx: pb.txs },
    { when: `Monthly ×${months}`, what: `${fill(pb.keep).replace(/^./, (c) => c.toUpperCase())}.`, cost_usd: round2(r.tx * 2 * months), minutes: 10 * months, tx: 2 * months },
    { when: 'Any day', what: `Exit trigger: withdraw if TVL falls below ${usd(p.tvl_usd * 0.7)} (30% down), if 7-day flows stay negative three weeks running, or once a token or points snapshot is announced. Main risk: ${pb.risk}.`, cost_usd: 0, minutes: 0, tx: 0 },
    { when: `Day ${HOLD_DAYS}`, what: 'Withdraw and move the funds back; keep the transaction hashes as proof of activity.', cost_usd: round2(r.tx * pb.txs), minutes: 10, tx: pb.txs },
  ];
  return {
    exit_tvl_usd: Math.round(p.tvl_usd * 0.7),
    table,
    chain: r.chain,
    kind: pb.kind,
    setup_cost_usd: round2(setupCost),
    hold_cost_usd: round2(holdCost),
    total_cost_usd: round2(total),
    setup_minutes: setupMin,
    total_minutes: totalMin,
    payoff_usd: round2(payoff),
    payoff_per_cost: round2(payoff / Math.max(total, 0.5)),
    per_hour_usd: round2(perHour),
    breakeven_ticket_usd: breakeven,
    verdict,
    steps,
  };
}

const round2 = (x: number): number => Math.round(x * 100) / 100;
export { usd };
