# Stronger Hard computers (2026-12-01)

## 1. What "perfect" means here, and can a phone reach it?
Hearts and Spades are hidden-information games for 4 players (Spades is 2 v 2). Neither is solved, and
"perfect" has no single meaning: with more than two sides there is no one equilibrium to compute, and
even two-team Spades has an information-set tree far too large to solve. The practical target is the
best expected score against strong opponents given only what your seat may know. Exact solving is out
of reach on any machine, let alone a phone; what a phone *can* do is determinized look-ahead
(thousands of sampled deals per move) with sound card counting and good inference about hidden hands.

## 2. Method chosen, and why
Both Hard players were already "Perfect Information Monte Carlo" (PIMC): deal the hidden cards at
random consistently with what the seat knows (voids shown, cards it passed or swapped), play each
legal card out with the Medium rules for everyone, and keep the best average. This is the method behind
the strongest published Hearts program (Sturtevant) and is still called the state of the art for
trick-taking games (Long, Sturtevant et al. 2010). The old computers were limited by speed (30-40 slow
play-outs per card) and by uniform deals that ignored what the others' play and bids reveal.

What changed:
- **Fast simulators** (bit masks, no allocation): the same rules and the same Medium play as the
  real code, checked card for card in `tests/ai.test.js` (Hearts 640 deals in every variant, Spades
  800 deals in every house rule). Play-outs are about 50x cheaper, so Hard uses 120-150 deals per move.
- **Inference (Hearts play):** each sampled deal is weighted by how well it explains the cards the
  others actually played (a deal where an opponent "should" have played differently counts less).
- **Hard pass (Hearts):** candidate passes built from the 7 cards the pass rule likes best (35
  combinations) are each tried in the same 60 random deals (the others pass by the Medium rule), the
  hand is played out, and the pass with the fewest expected points wins. Uses only its own 13 cards
  and the pass direction.
- **Hard bid (Spades):** 300 sampled deals, every candidate bid (rough count ±3, and nil) played out on
  the same deals; deals are weighted by how well they explain the bids already made; a nil must beat
  the best number bid by 60 points because Medium play-outs set nils less often than a strong table.
- ISMCTS (Cowling, Powley, Whitehouse) was considered: it fixes PIMC's "strategy fusion" but needs far
  more iterations per move than a phone can spend in under a second; parked as the next step.

## 3. Sources
- Sturtevant, Hearts program page and results (Monte Carlo hand sampling; 55.8 vs 75.1 points a game against Hearts Deluxe): https://webdocs.cs.ualberta.ca/~nathanst/hearts.html
- Sturtevant & White, learning in Hearts: https://webdocs.cs.ualberta.ca/~nathanst/papers/heartslearning.pdf
- Long, Sturtevant, Buro, Furtak, "Understanding the Success of Perfect Information Monte Carlo Sampling in Game Tree Search" (AAAI 2010): https://cdn.aaai.org/ojs/7562/7562-13-11092-1-2-20201228.pdf
- Cowling, Powley, Whitehouse, "Information Set Monte Carlo Tree Search" (2012): https://eprints.whiterose.ac.uk/75048/1/CowlingPowleyWhitehouse2012.pdf
- Whitehouse, PhD thesis (ISMCTS used in AI Factory's commercial Spades): https://etheses.whiterose.ac.uk/8117/
- Cohensius et al., "Bidding in Spades" (2019; bidding as expected-utility over bids): https://arxiv.org/abs/1912.11323
- Determinization with MCTS for Hearts (Utrecht thesis): https://studenttheses.uu.nl/handle/20.500.12932/37736

## 4. Measured results (2026-12-01, `tools/arena.js`, seeded; frozen old computers in `tools/baseline/`)
Every Hearts deal is played 4 times with the new Hard in each seat; every Spades deck is played twice
with the teams swapped. Other hands are blanked before a computer decides (like an online room).

| Test | Games | Result (95% interval) |
|---|---|---|
| Hearts: new Hard vs 3 old Hard, points a hand (lower better) | 280 deals = 1,120 hands (seeds 3 + 4) | **6.26 vs 7.54**: gap −1.28 (−1.81 to −0.75); 17% fewer points |
| Hearts: old Hard vs 3 old Hard (fairness check) | 40 deals | gap +0.70 (−0.56 to +1.96): even |
| Hearts: Hard vs 3 Medium (Lab number) | 200 deals = 800 hands | 4.64 a hand (old Hard 5.63 on the same deals) |
| Spades: new Hard team vs old Hard team, games to 500 | 100 games | **73% won (65.5–80.5%)**; 32.3 vs 16.3 points a hand |
| Spades bid accuracy in that match | 1,397 hands each | nils made 66% (old 42%); set rate 20% (old 17%); bids 5.9 vs 5.0 a team |
| Spades: single hands, new vs old Hard | 300 hands | +19.5 points a hand (8.1–30.8) |
| Spades: Hard team vs Medium team (Lab number) | 120 games | 90.8% (old 90.9%: Medium is beaten either way) |

Things tried that did not help (measured, not shipped): 300 deals per Hearts move instead of 120
(no gain: Medium play-outs are the limit, not sample count); Spades play-time bid inference (+0.2,
noise); turning Spades bid inference off (−1.7, noise; kept on).

Move time (`node tools/time-ai.js`, fastest of 5 tries, laptop under full load): Hearts move median
6 ms (max 18), Hearts pass 37 ms (max 113), Spades move 11 ms (max 59), Spades bid 61 ms (max 336).
At about 3x slower on a phone that is under about 1 s everywhere; moves and bids run in the worker.
The Hearts pass runs on the page at the deal (3 computers, about 0.1 s here, about 0.3 s on a phone).

**2027-01-02, Spades Hard plays for the game** (chance to win from the score instead of points, default rules to 500 only;
docs/spades-game-plan.md): beat the Hard above in 58.9% of 3,000 games (57.3 to 60.6), and Medium in 93.4% of 4,000
(the Hard above: 90.5% on the same decks). Same time a move. This settles point 4 below for Spades. Hearts: the same idea
and smarter play-outs were tried and missed their bar (branch `look-ahead`, docs/look-ahead-plan.md).

## 5. Next step toward perfect
1. Stronger play-outs: replace Medium in the simulator with a cheap learned or tuned policy (the
   single biggest limit; more samples didn't help).
2. Spades bidding against strong tables: the new Hard is set 20% of the time; tune a set penalty and
   nil bias by self-play (new vs new), or model opponents as Hard in the bid play-outs.
3. Information-set MCTS (Cowling et al.) in a worker with a ~1 s budget to remove strategy fusion.
4. Game-score awareness (play for the game, not the hand: near 100 in Hearts, near 500 / bags in Spades).
