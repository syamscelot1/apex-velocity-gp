// APEX VELOCITY GP — ai.js
// AI drivers: each follows a racing line (inside of corners, personal offset),
// brakes for corners by curvature, and rubber-bands to the player so the
// field stays close the whole race. Skill and aggression make the 7 drivers
// genuinely different: the best are faster and brake later, the aggressive
// ones take more risks and use more nitro.

import { clamp, rubberBandFactor, wrapAngle } from './config.js';

/** How far ahead (metres) the AI looks when steering. */
const LOOKAHEAD = 20;
/** Lateral acceleration the AI will accept in a corner (m/s^2). */
const CORNER_LAT_ACCEL = 26;

/** One AI driver, steering one Racer. */
export class AIDriver {
  constructor(racer, def, random) {
    this.racer = racer;
    this.skill = def.skill;
    this.aggression = def.aggression;
    /** Personal racing-line offset (metres), so AI cars spread across the road. */
    this.lineOffset = (random() - 0.5) * 7;
    /** Small per-driver wobble so the line is not a perfect rail. */
    this.wobblePhase = random() * Math.PI * 2;
    this.wobbleFreq = 0.004 + random() * 0.004;
    /** Nitro use: aggressive drivers boost on straights. */
    this.nitroCooldown = 0;
  }

  /** Fill an input object {throttle, brake, steer, drift, nitro} for this step. */
  drive(input, playerProgress, dt) {
    const racer = this.racer;
    const track = racer.track;
    const car = racer.carDef;

    // --- target speed -------------------------------------------------------
    // Corner speed from the curvature ahead: v = sqrt(a_lat / curvature).
    let cornerSpeed = car.topSpeed;
    for (let ahead = 8; ahead <= 60; ahead += 8) {
      const k = Math.abs(track.curvatureAt(racer.s + ahead));
      if (k > 0.001) {
        const v = Math.sqrt(CORNER_LAT_ACCEL / k);
        // Brake early for a tight corner: the sooner it comes, the slower.
        const urgency = 1 - (ahead - 8) / 52;
        cornerSpeed = Math.min(cornerSpeed, v * (1 + urgency * 0.25));
      }
    }
    // Skill: worse drivers are slower everywhere and brake earlier.
    const skillSpeed = car.topSpeed * (0.82 + 0.18 * this.skill);
    let target = Math.min(skillSpeed, cornerSpeed);
    // Rubber-banding to the player: behind speeds up, ahead eases off.
    const gap = playerProgress - racer.progress;
    target *= rubberBandFactor(gap);
    target = clamp(target, 6, car.topSpeed + 12);

    // --- throttle / brake ---------------------------------------------------
    if (racer.speed < target - 1) {
      input.throttle = 1;
      input.brake = 0;
    } else if (racer.speed > target + 2) {
      input.throttle = 0;
      input.brake = clamp((racer.speed - target) / 8, 0.2, 1);
    } else {
      input.throttle = 0.35;
      input.brake = 0;
    }

    // --- steering: aim at a look-ahead point on the racing line ------------
    const aheadS = racer.s + LOOKAHEAD;
    const kAhead = track.curvatureAt(aheadS);
    // Racing line: drift to the inside of the corner ahead.
    const lineD = clamp(-kAhead * 260, -5.5, 5.5) + this.lineOffset
      + Math.sin(racer.s * this.wobbleFreq + this.wobblePhase) * 1.2;
    const targetPoint = track.worldAt(aheadS, clamp(lineD, -6, 6));
    const myPoint = track.worldAt(racer.s, racer.d);
    const dx = targetPoint.x - myPoint.x;
    const dz = targetPoint.z - myPoint.z;
    const desiredYaw = Math.atan2(dx, dz);
    const yawError = wrapAngle(desiredYaw - racer.heading);
    input.steer = clamp(yawError * 2.4, -1, 1);

    // --- drift + nitro ------------------------------------------------------
    // Drift through tight corners when the car is a good drifter.
    input.drift = Math.abs(kAhead) > 0.045 && racer.speed > 20 && car.drift > 1.1;
    // Nitro on a straight when the meter is full and the driver is aggressive.
    this.nitroCooldown -= dt;
    input.nitro = false;
    if (this.aggression > 0.6 && racer.nitro > 55 && Math.abs(kAhead) < 0.012
      && racer.speed > 25 && this.nitroCooldown <= 0) {
      input.nitro = true;
      this.nitroCooldown = 1.5 + (1 - this.aggression) * 2;
    }

    // --- recovery -----------------------------------------------------------
    if (racer.wrongWay || racer.offTrack) {
      input.steer = clamp(wrapAngle(track.yawAt(racer.s) - racer.heading) * 2, -1, 1);
      input.throttle = racer.wrongWay ? 0 : 0.7;
      input.brake = racer.wrongWay ? 1 : 0;
      input.drift = false;
    }
    return input;
  }
}

/**
 * Autopilot for the player car in ?shot= staging: full throttle, the same
 * racing-line steering as the AI, no rubber-banding. Deterministic.
 */
export function autopilotInput(racer, input) {
  const track = racer.track;
  const car = racer.carDef;
  let cornerSpeed = car.topSpeed;
  for (let ahead = 8; ahead <= 60; ahead += 8) {
    const k = Math.abs(track.curvatureAt(racer.s + ahead));
    if (k > 0.001) cornerSpeed = Math.min(cornerSpeed, Math.sqrt(CORNER_LAT_ACCEL / k) * 1.1);
  }
  const target = Math.min(car.topSpeed, cornerSpeed);
  if (racer.speed < target - 1) {
    input.throttle = 1;
    input.brake = 0;
  } else if (racer.speed > target + 2) {
    input.throttle = 0;
    input.brake = clamp((racer.speed - target) / 8, 0.2, 1);
  } else {
    input.throttle = 0.4;
    input.brake = 0;
  }
  const aheadS = racer.s + LOOKAHEAD;
  const kAhead = track.curvatureAt(aheadS);
  const lineD = clamp(-kAhead * 260, -5.5, 5.5);
  const targetPoint = track.worldAt(aheadS, lineD);
  const myPoint = track.worldAt(racer.s, racer.d);
  const desiredYaw = Math.atan2(targetPoint.x - myPoint.x, targetPoint.z - myPoint.z);
  input.steer = clamp(wrapAngle(desiredYaw - racer.heading) * 2.4, -1, 1);
  input.drift = false;
  input.nitro = racer.nitro > 80 && Math.abs(kAhead) < 0.01;
  return input;
}
