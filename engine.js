/*
 * PEG - game engine (DOM-free, UMD)
 * Physics and rules for an arcade pachinko action game.
 * 100 pegs in a 10x10 field; 25 are orange at level start.
 * Launcher at top center; ball fired with an aim angle + power.
 * Basket moves left-right at the bottom (catch = refund + bonus ball).
 * Bumpers on the left/right sides for strategic ricochets.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.PEGEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var W = 480, H = 800;
  var WALL = 14;
  var LAUNCHER = { x: W / 2, y: 64 };
  var BALL_R = 8;
  var PEG_R = 8;
  var DEFAULT_GRAVITY = 1300;
  var BALL_REST = 0.72;
  var PEG_REST = 0.78;
  var BUMPER_REST = 1.08;
  var BASKET_Y = 720;
  var BASKET_H = 13;
  var BASKET_W = 108;
  var BASKET_MIN_X = 72, BASKET_MAX_X = W - 72;
  var BASKET_BASE_SPEED = 150;
  var BASKET_SPEED_STEP = 22;
  var BASE_BALL_COUNT = 10;
  var MAX_BALL_COUNT = 12;
  var ORANGE_COUNT = 25;
  var MIN_SPEED = 430, MAX_SPEED = 1350;
  var COMBO_CAP = 10;
  var SLOW_MO_FACTOR = 0.28;       // physics/basket speed during the celebration
  var SLOW_MO_CATCH_SCORE = 2000;  // bonus for catching the ball during slow-mo
  var LAYOUT_NAMES = ['grid', 'hex', 'arc', 'diagonal', 'wave', 'diamond', 'triangle', 'ring', 'heart', 'cross', 'zigzag'];
  var GOLDEN_INTERVAL = 5;      // every 5th shot of a level is a golden ball
  var GOLDEN_MULT = 2;          // golden-ball shots score 2x

  // Smooth per-row peg counts for the shape layouts (diamond / triangle).
  // Peak width <= 13 so the field stays inside the 52..428 x band.
  function rowWidths(total, n, shape) {
    var weights = [];
    var sum = 0;
    var i, w;
    for (i = 0; i < n; i++) {
      if (shape === 'triangle') {
        w = 4 + 9 * (i + 1) / n;           // widening downward
      } else if (shape === 'heart') {
        w = 12.5 - 10 * ((i + 0.5) / n);    // wide at the top, tapering to a point
      } else if (shape === 'cross') {
        var d = Math.abs(i - (n - 1) / 2);
        w = d <= 1.5 ? 3 : 1;               // wide middle band, narrow top/bottom bars
      } else {
        var d = Math.abs(i - (n - 1) / 2) / ((n - 1) / 2);   // 0 at center, 1 at edge
        w = 13 - 9 * Math.pow(d, 0.8);                        // peak 13, base 4
      }
      weights.push(w);
      sum += w;
    }
    var widths = weights.map(function (w2) { return Math.round(w2 / sum * total); });
    var residual = total - widths.reduce(function (a, b) { return a + b; }, 0);
    var order = weights.map(function (w2, i2) { return [w2, i2]; }).sort(function (a, b) { return b[0] - a[0]; });
    var idx = 0;
    while (residual !== 0 && idx < 400) {
      var i2 = order[idx % order.length][1];
      if (residual > 0 && widths[i2] < 13) { widths[i2] += 1; residual -= 1; }
      else if (residual < 0 && widths[i2] > 4) { widths[i2] -= 1; residual += 1; }
      idx++;
      if (idx > 300) break;
    }
    // safety net: force peak width <= 13
    for (i = 0; i < n; i++) if (widths[i] > 13) widths[i] = 13;
    var s = widths.reduce(function (a, b) { return a + b; }, 0);
    var diff = total - s;
    var order2 = widths.map(function (w2, i2) { return [w2, i2]; }).sort(function (a, b) { return b[0] - a[0]; });
    var k = 0;
    while (diff !== 0 && k < 400) {
      var i3 = order2[k % order2.length][1];
      if (diff > 0) { if (widths[i3] < 13) { widths[i3] += 1; diff -= 1; } }
      else { if (widths[i3] > 3) { widths[i3] -= 1; diff += 1; } }
      k++;
      if (k > 300) break;
    }
    return widths;
  }

  // Build one peg field by picking a random arrangement and returning
  // { type, pegs: [{x, y}] } with exactly 100 pegs. The field stays clear of
  // the side bumpers (x in [52, 428]) and inside the board (y in [150, 600]).
  function buildLayout(rng) {
    var type = LAYOUT_NAMES[Math.floor(rng() * LAYOUT_NAMES.length)];
    var pegs = [];
    var r, c, x, y;
    if (type === 'ring') {
      // Concentric rings (a donut): 100 pegs spread over 4 rings.
      var centerX = 240, centerY = 375;
      var radii = [60, 100, 142, 182];
      var counts = [12, 22, 30, 36];
      for (var ri = 0; ri < radii.length; ri++) {
        var ringOff = ri * 0.37;   // decorrelate ring angles
        for (var ci = 0; ci < counts[ri]; ci++) {
          var ang = ringOff + ci * Math.PI * 2 / counts[ri];
          pegs.push({
            x: clamp(centerX + radii[ri] * Math.sin(ang) + (rng() - 0.5) * 2, 52, 428),
            y: clamp(centerY + radii[ri] * Math.cos(ang) + (rng() - 0.5) * 2, 150, 600)
          });
        }
      }
      return { type: type, pegs: pegs };
    }
    if (type === 'zigzag') {
      // Columns zigzag vertically in a sawtooth band (triangular wave offset per column).
      var SPX = 36 + rng() * 2;
      var SPY = 32 + rng() * 2;
      var maxRow = 9 * SPX;
      var x0 = 62 + rng() * Math.max(1, 418 - maxRow - 62);
      var y0 = 175 + rng() * 40;
      var waveAmp = 16;
      for (r = 0; r < 10; r++) {
        for (c = 0; c < 10; c++) {
          // triangular wave across columns: columns alternate +/- waveAmp
          var y = y0 + r * SPY + ((c % 2 === 0) ? -waveAmp : waveAmp);
          pegs.push({
            x: clamp(x0 + c * SPX + (rng() - 0.5) * 2, 52, 428),
            y: clamp(y + (rng() - 0.5) * 2, 150, 600)
          });
        }
      }
      return { type: type, pegs: pegs };
    }
    if (type === 'diamond' || type === 'triangle' || type === 'heart' || type === 'cross') {
      // Shape silhouettes: per-row widths via rowWidths, then centered rows.
      var widths = rowWidths(100, 10, type);
      var maxW = Math.max.apply(null, widths);
      var SPX2 = Math.min(38, 376 / Math.max(1, maxW - 1));
      var SPY2 = 36 + rng() * 4;
      var y0b = 150 + rng() * 80;
      var cx = 240;
      for (r = 0; r < 10; r++) {
        var w = widths[r];
        if (w < 1) continue;
        var rowX0 = cx - ((w - 1) * SPX2) / 2;
        for (c = 0; c < w; c++) {
          pegs.push({
            x: clamp(rowX0 + c * SPX2 + (rng() - 0.5) * 2, 52, 428),
            y: clamp(y0b + r * SPY2 + (rng() - 0.5) * 2, 150, 600)
          });
        }
      }
      return { type: type, pegs: pegs };
    }
    if (type !== 'diamond' && type !== 'triangle') {
      var SPX = 36 + rng() * 2;                 // column spacing 36..38
      var SPY = 32 + rng() * 2;                // row spacing 32..34
      if (type === 'hex') SPY = SPX * 0.866;   // hexagonal packing
      var maxRow = (type === 'hex') ? (9 * SPX + SPX / 2) : (9 * SPX);
      var x0 = 62 + rng() * Math.max(1, 418 - maxRow - 62);
      var y0 = (type === 'wave') ? 175 + rng() * 30 : 150 + rng() * 45;
      var off = (type === 'wave') ? 2 * Math.PI * rng() : 0;
      var waveFreq = 2 * Math.PI / (4 + rng() * 3);   // dips per column
      var waveAmp = 12 + rng() * 8;
      var slope = type === 'diagonal' ? 4 + rng() * 4 : 0;
      for (r = 0; r < 10; r++) {
        for (c = 0; c < 10; c++) {
          x = x0 + c * SPX + (type === 'hex' && r % 2 === 1 ? SPX / 2 : 0);
          y = y0 + r * SPY;
          if (type === 'wave') y += Math.sin(c * waveFreq + off) * waveAmp;
          if (type === 'diagonal') y += c * slope;
          if (type === 'arc') y += 0.0022 * Math.pow((c - 4.5) * SPX, 2);
          pegs.push({
            x: clamp(x + (rng() - 0.5) * 2, 52, 428),
            y: clamp(y + (rng() - 0.5) * 2, 150, 600)
          });
        }
      }
    }
    return { type: type, pegs: pegs };
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function PEGEngine(opts) {
    opts = opts || {};
    this.opts = Object.assign({
      seed: 12345,
      gravity: DEFAULT_GRAVITY,
      baseBalls: BASE_BALL_COUNT,
      maxBalls: MAX_BALL_COUNT,
      basketSpeed: BASKET_BASE_SPEED,
      basketSpeedStep: BASKET_SPEED_STEP,
      basketWidth: BASKET_W,
      orangeCount: ORANGE_COUNT,
      ballRestitution: BALL_REST,
      pegRestitution: PEG_REST,
      bumperRestitution: BUMPER_REST,
      minSpeed: MIN_SPEED,
      maxSpeed: MAX_SPEED,
      comboCap: COMBO_CAP,
      catchScore: 500,
      blueScore: 100,
      orangeScore: 250,
      slowMoFactor: SLOW_MO_FACTOR,
      slowMoCatchScore: SLOW_MO_CATCH_SCORE,
      goldenInterval: GOLDEN_INTERVAL,
      goldenMult: GOLDEN_MULT,
      enableGoldenBall: false,
      enableGreenPeg: false
    }, opts);
    this.points = 0;
    this.levelStartScore = 0;
    this.reset(1, { fresh: true });
  }

  PEGEngine.prototype.reset = function (level, opts2) {
    opts2 = opts2 || {};
    this.level = level || 1;
    if (!opts2.keepLevelStart) {
      this.levelStartScore = opts2.fresh ? 0 : this.points;
    }
    this.points = this.levelStartScore;
    var opts = this.opts;
    this.rng = mulberry32((opts.seed || 1) + this.level * 7919);

    // Every level gets a distinct arrangement: a random layout type (grid,
    // hexagonal, arc, diagonal, wave, diamond, triangle) built by the seeded
    // generator. The field is kept clear of the side bumpers and inside the board.
    var layout = buildLayout(this.rng);
    this.layoutType = layout.type;
    this.pegs = [];
    for (var i = 0; i < layout.pegs.length; i++) {
      var p = layout.pegs[i];
      this.pegs.push({
        id: i,
        x: p.x,
        y: p.y,
        r: PEG_R,
        orange: false,
        green: false,
        hit: false,
        glint: this.rng() * Math.PI * 2
      });
    }
    var order = this.pegs.slice();
    for (var i = order.length - 1; i > 0; i--) {
      var j = Math.floor(this.rng() * (i + 1));
      var t = order[i]; order[i] = order[j]; order[j] = t;
    }
    for (var k = 0; k < opts.orangeCount; k++) order[k].orange = true;

    // At any given time exactly one non-orange peg is green (the "gravity
    // peg"). Pick one at level start; it is re-picked after every hit.
    // The feature is hidden behind a flag and disabled by default.
    if (opts.enableGreenPeg) this._pickGreenPeg();

    this.bumpers = [
      { x: 34, y: 262, r: 17, flash: 0 },
      { x: 34, y: 462, r: 17, flash: 0 },
      { x: W - 34, y: 262, r: 17, flash: 0 },
      { x: W - 34, y: 462, r: 17, flash: 0 }
    ];

    this.basketX = W / 2;
    this.basketDir = 1;
    this.basketSpeed = opts.basketSpeed + (this.level - 1) * opts.basketSpeedStep;
    this.basketWidth = opts.basketWidth;

    this.ball = null;
    this.state = 'ready';
    this.ballsLeft = opts.baseBalls;
    this.shotPegs = 0;
    this.flightTime = 0;
    this._events = [];
    this.flash = 0;
    this.lastShotWasCatch = false;
    this.shotsFired = 0;
    this.goldenShot = false;
    this.gravityPeg = null;
    this.gravityMode = false;
    this.gravityAngle = Math.PI / 2;
  };

  // Assign the single green peg ("gravity peg"): a random unhit non-orange
  // peg on the board. If none remain, no peg is green.
  PEGEngine.prototype._pickGreenPeg = function () {
    if (!this.opts.enableGreenPeg) return;
    for (var i = 0; i < this.pegs.length; i++) this.pegs[i].green = false;
    var candidates = [];
    for (var j = 0; j < this.pegs.length; j++) {
      var p = this.pegs[j];
      if (!p.hit && !p.orange) candidates.push(p);
    }
    if (candidates.length > 0) {
      var pick = candidates[Math.floor(this.rng() * candidates.length)];
      pick.green = true;
    }
  };

  // Select the gravity direction from a board point (finger/mouse press).
  // Gravity falls toward the touch point. Only while gravity mode is active.
  PEGEngine.prototype.setGravityFrom = function (point) {
    if (!this.opts.enableGreenPeg) return false;
    if (!this.gravityMode || !this.gravityPeg || !point) return false;
    var gp = this.gravityPeg;
    var dx = point.x - gp.x;
    var dy = point.y - gp.y;
    if (Math.hypot(dx, dy) < 4) return false;
    this.gravityAngle = Math.atan2(dy, dx);
    return true;
  };

  // Discard the airborne gravity peg and, if gravity mode was active, end it:
  // revert the angle to straight down and emit gravityEnd.
  PEGEngine.prototype._endGravityPeg = function (reason) {
    this.gravityPeg = null;
    if (this.gravityMode) {
      this.gravityMode = false;
      this.gravityAngle = Math.PI / 2;
      this.emit({ type: 'gravityEnd', reason: reason });
    }
  };

  // Integrate the airborne gravity peg: falls under the selected gravity
  // vector (straight down when gravity mode is not active).
  //
  // Mode end follows the spec: the mode lasts as long as the peg has NOT
  // fallen off the bottom of the screen. The degenerate case is a
  // non-downward gravity vector (the peg steered sideways or upward): that
  // peg can never fall off the bottom, so it exits a top/side edge instead
  // and the mode ends there with a distinct reason ('edgeExit').
  PEGEngine.prototype._updateGravityPeg = function (dt) {
    if (!this.opts.enableGreenPeg) return;
    var gp = this.gravityPeg;
    if (!gp) return;
    var angle = this.gravityMode ? this.gravityAngle : Math.PI / 2;
    var g = this.opts.gravity;
    gp.vx += Math.cos(angle) * g * dt;
    gp.vy += Math.sin(angle) * g * dt;
    gp.x += gp.vx * dt;
    gp.y += gp.vy * dt;
    gp.trail.push({ x: gp.x, y: gp.y });
    if (gp.trail.length > 18) gp.trail.shift();
    // Spec: the peg falls off the bottom of the screen.
    if (gp.y - gp.r > H) {
      this._endGravityPeg('fallenOff');
      return;
    }
    // Non-downward vector: the peg can never reach the bottom, so an
    // edge exit ends the mode with its own distinct reason.
    if (gp.y + gp.r < 0 || gp.x + gp.r < 0 || gp.x - gp.r > W) {
      this._endGravityPeg('edgeExit');
    }
  };

  PEGEngine.prototype.retryLevel = function () {
    this.reset(this.level, { keepLevelStart: true });
  };

  PEGEngine.prototype.nextLevel = function () {
    this.reset(this.level + 1, { keepLevelStart: false });
  };

  PEGEngine.prototype.emit = function (ev) {
    this._events.push(ev);
  };

  PEGEngine.prototype.consumeEvents = function () {
    var evs = this._events;
    this._events = [];
    return evs;
  };

  PEGEngine.prototype.orangeRemaining = function () {
    var n = 0;
    for (var i = 0; i < this.pegs.length; i++) {
      if (this.pegs[i].orange && !this.pegs[i].hit) n++;
    }
    return n;
  };

  PEGEngine.prototype.pegsLeft = function () {
    var n = 0;
    for (var i = 0; i < this.pegs.length; i++) if (!this.pegs[i].hit) n++;
    return n;
  };

  PEGEngine.prototype.fire = function (angle, power01) {
    if (this.state !== 'ready') return false;
    var opts = this.opts;
    power01 = clamp(power01 == null ? 0.6 : power01, 0, 1);
    this.ballsLeft -= 1;
    this.shotsFired += 1;
    // The golden ball is hidden behind a feature flag and disabled by default.
    this.goldenShot = opts.enableGoldenBall && (this.shotsFired % opts.goldenInterval === 0);
    var speed = opts.minSpeed + power01 * (opts.maxSpeed - opts.minSpeed);
    this.ball = {
      x: LAUNCHER.x + Math.cos(angle) * 20,
      y: LAUNCHER.y + Math.sin(angle) * 20,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r: BALL_R,
      trail: [],
      golden: this.goldenShot
    };
    this.state = 'flying';
    this.shotPegs = 0;
    this.flightTime = 0;
    this.lastShotWasCatch = false;
    this.emit({ type: 'launch', angle: angle, power: power01, golden: this.goldenShot });
    return true;
  };

  PEGEngine.prototype._endShot = function (reason) {
    if (this.state === 'celebrate' || this.state === 'complete' || this.state === 'over') return;
    if (this.ballsLeft <= 0 && this.orangeRemaining() > 0) {
      this.ball = null;
      this.state = 'over';
      this.emit({ type: 'miss', reason: reason });
      this.emit({ type: 'over' });
      return;
    }
    this.emit({ type: 'miss', reason: reason });
    this.ball = null;
    this.state = 'ready';
  };

  PEGEngine.prototype._startCelebrate = function () {
    if (this.state === 'celebrate' || this.state === 'complete') return;
    this.state = 'celebrate';
    var ultra = this.pegsLeft() === 0;
    this.emit({ type: 'levelComplete', ultra: ultra, points: this.points });
  };

  // Public update: runs all game logic, then integrates the (airborne)
  // gravity peg so it falls even when the ball is not in flight.
  PEGEngine.prototype.update = function (dt) {
    this._step(dt);
    this._updateGravityPeg(dt);
  };

  PEGEngine.prototype._step = function (dt) {
    var opts = this.opts;
    var maxX = BASKET_MAX_X;
    // During the slow-motion celebration the basket crawls as well.
    var speedScale = (this.state === 'celebrate') ? opts.slowMoFactor : 1;
    if (this.basketX + opts.basketWidth / 2 > maxX) this.basketDir = -1;
    if (this.basketX - opts.basketWidth / 2 < BASKET_MIN_X) this.basketDir = 1;
    this.basketX += this.basketDir * this.basketSpeed * speedScale * dt;
    this.basketX = clamp(this.basketX, BASKET_MIN_X, maxX);

    for (var i = 0; i < this.bumpers.length; i++) {
      if (this.bumpers[i].flash > 0) this.bumpers[i].flash = Math.max(0, this.bumpers[i].flash - dt);
    }

    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt);

    if (this.state === 'celebrate') {
      // The fanfare runs in real time, but the ball and the basket move in slow motion.
      // Slow motion ends when the ball drops off the stage or is caught in the basket.
      this._physics(dt * opts.slowMoFactor);
      if (this.state !== 'celebrate') return; // _catchBallCelebrate ended the celebration
      if (this.ball && this.ball.y - this.ball.r > H) this.ball = null;
      if (this.ball == null) {
        this.state = 'complete';
        this.emit({ type: 'complete', points: this.points, level: this.level });
      }
      return;
    }

    if (this.state !== 'flying' || !this.ball) return;

    this.flightTime += dt;
    this._physics(dt);

    if (this.state !== 'flying') return; // caught or celebrate started

    // the ball disappears only when it falls down and out of the playing area
    if (this.ball && this.ball.y - this.ball.r > H) this.ball = null;

    if (this.ball == null) {
      if (this.orangeRemaining() <= 0) this._startCelebrate();
      else this._endShot('lost');
      return;
    }

    if (this.orangeRemaining() <= 0) {
      this._startCelebrate();
      return;
    }
  };

  PEGEngine.prototype._physics = function (dt) {
    var ball = this.ball;
    var opts = this.opts;
    if (!ball) return;
    // While gravity mode is active, the ball falls along the selected
    // gravity vector instead of straight down. (Gravity mode cannot be
    // active when the green peg feature is disabled.)
    var angle = (this.gravityMode && this.opts.enableGreenPeg) ? this.gravityAngle : Math.PI / 2;
    var gx = Math.cos(angle) * opts.gravity;
    var gy = Math.sin(angle) * opts.gravity;
    var sub = 3;
    var h = dt / sub;
    for (var s = 0; s < sub; s++) {
      ball.vx += gx * h;
      ball.vy += gy * h;
      ball.x += ball.vx * h;
      ball.y += ball.vy * h;

      if (ball.x - ball.r < WALL) {
        ball.x = WALL + ball.r;
        ball.vx = Math.abs(ball.vx) * opts.ballRestitution;
        this.emit({ type: 'wall', side: 'left' });
      } else if (ball.x + ball.r > W - WALL) {
        ball.x = W - WALL - ball.r;
        ball.vx = -Math.abs(ball.vx) * opts.ballRestitution;
        this.emit({ type: 'wall', side: 'right' });
      }
      if (ball.y - ball.r < WALL) {
        ball.y = WALL + ball.r;
        ball.vy = Math.abs(ball.vy) * opts.ballRestitution;
        this.emit({ type: 'wall', side: 'top' });
      }

      for (var b = 0; b < this.bumpers.length; b++) {
        var bumper = this.bumpers[b];
        var dx = ball.x - bumper.x;
        var dy = ball.y - bumper.y;
        var d = Math.hypot(dx, dy);
        var minD = ball.r + bumper.r;
        if (d < minD && d > 0.001) {
          var nx = dx / d, ny = dy / d;
          var push = minD - d;
          ball.x += nx * push;
          ball.y += ny * push;
          var vDotN = ball.vx * nx + ball.vy * ny;
          if (vDotN < 0) {
            ball.vx -= (1 + opts.bumperRestitution) * vDotN * nx;
            ball.vy -= (1 + opts.bumperRestitution) * vDotN * ny;
            bumper.flash = 0.35;
            this.emit({ type: 'bumper', bumper: b });
          }
        }
      }

      for (var i = 0; i < this.pegs.length; i++) {
        var peg = this.pegs[i];
        if (peg.hit) continue;
        var pdx = ball.x - peg.x;
        var pdy = ball.y - peg.y;
        var pdist = Math.hypot(pdx, pdy);
        var pmin = ball.r + peg.r;
        if (pdist < pmin && pdist > 0.001) {
          var pnx = pdx / pdist, pny = pdy / pdist;
          var pPush = pmin - pdist;
          ball.x += pnx * pPush;
          ball.y += pny * pPush;
          var pVDotN = ball.vx * pnx + ball.vy * pny;
          if (pVDotN < 0) {
            ball.vx -= (1 + opts.pegRestitution) * pVDotN * pnx;
            ball.vy -= (1 + opts.pegRestitution) * pVDotN * pny;
          }
          this._hitPeg(peg);
        }
      }

      var bw = this.basketWidth;
      var top = BASKET_Y - BASKET_H / 2;
      var bottom = BASKET_Y + BASKET_H / 2;
      if (Math.abs(ball.x - this.basketX) < bw / 2 + ball.r && ball.y + ball.r >= top && ball.y - ball.r <= bottom) {
        if (ball.vy > 0 && ball.y < BASKET_Y + 3) {
          if (this.state === 'flying') { this._catchBall(); return; }
          if (this.state === 'celebrate') { this._catchBallCelebrate(); return; }
          ball.y = top - ball.r;
          ball.vy = -Math.abs(ball.vy) * 0.55;
        } else if (ball.vy < 0) {
          ball.y = bottom + ball.r;
          ball.vy = Math.abs(ball.vy) * opts.ballRestitution;
          this.emit({ type: 'wall', side: 'basket' });
        }
      }
    }

    ball.trail.push({ x: ball.x, y: ball.y });
    if (ball.trail.length > 22) ball.trail.shift();
  };

  PEGEngine.prototype._hitPeg = function (peg) {
    peg.hit = true;
    if (peg.green && this.opts.enableGreenPeg) {
      // The green peg turns into an airborne "gravity peg": it falls under the
      // selected gravity direction (default: straight down) until it leaves
      // the screen. Exactly one green peg stays on the board at all times.
      if (!this.gravityPeg) {
        var ball = this.ball;
        this.gravityPeg = {
          x: peg.x,
          y: peg.y,
          r: PEG_R,
          vx: ball ? ball.vx * 0.4 : 0,
          vy: ball ? Math.min(0, ball.vy) * 0.3 - 140 : -140,
          trail: [],
          green: true
        };
        this.gravityMode = true;
        this.gravityAngle = Math.PI / 2;
        this.emit({ type: 'gravityStart', x: peg.x, y: peg.y, pegId: peg.id });
      }
      this._pickGreenPeg();
    }
    this.shotPegs += 1;
    var mult = Math.min(this.shotPegs, this.opts.comboCap);
    var base = peg.orange ? this.opts.orangeScore : this.opts.blueScore;
    var golden = this.opts.enableGoldenBall && this.ball ? !!this.ball.golden : false;
    var pts = base * mult * (golden ? this.opts.goldenMult : 1);
    this.points += pts;
    this.emit({
      type: peg.orange ? 'orange' : 'peg',
      peg: { id: peg.id, x: peg.x, y: peg.y, orange: peg.orange },
      points: pts,
      combo: mult,
      orangeLeft: this.orangeRemaining()
    });
    if (peg.orange) this.flash = 0.22;
  };

  PEGEngine.prototype._catchBallCelebrate = function () {
    // Slow-motion finale: the ball falls into the basket for a big bonus.
    // Ends the celebration and completes the level.
    if (this.state !== 'celebrate') return;
    var opts = this.opts;
    this.lastShotWasCatch = true;
    var bonus = opts.slowMoCatchScore;
    this.points += bonus;
    this.ball = null;
    this.state = 'complete';
    this.emit({ type: 'slowmoCatch', points: bonus, x: this.basketX, y: BASKET_Y });
    this.emit({ type: 'complete', points: this.points, level: this.level });
  };

  PEGEngine.prototype._catchBall = function () {
    if (this.state !== 'flying') return;
    this.lastShotWasCatch = true;
    var opts = this.opts;
    this.points += opts.catchScore;
    var refund = 2; // consumed 1 at launch; +1 refund +1 bonus ball
    this.ballsLeft = Math.min(this.ballsLeft + refund, opts.maxBalls);
    this.emit({ type: 'catch', points: opts.catchScore, x: this.basketX, y: BASKET_Y });
    this.ball = null;
    if (this.orangeRemaining() <= 0) {
      this._startCelebrate();
    } else {
      this.state = 'ready';
    }
  };

  PEGEngine.prototype.getView = function () {
    return {
      W: W, H: H,
      launcher: { x: LAUNCHER.x, y: LAUNCHER.y },
      pegs: this.pegs,
      bumpers: this.bumpers,
      basket: { x: this.basketX, y: BASKET_Y, w: this.basketWidth, h: BASKET_H },
      ball: this.ball,
      state: this.state,
      points: this.points,
      level: this.level,
      ballsLeft: this.ballsLeft,
      orangeLeft: this.orangeRemaining(),
      pegsLeft: this.pegsLeft(),
      shotPegs: this.shotPegs,
      shotsFired: this.shotsFired,
      goldenNext: this.opts.enableGoldenBall && (this.shotsFired + 1) % this.opts.goldenInterval === 0,
      goldenShot: this.opts.enableGoldenBall && this.goldenShot,
      flash: this.flash,
      gravityMode: this.gravityMode,
      gravityPeg: this.gravityPeg,
      gravityAngle: this.gravityAngle,
      goldenBall: this.opts.enableGoldenBall,
      greenPeg: this.opts.enableGreenPeg
    };
  };

  return PEGEngine;
});
