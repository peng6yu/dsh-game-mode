# Controls and layout

Half of all "it is broken" reports on a small game are a layout or input bug, not a design
bug. These rules are cheaper to follow than to debug.

## The viewport

- Fill it: html, body { height: 100%; margin: 0; overflow: hidden } and a canvas at 100% of
  both. The game owns the whole window.
- Use 100dvh, not 100vh, when any element is sized by CSS height: mobile browser chrome
  changes vh and creates a scrollbar mid-game.
- viewport-fit=cover in the meta tag, plus env(safe-area-inset-*) padding for anything near
  an edge or a notch.
- No page chrome: no title bar, no instructions block, no scrollable area. The hint text is
  a line of muted type, not a panel.
- Block the page's own gestures: touch-action: none, -webkit-user-select: none, and no
  context menu on long press.

## Design resolution and letterboxing

Pick one design resolution and fit it with contain, never cover:

    const WORLD = { w: 480, h: 800 };            // portrait phone
    const scale = Math.min(w / WORLD.w, h / WORLD.h);
    view = { scale: scale * dpr, ox: (w - WORLD.w * scale) * dpr / 2, oy: (h - WORLD.h * scale) * dpr / 2 };

Contain keeps the whole playfield on screen; cover crops the world and lets the player leave
the visible area, which is a bug the user will report as "I fell off the screen".

Then:

- Fill the letterbox with something (a darker gradient, ambient particles, a vignette) so it
  reads as a stage, not as a mistake.
- Clip all world drawing to the playfield rect. Without a clip, spawns and shake paint over
  the letterbox and the frame looks broken.
- Publish the stage geometry as CSS variables during resize so DOM chrome (HUD, hint) can
  sit inside the stage instead of floating in the margin:

      root.style.setProperty('--field-top', (view.oy / dpr) + 'px');
      root.style.setProperty('--field-side', (view.ox / dpr) + 'px');

- Draw the stage edge as a 1px hairline at low alpha, or not at all. A heavy border competes
  with the game.

## Portrait (9:16) specifics

- Design at 720x1280 or 480x800, and check the CSS frame at **390x844**: that is the narrow
  case that overflows.
- Keep the top **88px** clear as a safe pocket for HUD chips and platform chrome.
- Put the primary control in the lower **58-88%** vertical band, where a thumb actually is.
- Hit targets at least **48px**, with at least **1.3x** forgiveness beyond the visible shape.
- Nothing should require a two-hand grip; one thumb, one verb.
- Vertically: the same game must not need a scroll. If it does, the design is a page, not a
  game.

## Keyboard

- Space and ArrowUp both trigger the primary verb; WASD mirrors arrows.
- Enter starts, R restarts, M mutes. Print those three in the hint line; nothing else needs
  documentation.
- preventDefault on Space (page scroll) and on the arrows when the game is focused.
- No modifier-only shortcuts that collide with the browser (Ctrl+W, Cmd+Q).

## Pointer and touch

- One pointerdown handler on the canvas, not per-entity hit testing, unless the game is about
  picking targets.
- If you need multi-touch, track pointerId; never assume one pointer.
- Avoid hover-only affordances: touch has no hover, so anything that only exists on hover is
  invisible to half the audience.
- If the game needs a drag, use pointer capture so the drag survives leaving the element.

## Restart and focus

- Restart in one input, under 400ms of animation, and return the exact starting state: score,
  entities, timers, held keys, and bot timers if the game has autoplay.
- After a tab blur, pause held input (see feel.md) and, for a game with a timer, pause the
  clock rather than dropping the player into a death they could not see.

## Quick audit before delivery

1. 390x844: no scrollbar, no clipped HUD, no control under the thumb's blind spot.
2. Keyboard only: full loop playable, Space does not scroll the page.
3. Pointer only: full loop playable, no hover dependency.
4. Resize mid-run: the stage re-fits, nothing is left drawn at the old scale.
5. Tab away and back: the player is not dead and not held-key-stuck.
