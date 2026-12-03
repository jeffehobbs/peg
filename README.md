# PEG

A bright, physics-based arcade pachinko action (a Peggle-style homage) for the browser — no build step, no dependencies, no assets. Everything is drawn on a canvas and synthesized with Web Audio.

Open `index.html` (or serve this folder) and play. The only network request is the Google Fonts "Press Start 2P" font, and the page falls back to a monospace font without it.

**Play:** drag on the board to aim, release to fire. The ball launches from the launcher at the top-middle of the board, bounces off the bumpers, and clears the pegs it hits. Clear all **25 orange pegs** (out of 100) to finish the level. The basket slides left↔right at the bottom — catch the ball in it to save it, earn +500, and refund a ball. Chain orange hits for a combo multiplier (up to 10x). 10 balls per level; catching the ball grants +1 bonus ball.

Every level deals a **new arrangement of the 100 pegs** — a distinct layout type picked per level: **grid**, **hexagonal** (honeycomb), **arc**, **diagonal**, **wave**, **diamond**, **triangle**, **ring** (concentric rings), **heart**, **cross** and **zigzag** (with peak widths capped so the field stays inside the side bumpers), each with random spacing, offset and per-peg jitter. The ball stays in play for the whole shot: it disappears only when it falls past the bottom of the playing area, or when the basket catches it.

**Golden ball every 5th shot (disabled by default):** every fifth shot of a level is a golden ball — visually distinct (bigger glow, sparkle highlights), with a sparkle arpeggio on launch and a double-score (**2x**) on every peg it hits. The ready ball glows gold when the next shot is golden, so the player can anticipate it. The feature is hidden behind a feature flag and **disabled by default** — set `FEATURES.goldenBall` to `true` in `script.js` (and pass `enableGoldenBall: true` to the engine) to re-enable it.

**Green peg (gravity peg) (disabled by default):** at any given time exactly one non-orange peg on the board is green. When the green peg is hit, it turns into an airborne "gravity peg" and **gravity mode** begins: touch the screen (finger or mouse press, and drag to re-aim) to select the direction gravity falls — the ball and the green peg both fall toward the touch point. The mode lasts as long as the airborne peg has **not** fallen off the bottom of the screen — that is the primary end condition (reason `fallenOff`). The degenerate case is a non-downward gravity vector: steering the peg sideways or upward means it can never reach the bottom, so it exits a side/top edge instead and the mode ends there with a distinct `edgeExit` reason. Either way, gravity reverts to straight down; the board keeps its single green peg, which is picked when the green peg is hit — not when the mode ends. The green peg is drawn with a bright green glow, the airborne one leaves a trail and shows a dashed arrow along the current gravity vector, and a pulsing "GRAVITY! DRAG TO AIM" banner appears while the mode is active. Like the golden ball, this feature is hidden behind a feature flag and **disabled by default** — set `FEATURES.greenPeg` to `true` in `script.js` (and pass `enableGreenPeg: true` to the engine) to re-enable it.

**Feature flags:** two arcade features ship disabled by default and are hidden behind flat boolean flags in `script.js`:

```js
var FEATURES = {
  goldenBall: false,  // every 5th shot is a golden ball (visual + 2x scoring)
  greenPeg: false      // one green "gravity peg" + gravity mode on hit
};
```

The flags are passed to the engine as `enableGoldenBall` / `enableGreenPeg`; the engine is the source of truth for behaviour (it never marks a shot golden, assigns a green peg, enters gravity mode or scores 2x while a flag is off), and the renderer gates its green/golden drawing on the same flags for defence in depth. To re-enable a feature, flip its flag to `true` and re-deploy — the full feature tests in `dev/logic-test.js` pass the flags explicitly, so they keep covering the features either way.

**Combo-rising pitch & intensity ramp:** peg/orange hit sounds rise in pitch with the combo count, and the game music tempo ramps from 140 to 185 BPM as orange pegs are cleared (reset on each new level), so the music tightens as the level empties out.

**Haptics:** on supported devices the game kicks the phone with `navigator.vibrate()` — a light tick on peg hits, a stronger pattern on orange hits / basket catches / slow-mo finishes, and a celebratory rhythm on level clear (all guarded; silently no-ops where the API is unavailable or blocked).

**Slow-motion finale:** clearing the last orange peg triggers a slow-motion celebration — physics and the basket crawl at 28 % speed while the ball keeps flying, the "Ode to Joy" fanfare plays, a "SLOW MOTION" banner and screen vignette appear, and the music pauses. Catch the ball in the basket during the celebration and you win a **+2000** bonus — the catch ends the celebration and the level. If the ball is not caught, the celebration ends when the ball drops off the bottom of the stage.

**Auto-pause:** the game pauses whenever it is not front and center — when the tab is hidden/backgrounded or the window loses focus (or the OS backgrounds the app). While paused the simulation, the render loop, the music scheduler and the Web Audio context all freeze, any in-flight drag is cancelled, keyboard input is ignored, and a pulsing "PAUSED — return to the game to resume" overlay appears on top of everything. Returning to the tab (or the window regaining focus) resumes automatically: audio unfreeze, the clock re-anchors so there is no dt jump, and the overlay hides. Pause state is also forced while the page is unloading (`pagehide`).

**Splash screen:** on first load the game shows the title with a pulsing "TAP TO BEGIN" hint. The first tap (click or Enter) fades in the instructions and the INSERT COIN button and starts the calm intro track; INSERT COIN then switches the music to the game track. Splash-screen toggles (MUSIC/SFX) flip the flag only — no audio starts before the reveal.

