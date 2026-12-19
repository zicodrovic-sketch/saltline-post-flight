// main.js — Saltline Post entry point: keyboard and mouse input, the game
// loop, screen flow (board, flying, ended), sound triggers, and deterministic
// screenshot staging via ?shot=cover|title|cargo|landing&seed=1. The staging
// only places the real plane in the real world; every pixel is the game.

import { buildLandmarks, POST_RINGS, CARGO_PADS } from './world.js';
import { createFlightState, stepFlightPhysics } from './flight.js';
import { SORTIES, createMission, updateMission, dropCargoCrate, loadBestScores, saveBestScore } from './missions.js';
import { renderFrame, resetCamera, VIEW_W, VIEW_H } from './render.js';
import { initAudioOnFirstGesture, updateEngineSound, playRingChime, playCrateHit,
  playCrateMiss, playThud, playStallWarning, playWinFanfare, playLoseTone, toggleMute } from './audio.js';

const canvas = document.getElementById('sky');
const ctx = canvas.getContext('2d');
canvas.width = VIEW_W;
canvas.height = VIEW_H;

const game = {
  screen: 'title',          // 'title' | 'flying' | 'ended'
  selected: 0,
  sortieIndex: 0,
  plane: createFlightState(SORTIES[0].start),
  mission: createMission('rings'),
  landmarks: buildLandmarks(),
  best: loadBestScores(),
  time: 0,
  paused: false,
  shotMode: null,
  stallBeepAt: 0,
  endTimer: 0,
};

const keys = new Set();
const mouse = { down: false, x: 0, y: 0 };

function startSortie(index) {
  game.sortieIndex = index;
  game.selected = index;
  const sortie = SORTIES[index];
  game.plane = createFlightState(sortie.start);
  game.mission = createMission(sortie.id);
  game.screen = 'flying';
  game.paused = false;
  game.endTimer = 0;
  resetCamera(game.plane.heading);
}

function backToBoard() {
  game.screen = 'title';
  game.paused = false;
  // The board backdrop keeps flying the ring circuit, gently.
  game.plane = createFlightState({ x: 150, y: 150, z: 560, heading: 0.72, speed: 54, throttle: 0.64, fuel: 100 });
  game.mission = createMission('rings');
  resetCamera(game.plane.heading);
}

function readControls() {
  const pitch = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0)
    - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const roll = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0)
    - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  let throttleDelta = (keys.has('KeyR') || keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1 : 0)
    - (keys.has('KeyF') || keys.has('ControlLeft') || keys.has('ControlRight') ? 1 : 0);
  let mousePitch = 0, mouseRoll = 0;
  if (mouse.down && game.screen === 'flying') {
    const rect = canvas.getBoundingClientRect();
    mouseRoll = clamp(((mouse.x - rect.left) / rect.width - 0.5) * 2.4, -1, 1);
    mousePitch = clamp((0.5 - (mouse.y - rect.top) / rect.height) * 2.2, -1, 1);
  }
  return {
    pitch: clamp(pitch + mousePitch, -1, 1),
    roll: clamp(roll + mouseRoll, -1, 1),
    throttleDelta,
  };
}
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

function handleMissionEvents(events) {
  for (const event of events) {
    if (event === 'ring') playRingChime();
    else if (event === 'crate-hit') { playCrateHit(); playThud(); }
    else if (event === 'crate-miss') { playCrateMiss(); playThud(); }
    else if (event === 'win') playWinFanfare();
    else if (event === 'lose') { playThud(); playLoseTone(); }
  }
}

function stepGame(dt) {
  game.time += dt;
  if (game.screen === 'title') {
    // Attract mode: autopilot banks gently around the salt pans.
    const controls = { pitch: Math.sin(game.time * 0.24) * 0.35, roll: Math.sin(game.time * 0.11) * 0.55, throttleDelta: 0 };
    stepFlightPhysics(game.plane, controls, game.time, dt);
    if (game.plane.y < 110) game.plane.y = 110;
    game.plane.fuel = 100;
    return;
  }
  if (game.paused) return;
  const controls = game.screen === 'flying' ? readControls() : { pitch: 0, roll: 0, throttleDelta: 0 };
  const hullBefore = game.plane.hull;
  stepFlightPhysics(game.plane, controls, game.time, dt);
  if (game.plane.hull < hullBefore - 1) playThud();
  if (game.plane.stalled && game.time > game.stallBeepAt) {
    playStallWarning();
    game.stallBeepAt = game.time + 0.85;
  }
  const events = updateMission(game.mission, game.plane, game.time, dt);
  handleMissionEvents(events);
  if (game.mission.finished && game.screen === 'flying') {
    game.endTimer += dt;
    if (game.endTimer > 1.1) {
      game.screen = 'ended';
      game.best = saveBestScore(game.mission.id, game.mission.score, game.mission.grade);
    }
  }
  updateEngineSound(game.plane.throttle, game.plane.speed, game.screen === 'flying');
}

let lastTimestamp = performance.now();
function frameLoop(now) {
  const dt = Math.min(0.05, (now - lastTimestamp) / 1000);
  lastTimestamp = now;
  if (!game.shotMode) stepGame(dt);
  renderFrame(ctx, game);
  requestAnimationFrame(frameLoop);
}

