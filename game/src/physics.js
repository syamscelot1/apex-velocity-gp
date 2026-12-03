// APEX VELOCITY GP — physics.js
// Arcade car physics in track space: every car lives at (s, d) — metres along
// the loop and metres left/right of the centre line — with a heading relative
// to the road. That makes laps, wrong-way, off-track and positions exact, and
// keeps cars on a spline track without a full 3D collision world.
//
// One Racer is shared by the player and the AI; the AI only differs in what
// fills its input each step (see ai.js).

import { HALF_WIDTH, RACE_LAPS, STEP, clamp, wrapAngle } from './config.js';

/** Nitro: full meter in seconds of boost; drift and pickups refill it. */
export const NITRO_MAX = 100;
/** Nitro drain per second while boosting. */
export const NITRO_DRAIN = 34;
/** Nitro gained per second of drifting. */
export const NITRO_DRIFT_GAIN = 26;
/** Pickup: nitro gained when crossing a nitro pad. */
export const NITRO_PAD_GAIN = 45;

/** Nitro pads: fixed distances along each track (fractions of track length). */
export const PAD_FRACTIONS = [0.22, 0.52, 0.82];

/** One car on the track. */
export class Racer {
  constructor(track, carDef, index, isPlayer, driverName, color) {
    this.track = track;
    this.carDef = carDef;
    this.index = index;
    this.isPlayer = isPlayer;
    this.driverName = driverName;
    this.color = color;
    /** Distance along the loop (metres, 0..length). */
    this.s = 0;
    /** Lateral offset (metres, + = right of centre). */
    this.d = 0;
    /** Absolute heading (yaw, radians; 0 = +Z). */
    this.heading = 0;
    /** Forward speed (m/s). */
    this.speed = 0;
    /** Nitro meter 0..100. */
    this.nitro = 60;
    /** Whether nitro is boosting right now. */
    this.nitroActive = false;
    /** Whether the car is drifting right now. */
    this.drifting = false;
    /** Drift points banked this drift (score flavour, shown as DRIFT +N). */
    this.driftScore = 0;
    this.driftTime = 0;
    /** Off-track flag (outside the road). */
    this.offTrack = false;
    /** Wrong-way flag. */
    this.wrongWay = false;
    /** Lap counting. */
    this.lap = 1;
    this.lapsDone = 0;
    /** Whether the car has crossed the start line to begin lap 1. */
    this.started = false;
    /** Total race progress in metres (laps * length + s), for positions. */
    this.progress = 0;
    /** Lap timing. */
    this.lapStartTime = 0;
    this.lastLapTime = 0;
    this.bestLapTime = 0;
    this.lapTimes = [];
    /** Finished the race (crossed the line on the final lap). */
    this.finished = false;
    this.finishTime = 0;
    /** Race position (1..8), recomputed by the game each step. */
    this.position = index + 1;
    /** Gap to the car ahead, in seconds (null when leader). */
    this.gapAhead = null;
    /** Collision shake / spark flags, read by the renderer. */
    this.hitWall = false;
    this.hitCar = false;
    /** Steering input smoothing. */
    this.steerSmooth = 0;
    /** Nitro pads already collected this lap (by pad index). */
    this.padsHit = new Set();
    /** Wrong-way accumulation (seconds driving backwards along the track). */
    this.wrongWayTime = 0;
    /** Speed at the previous step, for the HUD delta. */
    this.prevSpeed = 0;
  }

  /** Place the car on the grid: staggered rows behind the start line. */
  placeOnGrid(row, col) {
    this.s = this.track.length - 14 - row * 9;
    this.d = col === 0 ? -3.4 : 3.4;
    this.heading = this.track.yawAt(this.s);
    this.speed = 0;
    this.lap = 1;
    this.lapsDone = 0;
    this.started = false;
    this.progress = this.s - this.track.length; // grid sits before the line
    this.lapStartTime = 0;
    this.lastLapTime = 0;
    this.bestLapTime = 0;
    this.lapTimes = [];
    this.finished = false;
    this.finishTime = 0;
    this.nitro = 60;
    this.drifting = false;
    this.driftScore = 0;
    this.offTrack = false;
    this.wrongWay = false;
    this.padsHit = new Set();
  }

