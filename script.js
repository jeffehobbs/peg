/*
 * PEG - renderer, input and game loop (browser)
 * Requires engine.js (PEGEngine) and audio.js (PEGAudio) as globals.
 */
(function () {
  'use strict';

  var W = 480, H = 800;
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var stage = document.getElementById('stage');

  // Feature flags — both features are hidden and disabled by default.
  // Flip a flag to true to re-enable the feature.
  var FEATURES = {
    goldenBall: false,
    greenPeg: false
  };

  var engine = new PEGEngine({
    seed: (Date.now() % 100000) + 1,
    enableGoldenBall: FEATURES.goldenBall,
    enableGreenPeg: FEATURES.greenPeg
  });
  var audio = new PEGAudio();

  var lastFrameTime = performance.now();
  var particles = [];
  var texts = [];
  var shake = 0;
  // Fireworks display state (slow-motion basket catch): the short fireworks
  // display delays the end-of-level overlay so the catch can be celebrated.
  var fireworksTimers = [];
  var pendingClear = null;   // { token, points, level } — set while celebrating
  var clearToken = 0;

  // Stars for background
  var stars = [];
  (function () {
    for (var i = 0; i < 60; i++) {
      stars.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: Math.random() * 1.6 + 0.4,
        tw: Math.random() * Math.PI * 2
      });
    }
  })();

  // HUD elements
  var elScore = document.getElementById('hud-score');
  var elBest = document.getElementById('hud-best');
  var elLevel = document.getElementById('hud-level');
  var elOrange = document.getElementById('hud-orange');
  var elBalls = document.getElementById('hud-balls');
  var elFever = document.getElementById('fever-banner');
  var elSlowmoBanner = document.getElementById('slowmo-banner');
  var overlayTitle = document.getElementById('overlay-title');
  var overlayClear = document.getElementById('overlay-clear');
  var overlayOver = document.getElementById('overlay-over');
  var overlayPause = document.getElementById('overlay-pause');
  var clearStats = document.getElementById('clear-stats');
  var overStats = document.getElementById('over-stats');
  var btnStart = document.getElementById('btn-start');
  var btnNext = document.getElementById('btn-next');
  var btnRetry = document.getElementById('btn-retry');
  var btnMusic = document.getElementById('btn-music');
  var btnSfx = document.getElementById('btn-sfx');
  var btnRestart = document.getElementById('btn-restart');

  function loadStored(key, legacyKey) {
    try {
      var v = localStorage.getItem(key);
      if (v === null && legacyKey) v = localStorage.getItem(legacyKey);
      return v;
    } catch (e) { return null; }
  }

  var best = 0;
  try { best = parseInt(loadStored('peg-best', 'peg-rush-best'), 10) || 0; } catch (e) {}

  var hudCache = {};

  function setText(el, key, v) {
    if (hudCache[key] !== v) {
      hudCache[key] = v;
      el.textContent = v;
    }
  }

  function persistBest() {
    if (engine.points > best) {
      best = engine.points;
      try { localStorage.setItem('peg-best', String(best)); } catch (e) {}
    }
  }

  // ---------- input ----------
  var aim = { active: false, angle: Math.PI / 2, power: 0.6, startX: 0, startY: 0, dist: 0, moved: false };
  // While gravity mode is active, a pointer press selects the gravity
  // direction instead of aiming.
  var gravityPointer = { active: false };

  function toLogical(clientX, clientY) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left) / rect.width * W,
      y: (clientY - rect.top) / rect.height * H
    };
  }

  function aimAngleFrom(point) {
    var launcher = engine.getView().launcher;
    var dx = point.x - launcher.x;
    var dy = point.y - launcher.y;
    var angle = Math.atan2(dy, dx);
    var dist = Math.hypot(dx, dy);
    var power = clamp(dist / 250, 0.18, 1);
    return { angle: angle, power: power, dist: dist };
  }

  canvas.addEventListener('pointerdown', function (e) {
    audio.ensure();
    audio.play && 0;
    // preventDefault for touch scroll handled via CSS touch-action
    if (engine.gravityMode) {
      // Gravity mode: a press starts gravity selection instead of aiming.
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      gravityPointer.active = true;
      engine.setGravityFrom(toLogical(e.clientX, e.clientY));
      e.preventDefault();
      return;
    }
    if (engine.state !== 'ready') return;
    if (!titleHidden()) return;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    var p = toLogical(e.clientX, e.clientY);
    aim.active = true;
    aim.startX = p.x; aim.startY = p.y;
    aim.dist = 0;
    aim.moved = false;
    aim.angle = Math.PI / 2;
    aim.power = 0.6;
    e.preventDefault();
  });

  canvas.addEventListener('pointermove', function (e) {
    if (gravityPointer.active) {
      engine.setGravityFrom(toLogical(e.clientX, e.clientY));
      e.preventDefault();
      return;
    }
    if (!aim.active) return;
    var p = toLogical(e.clientX, e.clientY);
    var a = aimAngleFrom(p);
    aim.angle = a.angle;
    aim.power = a.power;
    aim.dist = a.dist;
    // Any deliberate movement counts as an aim, no matter how short: a
    // small drag pointing slightly off straight down fires the aimed angle.
    var travel = Math.hypot(p.x - aim.startX, p.y - aim.startY);
    if (travel > 3) aim.moved = true;
    e.preventDefault();
  });

  function endAim(e, cancel) {
    if (!aim.active) return;
    aim.active = false;
    if (cancel || engine.state !== 'ready') return;
    var p = toLogical(e.clientX, e.clientY);
    var angle, power;
    if (!aim.moved) {
      // Genuine quick tap (no drag at all): fire straight down with a steady power
      angle = Math.PI / 2;
      power = 0.55;
    } else {
      // Deliberate drag: fire along the aimed angle, exactly as the guide shows
      var a = aimAngleFrom(p);
      angle = a.angle;
      power = a.power;
    }
    engine.fire(angle, power);
    e.preventDefault();
  }

  canvas.addEventListener('pointerup', function (e) {
    if (gravityPointer.active) {
      gravityPointer.active = false;
      e.preventDefault();
      return;
    }
    endAim(e, false);
  });
  canvas.addEventListener('pointercancel', function (e) {
    if (gravityPointer.active) {
      gravityPointer.active = false;
      return;
    }
    endAim(e, true);
  });

  // Pause the whole game when the tab is hidden or the window is not
  // front and center. The overlay is a DOM element so it stays visible
  // even when the browser throttles rAF.
  var paused = false;

  function setPaused(on) {
    if (paused === on) return;
    paused = on;
    if (on) {
      audio.pause();
      // Cancel an in-flight drag: it can never complete while frozen.
      aim.active = false;
      gravityPointer.active = false;
      overlayPause.classList.remove('hidden');
    } else {
      overlayPause.classList.add('hidden');
      audio.resume();
      // Re-anchor the clock so the first frame after resume does not
      // accumulate a huge dt.
      lastFrameTime = performance.now();
    }
  }

  function refreshPause() {
    // Use the visibilityState signal directly (not just the legacy
    // document.hidden flag) and never call window.hasFocus() unless it
    // actually exists: in some embedded/proxied contexts it is undefined,
    // and throwing inside the event handler would silently break the pause.
    var hidden = document.hidden === true || document.visibilityState === 'hidden' || document.visibilityState === 'prerender';
    var focused = true;
    if (typeof window.hasFocus === 'function') {
      try { focused = window.hasFocus(); } catch (e) { focused = true; }
    }
    setPaused(hidden || !focused);
  }

  function titleHidden() {
    return overlayTitle.classList.contains('hidden');
  }
  function overlayVisible() {
    return !titleHidden() || !overlayClear.classList.contains('hidden') || !overlayOver.classList.contains('hidden');
  }

  function showOverlay(el) { el.classList.remove('hidden'); }
  function hideOverlay(el) { el.classList.add('hidden'); }

  // Splash screen: instructions + INSERT COIN start hidden and fade in on the
  // first tap (click or Enter). The reveal is the point where the smooth
  // intro music starts.
  var splashRevealed = false;

  function splashPending() {
    return !splashRevealed && !overlayTitle.classList.contains('hidden');
  }

  function revealSplash() {
    if (splashRevealed) return;
    splashRevealed = true;
    var reveal = document.getElementById('splash-reveal');
    if (reveal) {
      reveal.classList.add('show');
      reveal.removeAttribute('aria-hidden');
    }
    var hint = document.getElementById('reveal-hint');
    if (hint) hint.classList.add('hidden');
    audio.ensure(); // start the intro music
  }

  overlayTitle.addEventListener('click', function () {
    if (splashPending()) revealSplash();
  });

  // ---------- buttons ----------
  btnStart.addEventListener('click', function () {
    audio.ensure();
    audio.play('click');
    audio.setTrack('game');
    if (audio.setIntensity) audio.setIntensity(0);
    clearFireworks();
    hideOverlay(overlayTitle);
    btnStart.blur();
  });
  btnNext.addEventListener('click', function () {
    audio.ensure();
    audio.play('click');
    if (audio.setIntensity) audio.setIntensity(0);
    clearFireworks();
    hideSlowmoBanner();
    engine.nextLevel();
    hideOverlay(overlayClear);
    btnNext.blur();
  });
  btnRetry.addEventListener('click', function () {
    audio.ensure();
    audio.play('click');
    if (audio.setIntensity) audio.setIntensity(0);
    clearFireworks();
    engine.retryLevel();
    hideOverlay(overlayOver);
    btnRetry.blur();
  });

  btnMusic.addEventListener('click', function () {
    if (!splashPending()) audio.ensure();
    audio.setMusic(!audio.musicOn);
    updateToggleButtons();
    btnMusic.blur();
  });
  btnSfx.addEventListener('click', function () {
    if (!splashPending()) audio.ensure();
    audio.setSfx(!audio.sfxOn);
    updateToggleButtons();
    btnSfx.blur();
  });
  btnRestart.addEventListener('click', function () {
    if (splashPending()) { revealSplash(); return; }
    audio.ensure();
    audio.play('click');
    audio.setTrack('game');
    if (audio.setIntensity) audio.setIntensity(0);
    clearFireworks();
    hideSlowmoBanner();
    engine.reset(1, { fresh: true });
    hideOverlay(overlayTitle);
    hideOverlay(overlayClear);
    hideOverlay(overlayOver);
    btnRestart.blur();
  });

  try { audio.musicOn = loadStored('peg-music', 'peg-rush-music') !== 'off'; } catch (e) {}
  try { audio.sfxOn = loadStored('peg-sfx', 'peg-rush-sfx') !== 'off'; } catch (e) {}
  if (!audio.musicOn) audio.setMusic(false);
  if (!audio.sfxOn) audio.setSfx(false);

  function updateToggleButtons() {
    btnMusic.textContent = audio.musicOn ? 'MUSIC: ON' : 'MUSIC: OFF';
    btnSfx.textContent = audio.sfxOn ? 'SFX: ON' : 'SFX: OFF';
    try { localStorage.setItem('peg-music', audio.musicOn ? 'on' : 'off'); } catch (e) {}
    try { localStorage.setItem('peg-sfx', audio.sfxOn ? 'on' : 'off'); } catch (e) {}
  }
  updateToggleButtons();

  window.addEventListener('keydown', function (e) {
    if (paused) return;
    if (e.key === 'Enter') {
      if (splashPending()) { revealSplash(); return; }
      if (!overlayTitle.classList.contains('hidden')) btnStart.click();
      else if (!overlayOver.classList.contains('hidden')) btnRetry.click();
      else if (!overlayClear.classList.contains('hidden')) btnNext.click();
    }
  });

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // ---------- particles & texts ----------
  function spawnParticles(x, y, color, count, speed, size, square) {
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2;
      var v = speed * (0.3 + Math.random() * 0.9);
      particles.push({
        x: x, y: y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 60,
        life: 0.55 + Math.random() * 0.5,
        maxLife: 1,
        color: color,
        size: size * (0.6 + Math.random() * 0.8),
        shape: square ? 'square' : 'circle',
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 9
      });
    }
    if (particles.length > 380) particles.splice(0, particles.length - 380);
  }

  function addText(x, y, text, color, size) {
    texts.push({ x: x, y: y, text: text, life: 1, color: color, size: size || 16 });
  }

  function spawnFireworks() {
    for (var i = 0; i < 3; i++) {
      var x = 60 + Math.random() * (W - 120);
      var y = 150 + Math.random() * 220;
      var colors = ['#FFE45C', '#4FC3FF', '#FF9F2E', '#4DFFA6', '#FF6BD6'];
      spawnParticles(x, y, colors[i % colors.length], 34, 260, 3.4);
    }
  }

  // A short digital fireworks display: a series of timed neon bursts (square,
  // rotating sparks with a bright core) celebrating a ball caught in the basket
  // during the slow-motion finale.
  function startFireworksDisplay() {
    clearFireworks();
    var token = clearToken;
    var colors = ['#FFE45C', '#4FC3FF', '#FF9F2E', '#4DFFA6', '#FF6BD6', '#B26BFF'];
    var bursts = 5;
    for (var i = 0; i < bursts; i++) {
      (function (i) {
        var t = setTimeout(function () {
          if (token !== clearToken) return; // cancelled (new game, etc.)
          var x = 60 + Math.random() * (W - 120);
          var y = 130 + Math.random() * 230;
          var color = colors[i % colors.length];
          spawnParticles(x, y, color, 38, 290, 3.6, true);
          spawnParticles(x, y, '#FFFFFF', 8, 130, 2.2, true); // bright core sparkle
          if (i === 0) shake = Math.max(shake, 7);
        }, i * 240);
        fireworksTimers.push(t);
      })(i);
    }
  }

  // Cancel every pending fireworks/completion timer and invalidate the token.
  // Called whenever the game restarts, retries, or advances a level.
  function clearFireworks() {
    for (var i = 0; i < fireworksTimers.length; i++) clearTimeout(fireworksTimers[i]);
    fireworksTimers = [];
    pendingClear = null;
    clearToken++;
  }

  // After the fireworks display finishes, show the end-of-level overlay.
  function scheduleClearOverlay(points, level, ms) {
    var token = clearToken;
    var pc = { token: token, points: points, level: level };
    pendingClear = pc;
    var t = setTimeout(function () {
      if (!pendingClear || pendingClear.token !== token) return;
      fireworksTimers = [];
      pendingClear = null;
      hideSlowmoBanner();
      if (audio.musicOn) audio.startMusic();
      persistBest();
      showClearOverlay(pc.points, pc.level);
    }, ms);
    fireworksTimers.push(t);
  }

  // ---------- events ----------
  // Guarded haptics: no-op on browsers without Vibration API.
  function vibrate(pattern) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch (e) {}
  }

  function handleEvents(evs) {
    for (var i = 0; i < evs.length; i++) {
      var ev = evs[i];
      switch (ev.type) {
        case 'launch':
          if (FEATURES.goldenBall && ev.golden) {
            audio.play('golden');
            vibrate([40, 40, 40, 40, 90]);
            var glx = engine.getView().launcher.x;
            var gly = engine.getView().launcher.y;
            spawnParticles(glx, gly, '#FFE45C', 16, 220, 3);
            addText(glx, gly + 46, 'GOLDEN BALL! x2', '#FFE45C', 18);
          } else {
            audio.play('launch');
            var lx = engine.getView().launcher.x;
            var ly = engine.getView().launcher.y;
            spawnParticles(lx, ly, '#8CE9FF', 8, 170, 2.4);
          }
          aim.feverFired = false;
          break;
        case 'peg':
          audio.play('peg', ev.combo);
          vibrate(8);
          spawnParticles(ev.peg.x, ev.peg.y, '#4FC3FF', 10, 190, 2.6);
          addText(ev.peg.x, ev.peg.y - 8, '+' + ev.points, '#BFEFFF', 13);
          if (engine.shotPegs > 1) addText(ev.peg.x + 18, ev.peg.y + 26, 'x' + ev.combo + ' COMBO', '#FFE45C', 13);
          break;
        case 'orange':
          audio.play('orange', ev.combo);
          vibrate([12, 28, 18]);
          if (audio.setIntensity) audio.setIntensity(1 - ev.orangeLeft / 25);
          shake = Math.max(shake, 8);
          spawnParticles(ev.peg.x, ev.peg.y, '#FF9F2E', 20, 250, 3.2);
          addText(ev.peg.x, ev.peg.y - 10, '+' + ev.points, '#FFD89B', 15);
          if (engine.shotPegs > 1) addText(ev.peg.x + 18, ev.peg.y + 28, 'x' + ev.combo, '#FFE45C', 14);
          if (ev.orangeLeft <= 3 && ev.orangeLeft > 0 && !aim.feverFired) {
            aim.feverFired = true;
            audio.play('fever');
            showFever();
          }
          break;
        case 'gravityStart':
          audio.play('gravity');
          vibrate([20, 30, 20, 40]);
          spawnParticles(ev.x, ev.y, '#2BFF6B', 18, 230, 3);
          addText(ev.x, ev.y - 18, 'GRAVITY!', '#2BFF6B', 18);
          break;
        case 'gravityEnd':
          // Quiet no-op: the banner disappears on the next render pass.
          break;
        case 'bumper':
          audio.play('bumper');
          var bumper = engine.bumpers[ev.bumper];
          spawnParticles(bumper.x, bumper.y, '#FF4D6D', 12, 210, 2.6);
          break;
        case 'wall':
          // subtle tick for wall bounces, but not basket touches every frame
          audio.play('wall');
          break;
        case 'catch':
          audio.play('catch');
          vibrate([30, 40, 30]);
          spawnParticles(ev.x, ev.y - 6, '#4DFFA6', 22, 200, 2.6);
          addText(ev.x, ev.y - 34, '+500 CAUGHT!', '#4DFFA6', 17);
          break;
        case 'miss':
          audio.play('miss');
          break;
        case 'levelComplete':
          audio.play('odeToJoy');
          audio.stopMusic();
          vibrate([60, 60, 60, 60, 120]);
          hideFever();
          showSlowmoBanner();
          spawnFireworks();
          shake = Math.max(shake, ev.ultra ? 13 : 9);
          break;
        case 'slowmoCatch':
          audio.play('fever');
          vibrate([50, 50, 50, 50, 140]);
          spawnParticles(ev.x, ev.y - 6, '#4DFFA6', 26, 230, 3);
          addText(ev.x, ev.y - 64, '+' + ev.points + ' PTS!', '#4DFFA6', 24);
          // Celebrate the slow-motion catch: a short fireworks display plays
          // before the end-of-level overlay appears.
          startFireworksDisplay();
          scheduleClearOverlay(engine.points, engine.level, 1500);
          break;
        case 'complete':
          if (pendingClear) break; // overlay is deferred by the fireworks display
          hideSlowmoBanner();
          if (audio.musicOn) audio.startMusic();
          persistBest();
          showClearOverlay(ev.points, engine.level);
          break;
        case 'over':
          audio.play('over');
          persistBest();
          showOverOverlay(engine.points, engine.level);
          break;
      }
    }
  }

  function showSlowmoBanner() {
    if (!elSlowmoBanner) return;
    elSlowmoBanner.classList.remove('hidden');
    elSlowmoBanner.classList.add('show');
  }

  function hideSlowmoBanner() {
    if (!elSlowmoBanner) return;
    elSlowmoBanner.classList.remove('show');
    elSlowmoBanner.classList.add('hidden');
  }

  function hideFever() {
    elFever.classList.remove('show');
    elFever.classList.add('hidden');
  }

  function showFever() {
    elFever.classList.remove('hidden');
    elFever.classList.add('show');
    setTimeout(function () {
      elFever.classList.remove('show');
      setTimeout(function () { elFever.classList.add('hidden'); }, 500);
    }, 1400);
  }

  function showClearOverlay(points, level) {
    persistBest();
    clearStats.innerHTML =
      'SCORE <b>' + points + '</b><br>LEVEL <b>' + level + '</b> CLEARED' +
      (engine.pegsLeft() === 0 ? '<br><span class="ultra">ULTRA EXTREME FEVER!</span>' : '');
    showOverlay(overlayClear);
  }

  function showOverOverlay(points, level) {
    persistBest();
    overStats.innerHTML = 'SCORE <b>' + points + '</b><br>LEVEL ' + level + ' · KEEP TRYING!';
    showOverlay(overlayOver);
  }

  // ---------- rendering ----------
  function backgroundGradient() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#221046');
    g.addColorStop(0.55, '#170B31');
    g.addColorStop(1, '#0B0518');
    return g;
  }

  function drawBackground(time) {
    ctx.fillStyle = backgroundGradient();
    ctx.fillRect(0, 0, W, H);
    // stars
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      var a = 0.35 + 0.35 * Math.sin(time * 0.0018 + s.tw);
      ctx.globalAlpha = Math.max(0.05, a);
      ctx.fillStyle = '#CFE8FF';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawWalls() {
    ctx.save();
    ctx.strokeStyle = '#5A2BD8';
    ctx.shadowColor = '#9A5CFF';
    ctx.shadowBlur = 12;
    ctx.lineWidth = 4;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(7, 7);
    ctx.lineTo(W - 7, 7);
    ctx.moveTo(7, 7);
    ctx.lineTo(7, H - 4);
    ctx.moveTo(W - 7, 7);
    ctx.lineTo(W - 7, H - 4);
    ctx.stroke();
    ctx.restore();
  }

  function drawPegs(time) {
    for (var i = 0; i < engine.pegs.length; i++) {
      var p = engine.pegs[i];
      if (p.hit) continue;
      var pulse = 1 + 0.09 * Math.sin(time * 0.004 + p.glint);
      var r = p.r * pulse;
      var green = p.green && FEATURES.greenPeg;
      ctx.save();
      ctx.shadowColor = p.orange ? '#FF8A1A' : (green ? '#2BFF6B' : '#38BFFF');
      ctx.shadowBlur = p.orange ? 16 * pulse : (green ? 18 * pulse : 10);
      var g = ctx.createRadialGradient(p.x - r * 0.3, p.y - r * 0.3, r * 0.15, p.x, p.y, r);
      if (p.orange) {
        g.addColorStop(0, '#FFF3D0');
        g.addColorStop(0.45, '#FFB13D');
        g.addColorStop(1, '#E5630B');
      } else if (green) {
        g.addColorStop(0, '#EAFFEE');
        g.addColorStop(0.45, '#2BFF6B');
        g.addColorStop(1, '#0B7A2E');
      } else {
        g.addColorStop(0, '#EAFBFF');
        g.addColorStop(0.45, '#4FC3FF');
        g.addColorStop(1, '#1D6FD1');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // The airborne "gravity peg": a bright green ball that falls under the
  // selected gravity direction, leaving a short trail and a dashed arrow
  // showing the current gravity vector while gravity mode is active.
  function drawGravityPeg(time) {
    if (!FEATURES.greenPeg) return;
    var gp = engine.gravityPeg;
    if (!gp) return;
    var angle = engine.gravityMode ? engine.gravityAngle : Math.PI / 2;
    // trail
    if (gp.trail && gp.trail.length > 1) {
      for (var i = 0; i < gp.trail.length; i++) {
        var t = gp.trail[i];
        var alpha = (i / gp.trail.length) * 0.4;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#2BFF6B';
        ctx.beginPath();
        ctx.arc(t.x, t.y, gp.r * (0.35 + 0.6 * (i / gp.trail.length)), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // body
    ctx.save();
    ctx.shadowColor = '#2BFF6B';
    ctx.shadowBlur = 22;
    var g = ctx.createRadialGradient(gp.x - 2.5, gp.y - 2.5, 1, gp.x, gp.y, gp.r);
    g.addColorStop(0, '#EAFFEE');
    g.addColorStop(0.45, '#2BFF6B');
    g.addColorStop(1, '#0B7A2E');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(gp.x, gp.y, gp.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // dashed arrow in the direction gravity falls
    if (engine.gravityMode) {
      var ax = gp.x + Math.cos(angle) * (gp.r + 12);
      var ay = gp.y + Math.sin(angle) * (gp.r + 12);
      var bx = gp.x + Math.cos(angle) * (gp.r + 44);
      var by = gp.y + Math.sin(angle) * (gp.r + 44);
      ctx.save();
      ctx.strokeStyle = 'rgba(43, 255, 107, 0.9)';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 6]);
      ctx.shadowColor = '#2BFF6B';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.setLineDash([]);
      var head = 0.42;
      ctx.fillStyle = 'rgba(43, 255, 107, 0.95)';
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - Math.cos(angle - head) * 13, by - Math.sin(angle - head) * 13);
      ctx.lineTo(bx - Math.cos(angle + head) * 13, by - Math.sin(angle + head) * 13);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // Pulsing hint banner while gravity mode is active.
  function drawGravityBanner(time) {
    if (!FEATURES.greenPeg) return;
    if (!engine.gravityMode) return;
    var pulse = 0.7 + 0.3 * Math.sin(time * 0.006);
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.textAlign = 'center';
    ctx.font = '700 12px "Press Start 2P", monospace';
    ctx.fillStyle = '#2BFF6B';
    ctx.shadowColor = '#2BFF6B';
    ctx.shadowBlur = 12;
    ctx.fillText('GRAVITY! DRAG TO AIM', W / 2, 118);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawBumpers(time) {
    for (var i = 0; i < engine.bumpers.length; i++) {
      var b = engine.bumpers[i];
      var flash = b.flash > 0 ? b.flash / 0.35 : 0;
      var r = b.r + flash * 6;
      ctx.save();
      ctx.shadowColor = '#FF2E5A';
      ctx.shadowBlur = 16 + flash * 26;
      var g = ctx.createRadialGradient(b.x - 4, b.y - 4, 2, b.x, b.y, r);
      g.addColorStop(0, '#FFE0E8');
      g.addColorStop(0.5, '#FF4D6D');
      g.addColorStop(1, '#B31338');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFD0DB';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(b.x, b.y, r * 0.55, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawBasket() {
    var b = engine.getView().basket;
    ctx.save();
    var bw = b.w, h = b.h;
    var x = b.x - bw / 2, y = b.y - h / 2;
    ctx.shadowColor = '#2BE07F';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#0E4D2E';
    roundRect(ctx, x, y, bw, h, 6);
    ctx.fill();
    ctx.fillStyle = '#2BE07F';
    roundRect(ctx, x, y, bw, 4, 2);
    ctx.fill();
    ctx.fillStyle = '#B9FFD2';
    roundRect(ctx, x + 6, y + 5, bw - 12, 2.5, 1);
    ctx.fill();
    ctx.restore();
  }

  function drawLauncher() {
    var launcher = engine.getView().launcher;
    var angle = (aim.active ? aim.angle : Math.PI / 2);
    var inReady = engine.state === 'ready';
    ctx.save();
    ctx.translate(launcher.x, launcher.y);
    ctx.rotate(angle - Math.PI / 2);
    ctx.shadowColor = '#8CE9FF';
    ctx.shadowBlur = 10;
    // body
    ctx.fillStyle = '#1B2340';
    ctx.strokeStyle = '#8CE9FF';
    ctx.lineWidth = 2;
    roundRect(ctx, -13, -6, 26, 14, 5);
    ctx.fill();
    ctx.stroke();
    // barrel
    ctx.fillStyle = '#0F1526';
    roundRect(ctx, -6, 6, 12, 22, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#8CE9FF';
    ctx.beginPath();
    ctx.arc(0, 22, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (inReady && !aim.active) {
      // Aim hint: subtle dashed line downward
      ctx.save();
      ctx.strokeStyle = 'rgba(140, 233, 255, 0.28)';
      ctx.setLineDash([5, 9]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(launcher.x, launcher.y + 26);
      ctx.lineTo(launcher.x, Math.min(H - 40, launcher.y + 26 + 90));
      ctx.stroke();
      ctx.restore();
    }

    // aim guide while dragging
    if (inReady && aim.active) {
      var len = 46 + aim.power * 120;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 228, 92, 0.85)';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 7]);
      ctx.beginPath();
      ctx.moveTo(launcher.x, launcher.y);
      ctx.lineTo(launcher.x + Math.cos(aim.angle) * len, launcher.y + Math.sin(aim.angle) * len);
      ctx.stroke();
      ctx.setLineDash([]);
      // arrowhead
      var ax = launcher.x + Math.cos(aim.angle) * len;
      var ay = launcher.y + Math.sin(aim.angle) * len;
      ctx.translate(ax, ay);
      ctx.rotate(aim.angle);
      ctx.fillStyle = '#FFE45C';
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-6, -6);
      ctx.lineTo(-6, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // power bar
      ctx.save();
      var bx = launcher.x - 46;
      var by = launcher.y + 24;
      ctx.fillStyle = 'rgba(10, 6, 24, 0.65)';
      roundRect(ctx, bx, by, 92, 9, 4);
      ctx.fill();
      var pg = ctx.createLinearGradient(bx, 0, bx + 92, 0);
      pg.addColorStop(0, '#4DFFA6');
      pg.addColorStop(0.6, '#FFE45C');
      pg.addColorStop(1, '#FF4D6D');
      ctx.fillStyle = pg;
      roundRect(ctx, bx + 2, by + 2, 88 * aim.power, 5, 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawBall(ball, readyGlow) {
    ctx.save();
    var golden = FEATURES.goldenBall && (ball ? !!ball.golden : (engine.getView().goldenNext === true));
    var mid = golden ? '#FFB300' : '#FFE45C';
    var edge = golden ? '#FF8A00' : '#C78A1A';
    var glow = golden ? '#FFD24D' : (readyGlow ? '#4DFFA6' : '#FFE45C');
    // trail
    if (ball && ball.trail && ball.trail.length > 1) {
      for (var i = 0; i < ball.trail.length; i++) {
        var t = ball.trail[i];
        var alpha = (i / ball.trail.length) * 0.38;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = golden ? '#FFD24D' : '#FFE45C';
        ctx.beginPath();
        ctx.arc(t.x, t.y, ball.r * (0.35 + 0.6 * (i / ball.trail.length)), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    var pos;
    if (ball) pos = ball;
    else {
      var launcher = engine.getView().launcher;
      var angle = (aim.active ? aim.angle : Math.PI / 2);
      pos = { x: launcher.x + Math.cos(angle) * 30, y: launcher.y + Math.sin(angle) * 30, r: 8 };
    }
    ctx.shadowColor = glow;
    ctx.shadowBlur = golden ? 26 : 16;
    if (golden && ball) {
      // sparkle ring around the golden ball
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = '#FFF3C4';
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, pos.r + 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    var g = ctx.createRadialGradient(pos.x - 2.5, pos.y - 2.5, 1, pos.x, pos.y, pos.r);
    g.addColorStop(0, '#FFFFFF');
    g.addColorStop(0.55, mid);
    g.addColorStop(1, edge);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, pos.r, 0, Math.PI * 2);
    ctx.fill();
    if (golden) {
      // sparkle cross highlights
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = '#FFF6D9';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(pos.x - pos.r - 5, pos.y);
      ctx.lineTo(pos.x + pos.r + 5, pos.y);
      ctx.moveTo(pos.x, pos.y - pos.r - 5);
      ctx.lineTo(pos.x, pos.y + pos.r + 5);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function drawDangerZone() {
    var g = ctx.createLinearGradient(0, 640, 0, H);
    g.addColorStop(0, 'rgba(255, 77, 109, 0)');
    g.addColorStop(1, 'rgba(255, 77, 109, 0.14)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 640, W, H - 640);
  }

  function drawParticles() {
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.color;
      if (p.shape === 'square') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot || 0);
        ctx.fillRect(-p.size, -p.size, p.size * 2, p.size * 2);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawTexts() {
    ctx.save();
    ctx.textAlign = 'center';
    for (var i = 0; i < texts.length; i++) {
      var t = texts[i];
      var a = clamp(t.life, 0, 1);
      ctx.globalAlpha = a;
      ctx.font = '700 ' + t.size + 'px "Press Start 2P", monospace';
      ctx.fillStyle = t.color;
      ctx.shadowColor = t.color;
      ctx.shadowBlur = 8;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function render(time) {
    ctx.save();
    if (shake > 0.3) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    drawBackground(time);
    drawWalls();
    drawDangerZone();
    drawBumpers(time);
    drawPegs(time);
    drawGravityPeg(time);
    drawGravityBanner(time);
    drawBasket();
    drawLauncher();

    // particles & texts
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life -= 1 / 60;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx / 60;
      p.y += p.vy / 60;
      p.vy += 320 / 60;
      p.vx *= 0.985;
      if (p.shape === 'square') p.rot = (p.rot || 0) + (p.vr || 0) / 60;
    }
    drawParticles();
    for (var j = texts.length - 1; j >= 0; j--) {
      var t = texts[j];
      t.life -= 1 / 55;
      t.y -= 0.55;
      if (t.life <= 0) texts.splice(j, 1);
    }
    drawTexts();

    // flash overlay on orange hit
    if (engine.flash > 0) {
      ctx.fillStyle = 'rgba(255, 200, 80, ' + (engine.flash * 0.32) + ')';
      ctx.fillRect(0, 0, W, H);
    }

    // slow-motion vignette during the celebration
    if (engine.state === 'celebrate') {
      var vg = ctx.createRadialGradient(W / 2, H * 0.42, H * 0.22, W / 2, H * 0.42, H * 0.66);
      vg.addColorStop(0, 'rgba(6, 3, 18, 0)');
      vg.addColorStop(1, 'rgba(6, 3, 18, 0.72)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
    }

    // The ball is always drawn last (spotlight) so it stays bright in the
    // dark celebration; the ghost launcher ball only in the ready state.
    if (engine.ball) {
      drawBall(engine.ball, false);
    } else if (engine.state === 'ready') {
      drawBall(null, true);
    }

    ctx.restore();
    if (shake > 0.3) shake *= 0.88;

    // HUD
    persistBest();
    setText(elScore, 'score', String(engine.points));
    setText(elBest, 'best', String(Math.max(best, engine.points)));
    setText(elLevel, 'level', String(engine.level));
    setText(elOrange, 'orange', String(engine.orangeRemaining()));
    // Compact fixed-width counter: never grows the HUD row (would push #stage)
    setText(elBalls, 'balls', '● ×' + engine.ballsLeft);
  }

  // ---------- main loop ----------
  function frame(now) {
    var dt = Math.min((now - lastFrameTime) / 1000, 1 / 20);
    lastFrameTime = now;
    if (!paused) {
      engine.update(dt);
      handleEvents(engine.consumeEvents());
      render(now);
    }
    requestAnimationFrame(frame);
  }

  // ---------- init ----------
  function resize() {
    var rect = stage.getBoundingClientRect();
    var scale = Math.min(rect.width / W, rect.height / H);
    var dpr = Math.min(window.devicePixelRatio || 1, 3);   // actual device ratio, capped
    var cssW = Math.round(W * scale);
    var cssH = Math.round(H * scale);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    // Back the canvas with exactly dpr device pixels per CSS pixel, no matter
    // how big or small it is displayed. This keeps edges natively crisp on
    // retina/HiDPI screens (the old fixed 480xDPR backing store was upscaled
    // on high-DPR displays, which is what looked blurry).
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
    var t = canvas.width / W;   // logical 480x800 -> device pixels
    ctx.setTransform(t, 0, 0, t, 0, 0);
  }

  document.addEventListener('visibilitychange', refreshPause);
  window.addEventListener('blur', refreshPause);
  window.addEventListener('focus', refreshPause);
  window.addEventListener('pageshow', refreshPause);
  // Belt and braces for OS-level backgrounding: freeze the audio immediately
  // (rAF is unreliable right before unload).
  window.addEventListener('pagehide', function () { setPaused(true); });

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () { setTimeout(resize, 250); });

  resize();
  requestAnimationFrame(function (now) {
    lastFrameTime = now;
    requestAnimationFrame(frame);
  });

  // Offline support: register the service worker (no-op on file:// and
  // older browsers). It caches the app shell + fonts for offline play.
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();
