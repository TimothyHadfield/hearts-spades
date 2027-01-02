# Plan: is there room above today's Hard? (Hearts and Spades, 2027-01-02)

## WHERE IT STANDS (keep this current)
Branch `look-ahead`, worktree `C:/Users/timha/AppData/Local/Temp/claude/wt/hearts-more`. Nothing is on main or live; no site file is touched.

| Step | Result |
|---|---|
| Is a strong look-ahead already live? | **Yes**: Hard (docs/ai-strength.md) deals the unseen cards 120-150 times, plays each deal out with the Medium rules and takes the best card; pass and bid too |
| 1. Is there room? (step `room`, run 53321240595) | read once: **every row missed the bar**, but the test doesn't show that Hard is near its ceiling (see its result) |
| 2. Two changes to the honest player (step `honest`, run 53322554757) | read once. **Spades: playing for the game instead of points (`win`) passed, 59.0% of 2,000 games against Hard (57.0 to 60.9).** Smarter play-outs (`deep`) missed. **Hearts: both missed, finished** |
| Next | the auditor looks at Spades `win`; no page work before that |

Start a GitHub step: name it in `.github/strong-run.json`, commit, `git push origin look-ahead:refs/heads/strong-run/<name>`.
Limits from the lead: 4 job-hours in all, 6 jobs at once. Each result is read once.

## Tim's words
"virtually as good as you can reasonably get them, and being nearly impossible to have a winning record against in the long run, no matter the human"; "you need to make sure the AI aren't cheating at all"; "It seems like you're often testing things quite a lot".

## 1. Is there room? Fixed BEFORE the games
For testing only, never for the site: a player that is handed the true hands, against today's Hard. Same decks, seats exchanged (Hearts: one against three Hards, in every seat. Spades: team against team, teams swapped). Whole games.

| Row | Player | Games | Seed |
|---|---|---|---|
| hearts-peek | today's Hard, its one made-up deal is the true one | 800 | 4101 |
| hearts-peek-deep | the same, and in the play-outs every seat tries each of its cards instead of playing by the Medium rules | 800 | 4101 |
| spades-peek | today's Hard with the true hands | 800 | 4102 |
| spades-peek-deep | as in Hearts, bids too, and without Hard's 60 points against a nil | 800 | 4102 |