  /** One physics step. `input` is {throttle, brake, steer, drift, nitro} in [-1, 1] / booleans. */
  update(input, dt, raceTime) {
    const car = this.carDef;
    const track = this.track;
    this.prevSpeed = this.speed;
    this.hitWall = false;
    this.hitCar = false;

    const roadYaw = track.yawAt(this.s);
    const headingError = wrapAngle(this.heading - roadYaw);

    // --- steering -----------------------------------------------------------
    const speedFactor = clamp(Math.abs(this.speed) / 18, 0, 1);
    const steerTarget = clamp(input.steer, -1, 1);
    this.steerSmooth += (steerTarget - this.steerSmooth) * Math.min(1, dt * 9);
    const steerRate = 2.1 * car.grip * (this.drifting ? 1.85 : 1) * (0.35 + 0.65 * speedFactor);
    const dir = this.speed >= -0.5 ? 1 : -1;
    this.heading += this.steerSmooth * steerRate * dt * dir;

    // --- longitudinal -------------------------------------------------------
    let topSpeed = car.topSpeed;
    this.nitroActive = false;
    if (input.nitro && this.nitro > 0 && this.speed > 8) {
      this.nitroActive = true;
      topSpeed += 13;
      this.nitro = Math.max(0, this.nitro - NITRO_DRAIN * dt);
    }
    const accel = car.accel * (this.nitroActive ? 1.45 : 1);
    if (input.throttle > 0) {
      this.speed += accel * input.throttle * dt * (1 - Math.max(0, this.speed / topSpeed) * 0.85);
    }
    if (input.brake > 0) {
      if (this.speed > 0.5) this.speed -= 34 * input.brake * dt;
      else this.speed -= 14 * input.brake * dt; // reverse
    }
    // Drag + rolling resistance.
    this.speed -= this.speed * 0.12 * dt + Math.sign(this.speed) * 1.6 * dt;
    if (Math.abs(this.speed) < 0.15 && input.throttle <= 0 && input.brake <= 0) this.speed = 0;
    this.speed = clamp(this.speed, -13, topSpeed + 6);

    // --- drift --------------------------------------------------------------
    const wantDrift = input.drift && Math.abs(this.speed) > 14 && Math.abs(this.steerSmooth) > 0.25;
    if (wantDrift && !this.drifting) {
      this.drifting = true;
      this.driftTime = 0;
      this.driftScore = 0;
    }
    if (this.drifting) {
      this.driftTime += dt;
      this.driftScore += Math.abs(this.speed) * dt * 2.2;
      this.nitro = Math.min(NITRO_MAX, this.nitro + NITRO_DRIFT_GAIN * dt);
      if (!wantDrift || Math.abs(this.speed) < 10) {
        this.drifting = false;
      }
    }

    // --- move in track space ------------------------------------------------
    const forward = Math.cos(headingError);
    const lateral = Math.sin(headingError);
    const gripFactor = this.drifting ? 0.55 : car.grip;
    const ds = this.speed * forward * dt;
    const dd = this.speed * lateral * dt * (this.drifting ? 1.35 : 1) * (1.15 - clamp(gripFactor, 0.5, 1.25) * 0.35);
    this.s += ds;
    this.d += dd;
    // Heading relaxes toward the road when gripping (the car straightens out).
    if (!this.drifting) {
      this.heading -= wrapAngle(this.heading - roadYaw) * clamp(car.grip * 0.9 * dt * (0.4 + speedFactor), 0, 0.2);
    }

    // --- off-track ----------------------------------------------------------
    this.offTrack = Math.abs(this.d) > HALF_WIDTH + 0.4;
    if (this.offTrack) {
      // Gravel/shoulder: heavy drag + rumble.
      this.speed -= this.speed * 0.9 * dt;
      this.speed = clamp(this.speed, -13, Math.min(this.speed, 26));
    }

    // --- walls --------------------------------------------------------------
    const wallAt = HALF_WIDTH + 0.9;
    if (Math.abs(this.d) > wallAt) {
      this.d = Math.sign(this.d) * wallAt;
      this.heading = roadYaw + wrapAngle(this.heading - roadYaw) * 0.4;
      if (Math.abs(this.speed) > 6) {
        this.speed *= 0.82;
        this.hitWall = true;
      }
    }

    // --- nitro pads ---------------------------------------------------------
    for (let i = 0; i < PAD_FRACTIONS.length; i += 1) {
      const padS = PAD_FRACTIONS[i] * track.length;
      const prevS = this.s - ds;
      const crossed = (prevS < padS && this.s >= padS) || (prevS > padS && this.s <= padS);
      if (crossed && !this.padsHit.has(i) && Math.abs(this.d) < HALF_WIDTH) {
        this.padsHit.add(i);
        this.nitro = Math.min(NITRO_MAX, this.nitro + NITRO_PAD_GAIN);
      }
    }

    // --- laps ---------------------------------------------------------------
    const prevProgress = this.progress;
    if (this.s >= track.length) {
      this.s -= track.length;
      this.padsHit.clear();
      if (!this.started) {
        // First crossing of the line: the race starts, lap 1 begins.
        this.started = true;
        this.lapStartTime = raceTime;
      } else {
        this.lapsDone += 1;
        this.crossLap(raceTime);
      }
    } else if (this.s < 0) {
      this.s += track.length;
      if (this.started) this.lapsDone = Math.max(0, this.lapsDone - 1);
    }
    this.progress = (this.started ? this.lapsDone : -1) * track.length + this.s;
    if (this.progress < prevProgress - track.length * 0.5) {
      // Wrapped backwards across the line (should not happen): keep it sane.
      this.progress = prevProgress;
    }

    // --- wrong way ----------------------------------------------------------
    if (ds < -0.05 && this.speed > 4) {
      this.wrongWayTime += dt;
      this.wrongWay = this.wrongWayTime > 0.8;
    } else {
      this.wrongWayTime = Math.max(0, this.wrongWayTime - dt * 2);
      if (this.wrongWayTime < 0.2) this.wrongWay = false;
    }
  }