// ------------------------------------------------------------ screenshot set
// Deterministic staging for the dossier screenshots: same world, same plane,
// same renderer — just placed where each sortie reads best.
function stageScreenshot(shot) {
  game.shotMode = shot;
  game.time = 42;
  if (shot === 'title') {
    backToBoard();
    game.plane.bank = 0.34;
    game.plane.pitch = 0.05;
    game.selected = 0;
  } else if (shot === 'cargo') {
    startSortie(1);
    // On final to Village Pier with a crate already falling under its canopy.
    const pad = CARGO_PADS[0];
    game.plane = createFlightState({ x: pad.x - 540, y: 168, z: pad.z - 820, heading: 0.88, speed: 50, throttle: 0.58, fuel: 86 });
    game.plane.bank = -0.2;
    game.plane.verticalSpeed = -0.9;
    game.mission.cratesLeft = 6;
    game.mission.cratesDelivered = 2;
    game.mission.padIndex = 0;
    game.mission.score = 2450;
    game.mission.elapsed = 74;
    game.mission.fallingCrates.push({
      x: pad.x - 215, y: 112, z: pad.z - 330, vx: 26, vy: -15, vz: 34, spin: 1.2, settled: false, hitPad: false,
    });
    game.mission.message = 'Crate away! Lead the wind…';
    game.mission.messageUntil = game.time + 30;
    resetCamera(game.plane.heading);
  } else if (shot === 'landing') {
    startSortie(2);
    // Short final: runway ahead, threshold lights lit, fuel low, on slope.
    game.plane = createFlightState({ x: 175, y: 82, z: -980, heading: -0.11, speed: 40, throttle: 0.34, fuel: 9 });
    game.plane.pitch = -0.07;
    game.plane.bank = 0.06;
    game.plane.verticalSpeed = -2.6;
    game.mission.elapsed = 96;
    game.mission.message = 'Short final — correcting to centreline';
    game.mission.messageUntil = game.time + 30;
    resetCamera(game.plane.heading);
  } else { // cover: banking toward Ring 1 over the salt terraces
    startSortie(0);
    const ring = POST_RINGS[0];
    game.plane = createFlightState({ x: ring.x - 265, y: ring.y - 12, z: ring.z - 300, heading: 0.72, speed: 57, throttle: 0.68, fuel: 92 });
    game.plane.bank = 0.38;
    game.plane.pitch = 0.04;
    game.plane.verticalSpeed = 1.3;
    game.mission.elapsed = 18;
    resetCamera(game.plane.heading);
  }
  game.screen = shot === 'title' ? 'title' : 'flying';
}

// ------------------------------------------------------------------- input
window.addEventListener('keydown', (event) => {
  initAudioOnFirstGesture();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
  if (event.repeat) { keys.add(event.code); return; }
  keys.add(event.code);
  if (game.screen === 'title') {
    if (event.code === 'ArrowDown' || event.code === 'KeyS') game.selected = (game.selected + 1) % SORTIES.length;
    if (event.code === 'ArrowUp' || event.code === 'KeyW') game.selected = (game.selected + SORTIES.length - 1) % SORTIES.length;
    if (event.code === 'Digit1') game.selected = 0;
    if (event.code === 'Digit2') game.selected = 1;
    if (event.code === 'Digit3') game.selected = 2;
    if (event.code === 'Digit4') game.selected = 3;
    if (event.code === 'Enter' || event.code === 'Space') startSortie(game.selected);
  } else if (game.screen === 'flying') {
    if (event.code === 'Space') dropCargoCrate(game.mission, game.plane, game.time);
    if (event.code === 'KeyP') game.paused = !game.paused;
    if (event.code === 'Escape') backToBoard();
    if (event.code === 'KeyM') toggleMute();
  } else if (game.screen === 'ended') {
    if (event.code === 'Enter' || event.code === 'Space') startSortie(game.sortieIndex);
    if (event.code === 'Escape') backToBoard();
  }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
canvas.addEventListener('pointerdown', (event) => {
  initAudioOnFirstGesture();
  mouse.down = true; mouse.x = event.clientX; mouse.y = event.clientY;
  if (game.screen === 'title') startSortie(game.selected);
});
window.addEventListener('pointermove', (event) => { mouse.x = event.clientX; mouse.y = event.clientY; });
window.addEventListener('pointerup', () => { mouse.down = false; });

// Probe for playtesting: read-only state snapshot plus a start hook.
window.__saltline = {
  state: () => ({
    screen: game.screen,
    sortie: game.mission.id,
    x: Math.round(game.plane.x), y: Math.round(game.plane.y), z: Math.round(game.plane.z),
    heading: game.plane.heading, speed: Math.round(game.plane.speed),
    throttle: game.plane.throttle, fuel: Math.round(game.plane.fuel),
    hull: Math.round(game.plane.hull), stalled: game.plane.stalled,
    crashed: game.plane.crashed, landed: game.plane.landed,
    ringIndex: game.mission.ringIndex, score: game.mission.score,
    cratesLeft: game.mission.cratesLeft, delivered: game.mission.cratesDelivered,
    finished: game.mission.finished, won: game.mission.won,
  }),
  start: (index) => startSortie(index),
  drop: () => dropCargoCrate(game.mission, game.plane, game.time),
};

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (shot) stageScreenshot(shot);
else backToBoard();
renderFrame(ctx, game);
requestAnimationFrame(frameLoop);
