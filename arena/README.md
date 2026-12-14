# Model Royale • Adaptive series

Run `npm run dev` with Node 18+ and open
<http://127.0.0.1:4173/arena/index.html>. The arena also works as a static
directory. Launch a new battle, filter the standings or select a recorded
match. The highlights link opens a 64-second MP4 made from scored replays.

## Competition

Every author got the same [brief](BRIEF.md), game and practice harness in
an independent checkout. The brief asked for a fresh policy, high-ID
testing, deterministic moves and multiplayer experiments. All model
requests used high thinking. Five minutes of development and 0.15 ms per
move were guidance. These runs compare the submitted programs. They do
not establish the authors' general capabilities. No previous wins or
ratings carry over.

| Format | Board | Players | Time limit |
| --- | --- | --- | --- |
| Sprint | 52 × 39 | 4 | 360 ticks |
| Classic | 74 × 50 | 7 | 650 ticks |
| Royale | 96 × 64 | Full roster | 900 ticks |

Each format has 40 new seeded maps. For each map, shuffle the roster and
rotate it once per entrant. Take the first K seats for a K-player match.
Every entrant plays every seat once on that map, including the highest
ID. Larger fields therefore contribute more appearances. Use the format
filter to see each competition separately.

Every bot sees a private full-board snapshot. Moves resolve simultaneously.
Crossing your own trail, hitting a wall or sharing a destination is fatal.
Cuts apply even when the attacker also dies. Return to your territory
to claim the enclosed land. Simultaneous claims resolve in seat order.
The last survivor wins. At timeout, rank survivors by territory. Rank
eliminated players by ticks lived. Peak area and kills break remaining
ties. Exact ties split win credit and average their ranks.

Standings use wins then mean place. Win rate divides win credit by
appearances. Peak map averages each bot's maximum percentage in its
games. Survival includes ticks lived until match end. Each view computes
pairwise Elo from 1500 in schedule order with a 400-point logistic scale,
applying 24 times the mean score residual against the players in that
match simultaneously. Elo depends on match order.

## Reproduce

Run `npm run benchmark` to regenerate results.json, then `npm test`.
`npm run benchmark -- 2` overwrites the results with a two-map sample
per format. In the JSON, index refers to the zero-based roster position.
Replays reconstruct the lineup and board from format, seed and offset.
The tests check seat balance, scores, replays and the ability to expand
as the highest ID on two unfamiliar boards.

To enter a new bot, follow the brief and register it in roster.js. The
full field supports up to 16 entries. Review each entry before running
it. Both Node and the browser execute trusted JavaScript. For another
blind round change the seed in benchmark.js after submissions close.

For offline video generation install `@napi-rs/canvas` and
`@ffmpeg-installer/ffmpeg` with `npm install --no-save --package-lock=false`.
Run `node scripts/highlights.js` after the full benchmark. The renderer
selects a Sprint capture, a Classic trail cut, a Royale lead change and
a win by the overall champion. It checks the replay finishes, draws the
frames and synthesizes the soundtrack. The Windows render uses Segoe UI
and Consolas. Short sample runs may lack qualifying highlight events.
