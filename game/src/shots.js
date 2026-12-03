// APEX VELOCITY GP — shots.js
// Deterministic ?shot= staging for the four screenshots. Each scene is built
// from the real game (real race, real cars, real HUD): the race is set up,
// the cars are placed at fixed track positions with a fixed seed, the camera
// is settled, and the frame is painted. No randomness, no simulation — the
// same URL always gives the same frame.
//
//   ?shot=cover   Solar Coast mid-race pack, LAP 2/3, full HUD
//   ?shot=drift   Neon City at dusk, player drifting with smoke + skid marks
//   ?shot=ridge   Volcano Ridge hairpin, field spread through the corner
//   ?shot=finish  Finish-line results / podium with confetti

import { CARS, MODES, TRACKS, createRandom } from './config.js';

/** Settle the chase camera and particles, then paint once. */
function settle(game, frames = 40) {
  const player = game.racers[0];
  for (let i = 0; i < frames; i += 1) {
    game.renderer.updateCamera(player, 1 / 60);
    game.renderer.updateParticles(1 / 60);
  }
  game.syncMeshes();
  game.renderer.updateCamera(player, 1 / 60);
  game.renderer.render();
}

/** Start a real race, then jump straight past the countdown into racing. */
function baseRace(game, trackId, carId, modeId = 'quick') {
  game.mode = MODES[modeId];
  game.selectTrack(trackId);
  game.carDef = CARS.find((c) => c.id === carId) ?? CARS[0];
  game.startRace();
  game.screen = 'race';
  game.raceTime = 0;
  game.countdownStep = 'GO';
  game.hud.setCountdown('');
  for (const r of game.racers) {
    r.started = true;
    r.lapStartTime = 0;
  }
  game.hud.showRace();
  game.frozen = true;
}

/** Place one racer at a fixed track position with fixed speed and lap. */
function placeRacer(racer, track, s, d, speed, lapsDone, raceTime) {
  racer.s = ((s % track.length) + track.length) % track.length;
  racer.d = d;
  racer.speed = speed;
  racer.heading = track.yawAt(racer.s);
  racer.lapsDone = lapsDone;
  racer.lap = Math.min(3, lapsDone + 1);
  racer.started = true;
  racer.lapStartTime = 0;
  racer.progress = lapsDone * track.length + racer.s;
  racer.raceTime = raceTime;
  racer.finished = false;
  racer.drifting = false;
  racer.offTrack = false;
  racer.wrongWay = false;
}

/** The track distance with the tightest corner (for the ridge hairpin shot). */
function hairpinS(track) {
  let best = 0;
  let bestK = 0;
  for (let i = 0; i < track.samples.length; i += 1) {
    const k = Math.abs(track.samples[i].signedCurvature);
    if (k > bestK) {
      bestK = k;
      best = track.samples[i].dist;
    }
  }
  return best;
}

/** 1-cover: Solar Coast, mid-race pack, LAP 2/3, player 3rd, full HUD. */
function stageCover(game) {
  baseRace(game, 'coast', 'falcon');
  const track = game.track;
  const L = track.length;
  const rng = createRandom(0xC0FFEE);
  const offsets = [0, 14, 32, -18, -34, -52, -71, -95];
  const ds = [-1, -4.5, 3.5, 2.5, -2, 4.8, -5.5, 1.5];
  const speeds = [48, 49.5, 47, 46, 45, 44, 43, 42];
  game.raceTime = 78.432;
  game.racers.forEach((r, i) => {
    placeRacer(r, track, L * 0.45 + offsets[i], ds[i], speeds[i], 1, game.raceTime);
    r.lapStartTime = 0;
    if (r.isPlayer) {
      r.bestLapTime = 61.204;
      r.lastLapTime = 62.318;
      r.nitro = 72;
    } else {
      r.bestLapTime = 60.5 + rng() * 3;
      r.lastLapTime = 61 + rng() * 3;
      r.nitro = 30 + rng() * 60;
    }
  });
  game.updatePositions();
  game.hud.update(game.hudState());
  game.hud.showMessage('LAP 2/3 — KEEP PUSHING', 30);
  settle(game);
}

