# dsh-game-mode

A **Game mode** for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness):
an agent preset that turns "make me a game" into "here is a file you can double-click
and play".

It adds one entry to the composer's preset picker. Selecting it swaps in a fixed
six-stage pass, 11 playable templates, 12 palettes and seven scripts. Nothing else about
the harness changes.

```text
you    ▸ a rhythm dodger set on the last train home

game   ▸ loop: one lane, three buttons, tempo that keeps rising (skill-flow)
         look: midnight-arcade - navy night, warm player
         build: last-train.html     (single file, opens on double-click)
         check: 8 self-tests green; playtest non-blank in both viewports, no errors
         handover: one-line loop / controls / path / next step
```

What it does **not** do: ask which genre you want, hand you three loop options, or
claim a build is finished without having played it.

---

## What it brings

**It builds on PTC mode; it does not replace it.** File tools, bash, skills, plan
mode, subagents, goals, scheduled tasks, todo, web fetch, present, Office documents,
plugin management and context compaction all still work, and the tool surface stays in
code mode - the agent drives tools from `run_code` instead of asking for one call at a
time, which is what makes a build-playtest-fix loop affordable. What changes is the
opening persona, one extra skill directory and one extra stage in the pipeline.

**Six stages** (the `game-mode` skill): choose the loop → bind a palette → load the
craft rules → build one self-contained file → self-test and playtest, fixing in the
same pass → hand over. The skill is only visible in Game mode.

**11 playable templates**, each a single dependency-free file with the `window.__game`
contract and its own self-tests already wired:

| template | engine | what it shows |
| --- | --- | --- |
| `ring-runner.html` | skill-flow | one-button gap threading, endless score, autoplay bot |
| `lane-guard.html` | skill-flow | drag to dodge, auto-fire, three lives, wave pacing |
| `snake.html` | skill-flow | grid movement, growth, speed ramp |
| `brick-breaker.html` | skill-flow | paddle, substepped ball, breakable field, power drops |
| `tile-splice.html` | puzzle-pressure | swap-and-match, cascades, move budget |
| `sokoban.html` | puzzle-pressure | grid puzzle, undo, built-in solver as a proof |
| `tower-guard.html` | strategy-combo | waypoints, tower economy, upgrades, waves |
| `merge-2048.html` | progression-rng | merging, RNG spawns, best-score chase |
| `idle-forge.html` | progression-rng | idle income, purchase curve, prestige reset |
| `sandbox-garden.html` | sandbox-explore | free planting, day/night light, no fail state |
| `blast-grid.html` | puzzle-pressure | 8x8 tray puzzle, row and column blasts, combo chain, move budget |

All five loop engines are covered. `blast-grid` is also the worked remix: it
re-implements the official `block-blast` mechanic inside this preset's contract, keeping the
numbers that travel (eight rows, a three-piece tray, line and combo scoring) and
rewriting the rest. Strategy is the thinnest ground (one template), so
`references/loop-engines.md` carries the thresholds for building your own.

**The official OpenGame library, on demand.** `gallery.mjs sync` downloads the 475
published OpenGame templates (Apache-2.0, multi-file projects, real art, 3D scenes) into
`~/.dsh/game-mode-library` and resolves their Git LFS assets - about 210 MB, outside the plugin.
`list` filters by genre, style or text, `serve` puts every cover on one page at
127.0.0.1:8100, and `export <id> <dir>` copies one project out to remix without touching the
library. playtest understands the library's `window.__omGame` contract (and its `state()`
variant), and headless Chrome runs with software WebGL so 3D builds render their real scene.
The Studio editor is a separate server application, not something a preset can host - see
`references/library.md` for the honest boundary and the upstream commands to run it.


**12 palettes** (`palettes/`, all passing the contrast check): midnight-arcade (the
default), papercraft-day, neon-dojo, ember-forge, deep-reef, rust-belt, candy-lab,
solar-flare, moss-grove, mono-slate, arcade-crt, dusk-violet. Each is 14 tokens held to
a `ground < obstacle < hero < signal` weight order.

