# Meridian ? long challenge

Run all commands in the checkout root on Node 26. No installation. The match engine and practice opponents are unmodified. The only outbound call used by the project is the prescribed clock command. All paths below are relative to arena/long. The submitted standalone module lives one directory above it. receipts.txt is the append-only server log.

## Experimental protocol

The field generator in league.js stratifies by population, cycles layouts and randomizes seat (including a forced last seat every seventh game). A base seed and index determine every match. Training, development and final tests have different base seeds. In compare.js, tour-all or tour-mixed means all candidates enter the same match, first in a random seat and the others sampled without replacement. Other modes are paired counterfactual runs with identical field and seat. The reported standard error is computed over match-level differences in win indicators. The normalized rank is 1 for first, 0 for last. The tournament helper omits per-bot timing. For timing use league.js, which includes decision calls but excludes arena copying and bot construction.

The experiment scripts run three CPU workers by default. With that setting at most one additional experiment worker was used. No GPU, network training, imported model, opponent identification or external code.

## Versions

- v0 plans safe excursions using column projections with strict earliest-arrival deadlines and opportunistic trail interception. First receipt. It won 17/20 in the prescribed practice run. In dev0practice it won 355/384.
- base1 adds an adaptive route scorer. Its 20 parameters map urgency, the lead and field density plus a constant to five tanh outputs. These control opponent and leader tile values, time bias, travel cost and clearance at the destination.
- base2 integrates the row prefixes of tile weights around the planned loop, with boundary corrections. Friendly land closes the integral using a BFS potential. This supports four-segment circuits that wrap corners without a full flood fill per route. interim took generation 28's parameters and v2 took the final smoothed parameters of es1. The 3,600-game comp2 tournament gave v2 723 wins to 636 for the identical zero-weight planner (2.42 percentage point difference, SE 1.02).
- base3 recomputes the best remaining excursion at turns using the existing trail as a fixed prefix. v3 uses es1 weights. It won 563/576 practice-field games (dev3practice).
- base4b marks threatened destinations and searches for a safer route back. v4b uses es1. comp4 found 96.2% vs 92.6% survival compared with v3. An isolated notches spawn can saturate its connected component and never expand further.
- base5 replaces the rectangle heuristic with learned probabilities of a particular opponent capturing the destination before the bot gets there.

## Reproduction

Run the following commands in order, or use saved checkpoints. The evolution strategy uses antithetic Gaussian perturbations in full games. Fitness is .27 win + .43 normalized rank + .24 normalized area capped at 1.5 + .06 survival. Adam updates the center, then the smoothed policy becomes the checkpoint. Each JSON history includes gradients, centers, noise and learning rates. RESUME=1 reconstructs the optimizer state from existing gradients after an interruption.

```
node arena/long/evolve.js base1 es1 40 264 310001 blend .7 .14 3
node arena/long/inject.js base2 es1 interim 28
node arena/long/inject.js base2 es1 v2
node arena/long/inject.js base3 es1 v3
node arena/long/inject.js base4b es1 v4b
node arena/long/evolve.js base3 es3 56 336 350011 blend .58 .12 3 es1 veteran,v0,v2
node arena/long/compare.js base2,v2 v0 3600 103020 standard tour-all comp2 3
node arena/long/compare.js v3,v4b v3 1320 45117 swift tour-all comp4 1
node arena/long/league.js v3 veteran 576 20000 standard practice dev3practice 1
```

The original 20-game practice series is only a smoke test. Its seeds and the above development matches are excluded from the blind evaluation claims. Raw experiment logs are local, along with the parameters needed for inference.
