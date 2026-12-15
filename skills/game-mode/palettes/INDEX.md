# Palettes

Twelve palettes, one contract. Each file is a `:root` block with the same fourteen
tokens, so any of them drops onto any game built with this skill:

    node ../scripts/palette.mjs apply midnight-arcade game.html --out game.html

The script replaces the host's whole `:root` block, so the game keeps its structure and
loses only its colours. Run it before the harness, not after: a light palette can expose
contrast bugs that a dark one hid.

## Pick on mood, not on genre

Genre narrows the choice, mood makes it. Read the "use for" column as a hint and the
"avoid" column as a real constraint.

| id | mood | use for | avoid when |
| --- | --- | --- | --- |
| midnight-arcade | cool navy night, warm player | arcade action, one-button, space | you want warmth and cosiness |
| papercraft-day | light paper, ink outlines | puzzle, cozy, story, daytime | the game is tense or horror |
| ember-forge | charcoal, molten orange | shooters, boss fights, forge themes | you need a calm read |
| neon-dojo | black dojo, magenta and cyan | fighting, rhythm, reflex dodging | colour-blind players must read tells |
| deep-reef | sunken light, coral signals | exploration, swimming, slow puzzles | the game needs speed |
| moss-grove | forest floor, dappled green | platformer, farming, gentle exploration | you need high contrast hazards |
| candy-lab | mint and bubblegum on white | casual, match-3, kids, clicker | the game is grim |
| solar-flare | near-black, screaming yellow | high-intensity action, racing | the game is long (eye strain) |
| rust-belt | dust, steel, oxidised orange | tower defense, resource, industrial | you want clean geometry |
| mono-slate | grayscale, one crimson accent | puzzle, prototypes, UI-heavy games | the game needs colour-coded entities |
| arcade-crt | black glass, phosphor green | retro arcade, snake, pong, breakout | you need more than two hues |
| dusk-violet | lilac haze, warm gold | narrative, atmospheric, slow burn | the game needs instant clarity |

`midnight-arcade` is the default: the template ships with it, and it survives the widest
range of games without edits.

## The contract

    --bg --bg-2 --fg --muted --ground --obstacle --hero --hero-2 --signal --danger --fx --glow
    --font-display --font-body

- `--bg` / `--bg-2`: page and stage backdrop. The letterbox around the playfield uses both.
- `--fg` / `--muted`: HUD text and secondary text.
- `--ground`: the floor. Lowest-weight playable surface.
- `--obstacle`: anything that can kill. Must separate from `--ground`.
- `--hero` / `--hero-2`: the player, and its secondary (trail, shadow, rim).
- `--signal`: pickups, goals, score popups. The brightest read on screen.
- `--danger`: fatal and urgent only. Not a second `--signal`.
- `--fx`: hit flashes and sparks. Used with alpha, never as a fill.
- `--glow`: the halo behind the stage. Usually `--hero` or `--signal`, low alpha.

Weight order is the read order: `ground < obstacle < hero < signal`. A hazard that looks
like the floor kills players who were reading correctly.

## Contrast floors

`palette.mjs check` enforces these (WCAG relative luminance). Do not weaken them to make a
palette pass; move the token.

| pair | min |
| --- | --- |
| fg / bg | 7.0 |
| muted / bg | 4.0 |
| ground / bg | 1.15 |
| obstacle / bg | 1.9 |
| obstacle / ground | 1.15 |
| hero / bg | 4.0 |
| hero / obstacle | 1.6 |
| signal / bg | 4.0 |
| danger / bg | 3.0 |

## Writing one

Copy the closest file, change the tokens, then:

    node ../scripts/palette.mjs check my-palette.css
    node ../scripts/palette.mjs apply my-palette.css game.html --out /tmp/try.html

Keep the header comment: mood, use for, and the weight order line. A palette without a
stated mood gets reused for the wrong game.

## Extracting one

`palette.mjs extract game.html my-id` reads a finished game's `:root` block back out. Useful
when you tuned colours in place and want to keep them.
