# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Abdullah713666/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Abdullah713666/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A pre-token radar: it reads a sealed DefiLlama snapshot, finds the protocols that record no token and are not a wrapped, staked, bridged or exchange product of one that trades, and ranks them by what their token would be worth if it launched on today's record. Every row carries a farm plan priced on the cheapest of the protocol's main chains, with fees, hours, the payoff per $1,000 and the ticket size at which farming it pays.

**The value model** (`lib/model.ts`): a Theil–Sen line of log market cap on log TVL over the 92 protocols whose own token trades, times a category multiple (shrunk by peer count), times 7-day TVL momentum, times a factor for how long the protocol has run with no token. The range shown is the same value at the category's 25th and 75th percentile.

**The farm plans** (`lib/plans.ts`): per-category playbooks (curated vaults, lending, DEX, RWA, basis, CDP, chains and more), per-chain fee and bridge costs, a 90-day hold, and a farm / marginal / needs-size verdict.

**The evidence** (`lib/evidence.ts`), all deterministic and shown on the page:
- *Leave-one-out*: each priced peer is held out, the curve refitted, its market cap predicted. Typical miss ×3.5 against ×4.6 for the naive rule (TVL × the peers' median ratio); 45% land within 3×. The curve's gain is in level, not order: its rank correlation (0.29) is close to TVL alone (0.34), and the page says so.
- *Launch odds*: a logistic regression on 442 protocols (244 with a token) over log TVL, months tracked, chain count, 7-day change and the category's launch rate (counted without the protocol itself). Five-fold AUC 0.74. Shown beside the value, never priced into it.
- *Rank ranges*: 200 bootstrap resamples of the peers (seeded), each refitting the curve and re-ranking the board; each row shows its 5th to 95th percentile rank.

**The dashboard** (`dashboard/`): a static page with no network and no framework: sortable board, filters by category, chain, TVL, verdict, watchlist and momentum, a detail drawer per protocol with the value built step by step and its nearest priced peers, plus tabs for the protocols that already trade and the ones set aside.

Implied values are this board's own claim from the snapshot's figures, not a forecast that a token will launch.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input path/to/snapshot.json
# then open out/dashboard/index.html
```

Node 22.18 or later, standard library only.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
