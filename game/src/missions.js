// missions.js — the three Saltline sorties plus free flight: objectives,
// timers, falling cargo crates, scoring and end-of-sortie grades. Each sortie
// asks for a different kind of flying: precision, judgement, then nerve.

import { POST_RINGS, RING_RADIUS, CARGO_PADS, WORLD, windAt, terrainHeightAt, distanceToRunwayCentre } from './world.js';

export const SORTIES = [
  { id: 'rings', name: '1 · RING RUN', tagline: 'Thread 9 post rings in order. Beat the clock, mind the stall.',
    start: { x: 0, y: 165, z: -350, heading: 0.25, speed: 56, throttle: 0.66, fuel: 100 } },
  { id: 'cargo', name: '2 · CARGO DROP', tagline: 'Drop 5 crates on island pads with SPACE. Lead the wind.',
    start: { x: -500, y: 230, z: -900, heading: 0.5, speed: 54, throttle: 0.62, fuel: 100 } },
  { id: 'landing', name: '3 · HOME LANDING', tagline: 'Low fuel, one runway. Land on speed, on slope, on centreline.',
    start: { x: -1500, y: 330, z: -2600, heading: 0.42, speed: 58, throttle: 0.55, fuel: 17 } },
  { id: 'free', name: '4 · FREE FLIGHT', tagline: 'No orders. Explore the pans, buzz the lighthouse, practise landings.',
    start: { x: 0, y: 210, z: -700, heading: 0.15, speed: 58, throttle: 0.64, fuel: 100 } },
];

export function createMission(sortieId) {
  return {
    id: sortieId,
    elapsed: 0,
    score: 0,
    ringIndex: 0,
    ringsFlown: 0,
    cratesLeft: 8,
    cratesDelivered: 0,
    padIndex: 0,
    fallingCrates: [],   // {x,y,z,vx,vy,vz,spin,settled,hitPad}
    message: '',
    messageUntil: 0,
    finished: false,
    won: false,
    grade: '',
    headline: '',
    detail: '',
    dropCooldown: 0,
  };
}

export function currentObjective(mission, plane) {
  if (mission.id === 'rings') {
    const ring = POST_RINGS[mission.ringIndex];
    if (!ring) return { label: 'All rings flown — bring her home', x: 0, z: 0, y: 120 };
    return { label: 'Ring ' + (mission.ringIndex + 1) + ' of 9', x: ring.x, z: ring.z, y: ring.y, ring };
  }
  if (mission.id === 'cargo') {
    const pad = CARGO_PADS[mission.padIndex];
    if (!pad) return { label: 'All pads supplied', x: 0, z: 0, y: 100 };
    return { label: 'Drop on ' + pad.name + ' · ' + mission.cratesDelivered + '/5 delivered', x: pad.x, z: pad.z, y: 60, pad };
  }
  if (mission.id === 'landing') {
    return { label: 'Land on the home runway · fuel ' + Math.ceil(plane.fuel) + '%', x: 0, z: -200, y: WORLD.runway.elevation };
  }
  return { label: 'Free flight over the Saltline', x: plane.x, z: plane.z, y: plane.y };
}

function say(mission, text, now) { mission.message = text; mission.messageUntil = now + 3.2; }

