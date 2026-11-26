// main.js — Skyway Flight's game loop and state machine.
// Phases: title → flying ⇄ paused → crashed (brief) → flying again, or
// gameover → flying. Rings score points and refuel; the runway refuels
// and repairs; the terrain ends sorties.

import { makePlane, resetPlane, stepPlane, passedThroughRing, nextRing } from './plane.js';
import { makeClouds, makeTown, ringAt } from './world.js';
import { makeInput } from './input.js';
import { makeAudio } from './audio.js';
import { render, VIEW_W, VIEW_H } from './render.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const BEST_KEY = 'skyway-flight-best';
function loadBest() {
  try {
    return Number(window.localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}
function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Private mode or blocked storage: the score just is not kept.
  }
}

const input = makeInput(canvas);
const audio = makeAudio();
const clouds = makeClouds(16);
const houses = makeTown();

const state = {
  phase: 'title', // title | flying | paused | gameover
  time: 0,
  score: 0,
  ringsPassed: 0,
  nextRingIndex: 0,
  rings: [],
  lives: 3,
  best: loadBest(),
  message: '',
  messageSub: '',
  messageTone: '#ffd166',
  messageUntil: 0,
  crashUntil: 0,
  stalled: false,
  clouds,
  houses,
  plane: makePlane(),
};

function refreshRings() {
  // Keep the next three rings ahead of the plane.
  state.rings = [0, 1, 2].map((offset) => nextRing(state.nextRingIndex + offset));
}

function showMessage(text, sub, tone, seconds) {
  state.message = text;
  state.messageSub = sub || '';
  state.messageTone = tone || '#ffd166';
  state.messageUntil = state.time + (seconds || 2.2);
}

function startFlight() {
  resetPlane(state.plane);
  state.score = 0;
  state.ringsPassed = 0;
  state.nextRingIndex = 0;
  state.lives = 3;
  state.stalled = false;
  refreshRings();
  state.phase = 'flying';
  state.message = '';
  audio.ensure();
  showMessage('SKYWAY FLIGHT', 'Hold W to throttle up — pull ↑ at speed to take off', '#7ff3a0', 3);
}

function gameOver() {
  state.phase = 'gameover';
  if (state.score > state.best) {
    state.best = state.score;
    saveBest(state.best);
  }
  audio.update(state.plane, false);
}

function handleCrash() {
  audio.crash();
  state.lives -= 1;
  if (state.lives <= 0) {
    showMessage('CRASHED!', 'Out of planes — flight over', '#ff5d5d', 2.5);
    state.crashUntil = state.time + 2.2;
    state.phase = 'crashed';
    state.crashEndsInGameOver = true;
    return;
  }
  showMessage('CRASHED!', `Plane lost — ${state.lives} ${state.lives === 1 ? 'plane' : 'planes'} left`, '#ff5d5d', 2.5);
  state.crashUntil = state.time + 2.2;
  state.phase = 'crashed';
  state.crashEndsInGameOver = false;
}

