// plane.js — the little red-and-white prop plane and how it flies.
// A deliberately simple model: throttle sets target speed, pitch sets
// climb, bank turns the heading, and slow flight sinks. Landing on the
// runway is gentle; meeting the terrain anywhere else is not.

import { terrainHeight, onRunway, ringAt } from './world.js';

export const MAX_SPEED = 92; // m/s, full throttle in level flight
export const STALL_SPEED = 26; // m/s, below this the wing gives up
export const TAKEOFF_SPEED = 34; // m/s, fast enough to lift off the runway

export function makePlane() {
  return {
    // Position in metres: x east, y up, z north. Starts on the runway.
    x: 0,
    y: terrainHeight(0, 120) + 2,
    z: 120,
    heading: 0, // radians, 0 = north (+z)
    pitch: 0, // radians, positive = nose up
    bank: 0, // radians, positive = bank right
    speed: 0,
    throttle: 0,
    verticalSpeed: 0,
    fuel: 100,
    onGround: true,
    airTime: 0, // seconds continuously airborne; guards against bump "landings"
    gearDown: true,
  };
}

export function resetPlane(plane) {
  const fresh = makePlane();
  Object.assign(plane, fresh);
}

// One physics step. `input` carries -1..1 axes: pitchInput (up positive),
// rollInput (right positive) and a throttle delta; `dt` is seconds.
// Returns an event string when something notable happens:
// 'takeoff' | 'landed' | 'crashed' | 'stalled' | null.
export function stepPlane(plane, input, dt) {
  // Throttle: W/S (or ArrowUp/Down on the throttle axis) move it.
  plane.throttle = clamp(plane.throttle + input.throttle * dt * 0.7, 0, 1);
  if (plane.fuel <= 0) plane.throttle = 0;

  // Speed chases the throttle, faster when the nose is down.
  const targetSpeed = plane.throttle * MAX_SPEED;
  const accel = plane.onGround ? 16 : 9;
  const diveBonus = Math.max(0, -Math.sin(plane.pitch)) * 22;
  plane.speed += clamp(targetSpeed + diveBonus - plane.speed, -accel * dt, accel * dt);
  if (plane.speed < 0) plane.speed = 0;

  // Bank follows the stick, and the heading follows the bank.
  const targetBank = input.roll * 0.9;
  plane.bank += (targetBank - plane.bank) * Math.min(1, dt * 3.2);
  const turnRate = -Math.sin(plane.bank) * (plane.speed / 52);
  plane.heading += turnRate * dt;

  // Pitch follows the stick, gentler at low speed.
  const authority = clamp(plane.speed / STALL_SPEED, 0.25, 1);
  const targetPitch = input.pitch * 0.42 * authority;
  plane.pitch += (targetPitch - plane.pitch) * Math.min(1, dt * 2.6);

  // Vertical speed: the wing lifts when fast, the nose points the way,
  // and gravity always pulls. Slow flight sinks.
  const lift = Math.sin(plane.pitch) * plane.speed;
  const sink = plane.speed < STALL_SPEED ? (STALL_SPEED - plane.speed) * 0.55 : 0;
  const targetVertical = lift - sink;
  plane.verticalSpeed += (targetVertical - plane.verticalSpeed) * Math.min(1, dt * 2.0);

  // Move.
  const forwardX = Math.sin(plane.heading);
  const forwardZ = Math.cos(plane.heading);
  plane.x += forwardX * plane.speed * Math.cos(plane.pitch) * dt;
  plane.z += forwardZ * plane.speed * Math.cos(plane.pitch) * dt;
  plane.y += plane.verticalSpeed * dt;

  // Fuel burns with throttle; a full tank is about two minutes of flying.
  plane.fuel = Math.max(0, plane.fuel - (0.25 + plane.throttle * 0.85) * dt);

  const ground = terrainHeight(plane.x, plane.z);
  const wasOnGround = plane.onGround;

  if (plane.y <= ground + 2) {
    plane.y = ground + 2;
    if (!wasOnGround) {
      // Touchdown after real flight: a landing only counts on the
      // runway, slow and gentle. A touchdown within a second of leaving
      // the ground is just the runway's edge or a bump — settle back
      // onto the wheels with no score and no crash.
      if (plane.airTime < 0.8) {
        plane.onGround = true;
        plane.verticalSpeed = 0;
        plane.airTime = 0;
        return null;
      }
      const gentle = plane.verticalSpeed > -4 && plane.speed < 48;
      if (onRunway(plane.x, plane.z) && gentle) {
        plane.onGround = true;
        plane.verticalSpeed = 0;
        plane.pitch = 0;
        plane.airTime = 0;
        return 'landed';
      }
      return 'crashed';
    }
    plane.onGround = true;
    plane.verticalSpeed = 0;
    plane.airTime = 0;
    // Rolling on the runway: friction slows the plane, and the wing
    // lifts it off once it is fast enough and the pilot pulls up.
    plane.speed = Math.max(0, plane.speed - 6 * dt);
    if (plane.speed >= TAKEOFF_SPEED && input.pitch > 0.25) {
      plane.onGround = false;
      plane.y = ground + 3;
      return 'takeoff';
    }
    return null;
  }

  plane.onGround = false;
  plane.airTime += dt;
  if (plane.speed < STALL_SPEED && plane.verticalSpeed < -6) return 'stalled';
  return null;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Distance from the plane to a ring's centre, and whether the plane is
// inside the ring's disc (flying through it, not just near it).
export function ringDistance(plane, ring) {
  const dx = plane.x - ring.x;
  const dy = plane.y - ring.y;
  const dz = plane.z - ring.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function passedThroughRing(plane, ring) {
  // The plane must cross the ring's plane (z within a few metres of the
  // ring) while inside its radius.
  const dz = Math.abs(plane.z - ring.z);
  const radial = Math.hypot(plane.x - ring.x, plane.y - ring.y);
  return dz < 14 && radial < ring.radius;
}

export function nextRing(index) {
  return ringAt(index);
}
