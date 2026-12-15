# Feel

Players believe what they feel, not what the code does. This file is the feedback budget:
how much to spend on each event, and where the cheap wins are.

## Every action gets three answers

1. Did it register? (input feedback, within one frame)
2. Did it work? (world feedback: movement, state change)
3. Did it matter? (consequence: score, sound, screen response)

A game where pressing a button gives only answer 2 feels dead. Add 1 and 3 and the same
code feels twice as good.

## Feedback tiers

Match the response to the size of the event. Overshooting is as bad as undershooting: if
every event shakes the screen, nothing does.

| tier | events | camera trauma | hit-stop | particles | sound |
| --- | --- | --- | --- | --- | --- |
| small | pickup, tick, step, hover | 0.08-0.18 | none | 0-4 | short blip, pitch varies |
| medium | hit lands, tile clears, jump | 0.25-0.45 | 45-70ms | 6-12 | pitch-rising, +3-6 dB |
| heavy | death, boss hit, big combo | 0.55-0.85 | 80-120ms | 14-24 | boom + radial pulse |

Trauma is a 0-1 value, decayed each frame (x0.9 per 60fps frame), applied as
offset = trauma^2 * maxOffset. Squaring keeps small events quiet.

    state.shake = Math.max(state.shake, 0.35);
    // in draw:
    const t = state.shake * state.shake;
    const sx = (Math.random() * 2 - 1) * t * config.shake;
    const sy = (Math.random() * 2 - 1) * t * config.shake;

## Hit-stop

Freeze the simulation for a few frames on impact; the eye reads it as weight. Freeze the
attacker and the target, not the UI. While frozen, inputs must still be **buffered**, or the
player's next press vanishes and the game feels unresponsive exactly when it matters.

    if (state.hitStop > 0) {
      state.hitStop -= dt;
      state.queuedInput = state.queuedInput || pendingInput;
      return;               // skip simulation, keep drawing
    }

## Audio without files

WebAudio synthesises everything: a compressor eats nothing, an oscillator costs nothing.

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ac = new AudioCtx();
    function blip(freq, ms, type, gain) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = type || 'square';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(gain || 0.15, ac.currentTime + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + ms / 1000);
      o.connect(g).connect(ac.destination);
      o.start(); o.stop(ac.currentTime + ms / 1000 + 0.02);
    }

Rules that matter more than the synthesis:

- Unlock on the first real gesture, not on load. Browsers block audio until then, and a
  context created before the gesture starts suspended.
- Vary pitch, not volume, for repeats: a pickup at 660Hz then 720Hz then 780Hz reads as
  progress; three identical blips read as a bug.
- Duck music under impacts: -3 to -6 dB for 120ms, or just skip music if there is none.
- Mute must persist across restarts, and the game must be fully playable silent.
- Never play a sound more than ~8 times per second; cap and rate-limit the event.

## Juice checklist (cheap, high return)

- Squash and stretch on the player, 8-15% for under 120ms.
- Trail or afterimage behind fast movement (3-6 stale positions, fading).
- Screen edge flash in the palette's signal or danger colour, alpha 0.15-0.25, 120ms.
- Numbers that float up and fade (score popups), max 6 on screen.
- Anticipation before a hazard: a 150-250ms tell beats any amount of post-hit feedback.
- Idle motion in the background (drifting dots, slow parallax) so the world is never frozen.

## Input hygiene (read this before shipping any action game)

- Pressing a direction clears the opposite key. Otherwise the player holds both and moves
  nowhere while the game looks broken.
- Clear held keys on window blur and on visibilitychange. A tab switch otherwise leaves the
  player running into a wall.
- Clear on Meta/Alt/Control changes, but never clear Shift: it is usually the sprint modifier.
- Never infer a keyup from a missing key-repeat.
- Route keyboard and pointer through one action function, so both paths are tested by the
  same self-test.

      function onAction(source) {
        if (state.phase === 'ready' || state.phase === 'loss') { start(); return; }
        primary(source);
      }
      addEventListener('keydown', (e) => { if (e.code === 'Space' || e.code === 'ArrowUp') onAction('key'); });
      canvas.addEventListener('pointerdown', () => onAction('pointer'));

## What not to do

- Do not shake the camera while the player is reading text.
- Do not stack hit-stop on a repeating event; it turns into stutter.
- Do not use full-screen flashes above ~0.25 alpha or faster than 3Hz - it is a photosensitivity
  hazard, not juice.
- Respect prefers-reduced-motion: drop shake and flashes, keep the state changes.
