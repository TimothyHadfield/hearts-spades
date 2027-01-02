# Spades: Hard plays for the game, not for the hand's points (2027-01-02)

Branch `spades-game`. Nothing on main or live. **The lead merges without a new audit if every bar below holds.**
Where it comes from: branch `look-ahead`, `docs/look-ahead-plan.md`. The tested player (`x:hard@win=1`, commit 213ca3a) won 59.0% of 2,000 games to 500 against Hard (57.0 to 60.9), run 53322554757. Auditor: GO WITH CHANGES; the changes are in here.

## What changed
- `js/spades-ai.js`: Hard judges a finished play-out by the chance to win the game from the score and the bags (`winChance`), for bids and cards. Same deals, same play-outs. Only public numbers are used.
- **Ties (auditor):** where several cards or bids are equally good for the game (it is won or lost whatever they do), the one with the most average points is taken. The tested player took the first legal card there.
- **Where: default rules only, game to 500.** Every other rule in Settings keeps the old play (`playsForGame`): other targets, no nil, blind nil on, no bag penalty, nil tricks help partner, lead spades any time, 2♣ leads, lose at, team minimum, jokers, 2♠ high, Whiz, Mirror, Suicide. The blind nil card swap is untouched.
- Hints, the bid advisor and "points lost" still count points, as before, so a hint can differ from what Hard would do near the end of a game.
- Easy, Medium and Hearts are as they were.

## Checks
`node tests/spades-game.test.js`: fixed questions (`tests/fixed-questions.js`) with the answers of the tested player, its ties decided by points, and of main's computers (`tests/fixed-answers.json`, written by `tools/make-answers.js`); old saved games, an online room, planted faults.

## The run with the code that ships, fixed BEFORE its games
Whole games to 500, default rules, teams exchanged on the same decks, fresh seeds, every pair saved (`rows`), each read once. "Old Hard" = `new:hard@win=0`, the same answers as main's Hard (tested). Reasoned 2 job-hours of 3, 6 jobs at once.

| Job | Row | Games | Seed | Bar |
|---|---|---|---|---|
| vs-old | new Hard team against old Hard team | 3,000 | 4501 | lower 95% bound above **52%** |
| partner-new, partner-old | one Hard with a **Medium partner**, against two old Hards: new, then old, in the same seats | 4,000 each | 4502 | difference new minus old, pair by pair: lower bound above **-3 points** |
| rivals-new, rivals-old | a Hard team against **Medium rivals**: new, then old, in the same seats | 4,000 each | 4503 | the same: above **-3 points** |
| tests | all node tests, then 300 pairs of hands, new against old Hard | | 4504 | tests pass; time a card and a bid at most 10% above the old Hard's |

Reported again without a bar: how many nils it bids and makes (59% run: 4,930 bid and 56% made, against 4,494 and 63%).

### Result (run 53329494947, code 897c852, read once 2027-01-02, 1.5 job-hours): every bar passed
| Row | New Hard | Old Hard, same seats and decks | Bar |
|---|---|---|---|
| vs-old, 3,000 games | **58.9%** (57.3 to 60.6) | | passed (52) |
| Medium partner, against two old Hards, 4,000 each | 36.7% (35.3 to 38.1) | 32.1% (30.8 to 33.5) | difference **+4.5** (2.9 to 6.2): passed (-3) |
| Medium rivals, 4,000 each | 93.4% (92.7 to 94.2) | 90.5% (89.6 to 91.4) | difference **+2.9** (1.9 to 3.9): passed (-3) |
| Time, tests job | 1.1 ms a card, 7.1 ms a bid | 1.1 and 7.0 | passed |

**Nils, again:** it bids more of them and makes fewer. Against the old Hard 7,409 bid and 57% made, the old Hard 6,661 and 63%; with a Medium partner 4,510 and 58% against 4,023 and 63%; against Medium no difference (6,183 and 95% against 6,253 and 96%). It also scores fewer points a hand against the old Hard (26.5 against 29.1) while winning more games.
Every pair of games is in the run's artifacts for 90 days; `node tools/paired.js` recomputes the table.
**Not measured:** human partners and rivals, an iPhone's speed.
Page: `node tests/spades-game.ui.mjs` (a game at Hard through the worker, reload, Lab text; phone and laptop).

**Text on the site:** the Lab tab's Hard row gets row rivals-new (share and games) and the line "Beat the old Hard in X% of N computer games to 500, standard rules" from vs-old. Rating as in `js/profile-hs.js`: Medium 1540 + 400·log10(p / (1 - p)), rounded to 10, p = rivals-new.
