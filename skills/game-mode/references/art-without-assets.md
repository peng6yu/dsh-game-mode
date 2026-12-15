# Art without assets

No downloaded images, no fonts to load, no sprites. Everything below is drawable in a few
dozen lines and reads as intentional design rather than programmer art.

## Start from the roles, not from the objects

The palette already assigns roles: ground, obstacle, hero, signal, danger, glow. Draw shapes
that express a role, then name them later. A circle with a warm colour and a small highlight
is a player; a wide flat bar at the bottom is a floor. You do not need a character sheet.

## Shape vocabulary that works

- **Player**: one filled circle or rounded rect, radius 8-16 at design scale, with a lighter
  highlight offset up-left and a darker shape offset down-right for volume.
- **Hazard**: tall rect with a 4-6px rounded cap in a lighter tone, so the leading edge is
  visible. Anything that kills must have a visibly different silhouette from anything that
  does not.
- **Pickup**: ring plus core, not a filled disc - a disc reads as UI, a ring reads as
  collectible.
- **Floor**: a band with a repeating dash pattern; the repetition sells motion without any
  texture.
- **Text**: real DOM text over the canvas, not canvas fillText, when it matters. DOM text is
  crisp at every dpr and free to lay out. Keep canvas text for short in-world numbers.

## Depth in three cheap layers

1. **Backdrop**: full-canvas gradient between --bg-2 and --bg, plus a radial halo in --glow at
   0.2-0.3 alpha.
2. **Mid layer**: 20-40 single-pixel or 2px squares drifting at 0.3x parallax. This alone
   makes a static scene feel alive.
3. **World**: the playfield, drawn in design coordinates, clipped to the stage.

    const drift = (i * 131 + state.distance * 0.08) % (canvas.width + 80);
    ctx.fillRect(canvas.width - drift, y, 2, 2);

Depth ordering rule that survives dark palettes: ground < obstacle < hero < signal, by
luminance. If the hazard reads the same as the floor, the game is unfair no matter how it
plays.

## Motion

- Squash on impact: scaleY 0.85 / scaleX 1.15 for 100ms, then ease back.
- Idle bob: y += sin(t * 2.4) * 0.6 - keeps a still frame from looking frozen.
- Trails: keep the last 4-6 positions and draw them at 0.25, 0.15, 0.08 alpha.
- Particles: position, velocity, life; gravity optional; life 0.2-0.8s. Cap the array at
  ~200 and drop the oldest, never allocate per frame.
- Rotation: a rotating gear or spinning pickup costs nothing and adds a lot of life.

## Type

- One display font stack for titles and HUD (ui-rounded, system-ui), one for body.
- Titles 700 weight, 40-52px at 480-wide design scale; body 16-18px; hint 12-13px muted.
- Never letter-space lowercase body text; letter-space uppercase labels at 0.02em.
- Numbers in the HUD use tabular numerals (font-variant-numeric: tabular-nums) so the score
  does not jitter as it changes.

## Colour discipline

- Every fill goes through a token. Grep for '#' in the draw code at the end: there should be
  none except in the palette block.
- Use alpha on a token for depth (glow at 0.2, shadow at 0.35) rather than inventing a new
  grey.
- **Silent white is the classic bug**: a colour lookup that misses its map and falls back to
  #fff turns a carefully tuned scene into a grey smear. Make the miss loud (throw in dev) or
  map every token explicitly.

## Cover frame

When the frame will be listed or shared, it is not a screenshot - it is a composition:

- 1280x720 landscape, or 720x1280 portrait for a vertical listing.
- Mid-play, not the title card: the player near the centre, a hazard visible, a number
  already on the board.
- One dominant light source, one accent colour, nothing at the edges competing.
- Generate it with the harness (--cover) so it is reproducible after any change.

## When you do want files

Canvas shapes cover most builds. If the work needs real art files - a store card, a remix with
named characters, a handoff to an artist - generate them instead of hunting for free assets:

    node <skill>/scripts/sprites.mjs --palette <id> --seed <n> --out art/

Six archetypes (orb, shard, gem, critter, hazard, ring) are drawn from a seed, tinted from the
palette roles, and written as SVG with an atlas and a two-theme preview. Reproducible: the same
seed and palette rebuild the same files, so a reskin can regenerate a matching set.

Keep the rule from above: shapes come from role, not from an art style you cannot redraw. A
generated sprite still has to read at 24px and still has to be distinguishable from the hazard.
