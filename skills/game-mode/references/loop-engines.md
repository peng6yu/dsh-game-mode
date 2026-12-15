# Loop engines

Five shapes cover almost every small game. Each one has a failure mode that shows up
immediately, so the numbers below are the difference between a prototype and a game.

Pick one. A game with two loops has no loop.

---

## 1. puzzle-pressure

The player reads a board, commits a move, lives with the consequence. Pressure comes from
limited attempts, not from a clock.

Requirements:

- Level one is winnable blind, first try, in 10-20 seconds. If a designer has to explain it,
  it is not level one.
- Every generated board is solvable **by construction**: build the solution first, then
  scramble backwards from it. Never generate and hope.
- A wrong move must be visible before it is committed (ghost preview, count, colour shift).
- Retry is instant and free. Punishment lives in the score or the board state, never in
  waiting.

Failure mode: the player cannot tell why they lost. Fix with a consequence preview, not with
a tutorial.

Build it as: a board model (array or grid), a solver or a reverse-scramble generator, an
input router that maps pointer position to a cell, and one animation per transition.

## 2. strategy-combo

The player builds a plan from parts and watches it run.

Requirements:

- At least **two viable options at every decision**. A choice where one branch is always
  correct is not a decision.
- A focused build reaches at least **1.5x** the output of an unfocused one, otherwise the
  choice is decoration.
- At least **two different winning archetypes** (e.g. wide-and-slow vs narrow-and-fast).
- No single option may win more than **80%** of runs once both sides use what they learned.
- Combat states (health, ammo, cooldowns): i-frames at least **0.4s**, and the telegraph
  must start at least **0.25s** before the hit lands.

Failure mode: every build converges. Fix by making the parts multiplicative with each other
but scarce in number.

## 3. skill-flow

The player's hands get better. This is the classic endless game: one verb, rising speed,
one mistake ends the run.

Requirements:

- Speed ramps smoothly. No 8% jump in one step; if the player can feel the gear change,
  it is too big.
- No forced death under **10s**, and no permanent plateau: the curve keeps rising until the
  player dies.
- Every death is attributable: something was visible and possible to survive. Random spawns
  that cannot be reached are the number one reason a run feels unfair.
- Gap/step spacing shrinks with speed but never below the size of the player plus breathing
  room. Compute the minimum, clamp to it, and stop the ramp there rather than shrinking past
  it.
- Restart is one input and takes under **0.4s**.

Failure mode: difficulty comes from speed alone, so the ceiling is reflex, not skill. Add
one thing to read (a moving hazard, a pickup line) before adding more speed.

## 4. progression-rng

The player invests, the game gives back. Idle, clickers, roguelite runs with meta unlocks.

Requirements:

- Visible progress at least every **20-30s**: a number goes up, a bar fills, a thing unlocks.
- Pity: after N failures (usually 5-8), the next roll is guaranteed. Without it, a bad
  streak ends the session and the player never comes back.
- The first upgrade is affordable in under **60s** of play. If the first decision is later,
  the game is not a progression game, it is a waiting game.
- Numbers grow in readable steps (x2 or +50%), not x1.07. Denominations should be
  distinguishable at a glance.

Failure mode: the reward is a number with no consequence. Every unlock must change what the
player can do or see.

## 5. sandbox-explore

The player pokes a system and watches what happens. Toys, builders, physics playgrounds.

Requirements:

- No fake countdowns and no fail state unless the player opts into one.
- Nothing softlocks: every action is reversible, or the world regenerates.
- Physics stable: clamp dt (0.25s max), cap particle counts, and never let an entity's
  position become NaN or Infinity - one NaN silently kills a whole scene.
- Camera never strands the player: clamp to bounds, and if it follows, lead the movement
  rather than trail it.
- Something must react within **1s** of the first interaction, even if it is small.

Failure mode: an empty stage with no toy. Provide 3 things that interact with each other
before you polish any of them.

---

## Choosing under pressure

| you have | build |
| --- | --- |
| 30 minutes | skill-flow with one verb and a spawner |
| an hour | puzzle-pressure with hand-built levels 1-3 |
| a theme but no mechanic | sandbox-explore: give the player two objects that interact |
| a desire for replay | strategy-combo with 6 parts and 2 win conditions |
| a vertical (9:16) target | skill-flow or puzzle-pressure - both read well on a phone |

## Score and stakes

Give the player a number to beat even when there is no win state: distance, gates threaded,
cells cleared, seconds survived. Persist the best in memory (not localStorage - a fresh
open should be a fresh start unless the game is explicitly about progression).

If losing has no cost, the loop has no tension. The cheapest cost is the run itself: one
mistake, back to zero, restart in one input.
