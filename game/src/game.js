// APEX VELOCITY GP — game.js
// The game itself: state machine (title -> mode -> track -> car -> countdown
// -> race -> results), the race loop in fixed 1/60 s steps, positions and
// gaps, championship points, best laps in localStorage, and the time-trial
// ghost that replays the best lap. It owns the racers and their meshes and
// tells the renderer and HUD what to draw.

import {
  AI_DRIVERS, BEST_KEY_PREFIX, CARS, CHAMP_POINTS, MODES, RACE_LAPS, STEP, TRACKS,
  clamp, createRandom, formatGap, formatTime, ordinal,
} from './config.js';
import { Track } from './tracks.js';
import { buildCarMesh, buildGhostMesh, buildNameSprite } from './cars.js';
import { Racer, resolveCarCollisions } from './physics.js';
import { AIDriver, autopilotInput } from './ai.js';
import { Renderer } from './render.js';
import { HUD, optionButton, statBar } from './hud.js';
import { AudioEngine } from './audio.js';
import { ACTION_BACK, ACTION_CONFIRM, ACTION_PAUSE, ACTION_RESET, createInput } from './input.js';

const SCREENS = ['title', 'mode', 'track', 'car', 'countdown', 'race', 'results', 'paused'];

/** Read a best lap (seconds) for a track+car, or 0 when none. */
export function readBestLap(trackId, carId) {
  try {
    return Number.parseFloat(window.localStorage.getItem(`${BEST_KEY_PREFIX}${trackId}-${carId}`) ?? '0') || 0;
  } catch {
    return 0;
  }
}

/** Save a best lap when it beats the stored one; returns true when saved. */
export function saveBestLap(trackId, carId, seconds) {
  const prev = readBestLap(trackId, carId);
  if (prev > 0 && seconds >= prev) return false;
  try {
    window.localStorage.setItem(`${BEST_KEY_PREFIX}${trackId}-${carId}`, String(seconds));
  } catch {
    // Storage off: the best lap lasts this visit only.
  }
  return true;
}

/** Ghost recording key (positions sampled at 10 Hz during the best lap). */
function ghostKey(trackId, carId) {
  return `${BEST_KEY_PREFIX}ghost-${trackId}-${carId}`;
}

function readGhost(trackId, carId) {
  try {
    const raw = window.localStorage.getItem(ghostKey(trackId, carId));
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!Array.isArray(data) || data.length < 20) return null;
    return data;
  } catch {
    return null;
  }
}

function saveGhost(trackId, carId, samples) {
  try {
    window.localStorage.setItem(ghostKey(trackId, carId), JSON.stringify(samples));
  } catch {
    // Too big or storage off: the ghost is skipped, the lap still counts.
  }
}

/** One race result row, for the results screen. */
function resultRow(racer) {
  return {
    name: racer.driverName,
    isPlayer: racer.isPlayer,
    color: racer.color,
    position: racer.position,
    time: racer.finishTime || 0,
    bestLap: racer.bestLapTime,
    finished: racer.finished,
  };
}