  /** Called when the car crosses the start/finish line. */
  crossLap(raceTime) {
    const lapTime = raceTime - this.lapStartTime;
    if (this.lapsDone >= 1 && lapTime > 5) {
      this.lastLapTime = lapTime;
      this.lapTimes.push(lapTime);
      if (this.bestLapTime === 0 || lapTime < this.bestLapTime) this.bestLapTime = lapTime;
    }
    this.lapStartTime = raceTime;
    this.lap = Math.min(RACE_LAPS, this.lapsDone + 1);
    if (this.lapsDone >= RACE_LAPS) {
      this.finished = true;
      this.finishTime = raceTime;
    }
  }

  /** Snap the car back onto the road, facing the right way (R key). */
  resetToTrack() {
    this.d = 0;
    this.heading = this.track.yawAt(this.s);
    this.speed = Math.min(this.speed, 12);
    this.drifting = false;
    this.wrongWay = false;
    this.wrongWayTime = 0;
  }

  /** Speed in km/h for the HUD. */
  get kmh() {
    return Math.abs(this.speed) * 3.6;
  }
}

/**
 * Car-to-car collisions: cheap pair check in track space. Cars that overlap
 * are pushed apart laterally and the trailing car loses a little speed.
 */
export function resolveCarCollisions(racers) {
  for (let i = 0; i < racers.length; i += 1) {
    for (let j = i + 1; j < racers.length; j += 1) {
      const a = racers[i];
      const b = racers[j];
      if (a.finished || b.finished) continue;
      let ds = b.s - a.s;
      const L = a.track.length;
      if (ds > L / 2) ds -= L;
      if (ds < -L / 2) ds += L;
      const dd = b.d - a.d;
      if (Math.abs(ds) < 4.6 && Math.abs(dd) < 2.3) {
        const push = (2.3 - Math.abs(dd)) / 2;
        const dir = dd >= 0 ? 1 : -1;
        a.d -= dir * push;
        b.d += dir * push;
        const trailing = ds > 0 ? a : b;
        const leading = ds > 0 ? b : a;
        if (trailing.speed > leading.speed) {
          trailing.speed = leading.speed * 0.96;
          trailing.hitCar = true;
        }
        a.hitCar = true;
        b.hitCar = true;
      }
    }
  }
}