**Bar (the lead's): Spades 60% of games, Hearts 32% (even: 25%), as measured shares.** Each game is judged on its own.
**Why a second row:** the plain row plays each card out once, by the Medium rules. If it gains little, that can also mean that one Medium play-out judges badly, and not that Hard is near the ceiling. So a game counts as "near the ceiling, stop" only when **both** its rows miss the bar. If only the deep row passes, the room lies in the play-outs.

### Result (run 53321240595, read once 2027-01-02, 0.3 job-hours)
| Row | Games won | 95% | Bar | Points a hand, peeker / Hard |
|---|---|---|---|---|
| hearts-peek | **14.6%** (even 25) | 12.1 to 17.1 | 32 | 8.4 / 6.9 (lower is better) |
| hearts-peek-deep | **22.9%** | 20.0 to 25.8 | 32 | 7.7 / 7.3 |
| spades-peek | **1.9%** (even 50) | 0.9 to 2.8 | 60 | -27.6 / 29.4 |
| spades-peek-deep | **28.6%** | 25.5 to 31.7 | 60 | 6.9 / 20.0 |

All four missed, so by the rule above: stop, no further games.
**What it does not say:** that Hard is near the ceiling. Knowing more can't make a good player weaker, and here it lost to Hard (clearly in three rows; in hearts-peek-deep the interval still touches even). So these peekers use the true hands badly, and they can't serve as a ceiling.
- Not a bug in what they are given (*measured*): among Medium players, whom it predicts exactly, the peeker's forecast never got worse and came true to the point in 40 hands of each game (`tests/strong.test.js`).
- *Reasoned:* it trusts one exact line of play per card. Hard's players don't follow that line, so its plans break: its nils held 31% of the time and its contracts failed 54% of the time. Honest Hard averages 120-300 deals, which makes it careful.
- The better play-outs lifted the peeker a lot on the same decks (Spades 1.9 to 28.6%, Hearts 14.6 to 22.9%). In Spades that row also dropped the 60 points against a nil, so the rise isn't the play-outs' alone. It is a hint, not a proof, for the honest player.

## 2. Two changes, one at a time, only for a game with room
The lead's examples are in Hard already: it plays out by the Medium rules, and weighs deals by the cards seen (Hearts) and the bids seen (Spades bidding; for Spades card play it was tried on 2026-12-01 and gave nothing). So:
- **deep**: in the play-outs, for the next tricks, every seat tries each of its cards with a Medium play-out in that made-up deal. Its rivals are then no longer Medium players.
- **win**: a finished play-out is judged by the chance to win the *game* from the score, not by points (pass, bid and card). The formula is reasoned, not fitted: `winChance` in `tools/strong/*-x.js`.

**Bar: lower 95% bound above 52% of games (Spades), above 27% (Hearts), against today's Hard given as many deals as fit in the same time a card.** Sizes, seeds and Hard's number of deals are written here before those games. No gain = log it, the line is finished.

### The run (step `honest`), fixed BEFORE its games; the lead said go 2027-01-02
Whole games, seats exchanged on the same decks, one read, reasoned 2.5 job-hours (0.3 of 4 are used).
| Row | Player | Against | Games | Seeds | Bar |
|---|---|---|---|---|---|
| hearts-deep | `deep` for all tricks left, 40 deals a card; pass as today | three Hards with 1,480 deals a card | 1,200 | 4301-4302 | lower bound above **27%** |
| spades-deep | `deep` for all tricks left, 50 deals a card; bid as today | Hards with 2,210 deals a card | 1,200 | 4311-4313 | lower bound above **52%** |
| hearts-win | `win`, otherwise Hard | three Hards as they are | 2,000 | 4321 | lower bound above **27%** |
| spades-win | `win`, otherwise Hard | Hards as they are | 2,000 | 4331 | lower bound above **52%** |

The numbers of deals give both sides the same time a card: measured on the laptop, `node tools/strong/time.js`, 29 ms in Hearts and 49 ms in Spades. The bound of a row in parts is pooled from the parts.

**Control: is the true-hands player broken?** Against Hard, the decks of the room test.
| Row | Player | Games |
|---|---|---|
| hearts-one-deal, spades-one-deal | Hard with ONE honest made-up deal a decision (pass and bid too) | 200 each |
| spades-peek-bid-only, spades-peek-play-only | true hands for the bid only, or for the cards only | 200 each |

Read like this: one honest deal about as bad as the true hands (Spades 1.9%, Hearts 14.6%) = "it trusts one line too much" holds. Much better than the true hands = the true-hands player has a fault, and the last two rows say where.

Both changes miss in a game = logged, the line is finished for that game.

### Result (run 53322554757, read once 2027-01-02, 3.2 job-hours; 3.5 of 4 used in all)
| Row | Games won | 95% | Bar | |
|---|---|---|---|---|
| **spades-win** | **59.0%** of 2,000 | 57.0 to 60.9 | 52 | **passed**, same time a card (2.1 ms) |
| spades-deep | 46.3% of 1,200 | 43.6 to 49.0 | 52 | missed, weaker than Hard with more deals |
| hearts-deep | 27.8% of 1,200 | 25.4 to 30.2 | 27 | missed |
| hearts-win | 26.7% of 2,000 | 24.9 to 28.5 | 27 | missed |

| Control | Games won of 200 | 95% |
|---|---|---|
| hearts-one-deal | 2.5% | 0.4 to 4.6 |
| spades-one-deal | 0 of 200 | |
| spades-peek-bid-only | 17.0% | 11.9 to 22.1 |
| spades-peek-play-only | 23.5% | 17.8 to 29.2 |

- **The true-hands player has no fault that this control can see:** one honest deal is even worse than the true hands in both games, so trusting one line too much is enough to explain it. Bid and cards each lose on their own.
- **Hearts is finished:** both changes missed. That doesn't prove today's Hard is at the ceiling, only that these two changes don't clear the bar.
- **spades-win** wins more games with *fewer* points a hand (26.8 against 30.5). *Reasoned:* that is what playing for the game and not for the hand looks like. Which of its decisions (bid, nil or cards) bring the gain was not measured.
- Not measured for spades-win: weaker or other styles of rivals, other targets than 500, house rules, a human partner. It uses the scores and bags on the table, nothing hidden.

**Next:** the auditor looks at `win` in `tools/strong/spades-x.js`. No page work before that.

## Honest or not
- Every player gets the arena's view: other hands blank, other passes blank. The true hands are an extra argument that only a `peek=1` player is given (`truthFor` in `tools/arena.js`).
- `node tests/strong.test.js`: with the switches off the trial players pick what Hard picks, card, pass and bid. With `deep` and `win`, exchanging the hidden hands changes neither the view nor the answer; the peeking player's answers do change, so the check can see a peek.
