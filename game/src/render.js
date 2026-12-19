// render.js — the pseudo-3D chase renderer. A hand-rolled projection draws
// the golden-hour sky, a shaded terrain mesh of salt terraces and islands,
// runway and ring lights, landmarks, the red-and-white post plane large in
// frame, and a lit instrument panel with altitude, speed and heading.
// Everything is canvas paths: no images, no libraries, no network.

import { WORLD, POST_RINGS, RING_RADIUS, CARGO_PADS, terrainHeightAt, terrainColourAt, hash2, bearingDegrees, bearingTo, compassName } from './world.js';
import { SORTIES, currentObjective, formatTime } from './missions.js';
import { KNOTS, STALL_SPEED, altitudeAboveGround } from './flight.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;
const PANEL_Y = 592;

let camHeading = 0;
let camReady = false;

export function resetCamera(heading) { camHeading = heading; camReady = true; }

// Build the per-frame projector: camera trails behind and above the plane,
// easing toward its heading so turns feel flown, never fought.
function makeProjector(plane, time) {
  if (!camReady) resetCamera(plane.heading);
  let dh = plane.heading - camHeading;
  while (dh > Math.PI) dh -= Math.PI * 2;
  while (dh < -Math.PI) dh += Math.PI * 2;
  camHeading += dh * 0.045;
  const shakeX = plane.shake * Math.sin(time * 47) * 5;
  const shakeY = plane.shake * Math.cos(time * 39) * 4;
  const cam = {
    x: plane.x - Math.sin(camHeading) * 62,
    y: plane.y + 21 - plane.pitch * 26,
    z: plane.z - Math.cos(camHeading) * 62,
    heading: camHeading,
    focal: 780,
    cx: VIEW_W / 2 + shakeX,
    horizon: 318 + plane.pitch * 150 + shakeY,
  };
  cam.project = (x, y, z, minDepth) => {
    const dx = x - cam.x, dz = z - cam.z;
    const depth = dx * Math.sin(cam.heading) + dz * Math.cos(cam.heading);
    const right = dx * Math.cos(cam.heading) - dz * Math.sin(cam.heading);
    const d = Math.max(depth, minDepth ?? 8);
    return {
      x: cam.cx + (right / d) * cam.focal,
      y: cam.horizon - ((y - cam.y) / d) * cam.focal,
      depth, scale: cam.focal / d,
    };
  };
  return cam;
}

export function renderFrame(ctx, game) {
  const { plane, mission, time } = game;
  const cam = makeProjector(plane, time);
  drawSky(ctx, cam, time);
  drawTerrainMesh(ctx, cam, plane);
  drawRunway(ctx, cam, plane, time);
  if (mission.id === 'cargo' || mission.id === 'free') drawCargoPads(ctx, cam, mission, time);
  drawLandmarks(ctx, cam, game.landmarks, time);
  drawVolcanoSmoke(ctx, cam, time);
  drawFallingCrates(ctx, cam, mission);
  if (mission.id === 'rings' || mission.id === 'free') drawPostRings(ctx, cam, mission, time);
  drawPlaneGroundShadow(ctx, cam, plane);
  drawPostPlane(ctx, plane, time);
  drawFlightHud(ctx, game, cam);
  if (game.screen === 'title') drawTitleScreen(ctx, game);
  if (game.screen === 'ended') drawEndScreen(ctx, game);
  if (game.paused && game.screen === 'flying') drawPauseScreen(ctx);
}

// ---------------------------------------------------------------- sky & sea
function drawSky(ctx, cam, time) {
  const sky = ctx.createLinearGradient(0, 0, 0, cam.horizon + 60);
  sky.addColorStop(0, '#2e6f8e');
  sky.addColorStop(0.42, '#7fb6b5');
  sky.addColorStop(0.74, '#f6c177');
  sky.addColorStop(1, '#ffd9a0');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, VIEW_W, cam.horizon + 80);
  // Low sun, fixed in the west so turning swings it across the sky.
  const sunBearing = -1.25;
  let rel = sunBearing - cam.heading;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  const sunX = cam.cx + Math.tan(rel) * cam.focal;
  const sunY = cam.horizon - 92;
  if (sunX > -160 && sunX < VIEW_W + 160) {
    const glow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 210);
    glow.addColorStop(0, 'rgba(255,244,200,0.95)');
    glow.addColorStop(0.25, 'rgba(255,205,120,0.55)');
    glow.addColorStop(1, 'rgba(255,190,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sunX - 220, sunY - 220, 440, 440);
    ctx.fillStyle = '#fff3cf';
    ctx.beginPath(); ctx.arc(sunX, sunY, 34, 0, Math.PI * 2); ctx.fill();
  }
  drawCloudBands(ctx, cam, time);
  // Distant island silhouettes on the horizon, parallaxed by heading.
  ctx.fillStyle = 'rgba(38,92,104,0.55)';
  for (let i = 0; i < 9; i++) {
    const bearing = i * 0.72 + 0.4;
    let r = bearing - cam.heading;
    while (r > Math.PI) r -= Math.PI * 2;
    while (r < -Math.PI) r += Math.PI * 2;
    if (Math.abs(r) > 1.15) continue;
    const x = cam.cx + Math.tan(r) * cam.focal;
    const w = 190 + hash2(i, 7) * 260, h = 26 + hash2(i, 8) * 44;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, cam.horizon + 6);
    ctx.quadraticCurveTo(x - w * 0.18, cam.horizon - h, x + w * 0.08, cam.horizon - h * 0.82);
    ctx.quadraticCurveTo(x + w * 0.3, cam.horizon - h * 0.4, x + w / 2, cam.horizon + 6);
    ctx.closePath(); ctx.fill();
  }
  // Sea base under everything the mesh does not cover.
  const sea = ctx.createLinearGradient(0, cam.horizon, 0, VIEW_H);
  sea.addColorStop(0, '#2b8a94');
  sea.addColorStop(0.35, '#17707e');
  sea.addColorStop(1, '#0f5566');
  ctx.fillStyle = sea;
  ctx.fillRect(0, cam.horizon + 4, VIEW_W, VIEW_H - cam.horizon);
}

