# Running the December 14 comparison

The trial kit is committed as c755215 on trials/competition-kit. The parent must stay there until the last wave has launched. All trial evaluation files live in the untracked trials directory at the repo root, outside entrant worktrees. Previous live arena is preserved via Tailscale 4180 serving a copy of the original arena at ae83f4f. Tailscale 4181 serves the trial page. Use http://gpu-cluster.tailb9c821.ts.net:4181/ in replies. Clock listens on localhost only. In PowerShell set:

    $root="$env:LOCALAPPDATA\TilemanTrials\dec14"

Do not poll delegates, inspect their work in progress or publish trial results before the four-hour window ends. Completion turns only need to acknowledge submissions, unless an actual blocker arises. All other work has one-shot schedules. Waves 1–5 launch 09:51, 10:26, 11:01, 11:36 and 12:11 MST using T3 isolated worktrees. 12:55 MST standard scoring and 13:58 MST final challenger scoring. Rescheduled after orchestrator 429 failures: waves 2 and 3 did not launch on time. Actual launches are wave 1 at 09:51, wave 2 at 11:35, wave 3 at 12:06, wave 4 at 12:38 and wave 5 at 13:10 MST. Standard scoring is at 13:44 MST and final challenger scoring at 14:05 MST. Waves still do not overlap. The fixture run in the dry-run directory is synthetic and is never for publication. Never include user credentials, raw chat logs or runtime settings in the repo.

## Standard stage (now 13:44)

1. Confirm the five waves launched. If a wave was missed due to a scheduler failure, arrange the missing launches from the same kit, using the scheduled prompts. Never duplicate attempts. Allow any still-open slots to reach deadline. Keep delayed scoring on a one-shot schedule. At this stage do not inspect the long entry. Once short deadlines pass, use git switch -c trials/dec14 main (unless already on this results branch). This brings back the prior arena needed by the evaluation. Keep trials/ files intact. No changes to the original adaptive league needed.
2. Run node trials/freeze.js "$root" standard. It checks time and hashes. Look for missing submissions. A missed cutoff is zero, do not invent or patch bot code. Inspect submitted files for prohibited behavior and syntax before importing. For invalid submissions retain the receipt but mark manifest.entries[id].missing with the reason, document it and never run unsafe code. No arbitrary strategy disqualifications. Format neither the entry files nor generated JSON. Compare the 50 hashes and note any exact duplicates.
3. Run node trials/validate.js standard and node --test. Timeouts or invalid decisions need diagnosis. Keep the real submissions frozen. Run node trials/runner.js standard "$root\key" and let it finish, even if it takes minutes. This writes 3600 games to trials/standard.json. Keep the key and score files local. No PR until final stage.

## Final stage (now 14:05)

1. Confirm standard stage completed. Complete it if needed. After long deadline run node trials/freeze.js "$root" challenge. Inspect the frozen long entry before running. Use the long delegate's terminal report for training and ablation evidence if available. Preserve its training scripts, learned weights and replication notes in trials/training from its reported checkout, checking for machine-specific paths and secrets first. No further tuning. If the long entry lacks a learned component disclose it. No replacing a failed entry with another author.
2. Run node trials/validate.js challenge, node trials/runner.js challenge, node trials/report.js and node --test. The report validates the schedule and sampled replays and computes 5000 paired bootstrap draws. Check all ten previous bots in arena/bots against ae83f4f before scoring previous finals. Check every seat for systematic failures, document performance, actual submission times, differences and any limitations. Do not discard unfavorable tests. Publish only real data.
3. Serve via the existing site. Copy trials/index.html, trials/manifest.json, trials/standard.json, trials/challenge.json, then trials/summary.json to "$root\site". Copy trials/protocol.md there named protocol.txt. Verify HTTP and that the page renders. The public path is tailnet only. Once all clocks have ended stop ONLY the trial-clock process after verifying its command line and PID against "$root\pid". Restore tailscale serve --bg --http=4180 --yes "$((Resolve-Path arena).Path)" once the previous arena is back in the root checkout. Never expose the receipts folder or key directory.
4. Document actual results in trials/README.md, link from main README, include a replay recipe, the pinned author kit ID, any excluded entries and challenger training evidence. Commit the trials directory on trials/dec14 based on main, preserving submitted byte hashes (see .gitattributes). Use git -c user.name=Codex -c user.email=codex@localhost commit if needed. Open and merge a PR following project instructions. Keep the existing adaptive arena intact. Reply with results, linked trial page, paired CI, direct final results, limitations and PR.

