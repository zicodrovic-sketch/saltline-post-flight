# Saltline Post — 9 Rings, 3 Sorties, One Runway Home

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/zicodrovic-sketch/saltline-post-flight/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/zicodrovic-sketch/saltline-post-flight/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

Bounty: https://make.fun/bounty/best-flight-game-20261219-1200

You are the mail pilot of the Saltline: a red-and-white propeller post plane
working a golden-hour archipelago of turquoise salt terraces, a smoking
volcano island, a lighthouse rock, a fishing village and one island runway
that is home. Chase view, lit instruments, real throttle and turn discipline —
fly too slow and she stalls, fly careless and the hull pays for it.

## The three sorties

1. **Ring Run** — thread 9 glowing post rings in order over the salt pans,
   around the volcano and back toward home, against the clock.
2. **Cargo Drop** — carry 8 crates, drop 5 onto island pads. Crates fall with
   gravity and drift with the wind, so lead your target and mind your speed.
3. **Home Landing** — low fuel, one runway. Bring her in on speed, on slope
   and on centreline; the landing is graded on all three.
4. **Free Flight** — no orders. Explore the archipelago, buzz the lighthouse,
   practise landings.

## How to fly

- **W / S or ↑ / ↓** — pitch (climb / descend)
- **A / D or ← / →** — bank and turn
- **R / F** (or Shift / Ctrl) — throttle up / down
- **Space** — drop a cargo crate (Cargo Drop)
- **Mouse drag** — steer; **P** pause; **M** mute; **Esc** back to the board
- Watch the panel: altitude, airspeed, heading, fuel, hull and throttle are
  all live. Below stall speed the nose drops until you dive or add power.
  Fuel burns faster at full throttle; hard arrivals bend the hull.

## Run it

The game is plain static files with no build step and no network requests:
serve the `game/` folder with any static HTTP server and open `index.html`
in a desktop browser.

To hand the entry in (copies `game/` and `screenshots/` to the output
directory and writes `dossier.json`):

    mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

## Structure

- `game/index.html`, `game/style.css` — page shell and canvas.
- `game/src/world.js` — the archipelago: terrain heights and colours, salt
  terraces, volcano, village, lighthouse, runway, rings and cargo pads.
- `game/src/flight.js` — flight physics: throttle, lift, stall, turns, fuel,
  wind gusts, terrain contact, damage and landing checks.
- `game/src/missions.js` — the three sorties plus free flight: objectives,
  timers, crate drops, scoring and grades.
- `game/src/render.js` — pseudo-3D chase renderer: sky, terrain mesh, rings,
  runway lights, the aircraft, lit instrument panel, HUD and screens.
- `game/src/audio.js` — WebAudio synthesis: engine, ring chime, crate thud,
  stall warning. No audio files.
- `game/src/main.js` — input, game loop, screens and screenshot staging.
- `main.ts` — hand-in program; `vendor/makefun-game.ts` — kit library.
- `screenshots/` — four real renders of the game; the first is the cover.

Original idea, art, names and sounds. MIT licensed (see `LICENSE`).
