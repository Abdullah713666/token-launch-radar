# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Abdullah713666/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Abdullah713666/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A pre-token radar: it reads a sealed DefiLlama snapshot, finds the protocols that record no token and are not a wrapped, staked, bridged or exchange product of one that trades, and ranks them by what their token would be worth if it launched on today's record. Every row carries a farm plan priced on the cheapest of the protocol's main chains, with fees, hours, the payoff per $1,000 and the ticket size at which farming it pays.

**The model** (`dashboard/core.js`): one file that both `main.ts` and the page run, so the page recomputes the whole board from the snapshot and shows whether it matches `board.json`.
- *Implied value = value if launched × token odds.*
- *Value if launched*: a Theil–Sen line of log market cap on log TVL over the 92 protocols whose own token trades, plus a category offset shrunk by peer count. 7-day growth and no-token age were tested as extra terms and did not improve held-out error, so they are not in this part.
- *Token odds*: a logistic regression on 442 protocols (244 with a token) over TVL, no-token age, 7-day growth and the category's launch rate (counted without the protocol itself). Five-fold AUC 0.748, Brier 0.200 against 0.248 for the base rate.
- Every term is added in a fixed order and kept only if both held-out measures improve (value: leave-one-out median miss and two-fold RMSE; odds: five-fold AUC and Brier). A placebo term, another protocol's 7-day growth, runs the same test in both parts and is rejected.
- Held-out value miss is ×3.48 against ×4.65 for the naive rule (TVL × the peers' median ratio). Rank ranges come from 200 seeded bootstrap refits.

**The farm plans** (`lib/plans.ts`): per-category playbooks (curated vaults, lending, DEX, RWA, basis, CDP, chains and more), per-chain fee and bridge costs, a 90-day hold, and a farm / marginal / needs-size verdict.

**The dashboard** (`dashboard/`): a static page with no network and no framework: sortable board, filters by category, chain, TVL, verdict, watchlist and momentum, the browser's own recomputation checked against `board.json`, every term's held-out test, a ledger of all 758 protocols, and a worked example per protocol: the value built step by step, its place on the size curve, its nearest priced peers with what the model said for each before seeing its cap, and a costed farm plan table (when, what, cost, time, transactions).

Implied values are this board's own claim from the snapshot's figures, not a forecast that a token will launch.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input path/to/snapshot.json
# then open out/dashboard/index.html
```

Node 22.18 or later, standard library only.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
