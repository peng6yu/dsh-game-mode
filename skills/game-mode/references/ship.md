# Ship

Finishing a game is a delivery problem, not a coding one. This is the checklist between
"it runs" and "someone else can play it".

## The file

- One .html, self-contained, opened with a double click. No local server needed by the
  player, even if you used one for testing.
- Keep the repo copy and the delivered copy identical. Nothing is minified by hand.
- Name it after the game, not after the template: `lantern-hop.html`, not `game-final-3.html`.
- Keep the SPEC comment at the top. It is the cheapest documentation a game can have.

## Before handing it over

1. `playtest` exits 0, both viewports drawn, self-tests green.
2. The report and the shots sit next to the file, so the claim is checkable.
3. The hint line names the controls (one verb, restart, mute) and nothing else.
4. The score resets on restart; the best score survives restarts within the session.
5. Sound starts only after the first input.

## Cover frame

Any game that will be listed, posted, or shown to a stranger needs one:

    node <skill>/scripts/playtest.mjs game.html --cover

- 1280x720 landscape for a listing card, 720x1280 portrait for a vertical feed.
- Mid-play: a score on the board, a hazard in frame, the player not adjacent to the edge.
- Regenerate it after any visual change rather than keeping a stale one.
- trailer.mjs writes a cover frame from a real run as a side effect; prefer it when you
  also need the clip, because both then show the same moment.

## Reskin (one-click restyle, done honestly)

Because every colour is a token, a reskin is a palette swap plus, if needed, one or two
shape tweaks:

    node <skill>/scripts/reskin.mjs game.html --palette deep-reef --font round --out game-reef.html
    node <skill>/scripts/palette.mjs apply deep-reef game.html --out game-reef-only.html

reskin.mjs is the honest form of "one-click restyle": it rewrites the palette, the font stack
and the copy, then proves the WORLD and config blocks are byte-identical, so the tuning cannot
drift while the art changes. palette.mjs is the colour-only path.

Rules:

- Keep the mechanic, the timing, and the hitboxes identical. A reskin that changes the feel
  is a different game.
- Re-run the harness after the swap: a light palette can expose contrast bugs that a dark one
  hid.
- If the palette is built by hand, run `palette.mjs check` before shipping it.

## Trailer (9:16 playable ad)

Store and feed placements want a vertical clip of the game being played, not a mockup:

    node <skill>/scripts/trailer.mjs game.html --seconds 10 --cover cover.png

- It records the real build through its autoplay hook at 720x1280 (or --size 1080x1920),
  then cuts an h264 mp4 with ffmpeg. No screen recorder, no staged frames.
- Builds without an autoplay hook still record, and the script says so; the clip then shows
  whatever the generic input driver produces. Do not present that as a gameplay trailer.
- --skip runs the game for a moment before the first frame, so the clip opens mid-play rather
  than on an empty field. Fades: out only, so frame one is never black.
- Ship the mp4 and the cover together; a cover pulled from a different build reads as a lie.

## Mini-game export

    node <skill>/scripts/export-minigame.mjs game.html --platform wechat --out dist/my-game

This writes game.html, adapter.js, game.json, project.config.json, manifest.json,
port-report.md and README.md - and the report is the deliverable that matters: it lists every
browser API in the build as shimmed, needing the platform SDK, or needing a human pass.

- The generated adapter gives a canvas, a frame loop, touch, storage and audio. It does not
  emulate a document and it cannot make CSS render.
- A DOM-heavy build (HUD chips, CSS gradients, DOM shop rows) shows up under "needs a human
  pass". That is the work, not a bug in the exporter.
- Never say a build "runs on WeChat" because the directory exists. Evidence is the platform
  simulator plus a device, and that check is the user's to run or to ask for.

## Remix (same skeleton, new loop)

Take a template, keep the contract, the fixed-step loop, the audio, and the harness wiring;
replace the mechanic and the palette. Cheap and honest: the new game inherits six passing
tests and a working input path on day one.

## What to tell the user

Short and factual, in this order:

1. The path and how to open it.
2. The loop in one line, and what losing costs.
3. The evidence: playtest verdict, self-tests, viewports, cover.
4. What you decided on their behalf (palette, difficulty, endless vs levels) - one line, so
   they can overrule it cheaply.
5. Up to three concrete next steps.

Do not pad the message with a feature list the game does not have, and do not call it
"polished" when the report only proves it runs.

## Where the file usually belongs

- Exploratory build: keep it next to the request in the workspace, named after the idea.
- A game worth keeping: its own folder with index.html, the playtests/ folder, and cover.png.
- Several games: one folder each, plus a short index.html that links them; the harness runs
  per folder.