function drawCloudBands(ctx, cam, time) {
  for (let i = 0; i < 16; i++) {
    const bearing = hash2(i, 61) * Math.PI * 2;
    let rel = bearing - cam.heading;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    if (Math.abs(rel) > 1.2) continue;
    const x = cam.cx + Math.tan(rel) * cam.focal + Math.sin(time * 0.02 + i) * 8;
    const y = 42 + hash2(i, 62) * 190;
    const w = 90 + hash2(i, 63) * 190;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,214,170,0.75)' : 'rgba(255,240,220,0.62)';
    for (const [ox, oy, r] of [[-0.32, 0.1, 0.3], [0, -0.12, 0.42], [0.34, 0.08, 0.28]]) {
      ctx.beginPath();
      ctx.ellipse(x + ox * w, y + oy * w * 0.4, r * w, r * w * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// ------------------------------------------------------------- terrain mesh
function drawTerrainMesh(ctx, cam, plane) {
  const step = 200, range = 2900;
  const baseX = Math.round(plane.x / step) * step;
  const baseZ = Math.round(plane.z / step) * step;
  const cells = [];
  for (let gx = -range; gx < range; gx += step) {
    for (let gz = -range; gz < range; gz += step) {
      const x = baseX + gx, z = baseZ + gz;
      const corners = [[x, z], [x + step, z], [x + step, z + step], [x, z + step]];
      const pts = corners.map(([cx, cz]) => cam.project(cx, Math.max(terrainHeightAt(cx, cz), 0), cz, 26));
      if (pts.every(p => p.depth < 18)) continue;
      const depth = pts.reduce((s, p) => s + p.depth, 0) / 4;
      if (depth < 10) continue;
      const midH = terrainHeightAt(x + step / 2, z + step / 2);
      cells.push({ pts, depth, colour: terrainColourAt(x + step / 2, z + step / 2, midH), h: midH });
    }
  }
  cells.sort((a, b) => b.depth - a.depth);
  for (const cell of cells) {
    ctx.beginPath();
    ctx.moveTo(cell.pts[0].x, cell.pts[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(cell.pts[i].x, cell.pts[i].y);
    ctx.closePath();
    ctx.fillStyle = shadeForDistance(cell.colour, cell.depth);
    ctx.fill();
    if (cell.h > 1 && cell.depth < 2400) { // pan dikes / field edges catch light
      ctx.strokeStyle = 'rgba(255,255,255,0.20)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
}

// Warm haze with distance, one palette for land and sea alike.
function shadeForDistance(hex, depth) {
  const t = Math.min(0.62, Math.max(0, (depth - 700) / 4200));
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const mix = (c, target) => Math.round(c + (target - c) * t);
  return 'rgb(' + mix(r, 246) + ',' + mix(g, 193) + ',' + mix(b, 140) + ')';
}

// ------------------------------------------------------------------- runway
function drawRunway(ctx, cam, plane, time) {
  const r = WORLD.runway, hw = r.width / 2, hl = r.length / 2;
  const quad = [[r.x - hw, r.z - hl], [r.x + hw, r.z - hl], [r.x + hw, r.z + hl], [r.x - hw, r.z + hl]]
    .map(([x, z]) => cam.project(x, r.elevation + 0.4, z, 20));
  if (quad.every(p => p.depth < 5)) return;
  ctx.beginPath();
  ctx.moveTo(quad[0].x, quad[0].y);
  quad.slice(1).forEach(p => ctx.lineTo(p.x, p.y));
  ctx.closePath();
  ctx.fillStyle = '#3d454c';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Centreline dashes and threshold piano keys.
  ctx.strokeStyle = '#f7f3e2';
  for (let z = -hl + 60; z < hl - 40; z += 90) {
    const a = cam.project(r.x, r.elevation + 0.6, r.z + z, 20);
    const b = cam.project(r.x, r.elevation + 0.6, r.z + z + 42, 20);
    if (a.depth < 8 || b.depth < 8) continue;
    ctx.lineWidth = Math.max(1.5, a.scale * 2.2);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  for (const endZ of [-hl + 26, hl - 26]) {
    for (let i = -2; i <= 2; i++) {
      const a = cam.project(r.x + i * 11, r.elevation + 0.6, r.z + endZ - 16, 20);
      const b = cam.project(r.x + i * 11, r.elevation + 0.6, r.z + endZ + 16, 20);
      if (a.depth < 8) continue;
      ctx.lineWidth = Math.max(1.5, a.scale * 3.4);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  }
  // Edge lights and green threshold bar, lit for the evening arrival.
  for (let z = -hl; z <= hl; z += 82) {
    for (const side of [-1, 1]) {
      const p = cam.project(r.x + side * (hw + 7), r.elevation + 2.5, r.z + z, 20);
      if (p.depth < 8) continue;
      glowDot(ctx, p.x, p.y, Math.max(1.6, p.scale * 2.4), '#ffd98a');
    }
  }
  for (let i = -3; i <= 3; i++) {
    const p = cam.project(r.x + i * 9, r.elevation + 2.5, r.z - hl - 6, 20);
    if (p.depth > 8) glowDot(ctx, p.x, p.y, Math.max(1.8, p.scale * 2.6), '#5dff8f');
  }
  drawPapiLights(ctx, cam, plane);
  void time;
}

// Four glide-slope lights beside the threshold: white = high, red = low.
function drawPapiLights(ctx, cam, plane) {
  const r = WORLD.runway;
  const dist = Math.max(120, Math.hypot(plane.x - r.x, plane.z - (r.z - r.length / 2)));
  const slope = Math.atan2(plane.y - r.elevation, dist) * 180 / Math.PI;
  const whites = slope > 4.2 ? 4 : slope > 3.4 ? 3 : slope > 2.7 ? 2 : slope > 2.0 ? 1 : 0;
  for (let i = 0; i < 4; i++) {
    const p = cam.project(r.x - r.width / 2 - 26 - i * 13, r.elevation + 3, r.z - r.length / 2 + 130, 20);
    if (p.depth < 8) continue;
    glowDot(ctx, p.x, p.y, Math.max(2.2, p.scale * 3.2), i < whites ? '#ffffff' : '#ff4b3e');
  }
}

function glowDot(ctx, x, y, radius, colour) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius * 3.2);
  g.addColorStop(0, colour);
  g.addColorStop(1, 'rgba(255,220,150,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, radius * 3.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = colour;
  ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
}

// -------------------------------------------------------------- rings & pads
function drawPostRings(ctx, cam, mission, time) {
  const order = POST_RINGS.map((ring, i) => ({ ring, i })).filter(o => o.i >= mission.ringIndex || mission.id !== 'rings');
  const drawn = order.map(o => ({ ...o, p: cam.project(o.ring.x, o.ring.y, o.ring.z) }))
    .filter(o => o.p.depth > 30)
    .sort((a, b) => b.p.depth - a.p.depth);
  for (const { ring, i, p } of drawn) {
    const isNext = mission.id === 'rings' && i === mission.ringIndex;
    const prev = i === 0 ? { x: 0, z: -350 } : POST_RINGS[i - 1];
    const approach = Math.atan2(ring.x - prev.x, ring.z - prev.z);
    const rightX = Math.cos(approach), rightZ = -Math.sin(approach);
    ctx.beginPath();
    for (let s = 0; s <= 36; s++) {
      const a = s / 36 * Math.PI * 2;
      const pt = cam.project(
        ring.x + rightX * Math.cos(a) * RING_RADIUS,
        ring.y + Math.sin(a) * RING_RADIUS,
        ring.z + rightZ * Math.cos(a) * RING_RADIUS);
      if (s === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
    }
    ctx.closePath();
    const pulse = isNext ? 0.75 + Math.sin(time * 5) * 0.25 : 1;
    ctx.fillStyle = isNext ? 'rgba(255,190,80,' + 0.16 * pulse + ')' : 'rgba(140,230,220,0.07)';
    ctx.fill();
    ctx.strokeStyle = isNext ? '#ffb340' : 'rgba(150,235,225,0.75)';
    ctx.lineWidth = Math.max(2.5, p.scale * (isNext ? 7 : 4.5));
    ctx.shadowColor = isNext ? '#ff9d2e' : 'transparent';
    ctx.shadowBlur = isNext ? 22 : 0;
    ctx.stroke();
    ctx.shadowBlur = 0;
    // Chevron lights around the next ring so it reads at a glance, shrunk.
    if (isNext) {
      for (let s = 0; s < 8; s++) {
        const a = s / 8 * Math.PI * 2 + time * 0.7;
        const pt = cam.project(ring.x + rightX * Math.cos(a) * RING_RADIUS,
          ring.y + Math.sin(a) * RING_RADIUS, ring.z + rightZ * Math.cos(a) * RING_RADIUS);
        glowDot(ctx, pt.x, pt.y, Math.max(2, p.scale * 3), '#ffe1a0');
      }
      labelTag(ctx, p.x, p.y - RING_RADIUS * p.scale - 16, 'RING ' + (i + 1), '#ffb340');
    }
  }
}

function drawCargoPads(ctx, cam, mission, time) {
  CARGO_PADS.forEach((pad, i) => {
    const groundY = Math.max(terrainHeightAt(pad.x, pad.z), 0);
    const centre = cam.project(pad.x, groundY + 1, pad.z, 20);
    if (centre.depth < 20 || centre.depth > 4200) return;
    const isNext = mission.id === 'cargo' && i === mission.padIndex;
    for (const frac of [1, 0.62, 0.3]) {
      ctx.beginPath();
      for (let s = 0; s <= 28; s++) {
        const a = s / 28 * Math.PI * 2;
        const pt = cam.project(pad.x + Math.cos(a) * pad.radius * frac, groundY + 1.2, pad.z + Math.sin(a) * pad.radius * frac, 20);
        if (s === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
      ctx.strokeStyle = isNext ? '#ffb340' : 'rgba(255,255,255,0.55)';
      ctx.lineWidth = Math.max(1.6, centre.scale * 3);
      ctx.stroke();
      if (frac === 1) { ctx.fillStyle = isNext ? 'rgba(255,170,60,0.20)' : 'rgba(255,255,255,0.08)'; ctx.fill(); }
    }
    // Flag pole with a waving pennant marks the pad from far off.
    const top = cam.project(pad.x, groundY + 46, pad.z, 20);
    ctx.strokeStyle = '#f4ead2';
    ctx.lineWidth = Math.max(1.4, centre.scale * 1.6);
    ctx.beginPath(); ctx.moveTo(centre.x, centre.y); ctx.lineTo(top.x, top.y); ctx.stroke();
    const wave = Math.sin(time * 6 + i) * 4 * centre.scale;
    ctx.fillStyle = isNext ? '#e8452c' : '#f2f2f2';
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(top.x + 26 * centre.scale, top.y + 7 * centre.scale + wave);
    ctx.lineTo(top.x, top.y + 15 * centre.scale);
    ctx.closePath(); ctx.fill();
    if (isNext) labelTag(ctx, top.x, top.y - 18, pad.name.toUpperCase(), '#ffb340');
  });
}

function labelTag(ctx, x, y, text, colour) {
  ctx.font = '800 17px "Trebuchet MS", Verdana, sans-serif';
  const w = ctx.measureText(text).width + 18;
  ctx.fillStyle = 'rgba(10,38,46,0.78)';
  roundRect(ctx, x - w / 2, y - 15, w, 26, 7); ctx.fill();
  ctx.strokeStyle = colour; ctx.lineWidth = 1.6;
  roundRect(ctx, x - w / 2, y - 15, w, 26, 7); ctx.stroke();
  ctx.fillStyle = '#fff6e0';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y - 1);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------------------------------------------------------------- landmarks
function drawLandmarks(ctx, cam, landmarks, time) {
  const visible = landmarks
    .map(m => ({ m, base: cam.project(m.x, Math.max(terrainHeightAt(m.x, m.z), 0), m.z, 20) }))
    .filter(o => o.base.depth > 25 && o.base.depth < 4600 && o.base.x > -240 && o.base.x < VIEW_W + 240)
    .sort((a, b) => b.base.depth - a.base.depth);
  for (const { m, base } of visible) {
    const s = base.scale;
    if (m.kind === 'lighthouse') drawLighthouse(ctx, cam, m, base, time);
    else if (m.kind === 'house') drawHouse(ctx, base, s, m);
    else if (m.kind === 'saltpile') {
      ctx.fillStyle = '#fdf6e8';
      ctx.beginPath();
      ctx.moveTo(base.x - 20 * s, base.y);
      ctx.lineTo(base.x, base.y - m.h * s);
      ctx.lineTo(base.x + 20 * s, base.y);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(210,190,160,0.8)';
      ctx.beginPath();
      ctx.moveTo(base.x, base.y - m.h * s);
      ctx.lineTo(base.x + 20 * s, base.y);
      ctx.lineTo(base.x + 4 * s, base.y);
      ctx.closePath(); ctx.fill();
    } else if (m.kind === 'palm') drawPalm(ctx, base, s, m);
    else if (m.kind === 'boat') {
      ctx.fillStyle = m.tone > 0.5 ? '#e8452c' : '#f2ead8';
      ctx.beginPath();
      ctx.moveTo(base.x - 17 * s, base.y);
      ctx.lineTo(base.x + 17 * s, base.y);
      ctx.lineTo(base.x + 10 * s, base.y + 6 * s);
      ctx.lineTo(base.x - 10 * s, base.y + 6 * s);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#5a4632'; ctx.lineWidth = Math.max(1, s);
      ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(base.x, base.y - 20 * s); ctx.stroke();
      ctx.fillStyle = 'rgba(255,246,224,0.92)';
      ctx.beginPath();
      ctx.moveTo(base.x, base.y - 20 * s);
      ctx.lineTo(base.x + 13 * s, base.y - 2 * s);
      ctx.lineTo(base.x, base.y - 2 * s);
      ctx.closePath(); ctx.fill();
    } else if (m.kind === 'hangar') {
      ctx.fillStyle = '#8a4a38';
      ctx.fillRect(base.x - 42 * s, base.y - m.h * s, 84 * s, m.h * s);
      ctx.fillStyle = '#6e3a2c';
      ctx.beginPath();
      ctx.moveTo(base.x - 48 * s, base.y - m.h * s);
      ctx.lineTo(base.x, base.y - (m.h + 15) * s);
      ctx.lineTo(base.x + 48 * s, base.y - m.h * s);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2c3438';
      ctx.fillRect(base.x - 26 * s, base.y - m.h * 0.78 * s, 52 * s, m.h * 0.78 * s);
    } else if (m.kind === 'tower') {
      ctx.fillStyle = '#e8dcc2';
      ctx.fillRect(base.x - 9 * s, base.y - m.h * s, 18 * s, m.h * s);
      ctx.fillStyle = '#274b57';
      ctx.fillRect(base.x - 14 * s, base.y - (m.h + 11) * s, 28 * s, 12 * s);
      ctx.fillStyle = '#ffd98a';
      ctx.fillRect(base.x - 11 * s, base.y - (m.h + 9) * s, 22 * s, 6 * s);
    } else if (m.kind === 'windsock') {
      ctx.strokeStyle = '#f4ead2'; ctx.lineWidth = Math.max(1.2, s * 1.4);
      ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(base.x, base.y - m.h * s); ctx.stroke();
      const flap = Math.sin(time * 7) * 3 * s;
      ctx.fillStyle = '#ff7a2e';
      ctx.beginPath();
      ctx.moveTo(base.x, base.y - m.h * s);
      ctx.lineTo(base.x + 24 * s, base.y - (m.h - 3) * s + flap);
      ctx.lineTo(base.x, base.y - (m.h - 7) * s);
      ctx.closePath(); ctx.fill();
    }
  }
}

function drawHouse(ctx, base, s, m) {
  const w = 30 * s, h = m.h * s;
  ctx.fillStyle = ['#f6ead2', '#f2d8b8', '#e8f0e4', '#f6d8c8'][Math.floor((m.tone ?? 0) * 4) % 4];
  ctx.fillRect(base.x - w / 2, base.y - h, w, h);
  ctx.fillStyle = (m.tone ?? 0) > 0.5 ? '#b5502f' : '#7a4a34';
  ctx.beginPath();
  ctx.moveTo(base.x - w * 0.62, base.y - h);
  ctx.lineTo(base.x, base.y - h - 11 * s);
  ctx.lineTo(base.x + w * 0.62, base.y - h);
  ctx.closePath(); ctx.fill();
  if (s > 0.55) { // lit windows: the village is awake for the post
    ctx.fillStyle = '#ffd98a';
    ctx.fillRect(base.x - w * 0.3, base.y - h * 0.62, 5 * s, 6 * s);
    ctx.fillRect(base.x + w * 0.14, base.y - h * 0.62, 5 * s, 6 * s);
  }
}

function drawPalm(ctx, base, s, m) {
  const lean = (m.lean ?? 0) * 14 * s;
  ctx.strokeStyle = '#6e5136';
  ctx.lineWidth = Math.max(1.2, 2.4 * s);
  ctx.beginPath();
  ctx.moveTo(base.x, base.y);
  ctx.quadraticCurveTo(base.x + lean * 0.4, base.y - m.h * s * 0.6, base.x + lean, base.y - m.h * s);
  ctx.stroke();
  ctx.strokeStyle = '#3f7d44';
  ctx.lineWidth = Math.max(1.2, 2 * s);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(base.x + lean, base.y - m.h * s);
    ctx.quadraticCurveTo(base.x + lean + Math.cos(a) * 13 * s, base.y - m.h * s - 7 * s,
      base.x + lean + Math.cos(a) * 19 * s, base.y - m.h * s + 4 * s);
    ctx.stroke();
  }
}

function drawLighthouse(ctx, cam, m, base, time) {
  const s = base.scale, topY = base.y - m.h * s;
  for (let i = 0; i < 5; i++) {
    const y0 = base.y - (m.h * i / 5) * s, y1 = base.y - (m.h * (i + 1) / 5) * s;
    const w0 = (15 - i * 1.7) * s, w1 = (15 - (i + 1) * 1.7) * s;
    ctx.fillStyle = i % 2 ? '#f6ead2' : '#d93a26';
    ctx.beginPath();
    ctx.moveTo(base.x - w0, y0); ctx.lineTo(base.x + w0, y0);
    ctx.lineTo(base.x + w1, y1); ctx.lineTo(base.x - w1, y1);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#274b57';
  ctx.fillRect(base.x - 9 * s, topY - 12 * s, 18 * s, 12 * s);
  glowDot(ctx, base.x, topY - 6 * s, Math.max(2.4, 4 * s), '#ffe9a8');
  // Rotating beam sweeping the evening sea.
  const beamA = time * 0.55;
  const beamLen = 230 * s;
  const grad = ctx.createLinearGradient(base.x, topY - 6 * s,
    base.x + Math.cos(beamA) * beamLen, topY - 6 * s + Math.sin(beamA) * beamLen * 0.24);
  grad.addColorStop(0, 'rgba(255,233,168,0.5)');
  grad.addColorStop(1, 'rgba(255,233,168,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(base.x, topY - 6 * s);
  ctx.lineTo(base.x + Math.cos(beamA) * beamLen, topY - 6 * s + Math.sin(beamA) * beamLen * 0.24 - 13 * s);
  ctx.lineTo(base.x + Math.cos(beamA) * beamLen, topY - 6 * s + Math.sin(beamA) * beamLen * 0.24 + 13 * s);
  ctx.closePath(); ctx.fill();
  void cam;
}

function drawVolcanoSmoke(ctx, cam, time) {
  const v = WORLD.volcano;
  for (let i = 0; i < 9; i++) {
    const rise = ((time * 14 + i * 47) % 300);
    const p = cam.project(v.x + rise * 0.55, v.height + 18 + rise, v.z - rise * 0.18);
    if (p.depth < 60) continue;
    const r = (16 + rise * 0.24) * p.scale;
    ctx.fillStyle = 'rgba(240,232,222,' + Math.max(0.05, 0.42 - rise / 700) + ')';
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
  }
  const crater = cam.project(v.x, v.height + 6, v.z);
  if (crater.depth > 60) glowDot(ctx, crater.x, crater.y, Math.max(2, crater.scale * 7), '#ff7a2e');
}

function drawFallingCrates(ctx, cam, mission) {
  for (const crate of mission.fallingCrates) {
    const ground = Math.max(terrainHeightAt(crate.x, crate.z), 0);
    const shadow = cam.project(crate.x, ground + 1, crate.z, 20);
    if (shadow.depth > 15) {
      ctx.fillStyle = 'rgba(8,40,48,0.35)';
      ctx.beginPath();
      ctx.ellipse(shadow.x, shadow.y, Math.max(3, 13 * shadow.scale), Math.max(1.5, 4.5 * shadow.scale), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const p = cam.project(crate.x, crate.y, crate.z);
    if (p.depth < 15) continue;
    const s = p.scale;
    if (!crate.settled) { // parachute canopy and lines
      ctx.fillStyle = '#e8452c';
      ctx.beginPath();
      ctx.arc(p.x, p.y - 20 * s, 21 * s, Math.PI, 0);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f6ead2';
      ctx.beginPath();
      ctx.arc(p.x, p.y - 20 * s, 21 * s, Math.PI * 1.28, Math.PI * 1.72);
      ctx.lineTo(p.x, p.y - 20 * s);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(40,40,40,0.75)';
      ctx.lineWidth = Math.max(1, s);
      for (const ox of [-19, 0, 19]) {
        ctx.beginPath();
        ctx.moveTo(p.x + ox * s, p.y - 20 * s);
        ctx.lineTo(p.x, p.y - 4 * s);
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.translate(p.x, p.y);
    if (!crate.settled) ctx.rotate(Math.sin(crate.spin) * 0.18);
    ctx.fillStyle = crate.hitPad ? '#7fae4e' : '#b5793c';
    ctx.fillRect(-10 * s, -8 * s, 20 * s, 17 * s);
    ctx.strokeStyle = '#6e4a22';
    ctx.lineWidth = Math.max(1.2, 1.8 * s);
    ctx.strokeRect(-10 * s, -8 * s, 20 * s, 17 * s);
    ctx.beginPath();
    ctx.moveTo(-10 * s, -8 * s); ctx.lineTo(10 * s, 9 * s);
    ctx.moveTo(10 * s, -8 * s); ctx.lineTo(-10 * s, 9 * s);
    ctx.stroke();
    ctx.restore();
  }
}

function drawPlaneGroundShadow(ctx, cam, plane) {
  const ground = Math.max(terrainHeightAt(plane.x, plane.z), 0);
  const p = cam.project(plane.x, ground + 1, plane.z, 20);
  const agl = plane.y - ground;
  if (p.depth < 10 || agl > 420) return;
  const fade = Math.max(0.08, 0.4 - agl / 1100);
  ctx.fillStyle = 'rgba(8,40,48,' + fade + ')';
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, Math.max(8, 42 * p.scale), Math.max(3, 11 * p.scale), -plane.bank * 0.5, 0, Math.PI * 2);
  ctx.fill();
}

// -------------------------------------------------------------- the aircraft
// Drawn large, low-centre, three-quarter rear view: red-and-white mail plane
// with banking wings, glass canopy, spinning prop disc and lit nav lights.
function drawPostPlane(ctx, plane, time) {
  const cx = VIEW_W / 2;
  const cy = 478 - plane.pitch * 64;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(plane.bank * 0.82);
  const u = 1.12; // unit scale: wingspan ends up about 560 px
  ctx.scale(u, u);

  // Tailplane and fin first, behind the fuselage.
  ctx.fillStyle = '#f6ead2';
  ctx.beginPath();
  ctx.moveTo(-118, 66); ctx.lineTo(-26, 44); ctx.lineTo(26, 44); ctx.lineTo(118, 66);
  ctx.lineTo(104, 84); ctx.lineTo(-104, 84);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d93a26';
  ctx.fillRect(-118, 66, 26, 15);
  ctx.fillRect(92, 66, 26, 15);
  ctx.beginPath(); // fin with mail stripe
  ctx.moveTo(-6, 52); ctx.lineTo(0, -2); ctx.lineTo(16, 4); ctx.lineTo(20, 52);
  ctx.closePath();
  ctx.fillStyle = '#d93a26'; ctx.fill();
  ctx.fillStyle = '#f6ead2';
  ctx.beginPath();
  ctx.moveTo(-2, 34); ctx.lineTo(2, 10); ctx.lineTo(13, 14); ctx.lineTo(15, 34);
  ctx.closePath(); ctx.fill();

  // Main wings, swept slightly, red tips, aileron hinge lines.
  for (const side of [-1, 1]) {
    const wing = ctx.createLinearGradient(0, -30, 0, 40);
    wing.addColorStop(0, '#fdf6e8');
    wing.addColorStop(1, '#e8d9bc');
    ctx.fillStyle = wing;
    ctx.beginPath();
    ctx.moveTo(side * 24, -34);
    ctx.lineTo(side * 252, -6);
    ctx.lineTo(side * 258, 16);
    ctx.lineTo(side * 30, 34);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(120,90,60,0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#d93a26'; // tip band
    ctx.beginPath();
    ctx.moveTo(side * 214, -13); ctx.lineTo(side * 252, -6);
    ctx.lineTo(side * 258, 16); ctx.lineTo(side * 218, 20);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(120,90,60,0.6)'; // aileron line
    ctx.beginPath();
    ctx.moveTo(side * 150, 6); ctx.lineTo(side * 246, 13);
    ctx.stroke();
    // Wing struts down to the fuselage.
    ctx.strokeStyle = '#8a4a38';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(side * 128, 12); ctx.lineTo(side * 26, 58);
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(side * 170, 8); ctx.lineTo(side * 30, 62);
    ctx.stroke();
  }
  // Registration along the right wing.
  ctx.save();
  ctx.translate(96, 2);
  ctx.rotate(0.055);
  ctx.font = '800 21px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#274b57';
  ctx.textAlign = 'center';
  ctx.fillText('SALT-9', 0, 0);
  ctx.restore();

  // Fixed landing gear with spatted wheels.
  for (const side of [-1, 1]) {
    ctx.strokeStyle = '#4a4a4a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(side * 34, 52); ctx.lineTo(side * 58, 96);
    ctx.stroke();
    ctx.fillStyle = '#d93a26';
    ctx.beginPath();
    ctx.ellipse(side * 60, 100, 13, 19, side * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2c2c2c';
    ctx.beginPath();
    ctx.ellipse(side * 60, 108, 9, 12, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fuselage: tapered body from tail (near) to cowling (far, up-frame).
  const body = ctx.createLinearGradient(-40, 0, 40, 0);
  body.addColorStop(0, '#e3d3b2');
  body.addColorStop(0.5, '#fdf6e8');
  body.addColorStop(1, '#d9c69e');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-17, 78);
  ctx.quadraticCurveTo(-42, 30, -38, -34);
  ctx.quadraticCurveTo(-34, -92, -15, -118);
  ctx.lineTo(15, -118);
  ctx.quadraticCurveTo(34, -92, 38, -34);
  ctx.quadraticCurveTo(42, 30, 17, 78);
  ctx.quadraticCurveTo(0, 90, -17, 78);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(120,90,60,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Red cheatline and mail door.
  ctx.fillStyle = '#d93a26';
  ctx.beginPath();
  ctx.moveTo(-39, 6); ctx.lineTo(39, 6); ctx.lineTo(37, 24); ctx.lineTo(-37, 24);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(90,60,40,0.65)';
  ctx.strokeRect(-24, 30, 30, 34);
  ctx.fillStyle = '#274b57';
  ctx.font = '800 13px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('POST', 14, 52);

  // Canopy glass with pilot silhouette and a sun glint.
  const glass = ctx.createLinearGradient(-20, -96, 22, -40);
  glass.addColorStop(0, '#bfe8ec');
  glass.addColorStop(0.55, '#4d8a96');
  glass.addColorStop(1, '#274b57');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.ellipse(0, -66, 24, 36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#8a4a38';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = 'rgba(30,30,36,0.85)'; // pilot head and shoulders
  ctx.beginPath(); ctx.arc(0, -72, 10, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(0, -50, 15, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(-9, -84, 6, 13, 0.5, 0, Math.PI * 2); ctx.fill();

  // Cowling and spinning propeller disc at the nose.
  ctx.fillStyle = '#d93a26';
  ctx.beginPath();
  ctx.ellipse(0, -122, 21, 15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.translate(0, -128);
  ctx.fillStyle = 'rgba(240,240,235,0.20)';
  ctx.beginPath(); ctx.ellipse(0, 0, 96, 15, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(0, 0, 96, 15, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.rotate(Math.sin(plane.propAngle) * 0.16);
  ctx.fillStyle = 'rgba(44,40,38,0.88)';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(side * 52, 0, 46, 6.5, side * 0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f6c177';
    ctx.beginPath(); ctx.ellipse(side * 92, side * 3, 7, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(44,40,38,0.88)';
  }
  ctx.fillStyle = '#f6ead2';
  ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // Navigation lights: red port, green starboard, white tail, blinking beacon.
  const blink = Math.sin(time * 6) > 0.2;
  glowDot(ctx, -256, 6, 5, '#ff4b3e');
  glowDot(ctx, 256, 6, 5, '#3eff7a');
  if (blink) glowDot(ctx, 6, 6, 4.5, '#ff4b3e');
  ctx.restore();
}

// ---------------------------------------------------------------------- HUD
function drawFlightHud(ctx, game, cam) {
  const { plane, mission, time } = game;
  if (game.screen !== 'title') {
    drawCompassTape(ctx, plane);
    drawObjectiveBanner(ctx, game);
    drawScoreAndMinimap(ctx, game);
    drawObjectiveArrow(ctx, game);
  }
  drawInstrumentPanel(ctx, plane, time);
  if (mission.message && time < mission.messageUntil) {
    ctx.font = '800 30px "Trebuchet MS", Verdana, sans-serif';
    ctx.textAlign = 'center';
    const w = ctx.measureText(mission.message).width + 44;
    ctx.fillStyle = 'rgba(10,38,46,0.82)';
    roundRect(ctx, VIEW_W / 2 - w / 2, 118, w, 48, 12); ctx.fill();
    ctx.strokeStyle = '#ffb340'; ctx.lineWidth = 2;
    roundRect(ctx, VIEW_W / 2 - w / 2, 118, w, 48, 12); ctx.stroke();
    ctx.fillStyle = '#fff6e0';
    ctx.textBaseline = 'middle';
    ctx.fillText(mission.message, VIEW_W / 2, 143);
  }
  if (plane.stalled && game.screen === 'flying') {
    const flash = Math.sin(time * 10) > -0.2;
    if (flash) {
      ctx.font = '900 40px "Trebuchet MS", Verdana, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff4b3e';
      ctx.strokeStyle = 'rgba(60,0,0,0.8)';
      ctx.lineWidth = 6;
      ctx.strokeText('STALL — NOSE DOWN, ADD POWER', VIEW_W / 2, 216);
      ctx.fillText('STALL — NOSE DOWN, ADD POWER', VIEW_W / 2, 216);
    }
  }
  if (plane.fuel < 20 && game.screen === 'flying' && !mission.finished) {
    ctx.font = '800 22px "Trebuchet MS", Verdana, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = Math.sin(time * 6) > 0 ? '#ffb340' : '#ff8a3e';
    ctx.strokeStyle = 'rgba(10,38,46,0.9)';
    ctx.lineWidth = 5;
    ctx.strokeText('LOW FUEL ' + Math.ceil(plane.fuel) + '%', VIEW_W / 2, 258);
    ctx.fillText('LOW FUEL ' + Math.ceil(plane.fuel) + '%', VIEW_W / 2, 258);
  }
  void cam;
}

function drawCompassTape(ctx, plane) {
  const deg = bearingDegrees(plane.heading);
  const cx = VIEW_W / 2, y = 16, w = 470, h = 52;
  ctx.fillStyle = 'rgba(10,38,46,0.78)';
  roundRect(ctx, cx - w / 2, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,138,0.7)'; ctx.lineWidth = 1.6;
  roundRect(ctx, cx - w / 2, y, w, h, 12); ctx.stroke();
  ctx.save();
  ctx.beginPath(); ctx.rect(cx - w / 2 + 6, y, w - 12, h); ctx.clip();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let d = -75; d <= 75; d += 15) {
    const heading = ((Math.round(deg / 15) * 15 + d) % 360 + 360) % 360;
    const x = cx + (d - (deg - Math.round(deg / 15) * 15)) * 3.1;
    const cardinal = heading % 45 === 0;
    ctx.strokeStyle = '#ffe9c4';
    ctx.lineWidth = cardinal ? 2.4 : 1.4;
    ctx.beginPath(); ctx.moveTo(x, y + h - 8); ctx.lineTo(x, y + h - (cardinal ? 22 : 15)); ctx.stroke();
    ctx.font = cardinal ? '800 19px "Trebuchet MS", Verdana, sans-serif' : '700 13px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillStyle = cardinal ? '#ffd98a' : 'rgba(255,240,214,0.75)';
    ctx.fillText(cardinal ? compassName(heading) : String(heading).padStart(3, '0'), x, y + 17);
  }
  ctx.restore();
  // Centre lubber line and big heading readout.
  ctx.fillStyle = '#ffb340';
  ctx.beginPath();
  ctx.moveTo(cx - 9, y + h + 2); ctx.lineTo(cx + 9, y + h + 2); ctx.lineTo(cx, y + h + 15);
  ctx.closePath(); ctx.fill();
  ctx.font = '900 25px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff6e0';
  ctx.strokeStyle = 'rgba(10,38,46,0.9)'; ctx.lineWidth = 5;
  const label = 'HDG ' + String(Math.round(deg)).padStart(3, '0') + '° ' + compassName(deg);
  ctx.strokeText(label, cx, y + h + 36);
  ctx.fillText(label, cx, y + h + 36);
}

function drawObjectiveBanner(ctx, game) {
  const { plane, mission } = game;
  const sortie = SORTIES.find(s => s.id === mission.id);
  const obj = currentObjective(mission, plane);
  const dist = Math.round(Math.hypot(plane.x - obj.x, plane.z - obj.z));
  ctx.fillStyle = 'rgba(10,38,46,0.80)';
  roundRect(ctx, 18, 16, 384, 96, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,138,0.7)'; ctx.lineWidth = 1.6;
  roundRect(ctx, 18, 16, 384, 96, 14); ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = '900 19.5px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#ffb340';
  ctx.fillText('SALTLINE POST · ' + (sortie ? sortie.name : ''), 36, 46);
  ctx.font = '700 20px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#fff6e0';
  ctx.fillText(obj.label, 36, 76);
  ctx.font = '700 17px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#a9efe0';
  ctx.fillText(mission.id === 'free' ? 'Esc for the board · P pause · M mute'
    : 'Target ' + dist + ' m · follow the amber arrow', 36, 100);
}

function drawObjectiveArrow(ctx, game) {
  const { plane, mission } = game;
  if (mission.id === 'free' || mission.finished || game.screen !== 'flying') return;
  const obj = currentObjective(mission, plane);
  let rel = bearingTo(plane.x, plane.z, obj.x, obj.z) - plane.heading;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  const cx = VIEW_W / 2, cy = 182, r = 29;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(10,38,46,0.65)';
  ctx.beginPath(); ctx.arc(0, 0, r + 9, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(rel);
  ctx.fillStyle = '#ffb340';
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(13, 8);
  ctx.lineTo(0, 1);
  ctx.lineTo(-13, 8);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawScoreAndMinimap(ctx, game) {
  const { plane, mission } = game;
  ctx.fillStyle = 'rgba(10,38,46,0.80)';
  roundRect(ctx, VIEW_W - 252, 16, 234, 76, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,138,0.7)'; ctx.lineWidth = 1.6;
  roundRect(ctx, VIEW_W - 252, 16, 234, 76, 14); ctx.stroke();
  ctx.textAlign = 'right';
  ctx.font = '900 27px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#fff6e0';
  ctx.fillText('SCORE ' + mission.score, VIEW_W - 36, 50);
  ctx.font = '700 19px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#a9efe0';
  const extra = mission.id === 'cargo' ? ' · crates ' + mission.cratesLeft : '';
  ctx.fillText('TIME ' + formatTime(mission.elapsed) + extra, VIEW_W - 36, 78);

  // Minimap: islands, salt pans, rings, pads, runway and the plane.
  const mx = VIEW_W - 252, my = 104, mw = 234, mh = 196;
  const toMap = (x, z) => [mx + (x + 3600) / 8200 * mw, my + mh - (z + 2600) / 7600 * mh];
  ctx.fillStyle = 'rgba(13,74,88,0.88)';
  roundRect(ctx, mx, my, mw, mh, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,138,0.7)';
  roundRect(ctx, mx, my, mw, mh, 14); ctx.stroke();
  ctx.save();
  roundRect(ctx, mx, my, mw, mh, 14); ctx.clip();
  const s = WORLD.saltField;
  const [sx0, sy1] = toMap(s.x0, s.z0), [sx1, sy0] = toMap(s.x1, s.z1);
  ctx.fillStyle = 'rgba(127,227,212,0.75)';
  ctx.fillRect(sx0, sy0, sx1 - sx0, sy1 - sy0);
  for (const island of [WORLD.homeIsland, WORLD.volcano, WORLD.village, WORLD.lighthouseRock]) {
    const [ix, iy] = toMap(island.x, island.z);
    ctx.fillStyle = island === WORLD.volcano ? '#8a6a4a' : '#6fae5e';
    ctx.beginPath(); ctx.arc(ix, iy, island.radius / 8200 * mw, 0, Math.PI * 2); ctx.fill();
  }
  const [rx, ry0] = toMap(0, -490), [, ry1] = toMap(0, 490);
  ctx.strokeStyle = '#f7f3e2'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(rx, ry0); ctx.lineTo(rx, ry1); ctx.stroke();
  POST_RINGS.forEach((ring, i) => {
    const [px, py] = toMap(ring.x, ring.z);
    ctx.fillStyle = i === mission.ringIndex && mission.id === 'rings' ? '#ffb340' : 'rgba(255,255,255,0.8)';
    ctx.beginPath(); ctx.arc(px, py, i === mission.ringIndex ? 5 : 3, 0, Math.PI * 2); ctx.fill();
  });
  CARGO_PADS.forEach((pad, i) => {
    const [px, py] = toMap(pad.x, pad.z);
    ctx.fillStyle = i === mission.padIndex && mission.id === 'cargo' ? '#ffb340' : '#e8452c';
    ctx.fillRect(px - 3.5, py - 3.5, 7, 7);
  });
  const [px, py] = toMap(plane.x, plane.z);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(plane.heading);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#d93a26'; ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.restore();
  ctx.font = '800 13px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffe9c4';
  ctx.fillText('N ↑  SALTLINE CHART', mx + 12, my + 20);
}

function drawInstrumentPanel(ctx, plane, time) {
  const y = PANEL_Y, h = VIEW_H - PANEL_Y - 10;
  const panel = ctx.createLinearGradient(0, y, 0, y + h);
  panel.addColorStop(0, 'rgba(16,44,54,0.94)');
  panel.addColorStop(1, 'rgba(8,28,36,0.97)');
  ctx.fillStyle = panel;
  roundRect(ctx, 14, y, VIEW_W - 28, h, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,138,0.75)'; ctx.lineWidth = 2;
  roundRect(ctx, 14, y, VIEW_W - 28, h, 18); ctx.stroke();

  const altFt = Math.round(plane.y * 3.28084);
  const spdKt = Math.round(plane.speed * KNOTS);
  const hdg = Math.round(bearingDegrees(plane.heading));
  drawGauge(ctx, 112, y + h / 2, 52, 'ALT', String(altFt), 'ft', plane.y / 700,
    plane.y < 60 ? '#ffb340' : '#7fe3d4');
  drawGauge(ctx, 252, y + h / 2, 52, 'SPD', String(spdKt), 'kt', plane.speed / 110,
    plane.speed < STALL_SPEED + 4 ? '#ff4b3e' : '#7fe3d4');
  drawGauge(ctx, 392, y + h / 2, 52, 'HDG', String(hdg).padStart(3, '0') + '°', compassName(hdg),
    hdg / 360, '#ffd98a');
  drawAttitudeBall(ctx, 522, y + h / 2, 46, plane);
  const vsFpm = Math.round(plane.verticalSpeed * 196.85);
  ctx.textAlign = 'center';
  ctx.font = '800 15px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#a9efe0';
  ctx.fillText('VERT SPEED', 640, y + 34);
  ctx.font = '900 30px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = vsFpm < -700 ? '#ffb340' : '#fff6e0';
  ctx.fillText((vsFpm > 0 ? '+' : '') + vsFpm, 640, y + 70);
  ctx.font = '700 15px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#a9efe0';
  ctx.fillText('ft/min · AGL ' + Math.max(0, Math.round(altitudeAboveGround(plane))) + ' m', 640, y + 96);

  drawBarGauge(ctx, 760, y + 22, 210, 'FUEL', plane.fuel, plane.fuel < 20 ? '#ff4b3e' : '#ffb340');
  drawBarGauge(ctx, 760, y + 62, 210, 'HULL', plane.hull, plane.hull < 40 ? '#ff4b3e' : '#7fe3d4');
  drawBarGauge(ctx, 1010, y + 22, 210, 'THROTTLE', plane.throttle * 100, '#ff8a3e');
  ctx.textAlign = 'left';
  ctx.font = '700 15.5px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = 'rgba(255,240,214,0.88)';
  ctx.fillText('W/S pitch · A/D bank · R/F throttle', 1010, y + 84);
  ctx.fillText('SPACE drop · P pause · M mute' + (Math.sin(time * 2) > 0 ? '' : ''), 1010, y + 106);
}

function drawGauge(ctx, cx, cy, r, label, value, unit, frac, colour) {
  ctx.fillStyle = '#0a222b';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,138,0.85)'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
    ctx.strokeStyle = 'rgba(255,240,214,0.65)';
    ctx.lineWidth = i % 5 === 0 ? 2.4 : 1.3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 9), cy + Math.sin(a) * (r - 9));
    ctx.lineTo(cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3));
    ctx.stroke();
  }
  const needleA = Math.PI * 0.75 + Math.min(1, Math.max(0, frac)) * Math.PI * 1.5;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(needleA) * (r - 14), cy + Math.sin(needleA) * (r - 14));
  ctx.stroke();
  ctx.fillStyle = '#f6ead2';
  ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2); ctx.fill();
  ctx.textAlign = 'center';
  ctx.font = '800 14px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#a9efe0';
  ctx.fillText(label, cx, cy - r + 17);
  ctx.font = '900 27px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#fff6e0';
  ctx.fillText(value, cx, cy + r - 16);
  ctx.font = '700 13px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = colour;
  ctx.fillText(unit, cx + r - 25, cy - r + 17);
}

function drawAttitudeBall(ctx, cx, cy, r, plane) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-plane.bank);
  const pitchPx = plane.pitch * 64;
  ctx.fillStyle = '#4d9db0';
  ctx.fillRect(-r - 8, -r - 8 + pitchPx, (r + 8) * 2, r + 8);
  ctx.fillStyle = '#8a6a4a';
  ctx.fillRect(-r - 8, pitchPx, (r + 8) * 2, r + 8);
  ctx.strokeStyle = '#fff6e0'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(-r, pitchPx); ctx.lineTo(r, pitchPx); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,217,138,0.85)'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = '#ffb340'; ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx - 30, cy); ctx.lineTo(cx - 10, cy); ctx.lineTo(cx, cy + 7);
  ctx.lineTo(cx + 10, cy); ctx.lineTo(cx + 30, cy);
  ctx.stroke();
  ctx.font = '800 13px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#a9efe0';
  ctx.fillText('ATT', cx, cy - r + 15);
}

function drawBarGauge(ctx, x, y, w, label, percent, colour) {
  ctx.textAlign = 'left';
  ctx.font = '800 15px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#a9efe0';
  ctx.fillText(label, x, y + 4);
  ctx.textAlign = 'right';
  ctx.font = '900 19px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#fff6e0';
  ctx.fillText(Math.round(percent) + '%', x + w, y + 4);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  roundRect(ctx, x, y + 10, w, 13, 6); ctx.fill();
  ctx.fillStyle = colour;
  const fillW = Math.max(0, Math.min(1, percent / 100)) * w;
  if (fillW > 4) { roundRect(ctx, x, y + 10, fillW, 13, 6); ctx.fill(); }
  ctx.strokeStyle = 'rgba(255,217,138,0.5)'; ctx.lineWidth = 1.2;
  roundRect(ctx, x, y + 10, w, 13, 6); ctx.stroke();
}

// ------------------------------------------------------------------- screens
function drawTitleScreen(ctx, game) {
  ctx.fillStyle = 'rgba(8,32,42,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const x = 56, y = 44, w = 640, h = 512;
  ctx.fillStyle = 'rgba(10,40,50,0.92)';
  roundRect(ctx, x, y, w, h, 22); ctx.fill();
  ctx.strokeStyle = '#ffb340'; ctx.lineWidth = 3;
  roundRect(ctx, x, y, w, h, 22); ctx.stroke();
  ctx.textAlign = 'left';
  ctx.font = '900 58px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#fff6e0';
  ctx.fillText('SALTLINE POST', x + 36, y + 72);
  ctx.font = '800 22px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#ffb340';
  ctx.fillText('9 rings · 3 sorties · one runway home', x + 38, y + 106);
  ctx.font = '600 18px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#d8f2ea';
  ctx.fillText('Mail pilot over turquoise salt terraces and a smoking volcano.', x + 38, y + 136);
  SORTIES.forEach((sortie, i) => {
    const cy = y + 162 + i * 72;
    const selected = i === game.selected;
    ctx.fillStyle = selected ? 'rgba(255,179,64,0.22)' : 'rgba(255,255,255,0.06)';
    roundRect(ctx, x + 28, cy, w - 56, 62, 12); ctx.fill();
    ctx.strokeStyle = selected ? '#ffb340' : 'rgba(255,217,138,0.35)';
    ctx.lineWidth = selected ? 2.6 : 1.4;
    roundRect(ctx, x + 28, cy, w - 56, 62, 12); ctx.stroke();
    ctx.font = '900 23px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillStyle = selected ? '#ffd98a' : '#fff6e0';
    ctx.fillText(sortie.name, x + 48, cy + 27);
    const best = game.best[sortie.id];
    if (best) {
      ctx.textAlign = 'right';
      ctx.font = '800 17px "Trebuchet MS", Verdana, sans-serif';
      ctx.fillStyle = '#7fe3d4';
      ctx.fillText('BEST ' + best.score + ' · ' + best.grade, x + w - 48, cy + 27);
      ctx.textAlign = 'left';
    }
    ctx.font = '600 16.5px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillStyle = '#cfe8e2';
    ctx.fillText(sortie.tagline, x + 48, cy + 51);
  });
  ctx.font = '800 19px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#fff6e0';
  ctx.fillText('↑↓ choose · ENTER fly · WASD + R/F throttle · SPACE drop', x + 38, y + h - 22);
}

function drawEndScreen(ctx, game) {
  const { mission } = game;
  ctx.fillStyle = 'rgba(8,32,42,0.52)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const w = 680, h = 330, x = (VIEW_W - w) / 2, y = 130;
  ctx.fillStyle = 'rgba(10,40,50,0.94)';
  roundRect(ctx, x, y, w, h, 22); ctx.fill();
  ctx.strokeStyle = mission.won ? '#7fe3d4' : '#ff8a3e';
  ctx.lineWidth = 3;
  roundRect(ctx, x, y, w, h, 22); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.font = '900 44px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#fff6e0';
  ctx.fillText(mission.headline, VIEW_W / 2, y + 74);
  // Big grade stamp, like the one on a delivered letter.
  ctx.save();
  ctx.translate(VIEW_W / 2, y + 168);
  ctx.rotate(-0.06);
  ctx.strokeStyle = mission.won ? '#ffb340' : '#ff8a3e';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(0, 0, 56, 0, Math.PI * 2); ctx.stroke();
  ctx.font = '900 72px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = mission.won ? '#ffb340' : '#ff8a3e';
  ctx.fillText(mission.grade, 0, 26);
  ctx.restore();
  ctx.font = '700 21px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#d8f2ea';
  ctx.fillText(mission.detail, VIEW_W / 2, y + 262);
  ctx.font = '800 19px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#fff6e0';
  ctx.fillText('Score ' + mission.score + ' · Time ' + formatTime(mission.elapsed) +
    ' · ENTER fly again · ESC board', VIEW_W / 2, y + 300);
}

function drawPauseScreen(ctx) {
  ctx.fillStyle = 'rgba(8,32,42,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.font = '900 54px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#fff6e0';
  ctx.fillText('PAUSED — HOLDING PATTERN', VIEW_W / 2, 330);
  ctx.font = '700 22px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#a9efe0';
  ctx.fillText('P resume · ESC back to the board', VIEW_W / 2, 372);
}
