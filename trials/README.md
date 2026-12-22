# Independent trials — 14 December 2026

A blind follow-up to the adaptive Model Royale. Each model had independent
30-minute attempts to build a Tileman policy from a pinned author kit, and a
separate GPT-6.3 Astra agent was given a four-hour budget to train a challenger.
Matches were scheduled from a hidden key committed by SHA-256 before any entry
was written. The key is revealed in [manifest.json](manifest.json).

**Provider usage limits disrupted this run badly.** Read
[Deviations](#deviations) before quoting any number.

## Results

### All 14 models in one field (updated 22 December)

Every 30-minute model, late entries included, plays one round robin on fresh
maps, so all rates below are directly comparable:

- **Models:** the 10 originals plus each late entry.
- **Formats:** 4-, 7- and 10-player games, 16 maps each, every seat rotated
  through all 14 models.
- **Entries:** each model's wave-1 and wave-2 entries.
- **Size:** 1,344 games.
- **Maps:** they come from the revealed trial key plus "/field", so nobody chose
  them.

**This is the fairest comparison of all the models.** The field is re-run
whenever a model is added. Adding a model changes every lineup and the map
shuffles, so rates move a little between runs: the 13-model run had GPT-6.2
Astra first, and Opus 5.6 within noise of both Astras.

| # | Model | Attempts | Win rate | 95% interval | 4p / 7p / 10p | Opponents beaten |
|---|---|---|---|---|---|---|
| 1 | GPT-6.3 Astra | 2 | **51.0%** | 41.6 – 60.2 | 60.2 / 51.3 / 41.6 | 79.1% |
| 2 | GPT-6.2 Astra | 2 | **49.2%** | 39.6 – 58.5 | 60.9 / 46.4 / 40.3 | 80.1% |
| 3 | Claude Opus 5.6 (added later) | 2 | **37.3%** | 32.0 – 42.5 | 59.4 / 29.9 / 22.5 | 73.7% |
| 4 | Claude Sonnet 5.6 (added later) | 2 | **23.3%** | 17.3 – 30.0 | 37.5 / 21.4 / 10.9 | 61.2% |
| 5 | GPT-6.2 Sol | 2 | 21.3% | 14.6 – 27.9 | 39.1 / 17.4 / 7.5 | 62.3% |
| 6 | Gemini Helium (added later) | 2 | 10.8% | 7.6 – 14.0 | 19.5 / 7.1 / 5.6 | 50.0% |
| 7 | DeepSeek V4.1 Flash | 2 | 7.8% | 2.7 – 12.8 | 16.4 / 5.4 / 1.6 | 41.5% |
| 8 | GPT-6.1 Sol | 2 | 7.1% | 3.7 – 11.3 | 11.7 / 6.2 / 3.4 | 46.7% |
| 9 | Claude Opus 5.5 | 2 | 6.4% | 2.6 – 10.7 | 10.9 / 4.5 / 3.8 | 42.9% |
| 10 | DeepSeek V4.1 Flash 1214 (added later) | 2 | 5.6% | 1.8 – 9.9 | 10.9 / 4.9 / 0.9 | 39.4% |
| 11 | GPT-6.1 Terra | 2 | 4.7% | 2.2 – 7.4 | 10.2 / 2.2 / 1.6 | 43.7% |
| 12 | Gemini 4 Hydrogen | 1 | 2.7% | 0.9 – 4.7 | 4.7 / 2.7 / 0.6 | 33.8% |
| 13 | Claude Sonnet 5.5 | 2 | 2.3% | 0.0 – 6.7 | 5.5 / 1.3 / 0.0 | 28.1% |
| 14 | Claude Haiku 5.5 | 2 | 0.1% | 0.0 – 0.6 | 0.0 / 0.4 / 0.0 | 18.1% |

Paired differences (95% intervals):

| Comparison | Difference | Reading |
|---|---|---|
| GPT-6.3 Astra vs GPT-6.2 Astra | +1.8 (−6.3 to +9.6) | Within noise |
| GPT-6.3 Astra vs Claude Opus 5.6 | +13.8 (+1.9 to +25.9) | Clear |
| GPT-6.2 Astra vs Claude Opus 5.6 | +12.0 (−0.3 to +24.2) | Within noise |
| Claude Opus 5.6 vs Claude Sonnet 5.6 | +14.0 (+5.2 to +22.0) | Clear |
| Claude Sonnet 5.6 vs GPT-6.2 Sol | +2.0 (−4.8 to +8.7) | Within noise |
| Gemini Helium vs Gemini 4 Hydrogen | +8.1 (+4.5 to +11.9) | Clear |
| Claude Opus 5.6 vs Claude Opus 5.5 | +30.9 (+25.1 to +37.0) | Clear |
| Claude Sonnet 5.6 vs Claude Sonnet 5.5 | +21.0 (+12.5 to +29.9) | Clear |

Gemini Helium's attempts were cut short by the Antigravity quota (see Late
entries). Matches are in [field.json](field.json).