/** 2-drift: Neon City at dusk, player mid-drift with smoke and skid marks. */
function stageDrift(game) {
  baseRace(game, 'city', 'phantom');
  const track = game.track;
  const L = track.length;
  const corner = L * 0.31;
  game.raceTime = 42.731;
  game.racers.forEach((r, i) => {
    const s = corner + [0, 26, -22, 48, -48, 70, -70, 95][i];
    const d = [2.2, -3, 4, -4.5, 1, 3.5, -2, 0][i];
    const speed = [33, 36, 31, 38, 30, 39, 29, 40][i];
    placeRacer(r, track, s, d, speed, 0, game.raceTime);
    if (r.isPlayer) {
      r.drifting = true;
      r.driftScore = 128;
      r.steerSmooth = 0.85;
      r.heading = track.yawAt(r.s) + 0.42;
      r.nitro = 58;
      r.bestLapTime = 0;
      r.lastLapTime = 0;
    }
  });
  game.updatePositions();
  // Lay down smoke + skid marks along a short drift trail behind the car.
  const player = game.racers[0];
  const baseS = player.s;
  for (let i = 0; i < 18; i += 1) {
    player.s = baseS - i * 1.4;
    game.renderer.emitDriftSmoke(player, 1 / 60);
    game.renderer.updateParticles(1 / 60);
  }
  player.s = baseS;
  game.hud.update(game.hudState());
  game.hud.showMessage('DRIFT +128', 30);
  settle(game);
}

/** 3-ridge: Volcano Ridge hairpin, field spread through the corner. */
function stageRidge(game) {
  baseRace(game, 'ridge', 'comet');
  const track = game.track;
  const hairpin = hairpinS(track);
  game.raceTime = 131.845;
  const offsets = [0, 18, 38, -14, -30, -48, -66, -88];
  const ds = [0.5, -4, 3, 2, -2.5, 4.5, -5, 1];
  const speeds = [29, 31, 27, 30, 26, 28, 25, 32];
  game.racers.forEach((r, i) => {
    placeRacer(r, track, hairpin + offsets[i], ds[i], speeds[i], 1, game.raceTime);
    if (r.isPlayer) {
      r.bestLapTime = 74.512;
      r.lastLapTime = 76.104;
      r.nitro = 84;
    }
  });
  game.updatePositions();
  game.hud.update(game.hudState());
  game.hud.showMessage('HAIRPIN — BRAKE LATE', 30);
  settle(game);
}

/** 4-finish: the player wins on Solar Coast; results + confetti. */
function stageFinish(game) {
  baseRace(game, 'coast', 'falcon');
  const track = game.track;
  const L = track.length;
  game.raceTime = 182.445;
  const finishTimes = [182.445, 183.902, 185.118, 186.740, 188.203, 189.551, 191.084, 193.227];
  const bestLaps = [59.812, 60.344, 60.901, 61.455, 62.010, 62.573, 63.120, 63.802];
  game.racers.forEach((r, i) => {
    // Park the field just past the line in finishing order.
    placeRacer(r, track, 6 + i * 9, i % 2 === 0 ? -3 : 3, 6, 3, game.raceTime);
    r.finished = true;
    r.finishTime = finishTimes[i];
    r.bestLapTime = bestLaps[i];
    r.lastLapTime = bestLaps[i] + 0.4;
    r.progress = 3 * L + 6 + i * 9;
  });
  // Keep the player's progress highest so the player is 1st.
  game.racers.forEach((r, i) => {
    r.progress = 3 * L + (game.racers.length - i) * 12;
  });
  game.racers[0].progress = 3 * L + 200;
  game.updatePositions();
  // Show the real results screen, then confetti over the finish line.
  game.endRace();
  for (let i = 0; i < 12; i += 1) {
    game.renderer.emitConfetti(track);
    game.renderer.updateParticles(1 / 60);
  }
  // Wide podium view: from the side of the finish line, cars + gantry + confetti
  // visible around the results panel.
  const linePos = track.worldAt(6, 0);
  const side = track.rightAt(6);
  const camX = linePos.x - side.x * 26 - Math.sin(track.yawAt(6)) * 18;
  const camZ = linePos.z - side.z * 26 - Math.cos(track.yawAt(6)) * 18;
  game.renderer.setCamera(camX, linePos.y + 11, camZ, linePos.x, linePos.y + 2, linePos.z, 55);
  game.renderer.updateParticles(1 / 60);
  game.renderer.render();
}

/** Stage one named shot on the game. Unknown names fall back to the cover. */
export function stageShot(name, game) {
  if (name === 'drift') stageDrift(game);
  else if (name === 'ridge') stageRidge(game);
  else if (name === 'finish') stageFinish(game);
  else stageCover(game);
}