/** The game: creates the renderer, HUD, audio and input, runs the loop. */
export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new Renderer(canvas);
    this.hud = new HUD();
    this.audio = new AudioEngine();
    this.input = createInput(document.body);
    this.screen = 'title';
    this.screenBeforePause = 'race';
    this.track = null;
    this.trackDef = TRACKS[0];
    this.carDef = CARS[0];
    this.mode = MODES.quick;
    this.racers = [];
    this.racerMeshes = [];
    this.drivers = [];
    this.raceTime = 0;
    this.countdownT = 0;
    this.countdownStep = '';
    this.champRound = 0;
    this.champPoints = new Map();
    this.champStandings = [];
    this.results = [];
    this.finishedCount = 0;
    this.ghost = null;
    this.ghostMesh = null;
    this.ghostSamples = [];
    this.ghostSampleTimer = 0;
    this.bestLapThisRace = 0;
    this.menuIndex = 0;
    this.menuItems = [];
    this.accumulator = 0;
    this.lastNow = performance.now();
    this.frozen = false; // ?shot= staging freezes the sim
    this.frameCount = 0;
    this.onRaceStart = null;
    this.lastDriftAnnounce = 0;
    this.lastWrongWayAnnounce = 0;
    this.tracks = new Map();
    for (const def of TRACKS) this.tracks.set(def.id, new Track(def));
    this.selectTrack(TRACKS[0].id);
    this.showTitle();
  }

  // ---------------------------------------------------------------- menus --

  selectTrack(trackId) {
    this.trackDef = TRACKS.find((t) => t.id === trackId) ?? TRACKS[0];
    this.track = this.tracks.get(this.trackDef.id);
    // Swap the track group into the scene.
    for (const def of TRACKS) {
      const group = this.tracks.get(def.id).group;
      if (def.id === trackId) {
        if (!group.parent) this.renderer.scene.add(group);
      } else if (group.parent) {
        this.renderer.scene.remove(group);
      }
    }
    this.renderer.setTrack(this.track);
  }

  showTitle() {
    this.screen = 'title';
    this.hud.showMenu('menuTitle');
    const el = document.getElementById('menuTitle');
    el.innerHTML = `
      <div class="panel">
        <h1>APEX<br><span>VELOCITY GP</span></h1>
        <p class="tag">Three circuits. Four cars. Eight racers. One champion.</p>
        <div class="best-row" id="titleBest"></div>
        <button class="big" data-id="start">START RACING</button>
        <button class="big ghost" data-id="howto">HOW TO PLAY</button>
        <p class="hint">W A S D / arrows to drive &nbsp;·&nbsp; SPACE drift &nbsp;·&nbsp; SHIFT nitro &nbsp;·&nbsp; R reset &nbsp;·&nbsp; P pause</p>
      </div>`;
    this.renderTitleBest();
    this.menuItems = ['start', 'howto'];
    this.menuIndex = 0;
    this.hud.announce('Apex Velocity GP. Press Enter to start racing.');
  }

  renderTitleBest() {
    const el = document.getElementById('titleBest');
    if (!el) return;
    const rows = [];
    for (const t of TRACKS) {
      for (const c of CARS) {
        const best = readBestLap(t.id, c.id);
        if (best > 0) rows.push(`${t.short} · ${c.name}: ${formatTime(best)}`);
      }
    }
    el.innerHTML = rows.length > 0
      ? `<b>BEST LAPS</b><span>${rows.slice(0, 4).join(' &nbsp;·&nbsp; ')}</span>`
      : '<b>NO BEST LAPS YET</b><span>Finish a race to set one.</span>';
  }

  showHowTo() {
    this.screen = 'title';
    this.hud.showMenu('menuHelp');
    const el = document.getElementById('menuHelp');
    el.innerHTML = `
      <div class="panel">
        <h2>HOW TO PLAY</h2>
        <div class="howto">
          <p><b>W / ↑</b> accelerate &nbsp; <b>S / ↓</b> brake &amp; reverse</p>
          <p><b>A D / ← →</b> steer &nbsp; <b>SPACE</b> handbrake drift (refills nitro)</p>
          <p><b>SHIFT</b> nitro boost &nbsp; <b>R</b> reset to track &nbsp; <b>P / ESC</b> pause</p>
          <p>Drive over the glowing <b>nitro pads</b> to refill your boost.</p>
          <p>Drift to earn points and refill nitro. Stay on the road — gravel slows you down.</p>
          <p><b>Quick Race</b>: 8 cars, 3 laps. <b>Time Trial</b>: solo vs the clock, ghost replays your best lap.</p>
          <p><b>Championship</b>: all 3 tracks, points 10-8-6-5-4-3-2-1.</p>
        </div>
        <button class="big" data-id="back">BACK</button>
      </div>`;
    this.menuItems = ['back'];
    this.menuIndex = 0;
  }

  showModeSelect() {
    this.screen = 'mode';
    this.hud.showMenu('menuMode');
    const el = document.getElementById('menuMode');
    el.innerHTML = `
      <div class="panel">
        <h2>CHOOSE MODE</h2>
        <div class="opts">${Object.values(MODES).map((m) => optionButton(m.id, m.name, m.desc)).join('')}</div>
        <button class="big ghost" data-id="back">BACK</button>
      </div>`;
    this.menuItems = Object.values(MODES).map((m) => m.id).concat(['back']);
    this.menuIndex = 0;
    this.highlightMenu();
  }

  showTrackSelect() {
    this.screen = 'track';
    this.hud.showMenu('menuTrack');
    const el = document.getElementById('menuTrack');
    el.innerHTML = `
      <div class="panel">
        <h2>CHOOSE TRACK</h2>
        <div class="opts">${TRACKS.map((t) => optionButton(t.id, t.name, `${t.short} · ${t.laps} laps · ${t.weather === 'clear' ? 'clear day' : t.weather === 'rain' ? 'dusk, wet streets' : 'sunset, drifting ash'}`)).join('')}</div>
        <button class="big ghost" data-id="back">BACK</button>
      </div>`;
    this.menuItems = TRACKS.map((t) => t.id).concat(['back']);
    this.menuIndex = 0;
    this.highlightMenu();
  }

  showCarSelect() {
    this.screen = 'car';
    this.hud.showMenu('menuCar');
    const el = document.getElementById('menuCar');
    el.innerHTML = `
      <div class="panel">
        <h2>CHOOSE CAR</h2>
        <div class="opts">${CARS.map((c) => `
          <button class="opt car-opt" data-id="${c.id}">
            <span class="swatch" style="background:#${c.color.toString(16).padStart(6, '0')}"></span>
            <b>${c.name}</b><span>${c.tag}</span>
            <span class="stats">
              ${statBar('TOP SPEED', c.topSpeed / 70)}
              ${statBar('ACCEL', c.accel / 26)}
              ${statBar('GRIP', c.grip / 1.25)}
              ${statBar('DRIFT', c.drift / 1.5)}
            </span>
          </button>`).join('')}</div>
        <button class="big ghost" data-id="back">BACK</button>
      </div>`;
    this.menuItems = CARS.map((c) => c.id).concat(['back']);
    this.menuIndex = 0;
    this.highlightMenu();
  }

  highlightMenu() {
    const buttons = document.querySelectorAll('.panel .opt, .panel .big');
    buttons.forEach((b) => b.classList.remove('sel'));
    const current = this.menuItems[this.menuIndex];
    const el = document.querySelector(`[data-id="${current}"]`);
    if (el) el.classList.add('sel');
  }

  // -------------------------------------------------------------- race setup --

  /** Build the grid for the current mode/track/car and start the countdown. */
  startRace() {
    const track = this.track;
    const random = createRandom(0xA9E7 + this.champRound * 131 + this.trackDef.id.length * 17);
    this.racers = [];
    this.drivers = [];
    this.clearRacerMeshes();
    const racerCount = this.mode.id === 'trial' ? 1 : 8;
    for (let i = 0; i < racerCount; i += 1) {
      const isPlayer = i === 0;
      const carDef = isPlayer ? this.carDef : CARS[Math.floor(random() * CARS.length)];
      const driver = isPlayer ? { name: 'YOU', color: this.carDef.color } : AI_DRIVERS[i - 1];
      const racer = new Racer(track, carDef, i, isPlayer, driver.name, driver.color);
      racer.placeOnGrid(Math.floor(i / 2), i % 2);
      this.racers.push(racer);
      const mesh = buildCarMesh(carDef, driver.color);
      if (!isPlayer) {
        const plate = buildNameSprite(driver.name, driver.color);
        mesh.add(plate);
      }
      this.renderer.scene.add(mesh);
      this.racerMeshes.push(mesh);
      if (!isPlayer) this.drivers.push(new AIDriver(racer, driver, random));
    }
    this.raceTime = 0;
    this.countdownT = 0;
    this.countdownStep = '';
    this.finishedCount = 0;
    this.bestLapThisRace = 0;
    this.ghostSamples = [];
    this.ghostSampleTimer = 0;
    this.ghost = this.mode.id === 'trial' ? readGhost(this.trackDef.id, this.carDef.id) : null;
    if (this.ghostMesh) {
      this.renderer.scene.remove(this.ghostMesh);
      this.ghostMesh = null;
    }
    if (this.ghost) {
      this.ghostMesh = buildGhostMesh(this.carDef);
      this.renderer.scene.add(this.ghostMesh);
    }
    this.updatePositions();
    this.screen = 'countdown';
    this.hud.showRace();
    this.hud.setCountdown('3');
    this.audio.ensure();
    this.audio.countdownBeep(false);
    this.hud.announce(`${this.trackDef.name}. ${this.mode.name}. Get ready.`);
    if (this.onRaceStart) this.onRaceStart();
  }

  clearRacerMeshes() {
    for (const mesh of this.racerMeshes) this.renderer.scene.remove(mesh);
    this.racerMeshes = [];
  }

  // ------------------------------------------------------------------- loop --

  /** One fixed step of the race simulation. */
  stepRace(dt) {
    const player = this.racers[0];
    // Countdown: cars locked, lights tick.
    if (this.screen === 'countdown') {
      this.countdownT += dt;
      const step = this.countdownT < 1 ? '3' : this.countdownT < 2 ? '2' : this.countdownT < 3 ? '1' : 'GO';
      if (step !== this.countdownStep) {
        this.countdownStep = step;
        this.hud.setCountdown(step);
        this.audio.countdownBeep(step === 'GO');
        if (step === 'GO') {
          this.screen = 'race';
          this.raceTime = 0;
          for (const r of this.racers) r.lapStartTime = 0;
          this.hud.showMessage('GO!', 1.2);
          window.setTimeout(() => this.hud.setCountdown(''), 500);
        }
      }
      this.syncMeshes();
      return;
    }
    if (this.screen !== 'race') return;

    this.raceTime += dt;
    const input = { throttle: 0, brake: 0, steer: 0, drift: false, nitro: false };
    // Player.
    const drive = this.input.drive();
    Object.assign(input, drive);
    if (player.finished) {
      input.throttle = 0.4;
      input.brake = 0;
      input.nitro = false;
    }
    const wasNitro = player.nitroActive;
    player.update(input, dt, this.raceTime);
    if (player.nitroActive && !wasNitro) this.audio.nitroWhoosh();
    // AI.
    for (const driver of this.drivers) {
      const aiInput = { throttle: 0, brake: 0, steer: 0, drift: false, nitro: false };
      driver.drive(aiInput, player.progress, dt);
      if (driver.racer.finished) {
        aiInput.throttle = 0.4;
        aiInput.brake = 0;
        aiInput.nitro = false;
      }
      driver.racer.update(aiInput, dt, this.raceTime);
    }
    resolveCarCollisions(this.racers);
    this.updatePositions();
    this.updateRaceEvents(player, dt);
    this.updateGhost(player, dt);
    this.syncMeshes();
    this.checkFinish();
  }

  /** Positions + gaps, by total progress. */
  updatePositions() {
    const sorted = [...this.racers].sort((a, b) => b.progress - a.progress);
    sorted.forEach((r, i) => {
      r.position = i + 1;
      if (i === 0) r.gapAhead = null;
      else {
        const ahead = sorted[i - 1];
        const gapMetres = ahead.progress - r.progress;
        const speed = Math.max(8, ahead.speed);
        r.gapAhead = gapMetres / speed;
      }
    });
  }

  /** Messages, sounds and best-lap saving from race events. */
  updateRaceEvents(player, dt) {
    // Drift points.
    if (player.drifting && player.driftScore > 60 && this.raceTime - this.lastDriftAnnounce > 1.5) {
      this.hud.showMessage(`DRIFT +${Math.round(player.driftScore)}`, 1.2);
      this.lastDriftAnnounce = this.raceTime;
    }
    // Wrong way.
    if (player.wrongWay && this.raceTime - this.lastWrongWayAnnounce > 2) {
      this.hud.showMessage('WRONG WAY!', 1.6);
      this.lastWrongWayAnnounce = this.raceTime;
    }
    // Final lap.
    if (player.lap === RACE_LAPS && player.started && !player.finalLapAnnounced) {
      player.finalLapAnnounced = true;
      this.hud.showMessage('FINAL LAP!', 2.4);
      this.audio.beep(880, 0.3, 'triangle', 0.2);
    }
    // Off-track rumble message.
    if (player.offTrack && this.raceTime - (this.lastOffTrackAnnounce ?? 0) > 3) {
      this.lastOffTrackAnnounce = this.raceTime;
      this.hud.showMessage('OFF TRACK — SLOW DOWN', 1.4);
    }
    // Wall scrape sound.
    if (player.hitWall) this.audio.scrape();
    // Best lap.
    if (player.bestLapTime > 0 && player.bestLapTime !== this.bestLapThisRace) {
      this.bestLapThisRace = player.bestLapTime;
      const saved = saveBestLap(this.trackDef.id, this.carDef.id, player.bestLapTime);
      if (saved) {
        this.hud.showMessage(`NEW BEST LAP ${formatTime(player.bestLapTime)}`, 2.6);
        if (this.mode.id === 'trial' && this.ghostSamples.length > 20) {
          saveGhost(this.trackDef.id, this.carDef.id, this.ghostSamples);
        }
      }
    }
  }

  /** Record the player's path for the time-trial ghost; move the ghost car. */
  updateGhost(player, dt) {
    if (this.mode.id !== 'trial') return;
    // Record at 10 Hz while on a lap.
    this.ghostSampleTimer += dt;
    if (this.ghostSampleTimer >= 0.1 && player.started && !player.finished) {
      this.ghostSampleTimer = 0;
      this.ghostSamples.push([Math.round(this.raceTime * 100) / 100, Math.round(player.s * 10) / 10, Math.round(player.d * 10) / 10]);
      if (this.ghostSamples.length > 4000) this.ghostSamples.shift();
    }
    if (this.ghost && this.ghostMesh) {
      // Find the ghost sample at the current race time.
      const samples = this.ghost;
      let lo = 0;
      let hi = samples.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (samples[mid][0] < this.raceTime) lo = mid + 1;
        else hi = mid;
      }
      const sample = samples[Math.max(0, lo - 1)] ?? samples[0];
      const pos = this.track.worldAt(sample[1], sample[2]);
      this.ghostMesh.position.copy(pos);
      this.ghostMesh.rotation.y = this.track.yawAt(sample[1]);
      this.ghostMesh.visible = player.started;
    }
  }

  /** Move every car mesh to its racer's track-space pose; emit effects. */
  syncMeshes() {
    for (let i = 0; i < this.racers.length; i += 1) {
      const racer = this.racers[i];
      const mesh = this.racerMeshes[i];
      if (!mesh) continue;
      const pos = this.track.worldAt(racer.s, racer.d);
      mesh.position.set(pos.x, pos.y, pos.z);
      mesh.rotation.y = racer.heading;
      // Body roll on steering + drift, pitch on acceleration.
      const targetRoll = -racer.steerSmooth * 0.06 * (racer.drifting ? 2.2 : 1);
      mesh.rotation.z += (targetRoll - mesh.rotation.z) * 0.2;
      const accel = (racer.speed - racer.prevSpeed) / STEP;
      const targetPitch = clamp(-accel * 0.0006, -0.03, 0.03);
      mesh.rotation.x += (targetPitch - mesh.rotation.x) * 0.15;
      // Spin the wheels.
      const spin = (racer.speed * STEP) / 0.36;
      for (const wheel of mesh.userData.wheels) wheel.rotation.x += spin;
      // Effects.
      if (this.screen === 'race') {
        this.renderer.emitDriftSmoke(racer, STEP);
        this.renderer.emitSparks(racer);
      }
    }
  }

  /** Finish detection: when everyone who matters is done, show results. */
  checkFinish() {
    const player = this.racers[0];
    const allDone = this.mode.id === 'trial'
      ? player.finished
      : this.racers.every((r) => r.finished);
    const playerDone = player.finished;
    if (playerDone && !this.playerFinishShown) {
      this.playerFinishShown = true;
      this.audio.jingle();
      this.hud.showMessage(player.position === 1 ? 'YOU WIN!' : `FINISH — ${ordinal(player.position)}`, 3);
    }
    if (allDone || (playerDone && this.raceTime - player.finishTime > 25)) {
      this.endRace();
    }
  }

  /** Build results, apply championship points, show the podium screen. */
  endRace() {
    this.screen = 'results';
    this.playerFinishShown = false;
    // Racers that never finished get a projected time (last + gap).
    const sorted = [...this.racers].sort((a, b) => b.progress - a.progress);
    sorted.forEach((r, i) => {
      r.position = i + 1;
      if (!r.finished) r.finishTime = this.raceTime + (i + 1) * 2.5;
    });
    this.results = sorted.map(resultRow);
    // Championship points.
    if (this.mode.id === 'champ') {
      for (const r of sorted) {
        const key = r.isPlayer ? 'YOU' : r.driverName;
        this.champPoints.set(key, (this.champPoints.get(key) ?? 0) + CHAMP_POINTS[r.position - 1]);
      }
      this.champStandings = [...this.champPoints.entries()]
        .map(([name, points]) => ({ name, points, isPlayer: name === 'YOU' }))
        .sort((a, b) => b.points - a.points);
    }
    this.showResults();
    this.audio.jingle();
    this.hud.announce(`Race over. ${this.results[0].name} wins. You finished ${ordinal(this.results.find((r) => r.isPlayer).position)}.`);
  }

  showResults() {
    this.hud.showMenu('menuResults');
    const el = document.getElementById('menuResults');
    const playerRow = this.results.find((r) => r.isPlayer);
    const isChamp = this.mode.id === 'champ';
    const champDone = isChamp && this.champRound >= TRACKS.length - 1;
    const rows = this.results.map((r) => `
      <tr class="${r.isPlayer ? 'you' : ''}">
        <td>${ordinal(r.position)}</td>
        <td><span class="dot" style="background:#${r.color.toString(16).padStart(6, '0')}"></span>${r.name}</td>
        <td>${r.finished ? formatTime(r.time) : 'DNF'}</td>
        <td>${r.bestLap > 0 ? formatTime(r.bestLap) : '—'}</td>
        <td>${isChamp ? `+${CHAMP_POINTS[r.position - 1]}` : ''}</td>
      </tr>`).join('');
    const standings = isChamp ? `
      <h3>CHAMPIONSHIP — ROUND ${this.champRound + 1} OF ${TRACKS.length}</h3>
      <table class="standings">${this.champStandings.map((s, i) => `
        <tr class="${s.isPlayer ? 'you' : ''}"><td>${i + 1}</td><td>${s.name}</td><td>${s.points} pts</td></tr>`).join('')}
      </table>` : '';
    const nextLabel = isChamp
      ? (champDone ? 'SEE FINAL STANDINGS' : 'NEXT RACE')
      : (this.mode.id === 'trial' ? 'RETRY' : 'RACE AGAIN');
    el.innerHTML = `
      <div class="panel results-panel">
        <h2>${playerRow.position === 1 ? '🏆 YOU WIN!' : `FINISH — ${ordinal(playerRow.position)}`}</h2>
        <p class="tag">${this.trackDef.name} · ${this.mode.name}${playerRow.bestLap > 0 ? ` · Best lap ${formatTime(playerRow.bestLap)}` : ''}</p>
        <table class="results">
          <tr><th>POS</th><th>DRIVER</th><th>TIME</th><th>BEST LAP</th>${isChamp ? '<th>PTS</th>' : ''}</tr>
          ${rows}
        </table>
        ${standings}
        <div class="row">
          <button class="big" data-id="next">${nextLabel}</button>
          <button class="big ghost" data-id="menu">MAIN MENU</button>
        </div>
      </div>`;
    this.menuItems = ['next', 'menu'];
    this.menuIndex = 0;
    this.highlightMenu();
  }

  showPause() {
    this.screenBeforePause = this.screen;
    this.screen = 'paused';
    this.hud.showMenu('menuPause');
    const el = document.getElementById('menuPause');
    el.innerHTML = `
      <div class="panel">
        <h2>PAUSED</h2>
        <p class="tag">${this.trackDef.name} · LAP ${Math.min(this.racers[0]?.lap ?? 1, RACE_LAPS)}/${RACE_LAPS} · ${formatTime(this.raceTime)}</p>
        <button class="big" data-id="resume">RESUME</button>
        <button class="big ghost" data-id="restart">RESTART RACE</button>
        <button class="big ghost" data-id="quit">QUIT TO MENU</button>
      </div>`;
    this.menuItems = ['resume', 'restart', 'quit'];
    this.menuIndex = 0;
    this.highlightMenu();
    this.hud.announce('Paused.');
  }

  // ------------------------------------------------------------ menu actions --

  /** Handle a chosen menu item (by data-id). */
  choose(id) {
    this.audio.ensure();
    this.audio.click();
    if (this.screen === 'title') {
      if (id === 'start') this.showModeSelect();
      else if (id === 'howto') this.showHowTo();
      else if (id === 'back') this.showTitle();
      return;
    }
    if (this.screen === 'mode') {
      if (id === 'back') this.showTitle();
      else {
        this.mode = MODES[id];
        if (id === 'champ') {
          this.champRound = 0;
          this.champPoints = new Map();
          this.selectTrack(TRACKS[0].id);
          this.showCarSelect();
        } else this.showTrackSelect();
      }
      return;
    }
    if (this.screen === 'track') {
      if (id === 'back') this.showModeSelect();
      else {
        this.selectTrack(id);
        this.showCarSelect();
      }
      return;
    }
    if (this.screen === 'car') {
      if (id === 'back') {
        if (this.mode.id === 'champ') this.showModeSelect();
        else this.showTrackSelect();
      } else {
        this.carDef = CARS.find((c) => c.id === id) ?? CARS[0];
        this.startRace();
      }
      return;
    }
    if (this.screen === 'results') {
      if (id === 'menu') {
        this.showTitle();
        this.renderTitleBest();
      } else if (id === 'next') {
        if (this.mode.id === 'champ' && this.champRound < TRACKS.length - 1) {
          this.champRound += 1;
          this.selectTrack(TRACKS[this.champRound].id);
          this.showCarSelect();
        } else if (this.mode.id === 'champ') {
          this.showTitle();
          this.renderTitleBest();
        } else {
          this.startRace();
        }
      }
      return;
    }
    if (this.screen === 'paused') {
      if (id === 'resume') {
        this.screen = this.screenBeforePause;
        this.hud.showRace();
      } else if (id === 'restart') {
        this.startRace();
      } else if (id === 'quit') {
        this.showTitle();
        this.renderTitleBest();
      }
      return;
    }
  }

  // ------------------------------------------------------------ minimap data --

  /** HUD state for one frame: player, cars on the minimap, track outline. */
  hudState() {
    const player = this.racers[0];
    const cars = this.racers.map((r) => {
      const pos = this.track.worldAt(r.s, r.d);
      return {
        x: pos.x, z: pos.z, isPlayer: r.isPlayer,
        cssColor: `#${r.color.toString(16).padStart(6, '0')}`,
      };
    });
    const minimapPoints = [];
    for (let i = 0; i < this.track.samples.length; i += 16) {
      minimapPoints.push({ x: this.track.samples[i].pos.x, z: this.track.samples[i].pos.z });
    }
    return {
      player,
      cars,
      minimapPoints,
      laps: RACE_LAPS,
      raceTime: this.raceTime,
      trackName: this.trackDef.name,
      modeName: this.mode.name,
    };
  }

  // ------------------------------------------------------------------- frame --

  /** The main loop: fixed-step sim, then render + HUD. */
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    this.frameCount += 1;
    const dt = Math.min((now - this.lastNow) / 1000, 0.25);
    this.lastNow = now;
    if (this.frozen) {
      this.renderer.render();
      return;
    }
    // Menu input.
    const actions = this.input.takeActions();
    const click = this.input.takeClick();
    if (click) {
      this.choose(click.dataset.id);
    }
    if (SCREENS.includes(this.screen) && !['countdown', 'race'].includes(this.screen)) {
      const move = this.input.menuMove();
      if (move === -1 || move === 1) {
        this.menuIndex = (this.menuIndex + move + this.menuItems.length) % this.menuItems.length;
        this.highlightMenu();
        this.audio.ensure();
      }
      if (actions & ACTION_CONFIRM) this.choose(this.menuItems[this.menuIndex]);
      if (actions & ACTION_BACK) {
        if (this.screen === 'title') this.showTitle();
        else this.choose('back');
      }
    }
    // Race input.
    if (this.screen === 'race') {
      if (actions & ACTION_PAUSE) this.showPause();
      if (actions & ACTION_RESET) {
        this.racers[0].resetToTrack();
        this.hud.showMessage('RESET TO TRACK', 1.2);
      }
    } else if (this.screen === 'paused') {
      // Confirm is handled by the menu block above (Resume / Restart / Quit);
      // P/Esc alone resumes.
      if (actions & ACTION_PAUSE) {
        this.screen = this.screenBeforePause;
        this.hud.showRace();
      }
    } else if (this.screen === 'countdown') {
      if (actions & ACTION_PAUSE) this.showPause();
    }

    // Fixed-step simulation.
    if (this.screen === 'countdown' || this.screen === 'race') {
      this.accumulator += dt;
      let guard = 0;
      while (this.accumulator >= STEP && guard < 12) {
        this.stepRace(STEP);
        this.accumulator -= STEP;
        guard += 1;
      }
      if (guard >= 12) this.accumulator = 0;
    } else {
      this.accumulator = 0;
    }

    // Camera + HUD + audio.
    const player = this.racers[0];
    if (player && (this.screen === 'countdown' || this.screen === 'race' || this.screen === 'paused' || this.screen === 'results')) {
      this.renderer.updateCamera(player, dt);
      this.renderer.updateWeather(player, dt);
      this.renderer.updateParticles(dt);
      if (this.screen === 'race' || this.screen === 'countdown') this.hud.update(this.hudState());
      if (player.finished && this.screen === 'race') this.renderer.emitConfetti(this.track);
      this.audio.update(player, this.screen === 'race');
    } else if (this.screen === 'title' || this.screen === 'mode' || this.screen === 'track' || this.screen === 'car') {
      // Idle attract camera: slow orbit around the start line.
      const t = now / 1000;
      const centre = this.track.worldAt(60, 0);
      this.renderer.camera.position.set(
        centre.x + Math.sin(t * 0.08) * 55,
        centre.y + 22,
        centre.z + Math.cos(t * 0.08) * 55,
      );
      this.renderer.camera.lookAt(centre.x, centre.y + 2, centre.z);
      this.renderer.updateParticles(dt);
    }
    this.renderer.render();
  }

  /** Start the loop. */
  run() {
    this.lastNow = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }
}