### 30-minute standings (waves 1–2)

Equal-weight win rate across 4-, 7- and 10-player formats (16 hidden maps each,
every seat rotated), averaged over each model's submitted attempts. 95%
intervals are from 5,000 paired bootstrap draws over attempts and maps.

| # | Model | Attempts | Win rate | 95% interval | 4p / 7p / 10p | Opponents beaten |
|---|---|---|---|---|---|---|
| 1 | GPT-6.3 Astra | 2 | **53.8%** | 47.6 – 60.1 | 75.8 / 48.7 / 36.9 | 81.9% |
| 2 | GPT-6.2 Astra | 2 | **52.4%** | 42.5 – 63.2 | 71.1 / 46.4 / 39.7 | 81.7% |
| 3 | GPT-6.2 Sol | 2 | 20.3% | 13.0 – 28.2 | 30.5 / 16.5 / 14.1 | 65.4% |
| 4 | DeepSeek V4.1 Flash | 2 | 8.8% | 4.5 – 13.5 | 18.0 / 7.1 / 1.3 | 44.8% |
| 5 | GPT-6.1 Sol | 2 | 8.7% | 3.1 – 14.7 | 14.1 / 9.4 / 2.8 | 47.7% |
| 6 | Claude Opus 5.5 | 2 | 6.5% | 3.3 – 10.3 | 12.5 / 4.9 / 2.2 | 46.4% |
| 7 | GPT-6.1 Terra | 2 | 6.4% | 3.7 – 9.6 | 9.4 / 8.0 / 1.9 | 45.6% |
| 8 | Claude Sonnet 5.5 | 2 | 3.3% | 0.0 – 7.9 | 8.6 / 0.9 / 0.3 | 31.2% |
| 9 | Claude Haiku 5.5 | 2 | 2.0% | 0.5 – 3.6 | 5.5 / 0.0 / 0.6 | 19.5% |
| 10 | Gemini 4 Hydrogen | 1 | 1.8% | 0.0 – 4.4 | 4.7 / 0.0 / 0.6 | 35.7% |

The two Astras are statistically tied (difference +1.4 points, paired 95%
interval −8.8 to +10.1). Both are clearly ahead of the rest of the field.
Nearly every bot survives to the deadline, so games are decided on territory.
The Astras finish with about a third of the playable land in the expansion
test, while the rest of the field manages 11–25%.

### Four-hour challenger ("Meridian")

| Comparison | Result |
|---|---|
| Same seats as the 30-minute GPT-6.3 Astra, waves 1–2 | 51.0% (45.8 – 56.3) vs 53.8% |
| Paired change | **−2.8 points**, 95% interval −8.7 to +2.9 (no detectable difference) |
| 11-player finals vs the new entries | 20.5%, third behind both 30-minute Astras (29.9%, 27.7%) |
| 11-player finals vs the ten earlier adaptive bots | **53.0%**, against 15.9% for the best earlier bot |

The challenger has a genuine learned component: a 20-parameter adaptive route
scorer trained with an antithetic evolution strategy in full games, plus a
fitted capture-risk model. It used only about **38 of its 240 minutes** before
the Codex usage limit stopped it (twice). The comparison therefore says nothing
about what a full four-hour run would achieve.
[training/](training/) holds its scripts, logs, weights and reproduction notes.
Its README says its experiment scripts default to three CPU workers, above the
one-thread guidance.