// Returns event names ('ring', 'crate-hit', 'crate-miss', 'win', 'lose') so
// main.js can play sounds without missions knowing about audio.
export function updateMission(mission, plane, now, dt) {
  const events = [];
  if (mission.finished) return events;
  mission.elapsed += dt;
  mission.dropCooldown = Math.max(0, mission.dropCooldown - dt);
  stepFallingCrates(mission, now, dt, events);

  if (plane.crashed) {
    finishMission(mission, false, 'SORTIE LOST', 'She ' + plane.crashReason + '. The post will wait for the tide.');
    events.push('lose');
    return events;
  }

  if (mission.id === 'rings') {
    const ring = POST_RINGS[mission.ringIndex];
    if (ring) {
      const d = Math.hypot(plane.x - ring.x, plane.y - ring.y, plane.z - ring.z);
      if (d < RING_RADIUS) {
        mission.ringIndex++;
        mission.ringsFlown++;
        mission.score += 1000;
        say(mission, 'Ring ' + mission.ringsFlown + ' threaded! +' + 1000, now);
        events.push('ring');
        if (mission.ringIndex >= POST_RINGS.length) {
          const timeBonus = Math.max(0, Math.round((210 - mission.elapsed) * 12));
          mission.score += timeBonus;
          const grade = mission.elapsed < 130 ? 'S' : mission.elapsed < 165 ? 'A' : mission.elapsed < 210 ? 'B' : 'C';
          finishMission(mission, true, 'RING RUN COMPLETE',
            'Nine rings in ' + formatTime(mission.elapsed) + ' · time bonus ' + timeBonus, grade);
          events.push('win');
        }
      }
    }
  }

  if (mission.id === 'cargo') {
    if (mission.cratesDelivered >= 5) {
      const grade = mission.cratesLeft >= 3 ? 'S' : mission.cratesLeft >= 2 ? 'A' : mission.cratesLeft >= 1 ? 'B' : 'C';
      finishMission(mission, true, 'EVERY PAD SUPPLIED',
        'Five deliveries, ' + mission.cratesLeft + ' crates to spare, hull ' + Math.round(plane.hull) + '%', grade);
      events.push('win');
    } else if (mission.cratesLeft <= 0 && mission.fallingCrates.every(c => c.settled)) {
      finishMission(mission, false, 'OUT OF CRATES',
        'Only ' + mission.cratesDelivered + ' of 5 pads supplied. Lead the wind next time.');
      events.push('lose');
    }
  }

  if (mission.id === 'landing') {
    if (plane.landed && plane.landingQuality) {
      const q = plane.landingQuality;
      mission.score = q.score * 10 + Math.round(plane.fuel) * 8;
      finishMission(mission, true, 'HOME. ' + q.grade + ' LANDING',
        'Score ' + q.score + ' — ' + q.notes.join(', ') + ' · fuel left ' + Math.ceil(plane.fuel) + '%', q.grade);
      events.push('win');
    } else if (plane.fuel <= 0 && plane.onGround && distanceToRunwayCentre(plane.x, plane.z) > 700) {
      finishMission(mission, false, 'DEAD STICK, WRONG FIELD', 'The tanks ran dry short of home.');
      events.push('lose');
    }
  }

  if (mission.id !== 'free' && plane.fuel <= 0 && plane.y < 40 && !plane.landed && mission.id !== 'landing') {
    say(mission, 'Tanks dry — glide her somewhere flat!', now);
  }
  return events;
}

export function dropCargoCrate(mission, plane, now) {
  if (mission.id !== 'cargo' || mission.cratesLeft <= 0 || mission.dropCooldown > 0 || mission.finished) return false;
  mission.cratesLeft--;
  mission.dropCooldown = 0.7;
  mission.fallingCrates.push({
    x: plane.x, y: plane.y - 4, z: plane.z,
    vx: Math.sin(plane.heading) * plane.speed * 0.92,
    vy: plane.verticalSpeed - 2,
    vz: Math.cos(plane.heading) * plane.speed * 0.92,
    spin: 0, settled: false, hitPad: false,
  });
  say(mission, 'Crate away! ' + mission.cratesLeft + ' left in the hold', now);
  return true;
}

function stepFallingCrates(mission, now, dt, events) {
  const wind = windAt(now);
  for (const crate of mission.fallingCrates) {
    if (crate.settled) continue;
    crate.vy -= 22 * dt;                       // gravity, slightly kind
    crate.vx += (wind.x - crate.vx) * dt * 0.35; // drag toward the wind
    crate.vz += (wind.z - crate.vz) * dt * 0.35;
    crate.x += crate.vx * dt;
    crate.y += crate.vy * dt;
    crate.z += crate.vz * dt;
    crate.spin += dt * 2.4;
    const ground = Math.max(terrainHeightAt(crate.x, crate.z), 0);
    if (crate.y <= ground + 2) {
      crate.y = ground + 2;
      crate.settled = true;
      const pad = CARGO_PADS[mission.padIndex];
      if (mission.id === 'cargo' && pad) {
        const miss = Math.hypot(crate.x - pad.x, crate.z - pad.z);
        if (miss <= pad.radius) {
          crate.hitPad = true;
          mission.cratesDelivered++;
          const accuracy = Math.round((1 - miss / pad.radius) * 600);
          mission.score += 800 + accuracy;
          mission.padIndex++;
          say(mission, pad.name + ' supplied! +' + (800 + accuracy), now);
          events.push('crate-hit');
        } else {
          say(mission, 'Missed ' + pad.name + ' by ' + Math.round(miss) + ' m', now);
          events.push('crate-miss');
        }
      }
    }
  }
}

function finishMission(mission, won, headline, detail, grade) {
  mission.finished = true;
  mission.won = won;
  mission.headline = headline;
  mission.detail = detail;
  mission.grade = grade || (won ? 'B' : '—');
}

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
  return m + ':' + String(s).padStart(2, '0');
}

export function loadBestScores() {
  try { return JSON.parse(localStorage.getItem('saltline-best') || '{}'); } catch { return {}; }
}
export function saveBestScore(sortieId, score, grade) {
  try {
    const best = loadBestScores();
    if (!best[sortieId] || score > best[sortieId].score) {
      best[sortieId] = { score, grade };
      localStorage.setItem('saltline-best', JSON.stringify(best));
    }
    return best;
  } catch { return {}; }
}
