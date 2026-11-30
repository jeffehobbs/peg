# PEG

A bright, physics-based arcade peg-clearing game (a Peggle-style homage) for the browser — no build step, no dependencies, no assets. Everything is drawn on a canvas and synthesized with Web Audio.

Open `index.html` (or serve this folder) and play. The only network request is the Google Fonts "Press Start 2P" font, and the page falls back to a monospace font without it.

**Play:** drag on the board to aim, release to fire. The ball launches from the launcher at the top-middle of the board, bounces off the bumpers, and clears the pegs it hits. Clear all **25 orange pegs** (out of 100) to finish the level. The basket slides left↔right at the bottom — catch the ball in it to save it, earn +500, and refund a ball. Chain orange hits for a combo multiplier (up to 10x). 10 balls per level; catching the ball grants +1 bonus ball.

Every level deals a **new arrangement of the 100 pegs** — a distinct layout type picked per level: **grid**, **hexagonal** (honeycomb), **arc**, **diagonal**, **wave**, **diamond** and **triangle** (with peak widths capped so the field stays inside the side bumpers), each with random spacing, offset and per-peg jitter. The ball stays in play for the whole shot: it disappears only when it falls past the bottom of the playing area, or when the basket catches it.

**Slow-motion finale:** clearing the last orange peg triggers a slow-motion celebration — physics and the basket crawl at 28 % speed while the ball keeps flying, the "Ode to Joy" fanfare plays, a "SLOW MOTION" banner and screen vignette appear, and the music pauses. Catch the ball in the basket during the celebration and you win a **+2000** bonus — the catch ends the celebration and the level. If the ball is not caught, the celebration ends when the ball drops off the bottom of the stage.

**Test:** `node dev/logic-test.js` runs the engine headless in Node. It checks board generation (exactly 100 pegs, 25 orange, no overlaps, all inside the board), an aimed shot removing a target orange peg, a shot under real gravity ending cleanly, the basket catch path (+1 ball refund), full orange clear → level complete, game over when balls run out, and the slow-motion celebration (ball-exit completion, slow-mo physics + basket scaling, basket catch bonus, ball-already-off-stage edge case). 32 checks, exits non-zero on any failure.

**Files:**

| File | Role |
|------|------|
| `engine.js` | DOM-free physics + rules (`PEGEngine`): board gen, launcher, ball physics, peg/bumper/basket collision, scoring, level flow |
| `audio.js` | `PEGAudio`: Web Audio SFX (launch, hit, bumper, catch, miss, level clear, Ode to Joy fanfare) + a chiptune loop |
| `script.js` | Canvas renderer + input: DPR-scaled canvas, drag-to-aim (release to fire) with quick-tap fire, HUD, particles, screen shake, fever + slow-mo banners, celebration vignette, overlays, localStorage best score |
| `index.html` | HUD (score/best/level/orange/balls), canvas, fever + slow-mo banners, title/clear/game-over overlays, music/sfx/restart buttons |
| `style.css` | Neon arcade theme; responsive frame (max-width 480px, `100dvh`, phone/tablet media queries, safe-area padding) |
| `dev/logic-test.js` | Headless engine tests |

**Controls:** drag anywhere on the board to aim, release to fire (quick tap fires straight down). `M` toggles music, `SFX`/`M` mute buttons toggle music/SFX, `RESTART` restarts the level.

**Hosting:** this is a fully static site — it deploys to GitHub Pages as-is.

**Cache-busting:** the stylesheet and scripts are referenced with a `?v=` query tag (e.g. `style.css?v=20261129b`). GitHub Pages and browsers cache same-URL assets, so **bump the `?v=` tag in `index.html`** (every asset + the CSS) whenever the assets change — otherwise changes can sit stale in the cache. Bumping the tag produces a fresh URL, which always fetches the current file.
