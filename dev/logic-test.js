/*
 * PEG - headless logic tests.
 * Run:  node dev/logic-test.js
 * Exercises the engine module: board generation, aimed shots,
 * catching the ball, level completion and game over.
 */
'use strict';

var E = require('../engine.js');

var failures = [];
var passes = [];

function check(name, cond, detail) {
  if (cond) {
    passes.push(name);
    console.log('  ok   ' + name);
  } else {
    failures.push(name + (detail ? ' (' + detail + ')' : ''));
    console.log('  FAIL ' + name + (detail ? ' -> ' + detail : ''));
  }
}

function simulateUntilIdle(engine, maxSteps, dt) {
  maxSteps = maxSteps || 20000;
  dt = dt || 1 / 120;
  var steps = 0;
  while (steps < maxSteps) {
    engine.update(dt);
    steps++;
    if (engine.state === 'ready' || engine.state === 'over') return steps;
    if (engine.state === 'complete') return steps;
    // let celebrate finish (it exits naturally via 'complete')
    if (steps === maxSteps - 1) return steps;
  }
  return steps;
}

// Advance a fixed number of steps without waiting for the shot to end.
// Useful for straight-line (gravity-0) shots, which never fall out of the
// playing area and therefore never terminate on their own.
function advance(engine, steps, dt) {
  dt = dt || 1 / 120;
  for (var i = 0; i < steps; i++) engine.update(dt);
}

function fireAtPeg(engine, peg, power) {
  var angle = Math.atan2(peg.y - 64, peg.x - 240);
  var fired = engine.fire(angle, power);
  if (!fired) throw new Error('could not fire (state ' + engine.state + ')');
}

console.log('\nPEG - logic test\n');

// ---- 1. board generation ----
(function () {
  var e = new E({ seed: 42, gravity: 0, basketSpeed: 0 });
  check('board has exactly 100 pegs', e.pegs.length === 100, 'got ' + e.pegs.length);
  var orange = e.pegs.filter(function (p) { return p.orange; });
  check('exactly 25 orange pegs', orange.length === 25, 'got ' + orange.length);
  var inBounds = e.pegs.every(function (p) {
    return p.x >= 16 && p.x <= 464 && p.y >= 150 && p.y <= 600;
  });
  check('all pegs inside the board', inBounds);
  var minDist = Infinity;
  for (var i = 0; i < e.pegs.length; i++) {
    for (var j = i + 1; j < e.pegs.length; j++) {
      var d = Math.hypot(e.pegs[i].x - e.pegs[j].x, e.pegs[i].y - e.pegs[j].y);
      if (d < minDist) minDist = d;
    }
  }
  check('pegs do not overlap', minDist >= 26, 'min distance ' + minDist);
  check('initial state is ready', e.state === 'ready');
  check('initial balls = 10', e.ballsLeft === 10, 'got ' + e.ballsLeft);
})();

