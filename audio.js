/*
 * PEG - synthesized sound effects + music (Web Audio, no assets)
 * UMD: browser global PEGAudio / Node module.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.PEGAudio = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function note(n) {
    // Note name like 'C4' / 'F#3' -> frequency (Hz)
    var m = /^([A-G])(#|b)?(-?\d)$/.exec(n);
    if (!m) return 440;
    var base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]];
    if (m[2] === '#') base += 1;
    else if (m[2] === 'b') base -= 1;
    var oct = parseInt(m[3], 10);
    var semis = base + (oct + 1) * 12; // MIDI note number (C4 = 60)
    return 440 * Math.pow(2, (semis - 69) / 12);
  }

  // The intro track: a smoother, calmer 117 BPM groove over the chord
  // progression G6/9 - F#7#9 - F6/9 - E7#9 - Eb6/9 - D7#9. Each chord lasts
  // four beats; the root is held in the bass while the upper tones bloom in a
  // soft sustained pad with a gentle 8th-note arpeggio on top. This is the
  // music for the intro/splash screen.
  var INTRO_MUSIC_BPM = 117;
  var INTRO_STEPS_PER_CHORD = 16; // 4 beats at 16th-note resolution
  var INTRO_CHORDS = [
    { bass: 'G2',  upper: ['B4', 'E5', 'A5'] },          // G6/9
    { bass: 'F#2', upper: ['A#4', 'C#5', 'E5', 'A5'] },   // F#7#9
    { bass: 'F2',  upper: ['A4', 'D5', 'G5'] },            // F6/9
    { bass: 'E2',  upper: ['G#4', 'B4', 'D5', 'G5'] },     // E7#9
    { bass: 'Eb2', upper: ['G4', 'Bb4', 'C5', 'D5'] },     // Eb6/9
    { bass: 'D2',  upper: ['F#4', 'A4', 'C5', 'F5'] }      // D7#9
  ];

  // The game track: the original 140 BPM chiptune loop (16th-note lead with a
  // square-wave bass). This is the music during gameplay.
  var GAME_MUSIC_BPM = 140;
  var LEAD_PATTERN = [
    'C5','E5','G5','E5','C5','G5','E5','C5',
    'F5','A5','C6','A5','F5','C5','A5','E5',
    'G5','B5','D6','B5','G5','D6','B5','G5',
    'F5','A5','C6','A5','F5','C6','A5','F5'
  ];
  var BASS_PATTERN = [
    'C3','C3','G3','G3','C3','C3','E3','E3',
    'F3','F3','A3','A3','F3','F3','C3','C3',
    'G3','G3','B3','B3','G3','G3','D3','D3',
    'F3','F3','A3','A3','F3','F3','G3','G3'
  ];

  function PEGAudio() {
    this._intensity = 0;
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.musicOn = true;
    this.sfxOn = true;
    this._timer = null;
    this._step = 0;
    this._nextTime = 0;
    this._track = 'intro'; // 'intro' (splash) or 'game' (gameplay)
    this._paused = false; // while paused the context is suspended and silent
  }

  PEGAudio.prototype.ensure = function () {
    if (this.ctx) {
      if (!this._paused && this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    // iOS 17+ / Safari 17+: route Web Audio through the "playback" channel so
    // the hardware mute switch does not silence the game (like YouTube/Spotify).
    // Guarded: older browsers ignore it; iOS < 17 cannot bypass the mute switch.
    if (typeof navigator !== 'undefined' && navigator.audioSession) {
      try { navigator.audioSession.type = 'playback'; } catch (e) {}
    }
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this._track === 'game' ? 0.15 : 0.13;
    this.musicGain.connect(this.master);
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 0.5;
    this.sfxGain.connect(this.master);
    if (this.musicOn) this.startMusic();
    return true;
  };

  PEGAudio.prototype.setMusic = function (on) {
    this.musicOn = on;
    if (on) this.startMusic();
    else this.stopMusic();
  };

  PEGAudio.prototype.setSfx = function (on) { this.sfxOn = on; };

  // Switch the looping track ('intro' = splash screen, 'game' = gameplay).
  // Restarts the scheduler from step 0 when music is currently playing.
  PEGAudio.prototype.setTrack = function (track) {
    if (track !== 'intro' && track !== 'game') return false;
    if (this._track === track) return true;
    this._track = track;
    if (this.musicGain) this.musicGain.gain.value = track === 'game' ? 0.15 : 0.13;
    if (this._timer) {
      this.stopMusic();
      if (this.musicOn) this.startMusic();
    }
    return true;
  };

  PEGAudio.prototype._tone = function (freq, dur, type, gain, dest, slideTo) {
    var ctx = this.ctx;
    var t = ctx.currentTime;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = type || 'square';
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(dest || this.sfxGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  };

  PEGAudio.prototype._noise = function (dur, gain, filterFreq, slideTo) {
    var ctx = this.ctx;
    var t = ctx.currentTime;
    var len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(filterFreq || 1200, t);
    if (slideTo) filt.frequency.exponentialRampToValueAtTime(Math.max(60, slideTo), t + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
  };

  PEGAudio.prototype.play = function (name, combo) {
    if (!this.ctx || !this.sfxOn) return;
    var i;
    var c = typeof combo === 'number' ? combo : 0;
    var pitch = Math.pow(1.055, Math.min(c, 12));  // rising pitch per combo hit
    switch (name) {
      case 'launch':
        this._tone(240, 0.18, 'sawtooth', 0.16, null, 560);
        this._noise(0.12, 0.12, 1800, 300);
        break;
      case 'peg':
        this._tone((580 + Math.random() * 200) * pitch, 0.08, 'triangle', 0.34);
        break;
      case 'orange':
        this._tone(880 * pitch, 0.09, 'triangle', 0.34);
        this._tone(1320 * pitch, 0.13, 'triangle', 0.28);
        break;
      case 'golden':
        // Bright sparkle arpeggio for the golden ball launch.
        this._tone(1318 * pitch, 0.09, 'triangle', 0.32);
        this._tone(1568, 0.09, 'triangle', 0.28);
        this._tone(2093, 0.14, 'triangle', 0.24);
        this._noise(0.25, 0.1, 5200, 9000);
        break;
      case 'gravity':
        // Rising sweep signaling the gravity peg activation.
        this._tone(170, 0.4, 'sawtooth', 0.16, null, 980);
        this._tone(340, 0.18, 'triangle', 0.2, null, 1960);
        break;
      case 'bumper':
        this._tone(215, 0.12, 'square', 0.3, null, 110);
        this._tone(105, 0.1, 'sine', 0.3);
        break;
      case 'wall':
        this._tone(190, 0.035, 'sine', 0.12);
        break;
      case 'catch':
        this._tone(640, 0.2, 'sine', 0.3, null, 280);
        this._tone(1560, 0.07, 'triangle', 0.16);
        break;
      case 'miss':
        this._tone(290, 0.45, 'sawtooth', 0.12, null, 92);
        break;
      case 'fever':
        this._tone(784, 0.08, 'triangle', 0.3);
        this._tone(1046, 0.08, 'triangle', 0.3);
        this._tone(1318, 0.12, 'triangle', 0.3);
        break;
      case 'clear':
        var self = this;
        var seq = ['C5', 'E5', 'G5', 'C6', 'G5', 'C6'];
        for (i = 0; i < seq.length; i++) {
          (function (n, delay) {
            setTimeout(function () { if (self.ctx) self._tone(note(n), 0.16, 'triangle', 0.32); }, delay);
          }).call(this, seq[i], i * 105);
        }
        break;
      case 'ultra':
        var self = this;
        var seq2 = ['C5', 'E5', 'G5', 'C6', 'E6', 'G6', 'C7'];
        for (i = 0; i < seq2.length; i++) {
          (function (n, delay) {
            setTimeout(function () { if (self.ctx) self._tone(note(n), 0.18, 'triangle', 0.3); }, delay);
          }).call(this, seq2[i], i * 90);
        }
        break;
      case 'odeToJoy':
        // Canonical melody, triangle wave, ~0.17s notes, held final notes.
        var self = this;
        var seq4 = [
          ['E4', 0.17], ['E4', 0.17], ['F4', 0.17], ['G4', 0.17],
          ['G4', 0.17], ['F4', 0.17], ['E4', 0.17], ['D4', 0.17],
          ['C4', 0.17], ['C4', 0.17], ['D4', 0.17], ['E4', 0.17],
          ['E4', 0.32], ['D4', 0.48],
          ['E4', 0.17], ['E4', 0.17], ['F4', 0.17], ['G4', 0.17],
          ['G4', 0.17], ['F4', 0.17], ['E4', 0.17], ['D4', 0.17],
          ['C4', 0.17], ['C4', 0.17], ['D4', 0.17], ['E4', 0.17],
          ['D4', 0.32], ['C4', 0.55]
        ];
        var odeDelay = 0;
        for (i = 0; i < seq4.length; i++) {
          (function (n, dur, delay) {
            setTimeout(function () { if (self.ctx) self._tone(note(n), dur, 'triangle', 0.32); }, delay);
          }).call(this, seq4[i][0], seq4[i][1], odeDelay);
          odeDelay += Math.round(seq4[i][1] * 1000) + 8;
        }
        break;
      case 'over':
        var self = this;
        var seq3 = ['E4', 'C4', 'A3', 'F3'];
        for (i = 0; i < seq3.length; i++) {
          (function (n, delay) {
            setTimeout(function () { if (self.ctx) self._tone(note(n), 0.3, 'sawtooth', 0.2); }, delay);
          }).call(this, seq3[i], i * 210);
        }
        break;
      case 'click':
        this._tone(990, 0.05, 'square', 0.14);
        break;
      default:
        break;
    }
  };

  PEGAudio.prototype.startMusic = function () {
    if (!this.ctx || this._timer || this._paused) return;
    this._step = 0;
    this._nextTime = this.ctx.currentTime + 0.12;
    var self = this;
    this._timer = setInterval(function () { self._schedule(); }, 90);
  };

  PEGAudio.prototype.stopMusic = function () {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
  };

  // Freeze the whole audio engine: stop the scheduler and suspend the
  // context so no music or SFX can play while the game is paused.
  PEGAudio.prototype.pause = function () {
    this._paused = true;
    this.stopMusic();
    if (this.ctx && this.ctx.state === 'running') {
      try {
        var p = this.ctx.suspend();
        if (p && typeof p.catch === 'function') p.catch(function () {});
      } catch (e) {}
    }
  };

  // Unfreeze: resume the context, then restart the music loop if it was
  // enabled. The music scheduler restarts from step 0.
  PEGAudio.prototype.resume = function () {
    this._paused = false;
    var self = this;
    if (!this.ctx) return;
    var start = function () {
      if (!self._paused && self.musicOn) self.startMusic();
    };
    try {
      var p = this.ctx.resume();
      if (p && typeof p.then === 'function') {
        p.then(start).catch(start);
      } else {
        start();
      }
    } catch (e) { start(); }
  };

  PEGAudio.prototype._schedule = function () {
    if (!this.ctx || !this.musicOn) return;
    var ctx = this.ctx;
    if (this._track === 'game') return this._scheduleGame();

    var stepDur = 60 / INTRO_MUSIC_BPM / 4; // 16th at 117 BPM
    var loopSteps = INTRO_STEPS_PER_CHORD * INTRO_CHORDS.length;
    while (this._nextTime < ctx.currentTime + 0.28) {
      var i = this._step % loopSteps;
      var chord = INTRO_CHORDS[Math.floor(i / INTRO_STEPS_PER_CHORD)];
      var stepInChord = i % INTRO_STEPS_PER_CHORD;
      var t = this._nextTime;
      // chord start: hold the root in the bass and bloom the pad
      if (stepInChord === 0) {
        var bsc = ctx.createOscillator();
        var bg = ctx.createGain();
        bsc.type = 'sine';
        bsc.frequency.setValueAtTime(note(chord.bass), t);
        bg.gain.setValueAtTime(0.0001, t);
        bg.gain.linearRampToValueAtTime(0.32, t + 0.09);
        bg.gain.setValueAtTime(0.32, t + stepDur * 9);
        bg.gain.exponentialRampToValueAtTime(0.001, t + stepDur * 15);
        bsc.connect(bg); bg.connect(this.musicGain);
        bsc.start(t); bsc.stop(t + stepDur * 15.2);
        for (var k = 0; k < chord.upper.length; k++) {
          var p = ctx.createOscillator();
          var pg = ctx.createGain();
          p.type = 'sine';
          p.frequency.setValueAtTime(note(chord.upper[k]), t);
          pg.gain.setValueAtTime(0.0001, t);
          pg.gain.linearRampToValueAtTime(0.085, t + 0.24);
          pg.gain.setValueAtTime(0.085, t + stepDur * 8);
          pg.gain.linearRampToValueAtTime(0.0001, t + stepDur * 16);
          p.connect(pg); pg.connect(this.musicGain);
          p.start(t); p.stop(t + stepDur * 16.2);
        }
      }
      // gentle 8th-note arpeggio of the chord's upper tones
      if (stepInChord % 2 === 0) {
        var idx = Math.floor(stepInChord / 2) % chord.upper.length;
        var a = ctx.createOscillator();
        var ag = ctx.createGain();
        a.type = 'triangle';
        a.frequency.setValueAtTime(note(chord.upper[idx]), t);
        ag.gain.setValueAtTime(0.0001, t);
        ag.gain.exponentialRampToValueAtTime(0.15, t + 0.025);
        ag.gain.exponentialRampToValueAtTime(0.001, t + stepDur * 1.7);
        a.connect(ag); ag.connect(this.musicGain);
        a.start(t); a.stop(t + stepDur * 1.9);
      }
      this._nextTime += stepDur;
      this._step += 1;
    }
  };

  // The game track scheduler: a 140 BPM chiptune loop — 16th-note triangle
  // lead with a square-wave bass on every other step.
  // Tension ramp: 0 (calmest) .. 1 (full intensity). Ramps the game-music
  // tempo up from GAME_MUSIC_BPM by 45 BPM at full intensity.
  PEGAudio.prototype.setIntensity = function (v) {
    this._intensity = Math.max(0, Math.min(1, typeof v === 'number' ? v : 0));
  };

  PEGAudio.prototype._scheduleGame = function () {
    var ctx = this.ctx;
    var stepDur = 60 / (GAME_MUSIC_BPM + this._intensity * 45) / 4; // 16th at ramping BPM
    while (this._nextTime < ctx.currentTime + 0.28) {
      var i = this._step % 32;
      var lead = LEAD_PATTERN[i];
      var bass = BASS_PATTERN[i];
      var t = this._nextTime;
      // lead
      var losc = ctx.createOscillator();
      var lg = ctx.createGain();
      losc.type = 'triangle';
      losc.frequency.value = note(lead);
      lg.gain.setValueAtTime(0.0001, t);
      lg.gain.exponentialRampToValueAtTime(0.5, t + 0.015);
      lg.gain.exponentialRampToValueAtTime(0.001, t + stepDur * 0.95);
      losc.connect(lg); lg.connect(this.musicGain);
      losc.start(t); losc.stop(t + stepDur);
      // bass (play on every other step, octave down feels fuller)
      if (i % 2 === 0) {
        var bsc = ctx.createOscillator();
        var bg = ctx.createGain();
        bsc.type = 'square';
        bsc.frequency.value = note(bass);
        bg.gain.setValueAtTime(0.0001, t);
        bg.gain.exponentialRampToValueAtTime(0.32, t + 0.02);
        bg.gain.exponentialRampToValueAtTime(0.001, t + stepDur * 1.9);
        bsc.connect(bg); bg.connect(this.musicGain);
        bsc.start(t); bsc.stop(t + stepDur * 2);
      }
      this._nextTime += stepDur;
      this._step += 1;
    }
  };

  return PEGAudio;
});
