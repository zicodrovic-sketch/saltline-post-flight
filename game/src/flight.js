// flight.js — how the post plane flies: throttle and airspeed, pitch and bank,
// lift and the stall, fuel burn, wind drift, terrain contact, hull damage and
// what counts as a landing. Missions read this state; they never move it.

import { WORLD, terrainHeightAt, isOverRunway, windAt } from './world.js';

export const STALL_SPEED = 27;      // m/s, about 52 knots on the gauge
export const MAX_SPEED = 96;        // m/s at full throttle, level
export const KNOTS = 1.94384;

export function createFlightState(start) {
  return {
    x: start.x, y: start.y, z: start.z,
    heading: start.heading ?? 0,
    pitch: 0,            // radians, + nose up
    bank: 0,             // radians, + right wing down
    speed: start.speed ?? 52,
    throttle: start.throttle ?? 0.62,
    verticalSpeed: 0,
    fuel: start.fuel ?? 100,   // percent
    hull: 100,                 // percent
    stalled: false,
    onGround: false,
    crashed: false,
    crashReason: '',
    landed: false,
    landingQuality: null,      // filled by judgeLandingTouchdown
    propAngle: 0,
    shake: 0,                  // camera shake energy from bumps and gusts
    lastTouchdown: null,
  };
}

// controls: { pitch: -1..1, roll: -1..1, throttleDelta: -1..1 }
export function stepFlightPhysics(plane, controls, timeSeconds, dt) {
  if (plane.crashed) { plane.speed = Math.max(0, plane.speed - 30 * dt); plane.propAngle += plane.speed * dt * 0.4; return; }

  // Throttle lever moves at a human pace; the engine spools behind it.
  plane.throttle = clamp01(plane.throttle + controls.throttleDelta * 0.55 * dt);
  const fuelFlow = plane.fuel > 0 ? plane.throttle : 0;
  plane.fuel = Math.max(0, plane.fuel - dt * (0.10 + fuelFlow * 0.34));

  // Stick: pitch answers slower when slow, bank answers always but turns less.
  const authority = 0.45 + 0.55 * Math.min(1, plane.speed / 55);
  const targetPitch = controls.pitch * 0.42;
  plane.pitch += (targetPitch - plane.pitch) * Math.min(1, dt * 2.6 * authority);
  const targetBank = controls.roll * 0.95;
  plane.bank += (targetBank - plane.bank) * Math.min(1, dt * 3.2);

  // Airspeed chases throttle, trades against climb, and drags in a hard bank.
  const cruise = 16 + fuelFlow * (MAX_SPEED - 16);
  plane.speed += (cruise - plane.speed) * dt * 0.22;
  plane.speed -= Math.sin(plane.pitch) * 21 * dt;              // climbing costs speed
  plane.speed -= Math.abs(Math.sin(plane.bank)) * 3.2 * dt;    // turning costs speed
  plane.speed = Math.max(6, Math.min(118, plane.speed));

  // The stall: below flying speed the nose drops and the wing stops holding.
  plane.stalled = plane.speed < STALL_SPEED && !plane.onGround;
  let sink = 0;
  if (plane.stalled) {
    plane.pitch += (-0.38 - plane.pitch) * Math.min(1, dt * 1.8);
    sink = (STALL_SPEED - plane.speed) * 0.55;
    plane.shake = Math.min(1, plane.shake + dt * 2.2);
  }

  // Turn rate from bank, gentler at speed so fast flight needs planning.
  if (!plane.onGround) {
    const turnRate = Math.tan(plane.bank) * 9.81 / Math.max(24, plane.speed);
    plane.heading += turnRate * dt * 1.55;
  }

  const wind = windAt(timeSeconds);
  const groundSpeed = plane.speed * Math.cos(plane.pitch);
  plane.verticalSpeed = Math.sin(plane.pitch) * plane.speed - sink;
  plane.x += (Math.sin(plane.heading) * groundSpeed + wind.x * 0.35) * dt;
  plane.z += (Math.cos(plane.heading) * groundSpeed + wind.z * 0.35) * dt;
  plane.y += plane.verticalSpeed * dt;
  if (plane.y > WORLD.softCeiling) { plane.y = WORLD.softCeiling; plane.pitch = Math.min(plane.pitch, 0); }
  plane.propAngle += dt * (6 + fuelFlow * 46);
  plane.shake = Math.max(0, plane.shake - dt * 1.6);
  if (Math.abs(wind.gust) > 2.6 && !plane.onGround) plane.shake = Math.min(0.7, plane.shake + dt * 0.5);

  resolveTerrainContact(plane, dt);
}

