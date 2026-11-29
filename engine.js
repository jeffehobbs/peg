/*
 * PEG RUSH - game engine (DOM-free, UMD)
 * Physics and rules for a peg-clearing arcade game.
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
  var COLS = 10, ROWS = 10;
  var MIN_SPEED = 430, MAX_SPEED = 1350;
  var COMBO_CAP = 10;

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
      orangeScore: 250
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

    // Every level gets a new arrangement: random spacing, offset and per-peg
    // jitter. The field is kept clear of the side bumpers and inside the board.
    var SPX = 36 + this.rng() * 2;   // column spacing 36..38
    var SPY = 32 + this.rng() * 4;   // row spacing 32..36
    var fieldW = (COLS - 1) * SPX;
    var fieldH = (ROWS - 1) * SPY;
    var maxX0 = 418 - fieldW;        // right edge <= 418 (bumper clearance)
    var x0 = 62 + this.rng() * Math.max(1, maxX0 - 62);
    var y0 = 150 + this.rng() * 85;  // 150..235; bottom = y0 + fieldH <= 559

    this.pegs = [];
    for (var r = 0; r < ROWS; r++) {
      for (var c = 0; c < COLS; c++) {
        this.pegs.push({
          id: r * COLS + c,
          x: clamp(x0 + c * SPX + (this.rng() - 0.5) * 5, 16, 464),
          y: clamp(y0 + r * SPY + (this.rng() - 0.5) * 5, 150, 600),
          r: PEG_R,
          orange: false,
          hit: false,
          glint: this.rng() * Math.PI * 2
        });
      }
    }
    var order = this.pegs.slice();
    for (var i = order.length - 1; i > 0; i--) {
      var j = Math.floor(this.rng() * (i + 1));
      var t = order[i]; order[i] = order[j]; order[j] = t;
    }
    for (var k = 0; k < opts.orangeCount; k++) order[k].orange = true;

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
    this.celebrateTimer = 0;
    this._events = [];
    this.flash = 0;
    this.lastShotWasCatch = false;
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
    var speed = opts.minSpeed + power01 * (opts.maxSpeed - opts.minSpeed);
    this.ball = {
      x: LAUNCHER.x + Math.cos(angle) * 20,
      y: LAUNCHER.y + Math.sin(angle) * 20,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r: BALL_R,
      trail: []
    };
    this.state = 'flying';
    this.shotPegs = 0;
    this.flightTime = 0;
    this.lastShotWasCatch = false;
    this.emit({ type: 'launch', angle: angle, power: power01 });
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
    this.celebrateTimer = 1.6;
    var ultra = this.pegsLeft() === 0;
    this.emit({ type: 'levelComplete', ultra: ultra, points: this.points });
  };

  PEGEngine.prototype.update = function (dt) {
    var opts = this.opts;
    var maxX = BASKET_MAX_X;
    if (this.basketX + opts.basketWidth / 2 > maxX) this.basketDir = -1;
    if (this.basketX - opts.basketWidth / 2 < BASKET_MIN_X) this.basketDir = 1;
    this.basketX += this.basketDir * this.basketSpeed * dt;
    this.basketX = clamp(this.basketX, BASKET_MIN_X, maxX);

    for (var i = 0; i < this.bumpers.length; i++) {
      if (this.bumpers[i].flash > 0) this.bumpers[i].flash = Math.max(0, this.bumpers[i].flash - dt);
    }

    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt);

    if (this.state === 'celebrate') {
      this.celebrateTimer -= dt;
      this._physics(dt);
      if (this.ball && this.ball.y - this.ball.r > H) this.ball = null;
      if (this.celebrateTimer <= 0) {
        this.state = 'complete';
        this.ball = null;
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
    var sub = 3;
    var h = dt / sub;
    for (var s = 0; s < sub; s++) {
      ball.vy += opts.gravity * h;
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
    this.shotPegs += 1;
    var mult = Math.min(this.shotPegs, this.opts.comboCap);
    var base = peg.orange ? this.opts.orangeScore : this.opts.blueScore;
    var pts = base * mult;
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
      flash: this.flash
    };
  };

  return PEGEngine;
});
