// APEX VELOCITY GP — render.js
// The Three.js scene: sky/fog/lights per track, the chase camera with FOV
// kick and shake, and every particle system — drift smoke, wall sparks,
// finish confetti, and the track's weather (rain streaks in the city, drifting
// ash on the ridge). Skid marks are a dynamic quad pool laid on the road.

import { HALF_WIDTH, clamp } from './config.js';

/** Maximum particles in one system. */
const MAX_PARTICLES = 900;
/** Maximum skid-mark quads on the road at once. */
const MAX_SKIDS = 500;

/** A soft round sprite for particle points (smoke, sparks): a radial gradient. */
function softDotTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/** One particle system: a Points cloud with per-particle velocity/life/size. */
class ParticleSystem {
  constructor(scene, size, color, opacity, gravity, additive, soft) {
    this.max = MAX_PARTICLES;
    this.gravity = gravity;
    this.positions = new Float32Array(this.max * 3);
    this.velocities = new Float32Array(this.max * 3);
    this.life = new Float32Array(this.max);
    this.maxLife = new Float32Array(this.max);
    this.sizes = new Float32Array(this.max);
    this.head = 0;
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));
    const mat = new THREE.PointsMaterial({
      size,
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      sizeAttenuation: true,
    });
    if (soft) mat.map = softDotTexture();
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  spawn(x, y, z, vx, vy, vz, life, size) {
    const i = this.head;
    this.head = (this.head + 1) % this.max;
    this.positions[i * 3] = x;
    this.positions[i * 3 + 1] = y;
    this.positions[i * 3 + 2] = z;
    this.velocities[i * 3] = vx;
    this.velocities[i * 3 + 1] = vy;
    this.velocities[i * 3 + 2] = vz;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.sizes[i] = size;
  }

  update(dt) {
    for (let i = 0; i < this.max; i += 1) {
      if (this.life[i] <= 0) {
        this.sizes[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      this.positions[i * 3] += this.velocities[i * 3] * dt;
      this.positions[i * 3 + 1] += this.velocities[i * 3 + 1] * dt;
      this.positions[i * 3 + 2] += this.velocities[i * 3 + 2] * dt;
      this.velocities[i * 3 + 1] -= this.gravity * dt;
      const t = Math.max(0, this.life[i] / this.maxLife[i]);
      this.sizes[i] *= 1; // size is per-particle; shrink by hiding at end
      if (t < 0.15) this.sizes[i] = 0;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
  }
}

/** Skid marks: a pool of dark quads placed on the road under drifting wheels. */
class SkidMarks {
  constructor(scene) {
    this.max = MAX_SKIDS;
    this.positions = new Float32Array(this.max * 4 * 3);
    this.head = 0;
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    const idx = [];
    for (let i = 0; i < this.max; i += 1) {
      const a = i * 4;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(
      this.geo,
      new THREE.MeshBasicMaterial({ color: 0x0a0a0a, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  /** Lay one quad at (x, z) with yaw and size. */
  add(x, y, z, yaw, width, length) {
    const i = this.head;
    this.head = (this.head + 1) % this.max;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const hw = width / 2;
    const hl = length / 2;
    const corners = [
      [-hw, -hl], [hw, -hl], [-hw, hl], [hw, hl],
    ];
    for (let k = 0; k < 4; k += 1) {
      const [ox, oz] = corners[k];
      const wx = x + ox * c - oz * s;
      const wz = z + ox * s + oz * c;
      this.positions.set([wx, y + 0.04, wz], (i * 4 + k) * 3);
    }
    this.geo.attributes.position.needsUpdate = true;
  }

  clear() {
    this.positions.fill(0);
    this.head = 0;
    this.geo.attributes.position.needsUpdate = true;
  }
}

/** The renderer: owns the scene, camera, lights and all particle effects. */
export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1280 / 720, 0.1, 2400);
    this.camera.position.set(0, 8, -14);
    this.resize();
    window.addEventListener('resize', () => this.resize());

    this.hemi = new THREE.HemisphereLight(0xbfd9ff, 0x3d5a3a, 0.9);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff2cc, 1.25);
    this.sun.position.set(120, 220, 60);
    this.scene.add(this.sun);

    this.smoke = new ParticleSystem(this.scene, 2.4, 0xd8d8d8, 0.42, -0.4, false, true);
    this.sparks = new ParticleSystem(this.scene, 1.3, 0xffa020, 0.95, 22, true, true);
    this.confetti = new ParticleSystem(this.scene, 2.2, 0xffd24d, 0.95, 9, false, false);
    this.weather = new ParticleSystem(this.scene, 1.6, 0xcfcfcf, 0.5, 2, false, true);
    this.skids = new SkidMarks(this.scene);

    this.shake = 0;
    this.fov = 62;
    this.camPos = new THREE.Vector3(0, 8, -14);
    this.camLook = new THREE.Vector3(0, 1, 0);
    this.weatherTimer = 0;
    this.weatherKind = 'clear';
    this.track = null;
  }

  resize() {
    const w = this.canvas.clientWidth || 1280;
    const h = this.canvas.clientHeight || 720;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Apply a track's sky, fog and lighting. */
  setTrack(track) {
    this.track = track;
    const def = track.def;
    this.scene.background = new THREE.Color(def.sky);
    this.scene.fog = new THREE.Fog(def.fog, def.fogNear, def.fogFar);
    this.sun.color.setHex(def.sun);
    this.sun.intensity = def.sunIntensity;
    this.hemi.color.setHex(def.hemiSky);
    this.hemi.groundColor.setHex(def.hemiGround);
    this.weatherKind = def.weather;
    this.skids.clear();
  }

  /** Place the camera exactly (for staged shots): overrides the chase cam. */
  setCamera(x, y, z, lookX, lookY, lookZ, fov = 62) {
    this.camPos.set(x, y, z);
    this.camLook.set(lookX, lookY, lookZ);
    this.camera.position.set(x, y, z);
    this.camera.lookAt(lookX, lookY, lookZ);
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    this.fov = fov;
  }

  /** Chase camera behind the player car, with FOV kick and collision shake. */
  updateCamera(player, dt) {
    const track = this.track;
    if (!track) return;
    const speedKmh = player.kmh;
    const pos = track.worldAt(player.s, player.d);
    const yaw = player.heading;
    const back = 9.5 + speedKmh * 0.012;
    const height = 3.6 + speedKmh * 0.004;
    const targetPos = new THREE.Vector3(
      pos.x - Math.sin(yaw) * back,
      pos.y + height,
      pos.z - Math.cos(yaw) * back,
    );
    const targetLook = new THREE.Vector3(
      pos.x + Math.sin(yaw) * 10,
      pos.y + 1.4,
      pos.z + Math.cos(yaw) * 10,
    );
    const k = Math.min(1, dt * 7);
    this.camPos.lerp(targetPos, k);
    this.camLook.lerp(targetLook, k);
    // Shake: wall hits, off-track rumble, hard drift.
    let shakeAmp = 0;
    if (player.hitWall) this.shake = 0.5;
    if (player.offTrack && Math.abs(player.speed) > 5) shakeAmp = 0.12;
    if (player.drifting) shakeAmp = Math.max(shakeAmp, 0.06);
    this.shake = Math.max(0, this.shake - dt * 1.4);
    shakeAmp = Math.max(shakeAmp, this.shake * 0.5);
    const sx = (Math.random() - 0.5) * shakeAmp;
    const sy = (Math.random() - 0.5) * shakeAmp;
    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camLook.x, this.camLook.y, this.camLook.z);
    // FOV kick with speed and nitro.
    const targetFov = 62 + clamp(speedKmh / 240, 0, 1) * 9 + (player.nitroActive ? 6 : 0);
    this.fov += (targetFov - this.fov) * Math.min(1, dt * 4);
    if (Math.abs(this.fov - this.camera.fov) > 0.05) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Drift smoke + skid marks under a drifting car. */
  emitDriftSmoke(racer, dt) {
    if (!racer.drifting) return;
    const track = this.track;
    const pos = track.worldAt(racer.s, racer.d);
    const yaw = racer.heading;
    for (let w = -1; w <= 1; w += 2) {
      const wx = pos.x + Math.cos(yaw) * w * 0.9 + (Math.random() - 0.5) * 1.6;
      const wz = pos.z - Math.sin(yaw) * w * 0.9 + (Math.random() - 0.5) * 1.6;
      this.smoke.spawn(
        wx, pos.y + 0.3, wz,
        (Math.random() - 0.5) * 3, 1 + Math.random() * 1.5, (Math.random() - 0.5) * 3,
        0.7 + Math.random() * 0.4, 2 + Math.random() * 2,
      );
      this.skids.add(wx, pos.y, wz, yaw, 0.35, 1.2);
    }
  }

  /** Orange sparks where a car scrapes the wall. */
  emitSparks(racer) {
    if (!racer.hitWall) return;
    const track = this.track;
    const pos = track.worldAt(racer.s, racer.d);
    for (let i = 0; i < 10; i += 1) {
      this.sparks.spawn(
        pos.x, pos.y + 0.6, pos.z,
        (Math.random() - 0.5) * 12, 2 + Math.random() * 6, (Math.random() - 0.5) * 12,
        0.3 + Math.random() * 0.3, 1 + Math.random(),
      );
    }
  }

  /** Confetti burst over the finish line (called repeatedly while finishing). */
  emitConfetti(track) {
    const pos = track.worldAt(0, 0);
    for (let i = 0; i < 14; i += 1) {
      this.confetti.spawn(
        pos.x + (Math.random() - 0.5) * 24, pos.y + 8 + Math.random() * 8, pos.z + (Math.random() - 0.5) * 24,
        (Math.random() - 0.5) * 6, -1 - Math.random() * 2, (Math.random() - 0.5) * 6,
        1.6 + Math.random(), 2 + Math.random() * 2,
      );
    }
  }

  /** Ambient weather around the player car: rain streaks or drifting ash. */
  updateWeather(player, dt) {
    if (this.weatherKind === 'clear') return;
    this.weatherTimer -= dt;
    if (this.weatherTimer > 0) return;
    this.weatherTimer = 0.05;
    const track = this.track;
    const pos = track.worldAt(player.s, player.d);
    const count = this.weatherKind === 'rain' ? 6 : 3;
    for (let i = 0; i < count; i += 1) {
      const x = pos.x + (Math.random() - 0.5) * 60;
      const z = pos.z + (Math.random() - 0.5) * 60;
      if (this.weatherKind === 'rain') {
        this.weather.spawn(x, pos.y + 14 + Math.random() * 6, z, -1, -26, -1, 0.7, 1.2);
      } else {
        // Ash: slow grey-orange motes drifting sideways.
        this.weather.spawn(x, pos.y + 3 + Math.random() * 10, z, 2 + Math.random() * 3, -0.6, (Math.random() - 0.5) * 2, 2.5, 1.6);
      }
    }
  }

  /** Advance all particle systems one step. */
  updateParticles(dt) {
    this.smoke.update(dt);
    this.sparks.update(dt);
    this.confetti.update(dt);
    this.weather.update(dt);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
