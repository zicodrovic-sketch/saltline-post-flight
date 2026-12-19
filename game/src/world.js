// world.js — the Saltline archipelago: terrain heights and colours, the salt
// terraces, volcano island, fishing village, lighthouse rock, home runway,
// post rings and cargo pads. Pure data + geography; no drawing, no physics.
// Coordinates: x = metres east, z = metres north, y = metres above the sea.
// Heading 0 faces north (+z), heading PI/2 faces east (+x).

export const WORLD = {
  seaLevel: 0,
  softCeiling: 900,
  homeIsland: { x: 0, z: 0, radius: 1050, height: 14 },
  volcano: { x: -2700, z: 3600, radius: 1250, height: 460 },
  village: { x: 2500, z: 2700, radius: 780, height: 34 },
  lighthouseRock: { x: 1650, z: -1500, radius: 330, height: 26 },
  saltField: { x0: 700, x1: 4300, z0: -600, z1: 2400, pan: 300 },
  runway: { x: 0, z: 0, heading: 0, length: 980, width: 64, elevation: 14 },
};

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function smoothstep(a, b, v) {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
function islandBump(x, z, island, flatTop) {
  const d = Math.hypot(x - island.x, z - island.z) / island.radius;
  if (d >= 1) return 0;
  const cone = Math.pow(1 - d, flatTop ? 0.55 : 1.6);
  return island.height * (flatTop ? Math.min(1, cone * 1.7) : cone);
}

// Deterministic hash so salt pans, houses and clouds never shuffle between frames.
export function hash2(a, b) {
  let h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

export function terrainHeightAt(x, z) {
  let h = -3; // open sea floor just under the surface
  h = Math.max(h, islandBump(x, z, WORLD.homeIsland, true));
  h = Math.max(h, islandBump(x, z, WORLD.volcano, false));
  h = Math.max(h, islandBump(x, z, WORLD.village, true));
  h = Math.max(h, islandBump(x, z, WORLD.lighthouseRock, true));
  // Salt terraces: a stepped shelf of pans east of home island.
  const s = WORLD.saltField;
  const inX = smoothstep(s.x0 - 260, s.x0 + 160, x) * (1 - smoothstep(s.x1 - 160, s.x1 + 300, x));
  const inZ = smoothstep(s.z0 - 260, s.z0 + 160, z) * (1 - smoothstep(s.z1 - 160, s.z1 + 300, z));
  const shelf = inX * inZ;
  if (shelf > 0) {
    const terrace = Math.floor((x - s.x0) / s.pan) % 3;
    h = Math.max(h, shelf * (7 + terrace * 2.2));
  }
  // Gentle undulation on land so the mesh catches the evening light.
  if (h > 2) h += Math.sin(x * 0.004) * Math.cos(z * 0.0035) * 2.4;
  // The runway strip is graded flat whatever the island does around it.
  const r = WORLD.runway;
  if (Math.abs(x - r.x) < r.width * 1.5 && Math.abs(z - r.z) < r.length * 0.62) {
    h = r.elevation;
  }
  return h;
}

const SALT_PALETTE = ['#7fe3d4', '#a9efe0', '#5fd3c8', '#eafaf2', '#f6d9c8', '#8fe0d8', '#c9f2e4'];
const SEA_PALETTE = ['#17707e', '#1a7d8a', '#146673', '#1e8a93'];

export function terrainColourAt(x, z, h) {
  const s = WORLD.saltField;
  if (h <= 0.5) {
    const cell = Math.floor(x / 420) + Math.floor(z / 420) * 7;
    return SEA_PALETTE[Math.abs(cell) % SEA_PALETTE.length];
  }
  const onSalt = x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1 && h < 20;
  if (onSalt) {
    const px = Math.floor((x - s.x0) / s.pan);
    const pz = Math.floor((z - s.z0) / s.pan);
    return SALT_PALETTE[Math.floor(hash2(px, pz) * SALT_PALETTE.length)];
  }
  const dVolcano = Math.hypot(x - WORLD.volcano.x, z - WORLD.volcano.z);
  if (dVolcano < WORLD.volcano.radius) {
    if (h > 330) return '#5b4a44';       // ash cap
    if (h > 210) return '#7a5a48';       // scorched slope
    if (h > 90) return '#8a6a4a';        // dry scrub
    return '#5f8a52';                    // green skirt
  }
  if (h < 4) return '#f2dfae';           // beach sand
  if (h < 22) return hash2(Math.floor(x / 300), Math.floor(z / 300)) > 0.5 ? '#6fae5e' : '#7fbc68';
  return '#5d9a54';
}

export function isOverRunway(x, z) {
  const r = WORLD.runway;
  return Math.abs(x - r.x) <= r.width / 2 && Math.abs(z - r.z) <= r.length / 2;
}
export function distanceToRunwayCentre(x, z) {
  return Math.hypot(x - WORLD.runway.x, z - WORLD.runway.z);
}

// The 9 post rings: a circuit out over the pans, round the volcano shoulder,
// past the village and home. y is ring centre altitude.
export const POST_RINGS = [
  { x: 500, y: 150, z: 950 },
  { x: 1500, y: 170, z: 1500 },
  { x: 2500, y: 140, z: 1100 },
  { x: 3200, y: 200, z: 2100 },
  { x: 2100, y: 240, z: 3200 },
  { x: 600, y: 280, z: 3900 },
  { x: -1100, y: 330, z: 4200 },
  { x: -2300, y: 300, z: 2600 },
  { x: -900, y: 190, z: 1100 },
];
export const RING_RADIUS = 58;

// Cargo pads on five different shores; radius is the scoring circle.
export const CARGO_PADS = [
  { name: 'Village Pier', x: 2500, z: 2350, radius: 105 },
  { name: 'Salt Works', x: 1900, z: 600, radius: 105 },
  { name: 'Lighthouse Rock', x: 1650, z: -1500, radius: 95 },
  { name: 'Volcano Foot', x: -1750, z: 3000, radius: 110 },
  { name: 'Home Apron', x: 260, z: -320, radius: 100 },
];

// Landmarks the renderer raises from the mesh: houses, lighthouse, salt piles,
// palms and moored boats. Generated once, deterministically.
export function buildLandmarks() {
  const marks = [];
  marks.push({ kind: 'lighthouse', x: WORLD.lighthouseRock.x, z: WORLD.lighthouseRock.z, h: 74 });
  marks.push({ kind: 'hangar', x: 150, z: 330, h: 26 });
  marks.push({ kind: 'tower', x: -140, z: 430, h: 44 });
  marks.push({ kind: 'windsock', x: 90, z: -430, h: 18 });
  for (let i = 0; i < 26; i++) { // fishing village houses
    const a = hash2(i, 11) * Math.PI * 2, d = 90 + hash2(i, 12) * 430;
    marks.push({ kind: 'house', x: WORLD.village.x + Math.cos(a) * d, z: WORLD.village.z + Math.sin(a) * d,
      h: 16 + hash2(i, 13) * 12, tone: hash2(i, 14) });
  }
  for (let i = 0; i < 14; i++) { // home island cottages
    const a = hash2(i, 21) * Math.PI * 2, d = 320 + hash2(i, 22) * 520;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.abs(x) < 190) continue; // keep the runway clear
    marks.push({ kind: 'house', x, z, h: 14 + hash2(i, 23) * 10, tone: hash2(i, 24) });
  }
  for (let i = 0; i < 18; i++) { // white salt piles on the pans
    const s = WORLD.saltField;
    marks.push({ kind: 'saltpile', x: s.x0 + 200 + hash2(i, 31) * (s.x1 - s.x0 - 400),
      z: s.z0 + 200 + hash2(i, 32) * (s.z1 - s.z0 - 400), h: 15 + hash2(i, 33) * 10 });
  }
  for (let i = 0; i < 40; i++) { // palms on the green islands
    const host = i % 3 === 0 ? WORLD.village : WORLD.homeIsland;
    const a = hash2(i, 41) * Math.PI * 2, d = host.radius * (0.45 + hash2(i, 42) * 0.45);
    const x = host.x + Math.cos(a) * d, z = host.z + Math.sin(a) * d;
    if (Math.abs(x) < 170 && Math.abs(z) < 640) continue;
    marks.push({ kind: 'palm', x, z, h: 20 + hash2(i, 43) * 10, lean: hash2(i, 44) - 0.5 });
  }
  for (let i = 0; i < 7; i++) { // moored boats
    marks.push({ kind: 'boat', x: 400 + hash2(i, 51) * 2600, z: -900 + hash2(i, 52) * 700,
      h: 9, tone: hash2(i, 53) });
  }
  return marks;
}

// Evening wind: a steady sea breeze plus slow gusts, in m/s toward +x/+z.
export function windAt(timeSeconds) {
  const gust = Math.sin(timeSeconds * 0.35) * 2.2 + Math.sin(timeSeconds * 0.13 + 2) * 1.6;
  return { x: 3.2 + gust, z: 1.1 + Math.cos(timeSeconds * 0.21) * 1.2, gust };
}

export function bearingDegrees(headingRad) {
  return ((headingRad * 180 / Math.PI) % 360 + 360) % 360;
}
export function bearingTo(fromX, fromZ, toX, toZ) {
  return Math.atan2(toX - fromX, toZ - fromZ);
}
export function compassName(deg) {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return names[Math.round(deg / 45) % 8];
}
