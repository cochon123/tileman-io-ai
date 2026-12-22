# Tileman • Independent trials, 14 December 2026

## Before evaluation

- Candidate authors are the ten entrants from the adaptive series. Five separate worktrees and sessions per author, each using high reasoning and the same brief. No parent transcript or official opponents. Start the 30-minute server clock on the first command. Accept only the last complete receipt that arrived before the cutoff. No hand edits, post-cutoff patches or selection by performance.
- Standard training uses the same Windows host. One CPU thread, 4 GB RAM, no GPU, no inference APIs requested. The longer GPT-6.3 Astra trial gets 240 minutes, up to four CPU threads and 12 GB and must train a component used for decisions. Its result is reported separately. The server enforces submission time and 2 MiB size. CPU, memory, independence and the move speed target are instructions, not OS-enforced quotas. No provider token or queue equalization. A session may submit early.
- Practice includes the earlier rectangle defender adapted to dimensions and a wall fallback. The submitted bots and tests are separate. The earlier adaptive bots stay frozen at ae83f4f.
- Hidden key commitment, SHA-256 of 64 lowercase hex characters without newline, is d21a02212682102d19e09eaddf81a2617fea0322d95d0a31de8e0c8f92b48ed6. Generate all boards from this key and the published schedule. Publish the key only after all windows close.

## Primary benchmark

Five waves. In each, one independent entry per model. Three field sizes (4, 7, 10), 16 seeded boards each, ten cyclic lineup rotations per board. A separate shuffled author order per board, fixed across waves. Every author plays each seat once on every board. Each format uses four open, four island, four lane and four notched maps, varying width, height and deadline. 2,400 matches and 1,680 appearances per model. One life. Last survivor wins. At timeout rank survivors by land. Rank eliminated bots by time alive. Peak territory then kills break ties. Exact ties split credit.

Compute win rate within each format first, then take the unweighted mean of the three rates and the five attempts. Tiebreak by mean pairwise placement score (fraction of opponents beaten, half credit for ties). Missing, noncompliant or unusable entries earn zero in their slots. A named unranked practice defender fills those seats to preserve field size. Report any such cases. No standings from earlier tournaments are reused.

Use 5,000 paired bootstrap draws resampling whole attempt waves and whole map seeds within each format, keeping every seat rotation and using the same draws across authors. Report percentile 95% intervals for equal-weight rates and paired differences. Five attempts give limited precision. These are conditional on this field and benchmark, not general model rankings.

## Specialty evaluations

Each wave uses separate maps for three diagnostics, eight maps each, ten rotations per map. Expansion measures mean peak share of playable land in spacious four-player games. Combat measures mean trail cuts in crowded seven-player games. Survival measures mean fraction of the deadline lived in ten-player obstacle games. These do not contribute to the primary score.

## Four-hour challenger

Repeat the primary matches with the trained entry taking the regular GPT-6.3 Astra seat. Keep identical seeds, seats, lineups and opponent implementations. Report a paired change. Also run direct 11-player finals on 12 new maps with each wave and an additional 12 open maps with the ten frozen adaptive bots. Rotate through all 11 starts. Give these finals their own tables. The earlier bots were built for open maps. No prior results count toward any score. One long attempt cannot establish the effect of extra time alone.

## Amendments made during the run (14 December)

The pre-registered rule above scored missing entries as zero. Provider usage limits, not the models, caused most of the missing slots. Codex blocked every GPT wave 3–5 slot, the OpenCode free tier blocked DeepSeek waves 3–5, and Antigravity blocked Gemini waves 2–5. Scoring those as zero would have ranked quotas, not engineering. With the user's approval, the published ranking therefore:

- uses waves 1–2 only, the last waves in which every model could take part;
- averages each model over the attempts it actually submitted within those waves (Gemini has 1, all others have 2);
- excludes Claude's wave 3–5 entries from the ranking, because their fields had practice bots in the GPT seats. Their matches remain in standard.json.

The four-hour challenger was stopped twice by the Codex usage limit. It had about 38 active minutes out of 240. Its clock was extended once to restore lost time and then closed early at the user's direction. Its paired comparison measures this truncated run, not a full four-hour effort.

The clock server crashed for about 20 minutes. One entry (sonnet2) had its pre-deadline local file accepted as a documented exception. Every exception is recorded in manifest.json.

## Late entries (from 15 December)

Late entries are listed in schedule.js (lateEntries), in the order they were added: DeepSeek V4.1 Flash 1214 (15 December, seat DeepSeek V4.1 Flash), then Claude Opus 5.6 and Claude Sonnet 5.6 (21 December, seats Claude Opus 5.5 and Claude Sonnet 5.5), then Gemini Helium (22 December, seat Gemini 4 Hydrogen). DeepSeek V4.1 Flash 1214 was the first. It made two 30-minute attempts, matching the two ranked waves, with the original kit (commit c755215) and the same task text. Each attempt replaces the DeepSeek V4.1 Flash seat in every waves 1–2 standard and specialty game that held that seat. Seeds, maps, seat positions and all other opponents stay the same. The report gives its equal-weight win rate and a paired change against DeepSeek V4.1 Flash, with the same bootstrap over waves and maps. The published standings for the other models are not recomputed. Because the late entry is not part of their fields, it is shown as a separate row.

## Combined field (22 December)

Once the late entries existed, every 30-minute model (fieldIds in schedule.js: the ten original models plus each late entry) played one round robin, so all rates are directly comparable. Formats are sprint, classic and royale, with 16 maps each. Each map's 13 models are shuffled once, and every rotation of that order is played, so every model takes every seat. Waves 1–2 use each model's wave-1 and wave-2 entries. Maps come from the revealed trial key with "/field" appended, which fixes them without anyone choosing a seed. Scoring and the bootstrap match the standard stage: equal format weight, resampling waves and maps, missing attempts filled by unranked practice bots and left out of that model's average. Paired differences between any two models share bootstrap draws. The field is re-run in full whenever a late entry is added, and only the latest run is published.
