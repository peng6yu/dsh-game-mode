# Attribution and provenance

The craft rules behind this preset are adapted from **OpenGame** -
<https://github.com/nexu-io/opengame> - which is licensed **Apache-2.0**. Nothing here
is a fork of OpenGame's Studio, daemon or MCP server; only its *written craft guidance*
was read and reworked into a DeepSeek Harness agent preset.

## What was lifted

| From OpenGame | Here | Licence | Changes |
| --- | --- | --- | --- |
| `skills/openmotion-game/references/game-feel-craft.md`, `game-genres.md`, `game-3c-modules.md` | `skills/game-mode/references/feel.md`, `controls.md` | Apache-2.0 | Numbers kept (trauma bands, hit-stop windows, coyote time, input hygiene, touch target sizes); prose rewritten for a single-file build with no engine, and stripped of references to the OpenGame MCP toolsets and its `window.__omGame` bridge. |
| `skills/openmotion-game/references/game-gates.md`, `review-rubric.md` | `skills/game-mode/references/verify.md` | Apache-2.0 | The P0/P1/P2 gate ladder and the review checklist were merged into one verification pass and re-anchored on this repo's `playtest.mjs` output instead of OpenGame's playtest service. |
| `skills/openmotion-game/references/game-portrait-minigame.md` | `skills/game-mode/references/controls.md` | Apache-2.0 | Portrait stage rules kept (safe band, thumb zone, 1.3x hit tolerance); the publishing sections were dropped. |
| `skills/openmotion-game/references/game-flow.md`, `game-design-system.md` | `skills/game-mode/references/loop-engines.md`, `art-without-assets.md` | Apache-2.0 | The five loop engines and their balance thresholds were kept as pass/fail criteria; the palette contract and the "no asset pipeline" rules were rebuilt around a 14-token CSS contract that this preset actually ships. |
| `docs/opengame-setup.md` | `skills/game-mode/SKILL.md` (stage 1) | Apache-2.0 | Read for how a game request is scoped before building; the stage text here is new. |

## The official template library (not bundled)

`scripts/gallery.mjs` downloads the upstream OpenGame template library (nexu-io/opengame,
Apache-2.0) into `~/.dsh/game-mode-library` at the user's request. Those 475 builds, their art and
their per-file `provenance.json` stay upstream-licensed and are never copied into this package;
the script only fetches them. This package ships none of that art.

## What is original

The eleven templates (`templates/ring-runner.html`, `lane-guard.html`, `snake.html`,
`brick-breaker.html`, `tile-splice.html`, `sokoban.html`, `tower-guard.html`,
`merge-2048.html`, `idle-forge.html`, `sandbox-garden.html`, `blast-grid.html`),
all 12 palettes, `scripts/playtest.mjs`, `scripts/palette.mjs`, `scripts/reskin.mjs`,
`scripts/sprites.mjs`, `scripts/trailer.mjs`, `scripts/export-minigame.mjs`,
`scripts/gallery.mjs`, the `window.__game` contract,
`cordis.patch.yml`, `locale/`, `icon.svg` and `docs/preview.svg` are original
work by this repository, MIT licensed; see
[LICENSE](LICENSE). No art, audio, font file or template asset from OpenGame is
included - every template draws its shapes at runtime and synthesises its own sound.
`templates/blast-grid.html` re-implements the mechanic of the upstream
`templates/games/block-blast` build (same board size, tray of three, line and combo scoring)
as an independent, rewritten file in this package's own contract; no upstream source,
asset or generated art was copied into it.

## Licence scope

MIT covers the DeepSeek Harness integration in this package: the agent preset and
plugin patches, the `game-mode` skill text, the eleven playable templates, the
twelve palettes, the seven scripts (`playtest.mjs`, `palette.mjs`, `reskin.mjs`,
`sprites.mjs`, `trailer.mjs`, `export-minigame.mjs`, `gallery.mjs`), the locale
strings, the icon and the feature image.

The craft rule books under `skills/game-mode/references/` were rewritten from
OpenGame's skills and setup docs and stay Apache-2.0; `templates/blast-grid.html`
reworks the `block-blast` mechanic as an independent file in this preset's own
contract. `gallery.mjs` downloads the official library only when the user runs
`sync` - nothing from that library is redistributed here, and every downloaded
game keeps its own `provenance.json`.

## Trademarks

OpenGame and OpenMotion are the upstream project's names; they are used here only to
describe provenance. This preset is not affiliated with, endorsed by or published by
that project.

## The rest

The DeepSeek Harness integration is MIT licensed; see [LICENSE](LICENSE).