// ---- 1b. each level gets a distinct layout arrangement ----
(function () {
  var e = new E({ seed: 42, gravity: 0, basketSpeed: 0 });
  var type1 = e.layoutType;
  var pos1 = e.pegs.map(function (p) { return p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join('|');
  e.nextLevel();
  var type2 = e.layoutType;
  var pos2 = e.pegs.map(function (p) { return p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join('|');
  check('level 2 gets a different layout than level 1', type1 !== type2 || pos1 !== pos2,
    'type1 ' + type1 + ' type2 ' + type2);
  var known = ['grid', 'hex', 'arc', 'diagonal', 'wave', 'diamond', 'triangle', 'ring', 'heart', 'cross', 'zigzag'];
  check('layout type is a known arrangement', known.indexOf(type2) !== -1, 'got ' + type2);

  // across 50 levels, all eleven arrangement types should occur (deterministic).
  var e2 = new E({ seed: 12345, gravity: 0, basketSpeed: 0 });
  var seen = {};
  var i;
  for (i = 0; i < 50; i++) { seen[e2.layoutType] = true; e2.nextLevel(); }
  var missing = known.filter(function (t) { return !seen[t]; });
  check('all eleven arrangement types appear across levels', missing.length === 0,
    'missing ' + missing.join(', '));

  // every layout type must still produce exactly 100 in-bounds pegs with >= 26px separation
  for (var si = 1; si <= 40; si++) {
    var e3 = new E({ seed: si, gravity: 0, basketSpeed: 0 });
    var types = {};
    for (var lv = 1; lv <= 8; lv++) {
      types[e3.layoutType] = true;
      e3.nextLevel();
    }
    var e4 = new E({ seed: si, gravity: 0, basketSpeed: 0 });
    for (var k = 0; k < 8; k++) {
      var pegCount = e4.pegs.length;
      var allIn = e4.pegs.every(function (p) { return p.x >= 16 && p.x <= 464 && p.y >= 150 && p.y <= 600; });
      var md = Infinity;
      for (var a = 0; a < e4.pegs.length; a++) {
        for (var b = a + 1; b < e4.pegs.length; b++) {
          var dd = Math.hypot(e4.pegs[a].x - e4.pegs[b].x, e4.pegs[a].y - e4.pegs[b].y);
          if (dd < md) md = dd;
        }
      }
      if (pegCount !== 100 || !allIn || md < 26) {
        check('layout ' + e4.layoutType + ' (seed ' + si + ' lv ' + (k + 1) + ') stays valid', false,
          'pegs ' + pegCount + ' inBounds ' + allIn + ' minDist ' + md.toFixed(1));
        break;
      }
      e4.nextLevel();
    }
  }
  check('all layout types stay valid across seeds and levels', true);
})();

// ---- 2. aimed shot removes the targeted orange peg ----
(function () {
  var e = new E({ seed: 7, gravity: 0, basketSpeed: 0 });
  var target = e.pegs.find(function (p) { return p.orange; });
  var orangeBefore = e.orangeRemaining();
  fireAtPeg(e, target, 1.0);
  advance(e, 900);
  var orangeAfter = e.orangeRemaining();
  check('aimed shot removes orange pegs', orangeAfter < orangeBefore,
    orangeBefore + ' -> ' + orangeAfter);
  check('target peg removed', target.hit === true);
  check('points accumulated', e.points > 0, 'points ' + e.points);
})();

// ---- 3. a shot with real gravity ends cleanly ----
(function () {
  var e = new E({ seed: 13, gravity: 1300, basketSpeed: 0 });
  e.fire(Math.PI / 2, 0.85);
  simulateUntilIdle(e, 24000);
  check('shot with real gravity ends', e.state === 'ready' || e.state === 'over' || e.state === 'complete' || e.state === 'celebrate',
    'state ' + e.state);
})();

// ---- 4. catching the ball in the basket refunds the ball ----
(function () {
  var e = new E({ seed: 99, gravity: 0, basketSpeed: 0 });
  e.basketX = 240; // dead center
  e.fire(Math.PI / 2, 0.9);
  // Replace the in-flight ball with a controlled one dropping into the basket
  // (a gravity-0 shot never exits the playing area by itself).
  e.ball = { x: 240, y: 690, vx: 0, vy: 150, r: 8, trail: [] };
  var caught = false;
  var refunds = [];
  var steps = 0;
  while (steps < 400) {
    e.update(1 / 120);
    steps++;
    e.consumeEvents().forEach(function (ev) {
      if (ev.type === 'catch') caught = true;
    });
    if (e.state !== 'flying') break;
  }
  check('ball is caught by the basket', caught, 'state ' + e.state);
  check('shot returns to ready after catch', e.state === 'ready', 'state ' + e.state);
  check('caught shot keeps ball count (+1 bonus)', e.ballsLeft === 11, 'balls ' + e.ballsLeft);
})();

// ---- 5. clearing all orange pegs completes the level ----
(function () {
  // Real gravity: shots terminate via bottom exit; 60 balls keep this far
  // from game over. Level 1 layout is seeded, so results are deterministic.
  var e = new E({ seed: 7, gravity: 1300, basketSpeed: 0, baseBalls: 60 });
  var shots = 0;
  var maxShots = 50;
  while (e.orangeRemaining() > 0 && shots < maxShots) {
    if (e.state === 'ready') {
      var target = e.pegs.find(function (p) { return p.orange && !p.hit; });
      if (!target) break;
      fireAtPeg(e, target, 1.0);
      shots++;
    }
    simulateUntilIdle(e, 12000);
    if (e.state === 'over') break;
  }
  check('all orange pegs removed', e.orangeRemaining() === 0, 'remaining ' + e.orangeRemaining());
  check('level complete triggered', e.state === 'celebrate' || e.state === 'complete', 'state ' + e.state);
  // finish celebration
  var steps = 0;
  while (e.state === 'celebrate' && steps < 2000) { e.update(1 / 60); steps++; }
  check('level completes', e.state === 'complete', 'state ' + e.state);
})();

// ---- 6. game over when the last ball is lost ----
(function () {
  var e = new E({ seed: 7, gravity: 1300, basketSpeed: 0, baseBalls: 1 });
  e.fire(Math.PI / 2, 0.9); // consumes the only ball
  // Force the shot to end the only way a live ball may end it: bottom exit.
  // (A roaming shot can legitimately be caught by the basket instead.)
  e.ball = { x: 240, y: 810, vx: 0, vy: 400, r: 8, trail: [] };
  simulateUntilIdle(e, 1000);
  var evs = e.consumeEvents();
  var overFired = evs.some(function (ev) { return ev.type === 'over'; }) || e.state === 'over';
  check('game over when balls run out', overFired && e.state === 'over', 'state ' + e.state);
  check('a miss event was emitted', evs.some(function (ev) { return ev.type === 'miss'; }));
})();

// ---- 7. slow-motion celebration (odeToJoy finale) ----
// Helper: force the engine straight into the celebration state and return a
// stepper that records all events emitted during the loop.
function celebrateStepper(e, maxSteps, dt) {
  e.consumeEvents(); // drain anything pending (e.g. from _startCelebrate)
  e._startCelebrate();
  var evs = [];
  var steps = 0;
  while (e.state === 'celebrate' && steps < maxSteps) {
    e.update(dt);
    steps++;
    evs = evs.concat(e.consumeEvents());
  }
  return { events: evs, steps: steps, state: e.state };
}

(function () {
  // 7a. the celebration ends when the ball drops off the stage
  var e = new E({ seed: 7, gravity: 1300, basketSpeed: 0 });
  e.basketX = 240; // basket away from the ball's fall line
  e.ball = { x: 100, y: 700, vx: 0, vy: 100, r: 8, trail: [] };
  var r = celebrateStepper(e, 4000, 1 / 60);
  check('celebration ends when the ball drops off the stage', r.state === 'complete' && e.ball === null,
    'state ' + r.state + ' ball ' + (e.ball ? 'alive' : 'dropped out') + ' over ' + r.steps + ' steps');
  check('complete event emitted on ball exit', r.events.some(function (ev) { return ev.type === 'complete'; }));
  check('no slowmoCatch on ball exit', !r.events.some(function (ev) { return ev.type === 'slowmoCatch'; }));

  // 7b. the celebration still ends immediately when the ball is already off the
  // stage (e.g. the last orange was hit right as the ball fell out of bounds)
  var e2 = new E({ seed: 7, gravity: 1300, basketSpeed: 0 });
  e2.ball = null;
  var r2 = celebrateStepper(e2, 100, 1 / 60);
  check('celebration ends immediately when the ball is already off-stage', r2.state === 'complete',
    'state ' + r2.state + ' after ' + r2.steps + ' steps');
  check('complete event emitted', r2.events.some(function (ev) { return ev.type === 'complete'; }));

  // 7c. ball physics runs at slow-mo speed during the celebration
  var A = new E({ seed: 7, gravity: 1300, basketSpeed: 0 });
  var B = new E({ seed: 7, gravity: 1300, basketSpeed: 0 });
  A.ball = { x: 240, y: 80, vx: 0, vy: 60, r: 8, trail: [] };
  B.ball = { x: 240, y: 80, vx: 0, vy: 60, r: 8, trail: [] };
  A.state = 'flying';
  B.state = 'flying';
  A._startCelebrate(); // mirror the real flow: celebrate starts mid-shot
  A.consumeEvents();
  var dA = 0, dB = 0;
  var yA0 = A.ball.y, yB0 = B.ball.y;
  A.update(1 / 60);
  B.update(1 / 60);
  dA = A.ball.y - yA0;
  dB = B.ball.y - yB0;
  check('ball physics slowed during celebrate', dA > 0 && dA < dB * 0.6,
    'A: ' + dA.toFixed(4) + ' B: ' + dB.toFixed(4) + ' (ratio ' + (dB > 0 ? dA / dB : 0).toFixed(2) + ')');

  // 7d. basket crawl slows during the celebration
  var e3 = new E({ seed: 7, basketSpeed: 120, gravity: 0 });
  var e4 = new E({ seed: 7, basketSpeed: 120, gravity: 0 });
  e3.basketX = 240;
  e3.basketDir = 1;
  e4.basketX = 240;
  e4.basketDir = 1;
  e3._startCelebrate();
  var b3x0 = e3.basketX, b4x0 = e4.basketX;
  e3.update(1 / 60);
  e4.update(1 / 60);
  var b3move = e3.basketX - b3x0, b4move = e4.basketX - b4x0;
  check('basket crawls in slow-mo during celebrate', b3move > 0 && b3move < b4move * 0.6,
    'A: ' + b3move.toFixed(3) + ' B: ' + b4move.toFixed(3));

  // 7e. catching the ball during the celebration awards the bonus and completes
  var e5 = new E({ seed: 99, gravity: 1300, basketSpeed: 0 });
  e5.basketX = 240;
  e5.basketDir = 1;
  e5._startCelebrate();
  e5.ball = { x: 240, y: 712, vx: 0, vy: 150, r: 8, trail: [] };
  var e5events = [];
  var steps5 = 0;
  while (e5.state === 'celebrate' && steps5 < 200) {
    e5.update(1 / 60);
    steps5++;
    e5events = e5events.concat(e5.consumeEvents());
  }
  check('ball caught during celebration', e5events.some(function (ev) { return ev.type === 'slowmoCatch'; }),
    'events: ' + e5events.map(function (ev) { return ev.type; }).join(','));
  check('slow-mo catch emits slowmoCatch with bonus points', e5events.some(function (ev) {
    return ev.type === 'slowmoCatch' && ev.points === e5.opts.slowMoCatchScore;
  }));
  check('slow-mo catch completes the level', e5.state === 'complete', 'state ' + e5.state);
  check('slow-mo catch awards the bonus to the score', e5.points === e5.opts.slowMoCatchScore,
    'points ' + e5.points);
})();

// ---- 8. golden ball: every 5th shot scores 2x ----
(function () {
  function idle(engine) {
    var steps = 0;
    while (steps < 30000 && engine.state !== 'ready' && engine.state !== 'over' && engine.state !== 'complete' && engine.state !== 'celebrate') {
      engine.update(1 / 120);
      steps++;
    }
  }
  // 8a. shot 5 is golden, shots 1-4 are not
  var e = new E({ seed: 7, gravity: 1300, basketSpeed: 0, baseBalls: 30, enableGoldenBall: true });
  var flags = [];
  for (var shot = 1; shot <= 5; shot++) {
    var target = e.pegs.find(function (p) { return p.orange && !p.hit; });
    e.fire(Math.atan2(target.y - 64, target.x - 240), 1.0);
    var launch = e.consumeEvents().find(function (ev) { return ev.type === 'launch'; });
    flags.push(!!(launch && launch.golden));
    idle(e);
  }
  check('shots 1-4 are not golden', flags[0] === false && flags[1] === false && flags[2] === false && flags[3] === false,
    JSON.stringify(flags));
  check('shot 5 is golden', flags[4] === true, JSON.stringify(flags));

  // 8b. the 5th shot's launch event, live ball and goldenNext flag agree
  var e2 = new E({ seed: 7, gravity: 1300, basketSpeed: 0, baseBalls: 30, enableGoldenBall: true });
  for (var s = 1; s <= 4; s++) {
    var t = e2.pegs.find(function (p) { return p.orange && !p.hit; });
    e2.fire(Math.atan2(t.y - 64, t.x - 240), 1.0);
    e2.consumeEvents();
    idle(e2);
  }
  check('getView flags next shot as golden', e2.getView().goldenNext === true,
    'goldenNext ' + e2.getView().goldenNext);
  var t5 = e2.pegs.find(function (p) { return p.orange && !p.hit; });
  e2.fire(Math.atan2(t5.y - 64, t5.x - 240), 1.0);
  var evs2 = e2.consumeEvents();
  var launch2 = evs2.find(function (ev) { return ev.type === 'launch'; });
  check('golden launch event flagged', !!(launch2 && launch2.golden));
  check('live ball flagged golden', !!(e2.ball && e2.ball.golden));

  // 8c. golden ball scores exactly 2x for peg hits (controlled ball)
  function controlledPoints(golden) {
    var e3 = new E({ seed: 1, gravity: 0, basketSpeed: 0, enableGoldenBall: true });
    e3.fire(Math.PI / 2, 0.9);
    e3.consumeEvents();
    var peg = e3.pegs.find(function (p) { return !p.hit; });
    e3.ball = { x: peg.x, y: peg.y - 14, vx: 0, vy: 80, r: 8, trail: [], golden: golden };
    var pts = 0;
    for (var i = 0; i < 30; i++) {
      e3.update(1 / 60);
      e3.consumeEvents().forEach(function (ev) {
        if (ev.type === 'peg' || ev.type === 'orange') pts += ev.points;
      });
    }
    return pts;
  }
  var normalPts = controlledPoints(false);
  var goldenPts = controlledPoints(true);
  check('golden ball scores 2x peg points', goldenPts === normalPts * 2,
    'normal ' + normalPts + ' golden ' + goldenPts);

  // 8d. getView exposes golden state, and shots reset on fresh level
  var e4 = new E({ seed: 5, gravity: 0, basketSpeed: 0, enableGoldenBall: true });
  var v = e4.getView();
  check('getView exposes shotsFired', v.shotsFired === 0, 'got ' + v.shotsFired);
  check('getView exposes goldenNext', typeof v.goldenNext === 'boolean', 'got ' + v.goldenNext);
  e4.nextLevel();
  check('shots counter resets on level change', e4.getView().shotsFired === 0,
    'shotsFired ' + e4.getView().shotsFired);
})();

// ---- 9. green peg + gravity mode ----
(function () {
  // 9a. exactly one green peg per level, and it is not orange
  var e = new E({ seed: 5, gravity: 0, basketSpeed: 0, enableGreenPeg: true });
  var greens = e.pegs.filter(function (p) { return p.green; });
  check('exactly one green peg per level', greens.length === 1, 'got ' + greens.length);
  check('green peg is not orange', !greens[0].orange);
  check('green peg is unhit', !greens[0].hit);

  // 9b. hitting the green peg spawns the airborne peg, activates gravity mode
  // and emits gravityStart (controlled ball: drop straight onto the peg)
  var e2 = new E({ seed: 5, gravity: 0, basketSpeed: 0, enableGreenPeg: true });
  var gp2 = e2.pegs.find(function (p) { return p.green; });
  e2.fire(Math.PI / 2, 0.9);
  e2.consumeEvents();
  e2.ball = { x: gp2.x, y: gp2.y - 14, vx: 0, vy: 80, r: 8, trail: [] };
  var gravityStart = null;
  var steps = 0;
  while (steps < 3000 && !gravityStart) {
    e2.update(1 / 120);
    steps++;
    e2.consumeEvents().forEach(function (ev) {
      if (ev.type === 'gravityStart') gravityStart = ev;
    });
  }
  check('green peg hit triggers gravityStart', !!gravityStart, 'steps ' + steps);
  check('gravity mode active after hit', e2.gravityMode === true);
  check('airborne gravity peg spawned', !!e2.gravityPeg);
  check('gravityPeg spawns near the peg position',
    gravityStart && e2.gravityPeg &&
    Math.abs(e2.gravityPeg.x - gravityStart.x) < 8 && Math.abs(e2.gravityPeg.y - gravityStart.y) < 8,
    e2.gravityPeg ? e2.gravityPeg.x.toFixed(1) + ',' + e2.gravityPeg.y.toFixed(1) : 'null');
  check('green peg hit is marked', gp2.hit === true);

  // 9c. setGravityFrom aims at the touch point (> 4px away)
  var e3 = new E({ seed: 1, gravity: 0, basketSpeed: 0, enableGreenPeg: true });
  e3.gravityMode = true;
  e3.gravityPeg = { x: 240, y: 300, r: 8, vx: 0, vy: 0, trail: [], green: true };
  var ok = e3.setGravityFrom({ x: 250, y: 320 });
  check('setGravityFrom returns true', ok === true);
  check('gravity aims at the touch point',
    Math.abs(e3.gravityAngle - Math.atan2(20, 10)) < 0.001,
    'got ' + e3.gravityAngle + ' expected ' + Math.atan2(20, 10));

  // 9d. too-close press does not change the direction
  check('too-close press leaves the angle unchanged',
    e3.setGravityFrom({ x: 241, y: 300 }) === false && Math.abs(e3.gravityAngle - Math.atan2(20, 10)) < 0.001);

  // 9e. nothing happens without gravity mode
  var e4 = new E({ seed: 1, gravity: 0, basketSpeed: 0, enableGreenPeg: true });
  check('setGravityFrom outside mode returns false',
    e4.setGravityFrom({ x: 100, y: 100 }) === false);

  // 9f. the airborne peg falls along the selected gravity vector
  var e5 = new E({ seed: 1, gravity: 500, basketSpeed: 0, enableGreenPeg: true });
  e5.gravityMode = true;
  e5.gravityPeg = { x: 240, y: 300, r: 8, vx: 0, vy: 0, trail: [], green: true };
  e5.setGravityFrom({ x: 240, y: 100 });  // gravity pulled up toward (240, 100)
  var yBefore = e5.gravityPeg.y;
  for (var k = 0; k < 30; k++) e5.update(1 / 60);
  check('gravity peg falls toward the touch point',
    e5.gravityPeg == null || e5.gravityPeg.y < yBefore,
    e5.gravityPeg ? e5.gravityPeg.y.toFixed(1) : 'left the screen');

  // 9g. gravity mode ends when the peg falls off the bottom of the screen
  var e6 = new E({ seed: 1, gravity: 1300, basketSpeed: 0, enableGreenPeg: true });
  e6.gravityMode = true;
  e6.gravityPeg = { x: 240, y: 650, r: 8, vx: 0, vy: 0, trail: [], green: true };
  e6.gravityAngle = Math.PI / 2;  // straight down
  var ended = false;
  var endReason = null;
  var steps2 = 0;
  while (steps2 < 3000) {
    e6.update(1 / 60);
    steps2++;
    e6.consumeEvents().forEach(function (ev) {
      if (ev.type === 'gravityEnd') { ended = true; endReason = ev.reason; }
    });
    if (ended) break;
  }
  check('gravity mode ends when the peg leaves the screen', ended, 'steps ' + steps2);
  check('gravityEnd emitted with fallenOff reason', endReason === 'fallenOff', String(endReason));
  check('gravity mode cleared after the peg exits', e6.gravityMode === false);
  check('airborne peg discarded after exit', e6.gravityPeg === null);
  check('gravity angle reverts to straight down', Math.abs(e6.gravityAngle - Math.PI / 2) < 0.001);

  // 9g2. non-downward (side/up) vector: the peg can never fall off the
  // bottom, so an edge exit ends the mode with the distinct 'edgeExit' reason
  var e6b = new E({ seed: 1, gravity: 1300, basketSpeed: 0, enableGreenPeg: true });
  e6b.gravityMode = true;
  e6b.gravityPeg = { x: 240, y: 170, r: 8, vx: 0, vy: -100, trail: [], green: true };
  e6b.gravityAngle = -Math.PI / 2;  // straight up: exits the top, never the bottom
  var topEnded = false;
  var topReason = null;
  var topSteps = 0;
  while (topSteps < 3000 && !topEnded) {
    e6b.update(1 / 60);
    topSteps++;
    e6b.consumeEvents().forEach(function (ev) {
      if (ev.type === 'gravityEnd') { topEnded = true; topReason = ev.reason; }
    });
  }
  check('top-exit mode ends', topEnded, 'steps ' + topSteps);
  check('top exit emits edgeExit (not fallenOff)', topReason === 'edgeExit', String(topReason));
  check('top exit clears the mode', e6b.gravityMode === false);
  check('top exit discards the peg', e6b.gravityPeg === null);
  check('top exit reverts the angle', Math.abs(e6b.gravityAngle - Math.PI / 2) < 0.001);

  var e6c = new E({ seed: 1, gravity: 1300, basketSpeed: 0, enableGreenPeg: true });
  e6c.gravityMode = true;
  e6c.gravityPeg = { x: 420, y: 300, r: 8, vx: 150, vy: 0, trail: [], green: true };
  e6c.gravityAngle = 0;  // straight right: exits the right edge
  var sideEnded = false;
  var sideReason = null;
  var sideSteps = 0;
  while (sideSteps < 3000 && !sideEnded) {
    e6c.update(1 / 60);
    sideSteps++;
    e6c.consumeEvents().forEach(function (ev) {
      if (ev.type === 'gravityEnd') { sideEnded = true; sideReason = ev.reason; }
    });
  }
  check('side-exit mode ends', sideEnded, 'steps ' + sideSteps);
  check('side exit emits edgeExit (not fallenOff)', sideReason === 'edgeExit', String(sideReason));
  check('side exit discards the peg', e6c.gravityPeg === null);
  check('side exit reverts the angle', Math.abs(e6c.gravityAngle - Math.PI / 2) < 0.001);

  // 9g3. a down-right vector that exits the bottom still reports fallenOff
  // even when the peg is also moving sideways (bottom exit wins)
  var e6d = new E({ seed: 1, gravity: 1300, basketSpeed: 0, enableGreenPeg: true });
  e6d.gravityMode = true;
  e6d.gravityPeg = { x: 100, y: 700, r: 8, vx: 250, vy: 0, trail: [], green: true };
  e6d.gravityAngle = 1.2;  // down-right, but bottom edge is hit first
  var diagEnded = false;
  var diagReason = null;
  var diagSteps = 0;
  while (diagSteps < 3000 && !diagEnded) {
    e6d.update(1 / 60);
    diagSteps++;
    e6d.consumeEvents().forEach(function (ev) {
      if (ev.type === 'gravityEnd') { diagEnded = true; diagReason = ev.reason; }
    });
  }
  check('diagonal exit mode ends', diagEnded, 'steps ' + diagSteps);
  check('bottom exit wins over side exit: fallenOff', diagReason === 'fallenOff', String(diagReason));

  // 9h. reset() clears gravity state and assigns a fresh green peg
  var e7 = new E({ seed: 1, gravity: 0, basketSpeed: 0, enableGreenPeg: true });
  e7.gravityMode = true;
  e7.gravityPeg = { x: 100, y: 100, r: 8, vx: 0, vy: 0, trail: [], green: true };
  e7.reset(2, { keepLevelStart: false });
  check('reset clears gravityPeg', e7.gravityPeg === null);
  check('reset clears gravityMode', e7.gravityMode === false);
  check('reset reverts gravityAngle', Math.abs(e7.gravityAngle - Math.PI / 2) < 0.001);
  var greens7 = e7.pegs.filter(function (p) { return p.green; });
  check('reset assigns a fresh green peg', greens7.length === 1, 'got ' + greens7.length);

  // 9i. exactly one green peg on the board at all times after a hit
  var e8 = new E({ seed: 5, gravity: 0, basketSpeed: 0, enableGreenPeg: true });
  var gp8 = e8.pegs.find(function (p) { return p.green; });
  e8.fire(Math.PI / 2, 0.9);
  e8.consumeEvents();
  e8.ball = { x: gp8.x, y: gp8.y - 14, vx: 0, vy: 80, r: 8, trail: [] };
  var iters = 0;
  while (iters < 3000 && e8.gravityPeg == null) {
    e8.update(1 / 120);
    iters++;
  }
  check('gravity mode triggered in 9i', e8.gravityPeg != null, 'iters ' + iters);
  var unhitGreens = e8.pegs.filter(function (p) { return p.green && !p.hit; });
  check('exactly one green peg remains on the board during gravity mode',
    unhitGreens.length === 1, 'got ' + unhitGreens.length);

  // 9j. gravity mode steers the ball during flight
  var e9 = new E({ seed: 1, gravity: 1300, basketSpeed: 0, enableGreenPeg: true });
  e9.gravityMode = true;
  e9.gravityPeg = { x: 240, y: 400, r: 8, vx: 0, vy: 0, trail: [], green: true };
  e9.setGravityFrom({ x: 240, y: 100 });  // gravity pulled up
  e9.fire(Math.PI / 2, 0.8);
  var vyLaunch = e9.ball.vy;
  for (var m = 0; m < 18; m++) e9.update(1 / 60);
  check('gravity mode changes ball physics', e9.ball == null || e9.ball.vy < vyLaunch,
    e9.ball ? 'vy ' + e9.ball.vy.toFixed(1) + ' launch ' + vyLaunch.toFixed(1) : 'ball gone');
})();

// ---- 10. feature flags: golden ball and green peg are disabled by default ----
(function () {
  // 10a. fresh engine: no green pegs, no golden state, gravity inert
  var e = new E({ seed: 7, gravity: 0, basketSpeed: 0 });
  var v = e.getView();
  var greens = e.pegs.filter(function (p) { return p.green; });
  check('default: no green pegs on the board', greens.length === 0, 'got ' + greens.length);
  check('default: getView greenPeg flag is false', v.greenPeg === false, 'got ' + v.greenPeg);
  check('default: getView goldenBall flag is false', v.goldenBall === false, 'got ' + v.goldenBall);
  check('default: getView reports no next golden shot', v.goldenNext === false, 'got ' + v.goldenNext);
  check('default: getView goldenShot flag is false', v.goldenShot === false, 'got ' + v.goldenShot);
  check('default: setGravityFrom returns false', e.setGravityFrom({ x: 240, y: 100 }) === false,
    'returned ' + e.setGravityFrom({ x: 240, y: 100 }));
  check('default: gravity state inert', e.gravityMode === false && e.gravityPeg === null,
    'mode ' + e.gravityMode + ' peg ' + e.gravityPeg);

  // 10b. five shots: nothing is ever golden (including the interval shot)
  var e2 = new E({ seed: 7, gravity: 1300, basketSpeed: 0, baseBalls: 30 });
  function idle(engine) {
    var steps = 0;
    while (steps < 30000 && engine.state !== 'ready' && engine.state !== 'over' && engine.state !== 'complete' && engine.state !== 'celebrate') {
      engine.update(1 / 120);
      steps++;
    }
  }
  var everGolden = false;
  for (var shot = 1; shot <= 5; shot++) {
    var target = e2.pegs.find(function (p) { return p.orange && !p.hit; });
    e2.fire(Math.atan2(target.y - 64, target.x - 240), 1.0);
    var launch = e2.consumeEvents().find(function (ev) { return ev.type === 'launch'; });
    var ballGolden = !!(e2.ball && e2.ball.golden);
    if (!!(launch && launch.golden) || ballGolden) everGolden = true;
    idle(e2);
  }
  check('default: no shot is ever golden (incl. shot 5)', everGolden === false, 'golden flags: ' + everGolden);
  check('default: goldenNext stays false after shots', e2.getView().goldenNext === false,
    'got ' + e2.getView().goldenNext);
  check('default: shots still fire normally', e2.getView().shotsFired === 5,
    'shotsFired ' + e2.getView().shotsFired);

  // 10c. gravity mode never activates through a real shot
  var e3 = new E({ seed: 7, gravity: 1300, basketSpeed: 0, baseBalls: 20 });
  var target3 = e3.pegs.find(function (p) { return !p.orange && !p.hit; });
  e3.fire(Math.atan2(target3.y - 64, target3.x - 240), 1.0);
  e3.consumeEvents();
  var sawGravityEvent = false;
  var sawGoldenEvent = false;
  var steps = 0;
  while (steps < 30000 && e3.state !== 'ready' && e3.state !== 'over' && e3.state !== 'complete' && e3.state !== 'celebrate') {
    e3.update(1 / 120);
    e3.consumeEvents().forEach(function (ev) {
      if (ev.type === 'gravityStart' || ev.type === 'gravityEnd') sawGravityEvent = true;
      if (ev.type === 'launch' && ev.golden) sawGoldenEvent = true;
    });
    steps++;
  }
  check('default: no gravity events during a real shot', sawGravityEvent === false, 'saw gravity events');
  check('default: no golden launch event during the shot', sawGoldenEvent === false, 'saw golden event');
  check('default: no green pegs remain after the shot',
    e3.pegs.filter(function (p) { return p.green; }).length === 0,
    'greens ' + e3.pegs.filter(function (p) { return p.green; }).length);
  check('default: gravity state inert after the shot', e3.gravityMode === false && e3.gravityPeg === null,
    'mode ' + e3.gravityMode + ' peg ' + e3.gravityPeg);
})();

// ---- 11. audio pause/resume (freeze + unfreeze) ----
// audio.js is UMD: require works in Node, but ensure() must never be called
// here (it needs window.AudioContext). pause()/resume() must be safe with no
// context at all.
(function () {
  var Audio = require('../audio.js');

  var a = new Audio();
  check('fresh audio instance is unpaused', a._paused === false, '_paused ' + a._paused);
  check('fresh audio instance has no context yet', a.ctx === null, '_ctx ' + a.ctx);

  // pause() with no context: sets the flag, does not throw, does not start music
  a.pause();
  check('pause() sets _paused', a._paused === true, '_paused ' + a._paused);
  check('pause() leaves no scheduler running', a._timer === null, '_timer ' + a._timer);

  // startMusic() while paused must not schedule anything
  a.startMusic();
  check('startMusic() while paused is a no-op', a._timer === null, '_timer ' + a._timer);

  // resume() with no context: clears the flag, does not throw, does not start
  a.resume();
  check('resume() clears _paused even with no context', a._paused === false, '_paused ' + a._paused);
  check('resume() with no context starts no scheduler', a._timer === null, '_timer ' + a._timer);

  // pause -> resume -> pause again: no throw, flag returns to paused
  a.pause();
  a.resume();
  a.pause();
  check('pause/resume cycles leave flag paused after final pause()', a._paused === true, '_paused ' + a._paused);

  // ensure() is not exercised: it requires window and never runs in Node
})();

console.log('\n' + passes.length + ' passed, ' + failures.length + ' failed');
if (failures.length > 0) {
  console.log('\nFailures:');
  failures.forEach(function (f) { console.log('  - ' + f); });
  process.exit(1);
}
console.log('All logic tests passed.\n');