## Reproduce from frozen results

Use Node 22+ in repo root, run node trials/runner.js standard, node trials/runner.js challenge, node trials/report.js and node --test. They use the revealed manifest key and frozen entries. Do not run freeze.js again without the original receipts. For another competition use a new commitment and an empty receipt directory. The local clock is meant for cooperative agents on one trusted machine, not untrusted network clients.

## Deviations recorded on December 14

- Waves 2 and 3 missed their launch times because the orchestrator hit provider 429 rate limits. They were relaunched on the non-overlapping schedule above.
- haiku2 declined the first launch because the task came from another agent. It did not start its clock. It received one confirmation message relaying the user's request, along with the unchanged task text.
- gemini2 started its clock at 18:32:58Z. The Antigravity quota ran out before it submitted anything (reset in about 150 hours). The user chose to keep Gemini on Antigravity only. gemini2 to gemini5 count as missing (provider quota) and are not relaunched on another route. Gemini is scored on gemini1 alone, and this is disclosed as a limitation.
- 2026-12-14 ~18:45Z–19:05Z: the clock server process died (cause unknown, PID 15368, session 0). It was restarted detached at 19:05Z as PID 27204 from the same trial-clock.mjs, and the receipt dates were preserved. opus2 and sonnet2 lost about 16 minutes of submission ability. The user approved accepting sonnet2's last local file, saved at 18:46:30Z (before its 19:02:26Z deadline), as an exception. See "$root\exceptions.json". freeze.js honours `acceptedFile` and `extensionMinutes` from that file and copies the exception into the manifest.
- Codex usage limit: the four-hour challenger ("long") failed at 17:10:09Z with "You've hit your usage limit" after 19.5 of its 240 minutes. All wave-2 GPT launches at 18:33Z failed with 429 before starting their clocks. The proxy reported a reset at about 21:56Z. The user chose to resume after the reset and give long back its lost time: 220 minutes from the moment it is resumed. The extension is recorded as long.extensionMinutes in exceptions.json, and the clock deadline in receipts/long.json is moved to match.
- DeepSeek V4.1 Flash Free hit the OpenCode free usage limit. flash2 submitted 3 checkpoints before failing. flash3 failed before starting its clock, so that slot is unused. Retry flash at each later wave. Slots that never start count as missing.

## Resume plan (set 2026-12-14 20:55Z)

Waves now run per provider. Claude and DeepSeek slots run whenever the wave fires. GPT (Codex) slots only run once the Codex quota is available. To check it, send a tiny request through the local model proxy. A 429 cooldown response reports the reset time. If Codex is blocked, do not launch GPT slots. Reschedule that step one-shot for the reset time plus 3 minutes. Never launch a slot that already has a receipts/<id>.json. Launch each slot with exactly the scheduled task text. Before the final scoring stage, wait until every started clock (including long) has passed its deadline and no GPT wave is still pending.
- Self-reported single-thread lapses: opus2, opus3 and opus4 each said they briefly ran two experiment processes at once early on, then kept to one thread. CPU limits were guidance rather than enforced, so no penalty applies. Disclosed.
- opus4 self-reports about 0.21 ms per move on the largest boards, and opus5 about 0.157 ms; both are above the 0.15 ms target. Latency was guidance, not an enforced limit. validate.js records test time; disclose it and do not disqualify.
- Resume at 22:00Z: the Codex probe returned 200. long was extended by 290 min, giving a deadline of 2026-12-15T01:40:36Z with 220 min remaining, and its thread was told to continue. GPT wave 2 and Claude wave 5 launched at about 22:01Z. flash5 failed before starting its clock (OpenCode free limit again). GPT waves 3, 4 and 5 are scheduled at 22:35Z, 23:10Z and 23:45Z; each checks the Codex quota first and retries the unused flash slot. Final scoring is scheduled for 01:46Z and reschedules itself if any window is still open.
- About 22:19Z: Codex hit its usage limit again after about 18 minutes of the long challenger plus 5 GPT wave-2 agents. Reset is about 03:00Z (20:00 MST). All GPT wave-2 slots had 4–7 receipts before their 22:30Z deadlines; a622's last receipt was at 22:10Z. long reached 7 receipts (last at 22:18Z) and is blocked again, with about 200 minutes left on its 01:40Z deadline. GPT waves 3–5 and final scoring are paused until the user decides how to proceed.

## Late entry (15 December)

