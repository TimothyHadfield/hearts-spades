# Plan: is there room above today's Hard? (Hearts and Spades, 2027-01-02)

## WHERE IT STANDS (keep this current)
Branch `look-ahead`, worktree `C:/Users/timha/AppData/Local/Temp/claude/wt/hearts-more`. Nothing is on main or live; no site file is touched.

| Step | Result |
|---|---|
| Is a strong look-ahead already live? | **Yes**: Hard (docs/ai-strength.md) deals the unseen cards 120-150 times, plays each deal out with the Medium rules and takes the best card; pass and bid too |
| 1. Is there room? (step `room`) | not run yet |
| 2. Two changes to the honest player | only if there is room |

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

## 2. Two changes, one at a time, only for a game with room
The lead's examples are in Hard already: it plays out by the Medium rules, and weighs deals by the cards seen (Hearts) and the bids seen (Spades bidding; for Spades card play it was tried on 2026-12-01 and gave nothing). So:
- **deep**: in the play-outs, for the next tricks, every seat tries each of its cards with a Medium play-out in that made-up deal. Its rivals are then no longer Medium players.
- **win**: a finished play-out is judged by the chance to win the *game* from the score, not by points (pass, bid and card). The formula is reasoned, not fitted: `winChance` in `tools/strong/*-x.js`.

**Bar: lower 95% bound above 52% of games (Spades), above 27% (Hearts), against today's Hard given as many deals as fit in the same time a card.** Sizes, seeds and Hard's number of deals are written here before those games. No gain = log it, the line is finished.

## Honest or not
- Every player gets the arena's view: other hands blank, other passes blank. The true hands are an extra argument that only a `peek=1` player is given (`truthFor` in `tools/arena.js`).
- `node tests/strong.test.js`: with the switches off the trial players pick what Hard picks, card, pass and bid. With `deep` and `win`, exchanging the hidden hands changes neither the view nor the answer; the peeking player's answers do change, so the check can see a peek.