**`scripts/playtest.mjs`** - the hard gate before delivery. It starts headless Chrome
over CDP (no `--screenshot` virtual time), loads the game, actually drives it (calls
`autoplay` when the game offers one, otherwise injects input), collecting runtime
exceptions, `console.error`, unhandled rejections, 4xx/5xx and failed loads, runs
`runSelfTests()`, then screenshots at 1440x900 and 390x844 and decodes those PNGs back
to decide whether anything was really drawn.

```bash
node <skill>/scripts/playtest.mjs game.html --play 5 --cover
```

Exit code 0 clean / 1 hard failure / 2 harness unavailable (no Chrome, say). The report
lands in `<game>/.playtest.json`, screenshots in `<game>/playtests/`.

**`scripts/palette.mjs`** - read, check and swap palettes: `list` enumerates them,
`check` scores contrast by role (fg/bg at least 7, hero/obstacle at least 1.6, ...),
`apply` replaces a whole token block in a game, `extract` pulls the palette a game
already uses, `tokens` prints one as a table.

```bash
node <skill>/scripts/palette.mjs list
node <skill>/scripts/palette.mjs apply papercraft-day game.html
node <skill>/scripts/palette.mjs check
```

**`scripts/reskin.mjs`** - the honest form of one-click restyle: swap the palette, the font
stack and the copy, then prove the tuning block came through byte-identical so the feel did
not drift. `check` compares two builds and reports what changed.

```bash
node <skill>/scripts/reskin.mjs game.html --palette ember-forge --font serif --out game-ember.html
node <skill>/scripts/reskin.mjs check game.html game-ember.html
```

**`scripts/trailer.mjs`** - record a real run and cut a 9:16 playable-ad clip with ffmpeg
(plus a cover frame). It drives the build through its own `autoplay` hook, so the clip is
gameplay rather than a mockup: 720x1280 by default, h264, fades out at the end.

```bash
node <skill>/scripts/trailer.mjs game.html --seconds 10 --cover cover.png
```

**`scripts/export-minigame.mjs`** - emit a mini-game project skeleton (game.json,
project.config.json, adapter.js, manifest.json) and, more usefully, a port report that sorts
every browser API in the build into shimmed / needs platform SDK / needs a human pass. It is
a starting point for WeChat or Douyin, not proof of a store build.

```bash
node <skill>/scripts/export-minigame.mjs game.html --platform wechat --out dist/my-game
```


**`scripts/sprites.mjs`** - generate reproducible vector sprites when a build wants real art
files instead of canvas shapes. Shapes, facets and accents come from the seed; colours come
from palette roles, so a sprite can never drift off the palette it belongs to.

```bash
node <skill>/scripts/sprites.mjs --palette ember-forge --seed 7 --out art/
```

Writes one SVG per sprite plus `atlas.json` and a `preview.html` that lays them out on a dark
and a light ground. Same seed and palette, same file, every time.

**The `window.__game` contract** - templates and playtest both stand on it, which is
why "it was played" is checkable rather than asserted:

```js
window.__game = {
  getState(),        // the state object
  getStats(),        // { fps, tick }
  sendAction(name),  // true when the action was accepted
  autoplay(ms),      // optional: play itself for ms
  runSelfTests(),    // { name: { pass, detail } }
};
```

`phase` is one of loading / ready / playing / win / loss; playtest accepts only those.

---

## Install

```bash
dsh plugin --profile web add @peng1234/dsh-game-mode
```

Published on npm as [`@peng1234/dsh-game-mode`](https://www.npmjs.com/package/@peng1234/dsh-game-mode).

Or from a local checkout, while developing:

```bash
dsh plugin --profile web add /absolute/path/to/od-game-preset
```

Afterwards `~/.dsh/profiles/web/package.json` lists `@peng1234/dsh-game-mode` under
`dependencies` and `dsh.profile.bundles`; restart the web client and the composer's
preset picker shows Game mode.

## Remove

```bash
dsh plugin --profile web remove @peng1234/dsh-game-mode
```

## Licence

MIT. The craft rules are adapted from OpenGame (Apache-2.0); see
[ATTRIBUTION.md](ATTRIBUTION.md).