- The user asked to add DeepSeek V4.1 Flash 1214. The paid OpenRouter endpoint (openrouter/deepseek/deepseek-v4.1-flash-1214) failed for both slots before their clocks started: there were not enough OpenRouter credits. Relaunched on opencode/deepseek-v4.1-flash-free, now labelled "DeepSeek V4.1 Flash 1214 Free", variant high.
- The clock server was restarted with slots dsk1 and dsk2. Both worktrees came from kit commit c755215, with the original task text and the ID substituted.
- dsk1 ran 15:44:59Z to 16:14:59Z (5 receipts, last at 16:10:35Z). dsk2 ran 15:45:00Z to 16:15:00Z (6 receipts, last at 16:00:57Z). Both were frozen after their deadlines. The scan found nothing prohibited, syntax checked out and validation passed 4/4.
- Fix: trials/.gitattributes began with a UTF-8 BOM, which stopped the entries/*.js -text rule from applying. Fresh checkouts converted 19 committed entries to CRLF and broke their hashes. Removed the BOM.

## Late entries: Claude Opus 5.6 and Claude Sonnet 5.6 (21 December)

- The user asked to add Opus 5.6 and Sonnet 5.6. Both used claudeAgent at effort high, matching the Claude 5.5 entrants. Slots op561, op562, so561 and so562 used kit commit c755215, with the original task text and the ID substituted.
- Clocks started at 23:57:39Z to 23:57:45Z; deadlines were 00:27:39Z to 00:27:45Z.
- At about 00:00–00:04Z the organiser session was interrupted and the clock server stopped with it. It was restarted at 00:04:23Z; receipts were on disk and deadlines did not change. The last receipt before the gap was op561 at 00:00:21Z. so562 received an organiser notice. The other three could not be messaged, because they were busy in their own subagents, but they resubmitted normally.
- Final receipts: op561 4 receipts (last 00:22:48Z); op562 4 (00:22:25Z); so561 3 (00:21:29Z); so562 5 (00:22:01Z). All were frozen after their deadlines. The scan found only the word "window" in comments. Module-level state is limited to read-only config tables. Syntax checked out, validation passed 4/4 and there were no duplicate hashes.
- Dry run before scoring: with copies of opus1/2 and sonnet1/2 in the new seats, the late stage reproduced the published Opus 5.5 and Sonnet 5.5 rates exactly (6.533%, 3.266%). DeepSeek 1214's 1,008 records were byte-identical after the refactor.
- Self-reported speed overruns: op561 (0.21 ms, one case), so561 (0.18–0.21 ms), so562 (0.2–0.3 ms) and op562 (0.17 ms on a busy machine). Disclosed; not disqualifying.

## Combined field (22 December)

- The user asked for a proper like-for-like comparison including the late entries. Ran stage field: 13 models, 1,248 games, key = revealed key + "/field". No new entries were needed.
- Result: GPT-6.2 Astra 48.7%, GPT-6.3 Astra 46.9%, Claude Opus 5.6 38.8%, Claude Sonnet 5.6 25.6%, GPT-6.2 Sol 19.9%, then the rest at 0.8–7.4%. Opus 5.6 trails the Astras by 8–10 points, and both intervals span zero. This corrects the earlier reading from the seat-swap games, where Opus 5.6 led the Astras in its own games.

## Late entry: Gemini Helium (22 December)

- The user asked to test Gemini Helium. It ran on antigravity gemini-helium at thought_level high, matching Gemini 4 Hydrogen. Slots hel1 and hel2 used kit commit c755215 and the original task text. Clocks ran from 00:53:31Z to 01:23:31Z.
- Both hit the Antigravity individual quota mid-run (reset in about 168 h). hel1 had 3 receipts, the last at 01:04:42Z; hel2 had 2, the last at 00:59:51Z. As with flash2 on 14 December, the last receipt counts.
- Both were frozen after their deadlines. The scan was clean, module-level names are constant tables only, syntax checked out, validation passed 4/4 and there were no duplicate hashes. Earlier late-entry records were byte-identical after appending.
- Seat swap vs Gemini 4 Hydrogen: 11.6% vs 1.8%, +9.8 points (+6.0 to +13.7).
- Combined field re-run with 14 models (1344 games): GPT-6.3 Astra 51.0%, GPT-6.2 Astra 49.2%, Claude Opus 5.6 37.3%, Claude Sonnet 5.6 23.3%, GPT-6.2 Sol 21.3%, Gemini Helium 10.8%.