function updateFlying(dt) {
  const plane = state.plane;
  input.poll();

  // W / S work the throttle, arrows fly the plane — the same in the air
  // and on the runway. Hold W to spool up, pull ↑ at speed to lift off.
  const event = stepPlane(plane, { pitch: input.pitch, roll: input.roll, throttle: input.throttle }, dt);
  audio.update(plane, true);

  if (event === 'takeoff') {
    showMessage('AIRBORNE!', 'Gear up — chase the orange ring', '#7ff3a0', 2.4);
  } else if (event === 'landed') {
    state.score += 250;
    plane.fuel = 100;
    showMessage('LANDED +250', 'Refuelled and ready — hold ↑ to go again', '#7ff3a0', 3);
    audio.land();
  } else if (event === 'crashed') {
    handleCrash();
    return;
  } else if (event === 'stalled') {
    if (!state.stalled) {
      state.stalled = true;
      showMessage('STALL!', 'Nose down, throttle up', '#ff9d5d', 1.6);
    }
  } else if (plane.speed > 30) {
    state.stalled = false;
  }

  // Rings: fly through the next one to score and refuel.
  const ring = ringAt(state.nextRingIndex);
  if (passedThroughRing(plane, ring)) {
    state.score += 100;
    state.ringsPassed += 1;
    state.nextRingIndex += 1;
    plane.fuel = Math.min(100, plane.fuel + 25);
    showMessage(`RING +100`, `Ring ${state.ringsPassed} — fuel topped up`, '#ff8c1a', 1.8);
    audio.ring();
    refreshRings();
  }

  // Out of fuel: the engine quits and the plane glides down.
  if (plane.fuel <= 0 && !plane.onGround) {
    showMessage('OUT OF FUEL', 'Glide to the runway or a field', '#ff5d5d', 1.2);
  }

  // The valley is big, but not endless: turn the pilot back gently.
  if (Math.abs(plane.x) > 2600 || plane.z < -900 || plane.z > 6800) {
    showMessage('TURN BACK', 'The valley ends here — steer around', '#ffd166', 1.4);
    plane.heading += dt * 0.5 * (plane.z > 6800 || plane.x > 0 ? 1 : -1);
  }

  if (input.consume('KeyP') || input.consume('Escape')) {
    state.phase = 'paused';
  }
  if (input.consume('KeyM')) {
    const muted = audio.toggleMute();
    showMessage(muted ? 'SOUND OFF' : 'SOUND ON', '', '#dfe9ff', 1);
  }
  if (state.time > state.messageUntil) {
    state.message = '';
    state.messageSub = '';
  }
}

function update(dt) {
  state.time += dt;

  if (state.phase === 'title') {
    // The title screen flies itself: a slow orbit over the runway so
    // the valley is already visible behind the menu.
    const plane = state.plane;
    plane.heading += dt * 0.06;
    plane.x = Math.sin(state.time * 0.05) * 220;
    plane.z = 240 + Math.cos(state.time * 0.05) * 180;
    plane.y = 150 + Math.sin(state.time * 0.11) * 18;
    plane.speed = 55;
    plane.throttle = 0.6;
    plane.pitch = 0;
    plane.bank = Math.sin(state.time * 0.05) * 0.3;
    audio.update(plane, false);
    if (input.consume('Enter') || input.consume('Space') || input.consume('PointerDown')) {
      audio.ensure();
      startFlight();
    }
    return;
  }

  if (state.phase === 'paused') {
    if (input.consume('KeyP') || input.consume('Escape') || input.consume('PointerDown')) {
      state.phase = 'flying';
    }
    if (input.consume('KeyM')) audio.toggleMute();
    return;
  }

  if (state.phase === 'crashed') {
    // A short beat to read what happened, then back to the runway — or
    // to the game-over screen when the last plane is gone.
    audio.update(state.plane, false);
    if (state.time >= state.crashUntil) {
      if (state.crashEndsInGameOver) {
        gameOver();
      } else {
        resetPlane(state.plane);
        refreshRings();
        state.phase = 'flying';
        state.message = '';
        showMessage('BACK ON THE RUNWAY', 'Hold W to throttle up again', '#7ff3a0', 2.4);
      }
    }
    return;
  }

  if (state.phase === 'gameover') {
    if (input.consume('KeyR') || input.consume('Enter') || input.consume('PointerDown')) {
      startFlight();
    }
    return;
  }

  updateFlying(dt);
}

// Keep the canvas at its design resolution; CSS scales it to the window.
function fitCanvas() {
  canvas.width = VIEW_W;
  canvas.height = VIEW_H;
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;
  update(dt);
  render(ctx, state);
  input.clearPressed();
  requestAnimationFrame(frame);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Playtest hook: the automated screenshot run drives the game through
// this — teleporting the plane near a ring, forcing a crash, or jumping
// straight to a phase — while the game itself renders every pixel.
window.SKYWAY_DEBUG = {
  state,
  startFlight,
  teleport(x, y, z, heading, speed, throttle) {
    const plane = state.plane;
    plane.x = x;
    plane.y = y;
    plane.z = z;
    plane.heading = heading === undefined ? plane.heading : heading;
    plane.speed = speed === undefined ? plane.speed : speed;
    plane.throttle = throttle === undefined ? plane.throttle : throttle;
    plane.onGround = false;
    plane.verticalSpeed = 0;
  },
  setPhase(phase) {
    state.phase = phase;
  },
};

fitCanvas();
refreshRings();
requestAnimationFrame(frame);
