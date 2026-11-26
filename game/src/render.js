// render.js — everything Skyway Flight shows: the sky, the sun, the
// mountain ridges, drifting clouds, the valley floor drawn as a projected
// field of coloured ground cells, the river and road, the runway, the
// target rings, the little red-and-white plane, and the lit instruments.

import { terrainHeight, fieldColor, riverX, roadX, RUNWAY, onRunway } from './world.js';

export const VIEW_W = 1280;
export const VIEW_H = 480;
const FOCAL = 620;
const HORIZON_Y = VIEW_H * 0.52;
const CELL = 90;

// --- small helpers ---------------------------------------------------------

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function mixColor(c1, c2, t) {
  return [
    Math.round(lerp(c1[0], c2[0], t)),
    Math.round(lerp(c1[1], c2[1], t)),
    Math.round(lerp(c1[2], c2[2], t)),
  ];
}

function css(c, alpha) {
  return alpha === undefined
    ? `rgb(${c[0]},${c[1]},${c[2]})`
    : `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
}

// 1-D value noise for the mountain ridges.
function ridgeNoise(t) {
  const i = Math.floor(t);
  const f = t - i;
  const a = Math.sin(i * 12.9898) * 43758.5453;
  const b = Math.sin((i + 1) * 12.9898) * 43758.5453;
  const va = a - Math.floor(a);
  const vb = b - Math.floor(b);
  const u = f * f * (3 - 2 * f);
  return va + (vb - va) * u;
}

// --- camera ----------------------------------------------------------------

function makeCamera(plane, lift) {
  const heading = plane.heading;
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  // Chase camera: behind the plane, a little above, looking ahead and
  // slightly down at the plane. It is never allowed inside a hill: the
  // camera sits above the terrain wherever it ends up, so a crash into
  // a mountainside still shows the valley instead of grey rock. After a
  // crash the camera lifts higher, looking down at the wreck.
  const camX = plane.x - fx * 26;
  const camZ = plane.z - fz * 26;
  const cam = {
    x: camX,
    y: Math.max(plane.y + lift, terrainHeight(camX, camZ) + 5),
    z: camZ,
  };
  const look = {
    x: plane.x + fx * 34,
    y: plane.y - 3 - (lift - 12) * 0.3 + plane.pitch * 22,
    z: plane.z + fz * 34,
  };
  let fwd = norm3(look.x - cam.x, look.y - cam.y, look.z - cam.z);
  let right = norm3(-fwd.z, 0, fwd.x);
  // When looking straight up or down the cross product degenerates; the
  // camera never does that here, but guard anyway.
  if (Math.abs(right.x) + Math.abs(right.z) < 0.001) right = { x: 1, y: 0, z: 0 };
  // Up is right × forward, completing the camera's basis.
  const up = {
    x: right.y * fwd.z - right.z * fwd.y,
    y: right.z * fwd.x - right.x * fwd.z,
    z: right.x * fwd.y - right.y * fwd.x,
  };
  return { cam, fwd, right, up };
}

function norm3(x, y, z) {
  const len = Math.hypot(x, y, z) || 1;
  return { x: x / len, y: y / len, z: z / len };
}

function makeProjector(camera) {
  const { cam, fwd, right, up } = camera;
  return function project(x, y, z) {
    const dx = x - cam.x;
    const dy = y - cam.y;
    const dz = z - cam.z;
    const cz = dx * fwd.x + dy * fwd.y + dz * fwd.z;
    if (cz < 2) return null;
    const cx = dx * right.x + dy * right.y + dz * right.z;
    const cy = dx * up.x + dy * up.y + dz * up.z;
    return {
      x: VIEW_W / 2 + (cx / cz) * FOCAL,
      y: HORIZON_Y - (cy / cz) * FOCAL,
      depth: cz,
      scale: FOCAL / cz,
    };
  };
}

// --- sky, sun, mountains, clouds ------------------------------------------

function drawSky(ctx, camera, time) {
  const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  grad.addColorStop(0, '#2a63c8');
  grad.addColorStop(0.42, '#7fb2e8');
  grad.addColorStop(0.55, '#cfe6f7');
  grad.addColorStop(0.56, '#dcebf5');
  grad.addColorStop(1, '#9db98a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  // Sun, fixed to the west so it stays put while the pilot turns.
  const sunDir = { x: -0.55, y: 0.42, z: -0.35 };
  const { cam, fwd, right, up } = camera;
  const cz = sunDir.x * fwd.x + sunDir.y * fwd.y + sunDir.z * fwd.z;
  if (cz > 0.05) {
    const cx = sunDir.x * right.x + sunDir.y * right.y + sunDir.z * right.z;
    const cy = sunDir.x * up.x + sunDir.y * up.y + sunDir.z * up.z;
    const sx = VIEW_W / 2 + (cx / cz) * FOCAL;
    const sy = HORIZON_Y - (cy / cz) * FOCAL;
    const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, 90);
    glow.addColorStop(0, 'rgba(255,246,200,0.95)');
    glow.addColorStop(0.25, 'rgba(255,232,150,0.55)');
    glow.addColorStop(1, 'rgba(255,232,150,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 95, sy - 95, 190, 190);
    ctx.fillStyle = '#fff8d8';
    ctx.beginPath();
    ctx.arc(sx, sy, 17, 0, Math.PI * 2);
    ctx.fill();
  }

  // Mountain ridges: two layered silhouettes whose shape depends on the
  // direction the camera faces, so turning pans across the range.
  drawRidge(ctx, camera, 0.00042, 46, '#8fb0d4', 0.95);
  drawRidge(ctx, camera, 0.00071, 78, '#6d8fb8', 1);
  void time;
}

function drawRidge(ctx, camera, frequency, height, color, alpha) {
  const heading = Math.atan2(camera.fwd.x, camera.fwd.z);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, HORIZON_Y + 2);
  for (let sx = 0; sx <= VIEW_W; sx += 16) {
    const angle = heading + ((sx - VIEW_W / 2) / FOCAL) * 0.9;
    const n = ridgeNoise(angle * frequency * 900);
    const n2 = ridgeNoise(angle * frequency * 900 + 57.3);
    const h = height * (0.35 + 0.65 * n) * (0.6 + 0.4 * n2);
    ctx.lineTo(sx, HORIZON_Y - h);
  }
  ctx.lineTo(VIEW_W, HORIZON_Y + 2);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawClouds(ctx, project, clouds) {
  for (const cloud of clouds) {
    const p = project(cloud.x, cloud.y, cloud.z);
    if (!p || p.x < -200 || p.x > VIEW_W + 200 || p.y < -80 || p.y > VIEW_H) continue;
    const s = cloud.size * p.scale;
    if (s < 4) continue;
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    for (let i = 0; i < cloud.puffs; i++) {
      const px = p.x + (Math.sin(cloud.seed + i * 2.7) * 0.9 * s) / 2;
      const py = p.y - Math.abs(Math.cos(cloud.seed + i * 1.9)) * s * 0.22;
      const r = s * (0.32 + 0.14 * Math.sin(cloud.seed + i * 4.1));
      ctx.beginPath();
      ctx.ellipse(px, py, r, r * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// --- terrain ---------------------------------------------------------------

function drawTerrain(ctx, project, camera) {
  const HAZE = [216, 230, 244]; // the sky's own colour at the horizon
  const camX = camera.cam.x;
  const camZ = camera.cam.z;
  const range = 1900;
  const cells = [];
  const minCx = Math.floor((camX - range) / CELL);
  const maxCx = Math.floor((camX + range) / CELL);
  const minCz = Math.floor((camZ - range) / CELL);
  const maxCz = Math.floor((camZ + range) / CELL);
  const fwdX = camera.fwd.x;
  const fwdZ = camera.fwd.z;

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const wx = cx * CELL + CELL / 2;
      const wz = cz * CELL + CELL / 2;
      const dx = wx - camX;
      const dz = wz - camZ;
      const along = dx * fwdX + dz * fwdZ;
      if (along < -CELL) continue; // behind the camera
      const dist = Math.hypot(dx, dz);
      if (dist > range) continue;
      cells.push({ cx, cz, dist });
    }
  }
  cells.sort((a, b) => b.dist - a.dist);

  for (const cell of cells) {
    const x0 = cell.cx * CELL;
    const x1 = x0 + CELL;
    const z0 = cell.cz * CELL;
    const z1 = z0 + CELL;
    const p00 = project(x0, terrainHeight(x0, z0), z0);
    const p10 = project(x1, terrainHeight(x1, z0), z0);
    const p11 = project(x1, terrainHeight(x1, z1), z1);
    const p01 = project(x0, terrainHeight(x0, z1), z1);
    if (!p00 || !p10 || !p11 || !p01) continue;
    const centreX = x0 + CELL / 2;
    const centreZ = z0 + CELL / 2;
    const base = fieldColor(cell.cx, cell.cz, centreX, centreZ);
    const fade = clamp((cell.dist - 350) / 1300, 0, 1);
    ctx.fillStyle = css(mixColor(base, HAZE, fade));
    ctx.beginPath();
    ctx.moveTo(p00.x, p00.y);
    ctx.lineTo(p10.x, p10.y);
    ctx.lineTo(p11.x, p11.y);
    ctx.lineTo(p01.x, p01.y);
    ctx.closePath();
    ctx.fill();
  }

  drawRunwayMarkings(ctx, project);
}

// A soft haze veil over the far ground: it melts the distant hills and
// the edge of the drawn terrain into the sky, so the horizon never shows
// a hard cut where the ground cells run out.
function drawDistanceHaze(ctx) {
  const g = ctx.createLinearGradient(0, HORIZON_Y - 190, 0, HORIZON_Y + 40);
  g.addColorStop(0, 'rgba(216,230,244,0.6)');
  g.addColorStop(0.7, 'rgba(216,230,244,0.25)');
  g.addColorStop(1, 'rgba(216,230,244,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, HORIZON_Y - 190, VIEW_W, 230);
}

function drawRunwayMarkings(ctx, project) {
  // White centre-line dashes and threshold bars along the runway.
  ctx.fillStyle = '#f2f2ea';
  for (let z = RUNWAY.z0 + 20; z <= RUNWAY.z1 - 20; z += 44) {
    const a = project(RUNWAY.x - 1.1, RUNWAY.height + 0.4, z);
    const b = project(RUNWAY.x + 1.1, RUNWAY.height + 0.4, z);
    const c = project(RUNWAY.x + 1.1, RUNWAY.height + 0.4, z + 20);
    const d = project(RUNWAY.x - 1.1, RUNWAY.height + 0.4, z + 20);
    if (!a || !b || !c || !d) continue;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fill();
  }
  // Runway edge lights: small amber dots, never bigger than a light.
  ctx.fillStyle = 'rgba(255,179,71,0.95)';
  for (let z = RUNWAY.z0; z <= RUNWAY.z1; z += 60) {
    for (const side of [-1, 1]) {
      const p = project(RUNWAY.x + side * (RUNWAY.halfWidth - 1), RUNWAY.height + 0.6, z);
      if (!p) continue;
      const r = Math.max(1, Math.min(5, 1.1 * p.scale));
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawTown(ctx, project, houses) {
  const items = [];
  for (const house of houses) {
    const p = project(house.x, terrainHeight(house.x, house.z), house.z);
    if (!p) continue;
    items.push({ house, p });
  }
  items.sort((a, b) => b.p.depth - a.p.depth);
  for (const { house, p } of items) {
    const s = p.scale;
    const w = house.w * s;
    const h = house.h * s;
    if (w < 1.5) continue;
    ctx.fillStyle = house.wall;
    ctx.fillRect(p.x - w / 2, p.y - h, w, h);
    ctx.fillStyle = house.roof;
    ctx.beginPath();
    ctx.moveTo(p.x - w / 2 - 1, p.y - h);
    ctx.lineTo(p.x, p.y - h - h * 0.55);
    ctx.lineTo(p.x + w / 2 + 1, p.y - h);
    ctx.closePath();
    ctx.fill();
  }
}

// --- rings -----------------------------------------------------------------

function drawRings(ctx, project, rings, nextIndex) {
  for (let i = 0; i < rings.length; i++) {
    const ring = rings[i];
    const p = project(ring.x, ring.y, ring.z);
    if (!p) continue;
    const isNext = ring.index === nextIndex;
    const r = ring.radius * p.scale;
    if (r < 2) continue;
    ctx.save();
    ctx.lineWidth = isNext ? Math.max(3, r * 0.12) : Math.max(2, r * 0.08);
    ctx.strokeStyle = isNext ? '#ff8c1a' : 'rgba(255,220,120,0.85)';
    ctx.shadowColor = isNext ? '#ff8c1a' : '#ffe27a';
    ctx.shadowBlur = isNext ? 18 : 8;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // A small chevron under the next ring, pointing the way in.
    if (isNext) {
      ctx.fillStyle = '#ff8c1a';
      ctx.beginPath();
      ctx.moveTo(p.x - r * 0.3, p.y + r + 14);
      ctx.lineTo(p.x + r * 0.3, p.y + r + 14);
      ctx.lineTo(p.x, p.y + r + 30);
      ctx.closePath();
      ctx.fill();
    }
  }
}

// --- the plane ---------------------------------------------------------------

function drawPlaneShadow(ctx, project, plane) {
  const ground = terrainHeight(plane.x, plane.z);
  const p = project(plane.x, ground + 1, plane.z);
  if (!p) return;
  const heightAbove = Math.max(0, plane.y - ground);
  const r = clamp(34 * p.scale * (1 + heightAbove * 0.004), 4, 90);
  ctx.fillStyle = `rgba(20,30,20,${clamp(0.32 - heightAbove * 0.0012, 0.05, 0.32)})`;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, r, r * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawPlane(ctx, project, plane) {
  // Chase view: the plane sits where the camera actually sees it, banked
  // with its turn, so its wheels meet its shadow on the runway and it
  // slides down-screen in a climb. Clamped so a hard pull never shoves
  // it off the frame.
  const p = project(plane.x, plane.y + 1, plane.z);
  const cx = p ? clamp(p.x, 200, VIEW_W - 200) : VIEW_W / 2;
  const cy = p ? clamp(p.y, 120, VIEW_H - 70) : VIEW_H * 0.62;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-plane.bank * 0.85);
  const s = 1.05;

  // Wings: broad, slightly swept, white with red tips.
  ctx.fillStyle = '#f4f6f8';
  ctx.strokeStyle = '#c8ccd2';
  ctx.lineWidth = 1;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 10 * s, -18 * s);
    ctx.lineTo(side * 108 * s, -30 * s);
    ctx.lineTo(side * 112 * s, -8 * s);
    ctx.lineTo(side * 12 * s, 2 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d63a2f';
    ctx.beginPath();
    ctx.moveTo(side * 88 * s, -28 * s);
    ctx.lineTo(side * 108 * s, -30 * s);
    ctx.lineTo(side * 112 * s, -8 * s);
    ctx.lineTo(side * 90 * s, -10 * s);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f4f6f8';
  }

  // Tailplane.
  ctx.fillStyle = '#e8ebee';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 8 * s, 44 * s);
    ctx.lineTo(side * 46 * s, 38 * s);
    ctx.lineTo(side * 48 * s, 52 * s);
    ctx.lineTo(side * 9 * s, 56 * s);
    ctx.closePath();
    ctx.fill();
  }

  // Fuselage: a rounded body, nose away from the camera (up-screen).
  const body = ctx.createLinearGradient(-13 * s, 0, 13 * s, 0);
  body.addColorStop(0, '#dfe4e9');
  body.addColorStop(0.5, '#ffffff');
  body.addColorStop(1, '#d3d8de');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -96 * s);
  ctx.quadraticCurveTo(14 * s, -92 * s, 14 * s, -60 * s);
  ctx.lineTo(15 * s, 40 * s);
  ctx.quadraticCurveTo(15 * s, 58 * s, 0, 60 * s);
  ctx.quadraticCurveTo(-15 * s, 58 * s, -15 * s, 40 * s);
  ctx.lineTo(-14 * s, -60 * s);
  ctx.quadraticCurveTo(-14 * s, -92 * s, 0, -96 * s);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#b9bfc7';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Red cheatline along the fuselage.
  ctx.fillStyle = '#d63a2f';
  ctx.fillRect(-14 * s, -30 * s, 28 * s, 5 * s);

  // Fin: the red tail fin rises toward the viewer.
  ctx.fillStyle = '#d63a2f';
  ctx.beginPath();
  ctx.moveTo(0, 18 * s);
  ctx.lineTo(-9 * s, 62 * s);
  ctx.lineTo(9 * s, 62 * s);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${11 * s}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('7', 0, 46 * s);

  // Propeller blur at the nose.
  ctx.fillStyle = 'rgba(200,205,210,0.35)';
  ctx.beginPath();
  ctx.ellipse(0, -96 * s, 20 * s, 5 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Navigation lights: green right, red left, softly glowing.
  ctx.fillStyle = '#37e05a';
  ctx.shadowColor = '#37e05a';
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(110 * s, -19 * s, 3.2 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ff4d4d';
  ctx.shadowColor = '#ff4d4d';
  ctx.beginPath();
  ctx.arc(-110 * s, -19 * s, 3.2 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.restore();
}

// --- HUD: lit instruments ----------------------------------------------------

function litText(ctx, text, x, y, size, color, align) {
  ctx.save();
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  ctx.textAlign = align || 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function panel(ctx, x, y, w, h, radius) {
  ctx.save();
  ctx.fillStyle = 'rgba(8,18,34,0.72)';
  ctx.strokeStyle = 'rgba(140,200,255,0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawCompass(ctx, heading) {
  const cx = VIEW_W / 2;
  const deg = ((heading * 180) / Math.PI % 360 + 360) % 360;
  panel(ctx, cx - 190, 10, 380, 34, 8);
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - 190, 10, 380, 34);
  ctx.clip();
  const points = [
    [0, 'N'],
    [45, 'NE'],
    [90, 'E'],
    [135, 'SE'],
    [180, 'S'],
    [225, 'SW'],
    [270, 'W'],
    [315, 'NW'],
  ];
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let offset = -180; offset <= 180; offset += 15) {
    const a = (Math.round(deg) + offset + 360) % 360;
    const x = cx + offset * 1.05;
    if (x < cx - 185 || x > cx + 185) continue;
    const major = a % 45 === 0;
    ctx.strokeStyle = major ? '#9fdcff' : 'rgba(159,220,255,0.45)';
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x, 38);
    ctx.lineTo(x, major ? 26 : 32);
    ctx.stroke();
    const label = points.find((p) => p[0] === a);
    if (label) {
      ctx.fillStyle = '#bfe9ff';
      ctx.fillText(label[1], x, 19);
    } else if (a % 90 === 0 || offset === 0) {
      ctx.fillStyle = '#7fb8e8';
      ctx.fillText(String(a), x, 19);
    }
  }
  ctx.restore();
  // Centre caret + readout.
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.moveTo(cx - 6, 44);
  ctx.lineTo(cx + 6, 44);
  ctx.lineTo(cx, 52);
  ctx.closePath();
  ctx.fill();
  litText(ctx, `${String(Math.round(deg)).padStart(3, '0')}°`, cx, 62, 13, '#ffd166');
}

function drawSpeedTape(ctx, speed) {
  const knots = Math.round(speed * 1.944);
  const x = 14;
  const y = 66;
  const h = 150;
  panel(ctx, x, y, 74, h, 8);
  litText(ctx, 'SPEED', x + 37, y + 12, 10, '#7fb8e8');
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y + 22, 74, h - 30);
  ctx.clip();
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  const centre = y + 22 + (h - 30) / 2;
  for (let k = Math.max(0, knots - 60); k <= knots + 60; k += 10) {
    const ky = centre - (k - knots) * 1.1;
    if (ky < y + 26 || ky > y + h - 8) continue;
    ctx.strokeStyle = k % 20 === 0 ? '#9fdcff' : 'rgba(159,220,255,0.4)';
    ctx.beginPath();
    ctx.moveTo(x + 52, ky);
    ctx.lineTo(x + 62, ky);
    ctx.stroke();
    if (k % 20 === 0) {
      ctx.fillStyle = '#bfe9ff';
      ctx.fillText(String(k), x + 48, ky);
    }
  }
  ctx.restore();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.moveTo(x + 74, centre - 8);
  ctx.lineTo(x + 62, centre);
  ctx.lineTo(x + 74, centre + 8);
  ctx.closePath();
  ctx.fill();
  litText(ctx, `${knots} kt`, x + 37, y + h - 12, 12, '#ffffff');
}

function drawAltitudeTape(ctx, altitude) {
  const feet = Math.round(altitude * 3.28084);
  const x = VIEW_W - 88;
  const y = 66;
  const h = 150;
  panel(ctx, x, y, 74, h, 8);
  litText(ctx, 'ALTITUDE', x + 37, y + 12, 10, '#7fb8e8');
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y + 22, 74, h - 30);
  ctx.clip();
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const centre = y + 22 + (h - 30) / 2;
  for (let f = Math.max(0, feet - 600); f <= feet + 600; f += 100) {
    const fy = centre - (f - feet) * 0.11;
    if (fy < y + 26 || fy > y + h - 8) continue;
    ctx.strokeStyle = f % 500 === 0 ? '#9fdcff' : 'rgba(159,220,255,0.4)';
    ctx.beginPath();
    ctx.moveTo(x + 12, fy);
    ctx.lineTo(x + 22, fy);
    ctx.stroke();
    if (f % 500 === 0) {
      ctx.fillStyle = '#bfe9ff';
      ctx.fillText(String(f), x + 26, fy);
    }
  }
  ctx.restore();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.moveTo(x, centre - 8);
  ctx.lineTo(x + 12, centre);
  ctx.lineTo(x, centre + 8);
  ctx.closePath();
  ctx.fill();
  litText(ctx, `${feet} ft`, x + 37, y + h - 12, 12, '#ffffff');
}

function drawAttitude(ctx, plane) {
  const cx = VIEW_W / 2;
  const cy = VIEW_H - 52;
  const r = 46;
  // Dashboard panel the instruments sit in.
  panel(ctx, cx - 330, VIEW_H - 92, 660, 88, 12);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  // Sky / ground halves, rotated by bank and shifted by pitch.
  ctx.translate(cx, cy);
  ctx.rotate(-plane.bank);
  const pitchShift = clamp(plane.pitch * 120, -r, r);
  ctx.fillStyle = '#3f8fd2';
  ctx.fillRect(-r - 2, -r - 2 + pitchShift, r * 2 + 4, r + 2 - pitchShift);
  ctx.fillStyle = '#8a6b46';
  ctx.fillRect(-r - 2, pitchShift, r * 2 + 4, r + 2 - pitchShift);
  // Pitch ladder.
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 1.5;
  for (const deg of [-20, -10, 10, 20]) {
    const ly = pitchShift - (deg * Math.PI) / 180 * 120;
    if (Math.abs(ly) > r - 4) continue;
    const w = deg % 20 === 0 ? 26 : 16;
    ctx.beginPath();
    ctx.moveTo(-w / 2, ly);
    ctx.lineTo(w / 2, ly);
    ctx.stroke();
  }
  ctx.restore();
  // Bezel + fixed aircraft symbol.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = '#9fdcff';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.clip();
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - 26, cy);
  ctx.lineTo(cx - 8, cy);
  ctx.moveTo(cx + 8, cy);
  ctx.lineTo(cx + 26, cy);
  ctx.moveTo(cx, cy - 4);
  ctx.lineTo(cx, cy + 4);
  ctx.stroke();
  ctx.restore();

  // Fuel and throttle bars, left and right of the attitude ball.
  drawBar(ctx, cx - 300, VIEW_H - 74, 180, 16, plane.fuel / 100, plane.fuel < 20 ? '#ff5d5d' : '#37e05a', 'FUEL');
  drawBar(ctx, cx - 300, VIEW_H - 46, 180, 16, plane.throttle, '#4db2ff', 'THROTTLE');
  // Vertical speed, right of the ball.
  const vs = Math.round(plane.verticalSpeed * 196.85);
  litText(ctx, `V/S ${vs >= 0 ? '+' : ''}${vs} fpm`, cx + 130, VIEW_H - 66, 13, '#bfe9ff');
  litText(ctx, plane.onGround ? 'ON GROUND' : 'AIRBORNE', cx + 130, VIEW_H - 40, 13, plane.onGround ? '#ffd166' : '#7ff3a0');
}

function drawBar(ctx, x, y, w, h, fraction, color, label) {
  ctx.save();
  ctx.fillStyle = 'rgba(8,18,34,0.8)';
  ctx.strokeStyle = 'rgba(140,200,255,0.5)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 6;
  const inner = Math.max(0, Math.min(1, fraction)) * (w - 4);
  if (inner > 2) {
    ctx.beginPath();
    ctx.roundRect(x + 2, y + 2, inner, h - 4, 3);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#dfe9ff';
  ctx.fillText(label, x + 6, y + h / 2);
  ctx.restore();
}

function drawScoreboard(ctx, score, rings, lives, best) {
  panel(ctx, 14, 10, 210, 46, 8);
  litText(ctx, `SCORE ${score}`, 24, 26, 15, '#ffffff', 'left');
  litText(ctx, `RINGS ${rings}   ✈ ${'♥'.repeat(lives)}${'♡'.repeat(Math.max(0, 3 - lives))}`, 24, 44, 12, '#ffd166', 'left');
  panel(ctx, VIEW_W - 224, 10, 210, 46, 8);
  litText(ctx, `BEST ${best}`, VIEW_W - 24, 26, 15, '#ffffff', 'right');
  litText(ctx, 'SKYWAY FLIGHT', VIEW_W - 24, 44, 11, '#7fb8e8', 'right');
}

function drawMessage(ctx, message, sub, tone) {
  if (!message) return;
  ctx.save();
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = tone || '#ffd166';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(message, VIEW_W / 2, 128);
  if (sub) {
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#dfe9ff';
    ctx.fillText(sub, VIEW_W / 2, 160);
  }
  ctx.restore();
}

function drawHint(ctx, text) {
  litText(ctx, text, VIEW_W / 2, VIEW_H - 104, 13, '#dfe9ff');
}

function drawNextRingArrow(ctx, project, ring) {
  if (!ring) return;
  const p = project(ring.x, ring.y, ring.z);
  if (p && p.x > 40 && p.x < VIEW_W - 40 && p.y > 70 && p.y < VIEW_H - 110) return;
  // The next ring is off-screen (or behind the plane): point at it from
  // below the compass so the pilot always knows which way to turn.
  const ax = p ? clamp(p.x, 60, VIEW_W - 60) : VIEW_W / 2;
  ctx.save();
  ctx.translate(ax, 90);
  ctx.fillStyle = '#ff8c1a';
  ctx.beginPath();
  ctx.moveTo(-14, 0);
  ctx.lineTo(14, 0);
  ctx.lineTo(0, 16);
  ctx.closePath();
  ctx.fill();
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('NEXT RING', 0, 30);
  ctx.restore();
}

// --- screens -----------------------------------------------------------------

function drawTitle(ctx, state) {
  ctx.save();
  ctx.fillStyle = 'rgba(6,14,30,0.42)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#4db2ff';
  ctx.shadowBlur = 24;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 64px system-ui, sans-serif';
  ctx.fillText('SKYWAY FLIGHT', VIEW_W / 2, 108);
  ctx.shadowBlur = 0;
  ctx.font = 'bold 19px system-ui, sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('Fly the valley. Thread the rings. Mind the mountains.', VIEW_W / 2, 152);
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillStyle = '#dfe9ff';
  const lines = [
    'W / S — throttle · ↑ / ↓ — pitch up / down · ← → / A D — bank & turn',
    'SHIFT / CTRL — trim throttle · Mouse — hold the button and steer',
    'Fly through the orange rings for +100 and fuel · Land on the runway for +250',
    'P — pause · M — mute · R — fly again after a crash',
  ];
  lines.forEach((line, i) => ctx.fillText(line, VIEW_W / 2, 196 + i * 24));
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillStyle = '#7ff3a0';
  ctx.shadowColor = '#7ff3a0';
  ctx.shadowBlur = 12;
  const blink = Math.floor(state.time * 1.6) % 2 === 0;
  if (blink) ctx.fillText('— PRESS ENTER OR CLICK TO FLY —', VIEW_W / 2, 316);
  ctx.shadowBlur = 0;
  if (state.best > 0) {
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillStyle = '#ffd166';
    ctx.fillText(`Best score: ${state.best}`, VIEW_W / 2, 352);
  }
  ctx.restore();
}

function drawGameOver(ctx, state) {
  ctx.save();
  ctx.fillStyle = 'rgba(6,10,24,0.62)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#ff5d5d';
  ctx.shadowBlur = 20;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 52px system-ui, sans-serif';
  ctx.fillText('FLIGHT OVER', VIEW_W / 2, 130);
  ctx.shadowBlur = 0;
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(`Score ${state.score}  ·  Rings ${state.ringsPassed}`, VIEW_W / 2, 182);
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillStyle = '#dfe9ff';
  ctx.fillText(
    state.score >= state.best && state.score > 0
      ? 'New best! The valley remembers its pilots.'
      : `Best score: ${state.best}`,
    VIEW_W / 2,
    214,
  );
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillStyle = '#7ff3a0';
  const blink = Math.floor(state.time * 1.6) % 2 === 0;
  if (blink) ctx.fillText('— PRESS R OR CLICK TO FLY AGAIN —', VIEW_W / 2, 268);
  ctx.restore();
}

function drawPaused(ctx) {
  ctx.save();
  ctx.fillStyle = 'rgba(6,10,24,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.fillText('PAUSED', VIEW_W / 2, VIEW_H / 2 - 12);
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillStyle = '#dfe9ff';
  ctx.fillText('Press P or click to keep flying', VIEW_W / 2, VIEW_H / 2 + 26);
  ctx.restore();
}

// --- main render entry -------------------------------------------------------

export function render(ctx, state) {
  const { plane, clouds, houses, rings, nextRingIndex } = state;
  const lift = state.phase === 'crashed' || state.phase === 'gameover' ? 34 : 12;
  const camera = makeCamera(plane, lift);
  const project = makeProjector(camera);

  drawSky(ctx, camera, state.time);
  drawClouds(ctx, project, clouds);
  drawTerrain(ctx, project, camera);
  drawDistanceHaze(ctx);
  drawTown(ctx, project, houses);
  drawRings(ctx, project, rings, nextRingIndex);
  drawPlaneShadow(ctx, project, plane);
  drawPlane(ctx, project, plane);

  if (state.phase === 'flying' || state.phase === 'paused' || state.phase === 'crashed') {
    drawCompass(ctx, plane.heading);
    drawSpeedTape(ctx, plane.speed);
    drawAltitudeTape(ctx, plane.y - terrainHeight(plane.x, plane.z));
    drawAttitude(ctx, plane);
    drawScoreboard(ctx, state.score, state.ringsPassed, state.lives, state.best);
    if (state.phase === 'flying') {
      drawNextRingArrow(ctx, project, rings.find((r) => r.index === nextRingIndex));
      if (plane.fuel < 20 && !plane.onGround) {
        const blink = Math.floor(state.time * 3) % 2 === 0;
        if (blink) litText(ctx, 'LOW FUEL — FLY A RING OR LAND', VIEW_W / 2, 96, 16, '#ff5d5d');
      }
      if (plane.onGround && plane.speed < 5 && !state.message) {
        drawHint(ctx, 'Hold W to throttle up — pull ↑ at speed to take off');
      }
    }
    drawMessage(ctx, state.message, state.messageSub, state.messageTone);
    if (state.phase === 'paused') drawPaused(ctx);
  }

  if (state.phase === 'title') drawTitle(ctx, state);
  if (state.phase === 'gameover') {
    drawScoreboard(ctx, state.score, state.ringsPassed, state.lives, state.best);
    drawGameOver(ctx, state);
  }
}
