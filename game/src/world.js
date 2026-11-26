// world.js — the valley Skyway Flight flies over: terrain height, fields,
// a winding river, a country road, the home runway, target rings and clouds.
// Everything here is deterministic: one fixed seed, so the same valley
// greets every pilot and every screenshot shows the same place.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// The river meanders north through the valley. Its centre line is a sine
// curve in x as a function of z, so pilots can follow it like a road.
export function riverX(z) {
  return 420 * Math.sin(z * 0.0011 + 0.4) + 140 * Math.sin(z * 0.0031 + 2.0);
}

// A country road runs roughly parallel to the river, west of it.
export function roadX(z) {
  return riverX(z) - 260 - 60 * Math.sin(z * 0.0016 + 1.1);
}

// The home runway: a flat strip along +z, centred on x = 0.
export const RUNWAY = {
  x: 0,
  z0: -40,
  z1: 520,
  halfWidth: 16,
  height: 10,
};

export function onRunway(x, z) {
  return (
    Math.abs(x - RUNWAY.x) <= RUNWAY.halfWidth &&
    z >= RUNWAY.z0 &&
    z <= RUNWAY.z1
  );
}

// Terrain height in metres. Rolling hills, a river valley that dips low,
// a flat apron around the runway, and tall mountains far to the north.
export function terrainHeight(x, z) {
  let h =
    20 +
    15 * Math.sin(x * 0.004 + 1.7) * Math.cos(z * 0.003 - 0.6) +
    9 * Math.sin(x * 0.011 + 4.2) * Math.sin(z * 0.009 + 2.1) +
    5 * Math.sin(x * 0.021 + 0.5) * Math.cos(z * 0.017 + 3.3);

  // River valley: the ground sinks toward the river's centre line.
  const riverDistance = Math.abs(x - riverX(z));
  h -= 16 * (1 - smoothstep(0, 130, riverDistance));

  // Mountains rise far north (large z) and far east/west.
  const north = smoothstep(2400, 4200, z);
  h += 150 * north * north + 40 * north * Math.sin(x * 0.002 + 0.8);
  const side = smoothstep(1800, 3200, Math.abs(x));
  h += 90 * side * side;

  // Flatten the ground around the runway so takeoffs and landings are
  // fair: exactly flat near the strip, blending back to the hills
  // further out. A rolling plane must never bounce off a bump.
  const flat = 1 - smoothstep(30, 110, distToRunway(x, z));
  h = h * (1 - flat) + RUNWAY.height * flat;

  return h;
}

// Distance in metres from a point to the runway rectangle (0 inside it).
function distToRunway(x, z) {
  const dx = Math.max(0, Math.abs(x - RUNWAY.x) - RUNWAY.halfWidth);
  const dz = z < RUNWAY.z0 ? RUNWAY.z0 - z : z > RUNWAY.z1 ? z - RUNWAY.z1 : 0;
  return Math.hypot(dx, dz);
}

// Field colour for a ground cell, from a hash of its cell coordinates.
// Wheat, pasture, forest and ploughed earth, with the river blue and the
// road grey where they cross a cell.
const FIELD_PALETTE = [
  [86, 148, 74],
  [104, 160, 82],
  [74, 132, 66],
  [196, 172, 96],
  [150, 128, 72],
  [58, 112, 60],
  [120, 150, 70],
  [178, 150, 92],
];

function hashCell(cx, cz) {
  let n = (cx * 374761393 + cz * 668265263) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function fieldColor(cx, cz, x, z) {
  // River water wins over fields.
  if (Math.abs(x - riverX(z)) < 20) return [52, 128, 190];
  // The road is a grey ribbon.
  if (Math.abs(x - roadX(z)) < 7) return [96, 96, 98];
  // The runway is asphalt with a pale centre line handled by the renderer.
  if (onRunway(x, z)) return [64, 64, 68];
  const pick = FIELD_PALETTE[Math.floor(hashCell(cx, cz) * FIELD_PALETTE.length)];
  // A few cells are tree clusters: darker green.
  if (hashCell(cx + 911, cz - 317) < 0.12) return [44, 92, 48];
  return pick;
}

// Target rings: a course that weaves across the valley, climbing gently.
// Rings are placed once for the first sortie; later sorties continue the
// same pattern further north so the course never runs out.
export function ringAt(index) {
  const z = 900 + index * 520;
  const x = 380 * Math.sin(index * 0.9 + 0.3);
  const y = 130 + 45 * Math.sin(index * 1.3 + 0.5);
  return { x, y, z, radius: 30, index };
}

export function makeClouds(count) {
  const rand = mulberry32(20261126);
  const clouds = [];
  for (let i = 0; i < count; i++) {
    clouds.push({
      x: (rand() - 0.5) * 5200,
      y: 260 + rand() * 180,
      z: -600 + rand() * 5200,
      size: 60 + rand() * 130,
      puffs: 3 + Math.floor(rand() * 3),
      seed: rand() * 100,
    });
  }
  return clouds;
}

// A small hill town beside the road, for the eye to catch while flying.
export function makeTown() {
  const rand = mulberry32(777);
  const houses = [];
  for (let i = 0; i < 26; i++) {
    const z = 1500 + rand() * 700;
    houses.push({
      x: roadX(z) + 30 + rand() * 120,
      z,
      w: 14 + rand() * 12,
      d: 12 + rand() * 10,
      h: 8 + rand() * 10,
      roof: rand() < 0.5 ? '#b0503c' : '#7a5a3a',
      wall: rand() < 0.5 ? '#e8dcc0' : '#d8c49a',
    });
  }
  return houses;
}
