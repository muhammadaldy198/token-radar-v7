# Firstlight Radar

[![make.fun competition](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/muhammadaldy198/token-radar-v7/rank.svg)](https://make.fun/c/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/muhammadaldy198/token-radar-v7/reward.svg)](https://make.fun/c/token-radar-01)

A pre-token launch radar for the make.fun bounty
[Build the best token launch radar](https://make.fun/c/token-radar-01).
It reads the sealed DefiLlama snapshot, separates the 758 protocols into
lanes (token already recorded / wrapped-staked-bridge set aside / pre-token),
and ranks every pre-token protocol — the 40-protocol watchlist plus those
below the floor — by expected launch value.

## Model

- **Conditional value**: log-log size curve fitted on clean priced peers
  (own token priced; wrapped, staked, bridge, CEX and version forms of
  another token excluded). Optional growth / age / chains terms are kept
  only if they improve **both** blind tests: leave-one-out and expanding
  walk-forward. A shuffled-TVL noise control is reported on the dashboard.
- **Odds**: logistic peer-record model (TVL, age, 7-day growth,
  category record; chains failed the two-test rule and was dropped),
  held to the same two tests; dropping any kept term worsens both.
- **Ranked value** = conditional value × odds.
- **Farm plans**: costed steps per protocol with capital, gas, minutes and
  net dollars per hour under stated assumptions; verdict FARM / THIN / SKIP.

## Run

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

Writes `board.json`, `dashboard/` (static, no network), `screenshots/` and
`dossier.json` to the output directory. Node 22.18+, standard library only.

## License

MIT — see `LICENSE`.
