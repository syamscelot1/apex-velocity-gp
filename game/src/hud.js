// APEX VELOCITY GP — hud.js
// The HUD and every menu: DOM overlays over the 3D canvas. Speed, lap,
// position, race time, best/last lap, nitro bar, a live minimap with a dot
// per car, track name, centre messages and countdown lights. Menus are plain
// DOM so they are keyboard + mouse navigable and legible in screenshots.

import { formatGap, formatTime, ordinal } from './config.js';

const POSITION_COLORS = ['#ffd24d', '#d8d8d8', '#ff8a3d', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff'];

/** All HUD + menu DOM. Created once from the elements in index.html. */
export class HUD {
  constructor() {
    this.el = {};
    for (const id of [
      'hud', 'speed', 'speedUnit', 'position', 'lap', 'raceTime', 'bestLap', 'lastLap',
      'gap', 'nitroFill', 'nitroLabel', 'trackName', 'modeName', 'message', 'countdown',
      'minimap', 'menuTitle', 'menuTrack', 'menuCar', 'menuMode', 'menuResults',
      'menuPause', 'menuHelp', 'status',
    ]) {
      this.el[id] = document.getElementById(id);
    }
    this.mapCtx = this.el.minimap.getContext('2d');
    this.messageTimer = 0;
    this.countdownValue = '';
  }

  /** Show the in-race HUD, hide menus. */
  showRace() {
    this.el.hud.style.display = 'block';
    for (const m of ['menuTitle', 'menuTrack', 'menuCar', 'menuMode', 'menuResults', 'menuPause']) {
      this.el[m].style.display = 'none';
    }
  }

  /** Show one menu screen, hide the HUD. */
  showMenu(name) {
    this.el.hud.style.display = 'none';
    for (const m of ['menuTitle', 'menuTrack', 'menuCar', 'menuMode', 'menuResults', 'menuPause']) {
      this.el[m].style.display = m === name ? 'flex' : 'none';
    }
  }

  /** Centre message that fades after `seconds`. */
  showMessage(text, seconds = 2.2) {
    this.el.message.textContent = text;
    this.el.message.style.opacity = '1';
    this.messageTimer = seconds;
  }

  /** Countdown lights: '3', '2', '1', 'GO' or '' to hide. */
  setCountdown(value) {
    if (value === this.countdownValue) return;
    this.countdownValue = value;
    if (!value) {
      this.el.countdown.style.display = 'none';
      return;
    }
    this.el.countdown.style.display = 'flex';
    const lights = this.el.countdown.querySelectorAll('.light');
    const n = value === 'GO' ? 3 : Number.parseInt(value, 10);
    lights.forEach((light, i) => {
      const on = value === 'GO' ? true : i < 4 - n;
      light.classList.toggle('on', on);
      light.classList.toggle('go', value === 'GO');
    });
    const label = this.el.countdown.querySelector('.count-label');
    if (label) label.textContent = value;
  }

  /** Per-frame HUD refresh from the race state. */
  update(state) {
    const p = state.player;
    this.el.speed.textContent = String(Math.round(p.kmh));
    this.el.position.textContent = ordinal(p.position);
    this.el.position.style.color = POSITION_COLORS[p.position - 1] ?? '#ffffff';
    this.el.lap.textContent = `LAP ${Math.min(p.lap, state.laps)}/${state.laps}`;
    this.el.raceTime.textContent = formatTime(state.raceTime);
    this.el.bestLap.textContent = formatTime(p.bestLapTime);
    this.el.lastLap.textContent = formatTime(p.lastLapTime);
    this.el.gap.textContent = p.position === 1
      ? `LEADER`
      : `GAP ${formatGap(p.gapAhead ?? 0)}`;
    this.el.nitroFill.style.width = `${Math.round(p.nitro)}%`;
    this.el.nitroFill.classList.toggle('active', p.nitroActive);
    this.el.nitroLabel.textContent = p.nitroActive ? 'NITRO!' : 'NITRO — SHIFT';
    this.el.trackName.textContent = state.trackName;
    this.el.modeName.textContent = state.modeName;
    if (this.messageTimer > 0) {
      this.messageTimer -= 1 / 60;
      if (this.messageTimer <= 0) this.el.message.style.opacity = '0';
    }
    this.drawMinimap(state);
  }

  /** Minimap: track outline + a dot per car (player = white, AI = their colour). */
  drawMinimap(state) {
    const ctx = this.mapCtx;
    const w = this.el.minimap.width;
    const h = this.el.minimap.height;
    ctx.clearRect(0, 0, w, h);
    const pts = state.minimapPoints;
    if (!pts || pts.length === 0) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of pts) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
    const pad = 12;
    const scale = Math.min((w - pad * 2) / (maxX - minX || 1), (h - pad * 2) / (maxZ - minZ || 1));
    const ox = (w - (maxX - minX) * scale) / 2 - minX * scale;
    const oz = (h - (maxZ - minZ) * scale) / 2 - minZ * scale;
    const px = (x) => x * scale + ox;
    const pz = (z) => z * scale + oz;
    // Track outline.
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(px(p.x), pz(p.z));
      else ctx.lineTo(px(p.x), pz(p.z));
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3;
    ctx.stroke();
    // Start line tick.
    const s0 = pts[0];
    ctx.fillStyle = '#ffd24d';
    ctx.fillRect(px(s0.x) - 3, pz(s0.z) - 3, 6, 6);
    // Car dots.
    for (const car of state.cars) {
      ctx.beginPath();
      ctx.arc(px(car.x), pz(car.z), car.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = car.isPlayer ? '#ffffff' : car.cssColor;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  /** Screen-reader status line. */
  announce(text) {
    this.el.status.textContent = text;
  }
}

/** Build a stat bar (label + filled bar) for the car-select screen. */
export function statBar(label, value01) {
  const pct = Math.round(value01 * 100);
  return `<div class="stat"><span>${label}</span><div class="bar"><div class="fill" style="width:${pct}%"></div></div><b>${pct}</b></div>`;
}

/** A button row helper: returns the HTML for a list of options. */
export function optionButton(id, title, sub) {
  return `<button class="opt" data-id="${id}"><b>${title}</b><span>${sub}</span></button>`;
}