**Test:** `node dev/logic-test.js` runs the engine headless in Node. It checks board generation (exactly 100 pegs, 25 orange, no overlaps, all inside the board), all eleven layout types appearing across levels and staying valid (100 pegs, in bounds, >= 26px separation) across seeds and levels, an aimed shot removing a target orange peg, a shot under real gravity ending cleanly, the basket catch path (+1 ball refund), full orange clear → level complete, game over when balls run out, the slow-motion celebration (ball-exit completion, slow-mo physics + basket scaling, basket catch bonus, ball-already-off-stage edge case), and the golden ball (5th-shot flag, 2x scoring, reset across levels), plus the green peg / gravity mode (one non-orange green peg per level, gravityStart on the hit, direction selection rules for setGravityFrom, the peg falling toward the touch point, the mode ending when the peg falls off the bottom (`fallenOff`), the non-downward-vector degenerate case (side/top exit ends the mode with `edgeExit`, and the bottom edge wins over a side edge when both are close), reset behavior, board invariants during the mode, and gravity-vector ball physics), plus a feature-flag section confirming that the golden ball and green peg are inert while disabled (no green pegs, no golden shots, gravity state inert). The feature-specific tests enable their flags explicitly. Audio pause/resume is covered separately (fresh instance is unpaused, pause()/resume() set the flag without throwing even with no context, no scheduler starts while paused). 100 checks, exits non-zero on any failure.

**Files:**

| File | Role |
|------|------|
| `engine.js` | DOM-free physics + rules (`PEGEngine`): board gen, launcher, ball physics, peg/bumper/basket collision, scoring, level flow |
| `audio.js` | `PEGAudio`: Web Audio SFX (launch, hit, bumper, catch, miss, level clear, Ode to Joy fanfare) + two music loops: a calming "intro" track (splash screen) and a 140 BPM chiptune "game" track (gameplay) |
| `script.js` | Canvas renderer + input: DPR-scaled canvas, drag-to-aim (release to fire) with quick-tap fire, auto-pause on tab-hide / window-blur with a DOM pause overlay + audio freeze, HUD, particles, screen shake, fever + slow-mo banners, celebration vignette, overlays, localStorage best score |
| `index.html` | HUD (score/best/level/orange/balls), canvas, fever + slow-mo banners, title/clear/game-over overlays, music/sfx/restart buttons |
| `sw.js` | Offline service worker: network-first navigations + cache-first assets/fonts, versioned cache (bump together with `?v=`) |
| `style.css` | Neon arcade theme; responsive frame (max-width 480px, `100dvh`, phone/tablet media queries, safe-area padding) |
| `manifest.webmanifest` | Web app manifest (name, icons, `display: standalone`, portrait) for Chrome/Android install |
| `icon-192.png` / `icon-512.png` | App icons (Chrome/Android, "any" purpose) |
| `icon-maskable-512.png` | Maskable app icon (Android safe zone) |
| `apple-touch-icon.png` | 180×180 Apple touch icon for iOS home-screen install |
| `favicon.png` | 48×48 browser-tab favicon |
| `og-image.jpg` | 1731×909 (1.91:1) Open Graph / Twitter card image referenced by the `og:image` / `twitter:image` meta tags |
| `dev/logic-test.js` | Headless engine tests |

**Controls:** drag anywhere on the board to aim, release to fire (quick tap fires straight down). While gravity mode is active (only when the green-peg feature flag is on), press and drag instead to set the gravity direction (the aim is suspended). `M` toggles music, `SFX`/`M` mute buttons toggle music/SFX, `RESTART` restarts the level.

**Social sharing:** the `<head>` carries Open Graph and Twitter Card meta tags (`og:image`/`twitter:image` → `og-image.jpg`, plus title/description/type/url), so link previews on chat apps, threads and search show the game artwork.

**Hosting:** this is a fully static site — it deploys to GitHub Pages as-is.

**Standalone / install:** the site works as a full-screen app (no browser chrome):
- **Chrome / Android:** open the site, then **Install app** / menu → **Add to Chrome** — the web app manifest (`manifest.webmanifest`) declares the name, icons, portrait orientation and `standalone` display, served over HTTPS by GitHub Pages.
- **iOS Safari:** open the site and tap **Share → Add to Home Screen** — the `apple-touch-icon.png` (180×180) and `apple-mobile-web-app-capable`/`apple-mobile-web-app-status-bar-style` meta tags turn it into a standalone full-screen app.

**Offline:** a service worker (`sw.js`) makes the game work offline — navigations are network-first with the cached page as fallback, everything else (CSS/JS/manifest/icons/Google Fonts) is cache-first, and stale caches are pruned on activate. The fonts are cached too, so the game is fully playable offline (including the Press Start 2P font).

Icons carry a `?v=` tag for the same cache-busting reason as the CSS/scripts; bump the tag whenever the icons change.

**Cache-busting:** the stylesheet, scripts, icons and manifest are referenced with a `?v=` query tag (e.g. `style.css?v=20261130s`). GitHub Pages and browsers cache same-URL assets, so **bump the `?v=` tag in `index.html`** (every asset + the CSS) whenever the assets change — otherwise changes can sit stale in the cache. Bumping the tag produces a fresh URL, which always fetches the current file. **The service worker cache is versioned in lockstep:** `CACHE_NAME` at the top of `sw.js` must be bumped in the same commit — old caches are deleted on activate, so a stale shell can never linger.