function resolveTerrainContact(plane, dt) {
  const ground = Math.max(terrainHeightAt(plane.x, plane.z), 0);
  const clearance = plane.y - ground;
  if (clearance > 2.2) { plane.onGround = false; plane.landed = false; return; }

  const descent = -plane.verticalSpeed;
  const overStrip = isOverRunway(plane.x, plane.z);
  if (!plane.onGround) {
    plane.lastTouchdown = {
      descent, speed: plane.speed, bank: Math.abs(plane.bank),
      centrelineOffset: Math.abs(plane.x - WORLD.runway.x),
      headingError: headingErrorToRunway(plane.heading), overStrip,
    };
  }
  // Gentle arrival on the strip (or a slow belly-slide on flat salt) rolls out.
  const gentle = descent < 6.5 && Math.abs(plane.bank) < 0.42;
  if (gentle && (overStrip || (ground > 2 && plane.speed < 44))) {
    if (!plane.onGround && descent > 3.4) damageHull(plane, (descent - 3.4) * 7, 'hard arrival');
    plane.onGround = true;
    plane.y = ground + 2.2;
    plane.verticalSpeed = 0;
    plane.pitch *= 0.6;
    plane.bank *= Math.max(0, 1 - dt * 4);
    plane.speed = Math.max(0, plane.speed - dt * (plane.throttle > 0.55 ? -6 : 13));
    if (overStrip && plane.speed < 9) {
      plane.landed = true;
      plane.landingQuality = judgeLandingTouchdown(plane.lastTouchdown);
    }
    // Rolling off the strip end at speed still bends things.
    if (!overStrip && ground <= 0.5) crashPlane(plane, 'rolled into the sea');
    return;
  }
  if (ground <= 0.5) crashPlane(plane, descent > 9 ? 'ditched hard in the sea' : 'ditched in the sea');
  else if (descent > 11 || Math.abs(plane.bank) > 0.85) crashPlane(plane, 'flew into the island');
  else {
    damageHull(plane, 16 + descent * 2, 'bounced off the terrain');
    plane.y = ground + 7;
    plane.pitch = Math.max(plane.pitch, 0.12);
    plane.speed *= 0.82;
  }
}

export function headingErrorToRunway(heading) {
  // Runway runs north-south; either direction is a legal arrival.
  let d = Math.abs(((heading % Math.PI) + Math.PI) % Math.PI);
  return Math.min(d, Math.PI - d);
}

// Grade a touchdown on speed, descent, alignment and centreline: the three
// numbers a pilot actually argues about in the hangar afterwards.
export function judgeLandingTouchdown(touch) {
  if (!touch || !touch.overStrip) return { grade: '—', score: 0, notes: ['not on the strip'] };
  const notes = [];
  let score = 100;
  const speedPenalty = Math.max(0, touch.speed - 40) * 1.1;
  if (speedPenalty > 6) notes.push('fast over the fence');
  score -= speedPenalty;
  const descentPenalty = Math.max(0, touch.descent - 2.2) * 9;
  if (descentPenalty > 8) notes.push('firm arrival');
  score -= descentPenalty;
  const alignPenalty = touch.headingError * 90;
  if (alignPenalty > 8) notes.push('not aligned with the strip');
  score -= alignPenalty;
  const centrePenalty = Math.max(0, touch.centrelineOffset - 8) * 0.9;
  if (centrePenalty > 6) notes.push('off the centreline');
  score -= centrePenalty;
  if (notes.length === 0) notes.push('greased it on');
  score = Math.max(0, Math.round(score));
  const grade = score >= 88 ? 'S' : score >= 74 ? 'A' : score >= 58 ? 'B' : score >= 40 ? 'C' : 'D';
  return { grade, score, notes };
}

export function damageHull(plane, amount, why) {
  plane.hull = Math.max(0, plane.hull - amount);
  plane.shake = 1;
  if (plane.hull <= 0) crashPlane(plane, 'the airframe gave up (' + why + ')');
}
export function crashPlane(plane, reason) {
  if (plane.crashed) return;
  plane.crashed = true;
  plane.crashReason = reason;
  plane.hull = Math.min(plane.hull, 12);
  plane.shake = 1;
}
function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

export function altitudeAboveGround(plane) {
  return plane.y - Math.max(terrainHeightAt(plane.x, plane.z), 0);
}