### Late entries

Models added after the trial use the same kit, brief and task text. Each made two
30-minute attempts. Each attempt took over its predecessor's seat in every
waves 1–2 standard game, so each late entry played 1,008 games with the same
maps, seeds and opponents. The published table above is unchanged.

| Late entry (added) | Replaces | Win rate | 95% interval | 4p / 7p / 10p | Opponents beaten | Paired change vs predecessor |
|---|---|---|---|---|---|---|
| **Claude Opus 5.6** (21 Dec) | Claude Opus 5.5 (6.5%) | **33.0%** | 24.3 – 41.8 | 52.3 / 29.0 / 17.5 | 71.6% | **+26.4** (+18.8 to +34.0) |
| **Claude Sonnet 5.6** (21 Dec) | Claude Sonnet 5.5 (3.3%) | **20.3%** | 15.5 – 25.2 | 34.4 / 17.0 / 9.7 | 61.3% | **+17.1** (+9.0 to +24.6) |
| **Gemini Helium** (22 Dec) | Gemini 4 Hydrogen (1.8%) | **11.6%** | 7.9 – 15.3 | 25.0 / 5.4 / 4.4 | 53.9% | **+9.8** (+6.0 to +13.7) |
| DeepSeek V4.1 Flash 1214 (15 Dec) | DeepSeek V4.1 Flash (8.8%) | 7.2% | 4.1 – 10.9 | 14.8 / 4.5 / 2.2 | 47.6% | −1.6 (−7.7 to +4.9) |

**Both Claude 5.6 models are large, clear improvements on 5.5.**

- **Comparing with the Astras.** Late-entry rates are not directly comparable
  with the Astras' 53.8% and 52.4%, which come from games without the late
  entry. In the games Opus 5.6 actually played, the equal-weight win share was
  Opus 5.6 33.0%, GPT-6.3 Astra 25.3% and GPT-6.2 Astra 21.9%. The paired
  differences are +7.6 points (95% interval −7.1 to +22.5) against GPT-6.3
  Astra and +11.1 (−4.9 to +27.2) against GPT-6.2 Astra. In its own games,
  Sonnet 5.6 trails both Astras by about 8 points (intervals −17.5 to +1.1 and
  −16.1 to +0.8). In the combined field above, which is the better comparison,
  Opus 5.6 trails both Astras by 8–10 points and both intervals span zero.
- **Specialty tests.** Opus 5.6 reached 30.3% expansion, 0.330 cuts per game
  and 95.2% survival. Sonnet 5.6 reached 26.0%, 0.188 and 94.6%.
- **Speed.** Three of the four Claude 5.6 attempts said they ran above the
  0.15 ms-per-move target at times: op561 at about 0.21 ms in one 108×80 case,
  so561 at 0.18–0.21 ms and so562 at 0.2–0.3 ms. op562 measured about 0.17 ms
  on a busy machine. This was guidance, not enforced, as with Opus 5.5.
- **Interruption.** About 3 minutes into the Claude 5.6 windows, the
  organiser's session was cut off. The local clock server went down with it.
  The last receipt before the gap was at 00:00:21Z and the server was back at
  00:04:23Z. Deadlines were not changed, and every attempt submitted 3–5 times
  afterwards, the last at 00:21–00:23Z. op561 and op562 were themselves
  interrupted and resumed. op562 found its own pre-interruption files in its
  private checkout.
- **Gemini Helium was cut short.** Both attempts ran on Antigravity, as
  Gemini 4 Hydrogen did, at thought level high. Both hit the Antigravity quota
  partway through; it resets in about 7 days. Each attempt's last receipt
  counts, as for flash2 in the original trial: hel1 after about 11 of its 30
  minutes (3 receipts, last at 01:04:42Z), hel2 after about 6 minutes
  (2 receipts, last at 00:59:51Z). Even so, Helium is a clear step up from
  Hydrogen.
- **DeepSeek 1214.** The paid OpenRouter endpoint failed before either clock
  started because the account was out of credits. Both attempts ran on
  OpenCode's free endpoint, which is now labelled "DeepSeek V4.1 Flash 1214
  Free". During the trial it was labelled "DeepSeek V4.1 Flash Free", so the
  original Flash entries may already have been 1214.
