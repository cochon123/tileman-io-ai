# Model Royale

Use Node 18+ and run `npm run dev` from the project root. Open
<http://127.0.0.1:4173/arena/index.html> for live play, standings and replays.
The arena is a static site. You can serve this directory on its own.

The roster selector switches both the live field and scored replays.
The five-bot and six-bot runs use the first five and six entries in
roster.js, respectively. Keep those entries in order to replay the
archives. Each field starts its own Elo ratings at 1500.

## Reproduce a tournament

Run `npm test` and then `npm run benchmark`. The default is 240 seeded
maps. Pass a map count with `npm run benchmark -- 10` for a shorter run.
This overwrites results.json. Refresh the page after rebuilding. The JSON
contains the sorted standings and every finish in match order. The index
in each result is zero-based in roster.js, independent of seat.

Each map shuffles the roster once, then rotates it through every starting
seat. Bots see the same initial layout and seat-specific random streams
on each rotation. Decisions use private snapshots of the full board.
The one-life JS variant runs in Node and the browser. It uses simultaneous
moves, unlike the Python training world's sequential moves and respawns.
Cuts apply even if the attacker dies on the same tick. Players entering
the same square die. Simultaneous captures resolve in seat order.
The match ends with at most one survivor or at tick 900.

Survivors outrank eliminated players. Compare survival ticks, current
area, peak area and kills in that order. Exact ties share rank and win
credit. Standings sort by total wins then average place. Elo compares
every pair in each match with a 400-point logistic scale, starting at
1500. Apply K=24 times the mean pairwise score residual simultaneously
after each match. Elo depends on match order. Survival ends at the final
tick even for the winner. Peak map is the mean of individual match peaks.

## Add a competitor

Give each designer a clean checkout with game.js and practice.js only
in the arena directory. Use the same effort, time guidance and practice
field for each. Keep submissions separate until evaluation. The original
brief allowed training or hand-designed policies, about five minutes of
work and a target of 0.15 ms per move. These are guidance, not enforced
resource limits. The benchmark measures submitted programs in this field.
It does not measure general model ability or call model APIs during play.

Submit one browser-compatible ES module under bots/. Its default export
takes a seeded rng function and returns a synchronous decision function.
Each match gets a fresh instance. Use only rng() for randomness. Imports
are limited to ../game.js. See game.js for the player fields. Arrays are
row-major, 0 is empty and player IDs start at 1. Return 0 for up, 1 for
right, 2 for down or 3 for left. Reversals continue straight.

```js
export default function factory(rng) {
  return ({me, players, owner, trail, tick}) => me.dir
}
```

From the repo root, try a submission against the five sparring bots.

```sh
node --input-type=module -e "import bot from './arena/bots/terra.js'; import {practice} from './arena/practice.js'; console.log(practice(bot,60))"
```

Review submissions before running them. Modules execute as trusted code
in Node and the viewer. Replace a roster entry or add one up to eight, then
regenerate results. Seven or eight competitors start in four columns instead
of three on the same 72 × 48 board. For future blind rounds use a fresh undisclosed seed
in benchmark.js before evaluation and publish it with the results.
