/*
 * PEG RUSH - headless logic tests.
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
    if (engine.state === 'celebrate') {
      // let celebrate finish
      if (engine.celebrateTimer <= 0) return steps;
      continue;
    }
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

console.log('\nPEG RUSH - logic test\n');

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
  var known = ['grid', 'hex', 'arc', 'diagonal', 'wave', 'diamond', 'triangle'];
  check('layout type is a known arrangement', known.indexOf(type2) !== -1, 'got ' + type2);

  // across 14 levels, all seven arrangement types should occur (deterministic).
  var e2 = new E({ seed: 12345, gravity: 0, basketSpeed: 0 });
  var seen = {};
  var i;
  for (i = 0; i < 14; i++) { seen[e2.layoutType] = true; e2.nextLevel(); }
  var missing = known.filter(function (t) { return !seen[t]; });
  check('all seven arrangement types appear across levels', missing.length === 0,
    'missing ' + missing.join(', '));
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

console.log('\n' + passes.length + ' passed, ' + failures.length + ' failed');
if (failures.length > 0) {
  console.log('\nFailures:');
  failures.forEach(function (f) { console.log('  - ' + f); });
  process.exit(1);
}
console.log('All logic tests passed.\n');