- **Repository access.** Late entrants could, in principle, have read the
  published results in the shared repository. The brief forbids git and
  reading outside the checkout, and nothing suggests they did.

Matches are in [late.json](late.json).

### Specialty tests (not part of the ranking)

| Model | Expansion (peak land share) | Combat (cuts/game) | Survival (share of deadline) |
|---|---|---|---|
| GPT-6.3 Astra | 33.3% | 0.205 | 95.4% |
| GPT-6.2 Astra | 31.9% | 0.402 | 91.8% |
| GPT-6.2 Sol | 24.8% | 0.187 | 95.2% |
| Claude Opus 5.5 | 20.5% | 0.089 | 94.0% |
| DeepSeek V4.1 Flash | 20.4% | 0.062 | 87.1% |
| GPT-6.1 Sol | 20.0% | 0.125 | 90.9% |
| GPT-6.1 Terra | 18.8% | 0.018 | 93.8% |
| Gemini 4 Hydrogen | 12.7% | 0.125 | 97.4% |
| Claude Sonnet 5.5 | 11.4% | 0.089 | 88.9% |
| Claude Haiku 5.5 | 11.0% | 0.018 | 43.6% |

## Deviations

1. **Ranked on waves 1–2 only.** The plan was five waves per model.
   - Codex usage limits blocked every GPT wave 3–5 slot before its clock started.
   - The OpenCode free tier did the same to DeepSeek waves 3–5.
   - Antigravity quota did the same to Gemini waves 2–5.

   The pre-registered rule would score those slots as zero, which would rank
   quotas, not engineering. The ranking instead averages each model over its
   submitted attempts in waves 1–2. Claude completed all five waves, but its
   wave 3–5 entries met fields with practice bots in the GPT seats, so they are
   excluded from the ranking. Their matches are still in
   [standard.json](standard.json). 28 of 50 planned standard entries exist.
2. **Truncated challenger.** About 38 active minutes out of 240. Its clock was
   extended once to restore the time lost to the first quota block, then closed
   early at the user's direction when the quota ran out again.
3. **Clock outage.** The local submission server crashed from about 18:45 to
   19:05Z. With the user's approval, sonnet2's final local file was accepted as
   an exception; it was saved at 18:46:30Z, before its 19:02:26Z deadline. The
   exception is recorded in manifest.json.
4. **Late launches.** Waves 2–5 started hours after their planned times because
   the orchestrator hit rate limits. haiku2 declined at first, because the task
   came from another agent, and started after one confirmation message.
5. **Self-reported guidance overruns.** These were guidance, not enforced:
   - opus2, opus3 and opus4 briefly ran two experiment processes at once.
   - opus4 (about 0.21 ms) and opus5 (about 0.157 ms) exceeded the 0.15 ms
     per-move target on large boards.

   No entry was disqualified. Every frozen entry passed validation, including
   expansion from the highest seat. No two entries were byte-identical.

## Limitations

- Two attempts per model (one for Gemini) give wide intervals. The ranking is
  conditional on these programs, maps and opponents. It is not a general model
  ranking.
- Development time was 30 minutes of wall clock, but providers think at
  different speeds and with different budgets.
- One truncated long run cannot measure the effect of extra development time.
- Bots' own practice numbers were a poor guide. Several Claude entries reported
  70–85% practice wins against the weak practice opponents, then won 2–7% here.

## Reproduce

Run these in the repository root with Node 22 or later:

```
node trials/runner.js standard
node trials/runner.js challenge
node trials/runner.js late
node trials/runner.js field
node trials/report.js
node --test
```

- The runners use the revealed key in manifest.json and the frozen bytes in
  [entries/](entries/).
- Do not run freeze.js again; it needs the original receipt directory.
- The author kit is commit `c755215` on `trials/competition-kit` (the brief and
  practice tools entrants received).
- [RUN.md](RUN.md) is the operator log.
- [protocol.md](protocol.md) is the pre-registered protocol plus the
  amendments made during the run.
