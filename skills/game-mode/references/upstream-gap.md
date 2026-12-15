# What is not replicated

This preset takes OpenGame's craft layer - the loop engines, the feel numbers, the
verification gates, the template contract - and rebuilds the parts that survive without a
server. It does not ship the product. This file is the honest boundary: read it before
telling a user that this preset "is OpenGame", and use the routing table at the end when
someone asks for a piece that only exists upstream.

Source of truth for the upstream side: https://open-design.ai/open-game/ and
https://github.com/nexu-io/opengame (Apache-2.0).

## The short table

| OpenGame capability | In this preset | Why |
| --- | --- | --- |
| Studio editor (project panes, code editing, remix UI) | no | It is an application, not a config fragment: Vite/React plus a Node API, Postgres, Redis, object storage and media workers. A plugin cannot host a server. |
| 475 published templates | on demand, outside the package | gallery.mjs downloads them to ~/.dsh/game-mode-library (about 210 MB). They are Apache-2.0 with per-file provenance, so they are fetched, never redistributed. |
| Multi-file projects with bundled art, 3D scenes | only inside the library | A bundle is text plus a Skill directory. Shipping 65 MB of LFS art into every install is not a preset, it is a second copy of upstream. Our own output stays one self-contained file. |
| Super Game Agent asset generation (image, video, audio models behind MCP) | no | This environment has no model access to bill. We draw with code, synthesise sound with WebAudio, and sprites.mjs writes vector sprites deterministically. |
| Automated playtesting as a service (route simulation, cloud browsers, cover and trailer rendering) | local only | playtest.mjs runs one headless Chrome on this machine. No farm, no telemetry, no cross-device matrix. |
| Publishing and monetization (share links, 9:16 playable ads, mini-game export, WeChat/Douyin listing) | first half only | trailer.mjs cuts the 9:16 video and export-minigame.mjs writes a project directory, but there is no upload, no account, no review, no revenue. Upstream lists WeChat/Douyin as roadmap, not shipped. |
| Accounts, credits, billing, template CMS, versioned catalog | no | Server-side product surface. gallery.mjs records one snapshot in library.json and does not track revisions. |
| MCP server (the opendesign_* tool family) | no | Here the agent is the tool. gallery.mjs is the only thing that talks to the network, and only when asked. |
| Studio i18n pipeline, design tokens, brand kit | no | Belongs to the application that renders the Studio. Our palettes use the same idea (a small token contract) at 1/1000 the scope. |
| 3D authoring (Forma prop kits, white-box kits) | no | Out of scope for a single-file build. Library games may use three.js internally; that is their vendor bundle, not ours to generate. |

## 1. The Studio editor

Upstream Studio is a Vite/React frontend over a Node API with Postgres, Redis, object
storage and worker processes. It installs from a source checkout, needs Node 26.11.1 and a
multi-hundred-megabyte dependency tree, and needs a database for anything past the
frontend. There is no version of that which a bundle patch can install.

What to say instead: run it from source (the commands are in references/library.md), or
use this preset for the build-and-verify half and the Studio only when the user wants the
editor UI itself.

## 2. The 475 templates as package content

The upstream catalog is 475 multi-file projects, 145 MiB of source plus 65 MiB of LFS
art. Only 25 of them are fully local; the rest reference LFS objects. Bundling that would
- multiply the plugin from 620 KB to 210 MB,
- duplicate Apache-2.0 content that already has a canonical home,
- and go stale the moment upstream publishes.

gallery.mjs syncs it once into the user's home directory, keeps the licence and
provenance files intact, and reports unresolved pointers so the copy is verifiable rather
than assumed.

## 3. Multi-file and 3D output from this preset

The skill builds single-file HTML on purpose: it opens by double-click, it needs no
server, it survives being emailed, and its whole state is visible in one file. Library
builds are the opposite shape - ES modules, asset folders, sometimes a vendored three.js -
and they must be served over http. Both are legitimate; they are not the same deliverable.
If the user wants a multi-file project, export a library build and remix it there.

## 4. Asset generation

Upstream's Super Game Agent calls image, video and audio models to produce original art,
music and voice. This preset cannot call any of them. Instead:

- every template draws its shapes at runtime from palette tokens (art-without-assets.md),
- sound is synthesised with WebAudio oscillators and noise bursts (feel.md),
- sprites.mjs writes deterministic vector sprites from a seed and a palette.

That is enough for a coherent look and none of it is a stand-in for generated art. Do not
describe a procedural build as "AI art".

## 5. Automated playtesting

Upstream runs playtests in its own browsers and can simulate routes, then renders a cover
and a trailer from the run. playtest.mjs does the local version of the same idea: real
Chrome, real frames, real console, self-tests, both viewports, a verdict. What it cannot
do is judge feel. It raises the floor; a human still owns the ceiling.

## 6. Publishing and monetization

There is no share link, no upload, no store submission and no payout path in this preset.
trailer.mjs produces a 9:16 MP4 suitable for an ad, and export-minigame.mjs produces a
project directory plus an adapter and a port report. The report says plainly that the
build has not run inside WeChat DevTools and that account, review and monetization are
untouched. Never let a directory of files imply a published game.

## 7. Accounts, credits, catalog versioning

No accounts, no credits, no billing, no remote template catalog with revisions. The
library is a snapshot: gallery.mjs verify tells you whether the copy is complete, not
whether it is current. If the user needs the current catalog, run sync again and expect
changes.

## 8. The MCP surface

Upstream exposes the opendesign_* tools over MCP for external agents. This preset is the
agent: the Skill tells it what to do and the scripts do the local work. There is nothing
to connect, and nothing here pretends to be a server.

## What did travel

The method, not the product:

- five core loop engines with their build thresholds (references/loop-engines.md),
- feel numbers: camera trauma 0.08-0.85, hit-stop 45-120 ms, coyote 80-120 ms, jump buffer
  about 100 ms, i-frames at least 0.4 s, 48-56 px touch targets (references/feel.md,
  references/controls.md),
- portrait mini-game rules: 720x1280 canvas, 390x844 check, top safe strip at least 88 px
  (references/controls.md),
- P0/P1/P2 gates and the rule that two P0 failures in a row mean change the mechanic, not
  the numbers (references/verify.md),
- the window.__omGame contract, adopted as window.__game with runSelfTests and autoplay
  added,
- the template contract shape itself: one file, palette tokens, self-tests, a bot.

## Routing: what to answer

| User asks for | Answer with |
| --- | --- |
| "Open the Studio" | The source-checkout commands in references/library.md; it is not in the preset. |
| "Use one of the official games" | gallery sync, then list and export; play it, then remix with reskin.mjs or by editing the export. |
| "Make it 3D" | Not from this preset's single-file output. Export a 3D library build, or accept a 2.5D look drawn with code. |
| "Generate art / music / voice" | Procedural drawing, WebAudio, sprites.mjs. Say plainly that it is not model-generated art. |
| "Publish it to WeChat / Douyin" | export-minigame.mjs for the project scaffold, then a human with a developer account finishes the port. |
| "Is this the same as OpenGame?" | No: same craft, different scope. Point here. |
