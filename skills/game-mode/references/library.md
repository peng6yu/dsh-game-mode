# The official library

The skill's own eleven templates are shapes to learn from. The official OpenGame library is 475
finished, published games - real menus, real art, 3D scenes, multi-file projects - and every
one of them is Apache-2.0 with a per-file `provenance.json`. When a request needs to start from
something that already looks and plays like a product, start there instead of an empty canvas.

## Sync it once

    node <skill>/scripts/gallery.mjs sync

About 210 MB, kept outside the plugin in `~/.dsh/game-mode-library` (override with `--dir` or
`GAME_LIBRARY`). The upstream repo stores art in Git LFS, so sync resolves every pointer file one by one
against GitHub's media endpoint (media.githubusercontent.com), checks each download against
the sha256 in the pointer, and writes nothing on a mismatch. The LFS batch API was tried
first and timed out on batches on this network; per-object requests with a small pool of
workers were the reliable route. If a run is interrupted, run sync again: it reuses the
extracted tree and only fetches what is still a stub.

    node <skill>/scripts/gallery.mjs verify
    node <skill>/scripts/gallery.mjs list --query merge
    node <skill>/scripts/gallery.mjs info lantern-hop

## Use one

    node <skill>/scripts/gallery.mjs export lantern-hop ./my-build
    node <skill>/scripts/playtest.mjs ./my-build --play 5

`export` copies the project out; the library itself stays pristine, so a remix never edits the
original. The project is multi-file (`index.html`, `src/*.js`, `assets/*.webp`, `game.json`) and
uses ES modules, so it must be served over http - playtest and `gallery serve` both do that.
Opening `index.html` from the file manager will fail on module CORS, and that is not a bug in
the game.

`node <skill>/scripts/gallery.mjs serve` puts all 475 covers on one page at
http://127.0.0.1:8100 and plays any of them in a tab. Good for picking, and for checking that a
game is actually installed rather than just listed.

## Why the Studio editor is not in this preset

The Studio is a separate application, not a Skill: a Vite/React editor plus a Node API with
Postgres, Redis, object storage and the media workers behind Super Game Agent. Upstream installs
it from a source checkout (docs/install.md, "Other local hosts: source and MCP"):

    git -c filter.lfs.process= -c filter.lfs.smudge= -c filter.lfs.required=false \
      clone --depth 1 --single-branch --branch main https://github.com/nexu-io/opengame.git
    cd opengame && git lfs install --local --skip-smudge && npm ci
    npm run build:studio && npm start

That needs Node 26.11.1, a multi-hundred-megabyte dependency tree and, for anything beyond the
frontend, a database. A DSH bundle is a config fragment plus a Skill directory; it cannot host a
server, so a preset that claims to "include Studio" would be lying. What this skill gives you
instead is the part that survives without the server: the 475 published builds (playable
directly, exportable for remix), the palette/reskin/trailer/export tooling, and the playtest
harness. If the user really wants the editor UI, point them at the commands above rather than
pretending gallery.mjs replaces it.

## What a library build is and is not

There is no single contract across the 475. Most expose `window.__omGame` (getState, getStats,
sendAction) - the same shape as our `window.__game`, minus `runSelfTests` and `autoplay`. Some
expose it under `state()` instead of `getState()`. A few (lantern-hop, for one) expose nothing and
respond to their own DOM buttons. playtest accepts all three and says which it found
(`contract: omGame`, `omGame-state`, or none) instead of failing a build for lacking an API it
never shipped. Console errors, failed requests, 404s and blank frames are checked either way, so
"it renders" and "it is broken" stay distinguishable.

Most library builds have no `runSelfTests` and no `autoplay`, so the harness can keep them on
their start screen and capture that, but it cannot play them. Treat the verdict on those as a
smoke test, not a playability verdict.

Two details make the smoke test honest:

- playtest launches headless Chrome with software WebGL (`--enable-unsafe-swiftshader`), so a
  3D build renders its real scene instead of its "WebGL is unavailable" notice - verified on
  `3d-mahjong` at both viewports. Software rendering is slow; give `--wait 4000` before the
  shot. On a machine with a GPU, set `PLAYTEST_GPU=gl` (or `vulkan`) to use it instead.
- `--out <dir>` keeps screenshots and `.playtest.json` out of the library, so the pristine copy
  stays pristine: `playtest.mjs <game> --out .playtest/lantern-hop`.
- Some builds expose the same API under `state()` rather than `getState()`; the probe accepts
  both, and reports `contract: omGame-state` when it had to.

## Remixing honestly

1. Export, then play the original once - know what the loop feels like before you touch it.
2. Change the loop or the theme, not both at the same time.
3. Keep `provenance.json` with the project and add your own files to it; the licence is
   per-file, and the upstream licence text must travel with the build.
4. Re-run playtest, then the palette check if you restyled. A remix that loses its self-tests
   or its 404-free load is a regression even if it looks better.

## A worked remix: blast-grid

`templates/blast-grid.html` in this skill is the reference case, and the honest one. The
official `block-blast` build (in the library after sync) is a tray-placement puzzle: an 8x8
board with a fixed pattern, a tray of three polyominoes, line and column clears, a combo
chain and a per-stage move budget. Porting it did not mean copying its files - it meant
reading its `src/config.js` for the numbers that carry the feel (board size, tray size, the
line and combo weights, the move budgets), then rewriting the board, the input, the
rendering and the contract inside this preset's own shape:

- same: 8x8 board, three pieces in the tray, 10 per block plus line and combo bonuses,
  move-limited stages with hand-placed opening rows;
- rewritten: state shape, pointer handling (drag and tap-select both work), the palette
  contract, the bot, the eleven self-tests, and every pixel of the rendering;
- dropped: the upstream stage pool, its art, its audio, its menu flow, its i18n.

The result is 11/11 self-tests and a passing playtest at both viewports, and it is MIT -
because it is our code, not a redistribution. Use it as the pattern for any remix: take the
numbers that make the loop feel right, write everything else yourself, and keep the
licence of the original travelling only when you actually ship its files.

For the boundary between what this skill does and what only upstream does, read
`references/upstream-gap.md`.

## Licence

Upstream is Apache-2.0 (`LICENSE` in the library root). Each game carries `provenance.json`
declaring every file's origin and licence (mostly MIT, authored or generated for OpenGame).
Keep both files when you ship a derivative, and credit "OpenGame template library
(nexu-io/opengame), Apache-2.0" in the handoff.
