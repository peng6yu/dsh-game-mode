# Verify

The harness exists because "it looks fine" is not a test. It opens the game in a real
browser, plays it, captures it, decodes the pixels, and runs the game's own self-tests.

## Run it

    node <skill>/scripts/playtest.mjs game.html
    node <skill>/scripts/playtest.mjs game.html --shots 1440x900,390x844 --play 4 --cover
    node <skill>/scripts/playtest.mjs game.html --strict --json report.json

A directory works too, as long as it has index.html. Everything is local: it starts a static
server on 127.0.0.1, launches headless Chrome, and talks to it over CDP.

| flag | default | meaning |
| --- | --- | --- |
| --shots WxH,... | 1440x900,390x844 | viewports to capture |
| --wait ms | 1200 | settle time after load before capture |
| --play s | 3 | seconds of driving before capture; 0 disables |
| --cover | off | also render cover.png at 1280x720 |
| --json file | <game>/.playtest.json | report path |
| --strict | off | warnings count as failures |
| --chrome path | autodetect | Chrome/Chromium binary |
| --keep | off | keep the browser profile for debugging |

Exit codes: **0** clean, **1** hard failure (errors, blank frames, failed self-test), **2**
harness could not run (no Chrome, bad flags). A 2 is not a pass.

## What it checks

- Browser-reported problems: uncaught exceptions, console errors, unhandled rejections,
  failed requests, and HTTP >= 400 (favicon 404 is ignored on purpose).
- Blank frames: the PNG is decoded and measured (mean luminance, standard deviation,
  distinct colours). A flat frame is a failure even when no error was thrown - a black
  screen usually means "not drawing yet" or "crashed inside rAF".
- The contract: window.__game must exist and answer getState.
- Self-tests: runSelfTests() must return at least one test and all must pass.
- Gameplay: it drives the game (via autoplay if the game has one, otherwise by tapping the
  primary verb) and records the phase and score reached.

## Read the report

    {
      "errors": [],            // empty means clean
      "failedRequests": [],
      "viewports": [{ "viewport": "390x844", "blank": false, "meanLuma": 28.1, "shot": "..." }],
      "play": { "action": "flap", "bot": true, "phase": "playing", "score": 5 },
      "tests": { "selfTests": { "scoreAdds": { "pass": true, "detail": "score=1" } } },
      "verdict": "pass"
    }

Look at the actual PNG as well. The numbers prove a frame is not blank; they cannot prove it
is a game.

## Gates

**P0 - blocks delivery**

- any exception, console error, or failed request
- a blank or frozen frame
- a self-test failing, or no self-tests at all
- the loop not running (tick not advancing)
- the game unplayable on 390x844 (clipped control, scrollbar, dead zone)

**P1 - fix before you call it polished**

- first input does not visibly do something within one frame
- death without a cause on screen
- restart slower than one input
- the palette's hazard indistinguishable from the floor

**P2 - one pass only**

- particle tuning, trail length, easing curves, hint wording, cover composition

If the core loop fails twice in a row, change the mechanic. Tuning a broken loop is the most
expensive way to waste an hour.

## Failures that actually happen

| symptom | usual cause |
| --- | --- |
| flat grey or white frame, no errors | colour token lookup missing and falling back to white |
| tick = 2 after two seconds | simulation driven by virtual time, or rAF never called |
| player leaves the screen | cover-fit scaling instead of contain, or no clamp |
| `Cannot read properties of undefined (reading 'writeHead')` | an import named createServer shadowed the http one |
| game restarts to an empty board | reset() clears entities but not timers or spawn cursors |
| screenshot shows the title card | capture happens before the game is driven |
| hit-stop makes it feel frozen | inputs not buffered while frozen |
| sound silent on first tap | AudioContext created before the gesture, or never resumed |

## What the harness cannot judge

Whether it is fun, whether the feel is right, whether the art reads, whether audio is
balanced. Those need a human. Say so instead of claiming the game is good because the report
is green.

## Minimum evidence for delivery

1. `playtest -> PASS` with both viewports drawn.
2. Self-tests listed with counts (e.g. 8/8).
3. One line on what the driver actually did (phase reached, score).
4. The cover path, if a cover was requested.
