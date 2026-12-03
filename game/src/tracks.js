// APEX VELOCITY GP — tracks.js
// Builds a circuit from its config: the closed spline, sampled centre line with
// tangents/curvature/distances, the road ribbon + shoulders + walls, the start
// gantry, and the track's scenery (sea + cliffs, neon city, volcano + mountains).
import { HALF_WIDTH, clamp } from './config.js';

/** How many samples the centre line is split into (one per ~2 m). */
export const SAMPLES = 800;

/** A canvas texture helper: draw once, use as a repeating road / checker texture. */
function canvasTexture(width, height, draw, repeatX = 1, repeatY = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

/** Checkered start-line texture. */
function checkerTexture() {
  return canvasTexture(128, 128, (ctx, w, h) => {
    const s = 16;
    for (let y = 0; y < h / s; y += 1) {
      for (let x = 0; x < w / s; x += 1) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#111111' : '#f8f8f8';
        ctx.fillRect(x * s, y * s, s, s);
      }
    }
  }, 1, 1);
}

/** Road texture: asphalt with a centre dashed line and edge lines. */
function roadTexture(roadColor) {
  const css = `#${roadColor.toString(16).padStart(6, '0')}`;
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, w, h);
    // asphalt speckle
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    for (let i = 0; i < 500; i += 1) ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    // edge lines
    ctx.fillStyle = '#e8e8e8';
    ctx.fillRect(6, 0, 5, h);
    ctx.fillRect(w - 11, 0, 5, h);
    // centre dashes
    ctx.fillStyle = '#ffd24d';
    ctx.fillRect(w / 2 - 3, 20, 6, 90);
    ctx.fillRect(w / 2 - 3, 150, 6, 90);
  }, 1, 1);
}

/** A billboard texture with big text, for trackside advertising boards. */
function billboardTexture(text, bg, fg) {
  return canvasTexture(512, 128, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = fg;
    ctx.font = 'bold 40px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 4);
  });
}

/**
 * One sampled circuit: centre line, tangents, curvature, distances, and the
 * Three.js group holding road, walls, gantry and scenery. Cars live in track
 * space (s = metres along the loop, d = metres left/right of the centre).
 */
export class Track {
  constructor(def) {
    this.def = def;
    this.id = def.id;
    this.name = def.name;
    this.short = def.short;
    this.laps = def.laps;
    this.weather = def.weather;
    const pts = def.points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', def.tension);
    this.length = this.curve.getLength();
    this.samples = [];
    let dist = 0;
    let prev = null;
    for (let i = 0; i < SAMPLES; i += 1) {
      const u = i / SAMPLES;
      const pos = this.curve.getPointAt(u);
      const tan = this.curve.getTangentAt(u).normalize();
      if (prev) dist += pos.distanceTo(prev);
      this.samples.push({ pos, tan, dist, u });
      prev = pos.clone();
    }
    // Curvature from tangent change (1/m); smooth it so AI corner speeds are stable.
    for (let i = 0; i < SAMPLES; i += 1) {
      const a = this.samples[(i - 1 + SAMPLES) % SAMPLES].tan;
      const b = this.samples[(i + 1) % SAMPLES].tan;
      const d = b.clone().sub(a);
      const ds = (2 * this.length) / SAMPLES;
      this.samples[i].curvature = clamp(d.length() / ds, -0.2, 0.2);
      // Signed: positive when the road turns left.
      const cross = a.x * b.z - a.z * b.x;
      this.samples[i].signedCurvature = this.samples[i].curvature * (cross < 0 ? 1 : -1);
    }
    this.group = new THREE.Group();
    this.buildRoad();
    this.buildGantry();
    this.buildScenery();
  }

  /** Sample index for a distance s (wrapped). */
  indexAt(s) {
    const wrapped = ((s % this.length) + this.length) % this.length;
    return Math.floor((wrapped / this.length) * SAMPLES) % SAMPLES;
  }

  /** Centre-line point at distance s. */
  pointAt(s) {
    return this.samples[this.indexAt(s)].pos;
  }

  /** Tangent (unit) at distance s. */
  tangentAt(s) {
    return this.samples[this.indexAt(s)].tan;
  }

  /** Signed curvature (1/m) at distance s. */
  curvatureAt(s) {
    return this.samples[this.indexAt(s)].signedCurvature;
  }

  /** Yaw of the road direction at distance s. */
  yawAt(s) {
    const t = this.tangentAt(s);
    return Math.atan2(t.x, t.z);
  }

  /** Right vector (unit, horizontal) at distance s. */
  rightAt(s) {
    const t = this.tangentAt(s);
    return new THREE.Vector3(-t.z, 0, t.x).normalize();
  }

  /** World position of track-space (s, d): d is metres to the right of centre. */
  worldAt(s, d, out = new THREE.Vector3()) {
    const sample = this.samples[this.indexAt(s)];
    const r = this.rightAt(s);
    out.copy(sample.pos).addScaledVector(r, d);
    return out;
  }

  /** Build the road ribbon, shoulders and barrier walls. */
  buildRoad() {
    const def = this.def;
    const n = SAMPLES;
    const hw = HALF_WIDTH;
    // Road ribbon.
    const roadGeo = new THREE.BufferGeometry();
    const roadPos = new Float32Array((n + 1) * 2 * 3);
    const roadUv = new Float32Array((n + 1) * 2 * 2);
    const roadIdx = [];
    for (let i = 0; i <= n; i += 1) {
      const sm = this.samples[i % n];
      const r = new THREE.Vector3(-sm.tan.z, 0, sm.tan.x).normalize();
      const left = sm.pos.clone().addScaledVector(r, -hw);
      const right = sm.pos.clone().addScaledVector(r, hw);
      roadPos.set([left.x, left.y + 0.02, left.z, right.x, right.y + 0.02, right.z], i * 6);
      const v = (sm.dist / 24) % 1;
      roadUv.set([0, v, 1, v], i * 4);
      if (i < n) {
        const a = i * 2;
        roadIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    roadGeo.setAttribute('position', new THREE.BufferAttribute(roadPos, 3));
    roadGeo.setAttribute('uv', new THREE.BufferAttribute(roadUv, 2));
    roadGeo.setIndex(roadIdx);
    roadGeo.computeVertexNormals();
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTexture(def.road),
      roughness: def.weather === 'rain' ? 0.35 : 0.9,
      metalness: def.weather === 'rain' ? 0.35 : 0.0,
    });
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.receiveShadow = false;
    this.group.add(road);

    // Shoulders: a wider, flatter ribbon just under the road edges.
    const shGeo = new THREE.BufferGeometry();
    const shPos = new Float32Array((n + 1) * 2 * 3);
    const shIdx = [];
    for (let i = 0; i <= n; i += 1) {
      const sm = this.samples[i % n];
      const r = new THREE.Vector3(-sm.tan.z, 0, sm.tan.x).normalize();
      const left = sm.pos.clone().addScaledVector(r, -(hw + 4));
      const right = sm.pos.clone().addScaledVector(r, hw + 4);
      shPos.set([left.x, left.y - 0.05, left.z, right.x, right.y - 0.05, right.z], i * 6);
      if (i < n) {
        const a = i * 2;
        shIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    shGeo.setAttribute('position', new THREE.BufferAttribute(shPos, 3));
    shGeo.setIndex(shIdx);
    shGeo.computeVertexNormals();
    const shoulder = new THREE.Mesh(shGeo, new THREE.MeshStandardMaterial({ color: def.shoulder, roughness: 1 }));
    this.group.add(shoulder);

    // Barrier walls: two low ribbons at the road edges.
    for (const side of [-1, 1]) {
      const wallGeo = new THREE.BufferGeometry();
      const wallPos = new Float32Array((n + 1) * 2 * 3);
      const wallIdx = [];
      for (let i = 0; i <= n; i += 1) {
        const sm = this.samples[i % n];
        const r = new THREE.Vector3(-sm.tan.z, 0, sm.tan.x).normalize();
        const base = sm.pos.clone().addScaledVector(r, side * (hw + 0.4));
        const top = base.clone();
        top.y += 1.0;
        wallPos.set([base.x, base.y, base.z, top.x, top.y, top.z], i * 6);
        if (i < n) {
          const a = i * 2;
          wallIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      }
      wallGeo.setAttribute('position', new THREE.BufferAttribute(wallPos, 3));
      wallGeo.setIndex(wallIdx);
      wallGeo.computeVertexNormals();
      const wall = new THREE.Mesh(
        wallGeo,
        new THREE.MeshStandardMaterial({ color: def.wall, roughness: 0.8, side: THREE.DoubleSide }),
      );
      this.group.add(wall);
    }

    // Start/finish line: checkered strip across the road at s = 0.
    const start = this.samples[0];
    const r0 = new THREE.Vector3(-start.tan.z, 0, start.tan.x).normalize();
    const lineGeo = new THREE.PlaneGeometry(hw * 2, 3);
    const line = new THREE.Mesh(lineGeo, new THREE.MeshStandardMaterial({ map: checkerTexture(), roughness: 0.7 }));
    line.rotation.x = -Math.PI / 2;
    line.rotation.z = -Math.atan2(start.tan.x, start.tan.z);
    line.position.copy(start.pos).addScaledVector(new THREE.Vector3(0, 1, 0), 0.05);
    line.position.x += r0.x * 0;
    this.group.add(line);

    // Ground plane far below the scenery so the horizon is never empty.
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(1400, 48),
      new THREE.MeshStandardMaterial({ color: def.ground, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -2;
    this.group.add(ground);
  }

  /** Start gantry: two posts and a beam over the finish line. */
  buildGantry() {
    const start = this.samples[0];
    const r = new THREE.Vector3(-start.tan.z, 0, start.tan.x).normalize();
    const postMat = new THREE.MeshStandardMaterial({ color: 0x222831, roughness: 0.6, metalness: 0.4 });
    const gantry = new THREE.Group();
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.8, 7, 0.8), postMat);
      post.position.copy(start.pos).addScaledVector(r, side * (HALF_WIDTH + 1.2));
      post.position.y += 3.5;
      gantry.add(post);
    }
    const beamTex = billboardTexture('APEX VELOCITY GP', '#101018', '#ffd24d');
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry((HALF_WIDTH + 1.2) * 2, 1.4, 0.6),
      new THREE.MeshStandardMaterial({ map: beamTex, roughness: 0.5 }),
    );
    beam.position.copy(start.pos);
    beam.position.y += 6.8;
    beam.rotation.y = Math.atan2(start.tan.x, start.tan.z);
    gantry.add(beam);
    // Checkered flag strip under the beam.
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry((HALF_WIDTH + 1.2) * 2, 0.8),
      new THREE.MeshStandardMaterial({ map: checkerTexture(), roughness: 0.6, side: THREE.DoubleSide }),
    );
    flag.position.copy(start.pos);
    flag.position.y += 5.6;
    flag.rotation.y = Math.atan2(start.tan.x, start.tan.z);
    gantry.add(flag);
    this.group.add(gantry);
  }

  /** Scenery per track: sea + cliffs, neon city, volcano + mountains. */
  buildScenery() {
    if (this.id === 'coast') this.buildCoastScenery();
    else if (this.id === 'city') this.buildCityScenery();
    else this.buildRidgeScenery();
    this.buildBillboards();
    this.buildTreesAndCones();
  }

  buildCoastScenery() {
    // Sea: a huge blue plane on the south-west side, slightly below the track.
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(2400, 2400),
      new THREE.MeshStandardMaterial({ color: 0x1e6fa8, roughness: 0.25, metalness: 0.3 }),
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(-500, -1.2, -500);
    this.group.add(sea);
    // Cliffs: grey cones and boxes ringing the far side of the circuit.
    const cliffMat = new THREE.MeshStandardMaterial({ color: 0x6a6055, roughness: 1, flatShading: true });
    const rng = (i) => Math.sin(i * 12.9898) * 43758.5453 % 1;
    for (let i = 0; i < 26; i += 1) {
      const a = (i / 26) * Math.PI * 2;
      const rad = 330 + (rng(i) * 0.5 + 0.5) * 160;
      const h = 40 + (rng(i + 40) * 0.5 + 0.5) * 60;
      const cliff = new THREE.Mesh(new THREE.ConeGeometry(40 + (rng(i + 80) * 0.5 + 0.5) * 50, h, 5), cliffMat);
      cliff.position.set(Math.cos(a) * rad, h / 2 - 4, Math.sin(a) * rad - 120);
      cliff.rotation.y = rng(i + 120) * Math.PI;
      this.group.add(cliff);
    }
    // Sun disc high in the sky.
    const sun = new THREE.Mesh(
      new THREE.CircleGeometry(40, 24),
      new THREE.MeshBasicMaterial({ color: 0xfff6c8, fog: false }),
    );
    sun.position.set(500, 320, -700);
    sun.lookAt(0, 0, 0);
    this.group.add(sun);
  }

  buildCityScenery() {
    // Neon towers: boxes with lit-window facades, lined along BOTH sides of
    // the circuit so buildings are in frame from every camera angle, plus a
    // distant skyline ring. Roof strips glow in neon colours.
    const palette = [0x00e5ff, 0xff2fb3, 0xffe600, 0x7cff2f, 0xff5c2f];
    const rng = (i) => {
      const v = Math.sin(i * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    const facadeTexture = (neon) => {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#14141f';
      ctx.fillRect(0, 0, 128, 256);
      for (let y = 8; y < 248; y += 16) {
        for (let x = 8; x < 120; x += 14) {
          if (rng(x * 31 + y * 17 + neon) < 0.42) {
            ctx.fillStyle = rng(x + y * 7) < 0.5 ? '#ffe9a8' : '#9adfff';
            ctx.globalAlpha = 0.55 + rng(x * 3 + y) * 0.45;
            ctx.fillRect(x, y, 9, 10);
          }
        }
      }
      ctx.globalAlpha = 1;
      const tex = new THREE.CanvasTexture(canvas);
      return tex;
    };
    const placeTower = (x, z, i) => {
      const w = 14 + rng(i + 1) * 22;
      const d = 14 + rng(i + 2) * 22;
      const h = 26 + rng(i + 3) * 90;
      const color = palette[i % palette.length];
      const tower = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ map: facadeTexture(color), roughness: 0.7 }),
      );
      tower.position.set(x, h / 2 - 1, z);
      this.group.add(tower);
      // Neon roof strip.
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.6, 1.2, d + 0.6),
        new THREE.MeshBasicMaterial({ color }),
      );
      strip.position.set(x, h - 0.5, z);
      this.group.add(strip);
    };
    // Trackside towers: every ~35 m of track, alternating sides.
    for (let i = 0; i < 48; i += 1) {
      const s = (i / 48) * this.length;
      const sm = this.samples[this.indexAt(s)];
      const r = new THREE.Vector3(-sm.tan.z, 0, sm.tan.x).normalize();
      const side = i % 2 === 0 ? 1 : -1;
      const off = HALF_WIDTH + 26 + rng(i + 200) * 80;
      const pos = sm.pos.clone().addScaledVector(r, side * off);
      placeTower(pos.x, pos.z, i);
    }
    // Distant skyline ring for the horizon.
    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * Math.PI * 2;
      const rad = 260 + rng(i + 500) * 160;
      placeTower(Math.cos(a) * rad, Math.sin(a) * rad + 180, i + 100);
    }
    // Street lamps along the circuit.
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8 });
    for (let i = 0; i < SAMPLES; i += 40) {
      const sm = this.samples[i];
      const r = new THREE.Vector3(-sm.tan.z, 0, sm.tan.x).normalize();
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 6, 6),
        new THREE.MeshStandardMaterial({ color: 0x333340, roughness: 0.6 }),
      );
      pole.position.copy(sm.pos).addScaledVector(r, HALF_WIDTH + 2.5);
      pole.position.y += 3;
      this.group.add(pole);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 8), lampMat);
      bulb.position.copy(pole.position);
      bulb.position.y += 3.1;
      this.group.add(bulb);
    }
  }

  buildRidgeScenery() {
    // The volcano: a big dark cone with a glowing crater, off to the north.
    const volcano = new THREE.Mesh(
      new THREE.ConeGeometry(190, 150, 24),
      new THREE.MeshStandardMaterial({ color: 0x3a2a24, roughness: 1 }),
    );
    volcano.position.set(60, 55, -720);
    this.group.add(volcano);
    const crater = new THREE.Mesh(
      new THREE.CircleGeometry(42, 24),
      new THREE.MeshBasicMaterial({ color: 0xff5a1a }),
    );
    crater.rotation.x = -Math.PI / 2;
    crater.position.set(60, 128, -720);
    this.group.add(crater);
    // Lava glow ring under the crater.
    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(70, 24),
      new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0.35 }),
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(60, 129, -720);
    this.group.add(glow);
    // Mountain ring.
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x6a4a3a, roughness: 1 });
    const rng = (i) => {
      const v = Math.sin(i * 39.346) * 43758.5453;
      return v - Math.floor(v);
    };
    for (let i = 0; i < 30; i += 1) {
      const a = (i / 30) * Math.PI * 2;
      const rad = 380 + rng(i) * 260;
      const h = 50 + rng(i + 5) * 110;
      const m = new THREE.Mesh(new THREE.ConeGeometry(50 + rng(i + 9) * 60, h, 6), rockMat);
      m.position.set(Math.cos(a) * rad, h / 2 - 6, Math.sin(a) * rad - 150);
      this.group.add(m);
    }
    // Low orange sun near the horizon.
    const sun = new THREE.Mesh(
      new THREE.CircleGeometry(55, 24),
      new THREE.MeshBasicMaterial({ color: 0xffb347, fog: false }),
    );
    sun.position.set(-600, 90, -900);
    sun.lookAt(0, 0, 0);
    this.group.add(sun);
  }

  /** Trackside advertising boards with the game's own name. */
  buildBillboards() {
    const ads = [
      ['APEX VELOCITY', '#101018', '#ffd24d'],
      ['NITRO+', '#3a0a2a', '#ff5c8a'],
      ['FALCON GT', '#0a2a3a', '#2f7bff'],
      ['VOLCANO RIDGE', '#2a0a0a', '#ff7a2a'],
    ];
    for (let i = 0; i < 12; i += 1) {
      const s = (i / 12) * this.length + 40;
      const sm = this.samples[this.indexAt(s)];
      const r = new THREE.Vector3(-sm.tan.z, 0, sm.tan.x).normalize();
      const side = i % 2 === 0 ? 1 : -1;
      const [text, bg, fg] = ads[i % ads.length];
      const board = new THREE.Mesh(
        new THREE.PlaneGeometry(14, 3.5),
        new THREE.MeshStandardMaterial({ map: billboardTexture(text, bg, fg), roughness: 0.6, side: THREE.DoubleSide }),
      );
      board.position.copy(sm.pos).addScaledVector(r, side * (HALF_WIDTH + 6));
      board.position.y += 2.2;
      // Face the road: the plane's +Z normal points back toward the centre line.
      board.rotation.y = Math.atan2(side * sm.tan.z, -side * sm.tan.x);
      this.group.add(board);
      const post = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 2.2, 0.4),
        new THREE.MeshStandardMaterial({ color: 0x333340, roughness: 0.7 }),
      );
      post.position.copy(board.position);
      post.position.y -= 2.6;
      this.group.add(post);
    }
  }

  /** Trees (coast/ridge) and traffic cones near hairpins. */
  buildTreesAndCones() {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 1 });
    const leafMat = new THREE.MeshStandardMaterial({ color: this.id === 'ridge' ? 0x7a5a2a : 0x2a6a2a, roughness: 1 });
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xff6a20, roughness: 0.7 });
    const rng = (i) => {
      const v = Math.sin(i * 17.13) * 43758.5453;
      return v - Math.floor(v);
    };
    for (let i = 0; i < 90; i += 1) {
      const s = rng(i) * this.length;
      const sm = this.samples[this.indexAt(s)];
      const r = new THREE.Vector3(-sm.tan.z, 0, sm.tan.x).normalize();
      const side = rng(i + 50) > 0.5 ? 1 : -1;
      const off = HALF_WIDTH + 6 + rng(i + 90) * 26;
      const pos = sm.pos.clone().addScaledVector(r, side * off);
      if (this.id !== 'city') {
        const tree = new THREE.Group();
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 3, 6), trunkMat);
        trunk.position.y = 1.5;
        tree.add(trunk);
        const leaves = new THREE.Mesh(new THREE.ConeGeometry(2.2, 5, 7), leafMat);
        leaves.position.y = 5;
        tree.add(leaves);
        tree.position.copy(pos);
        tree.scale.setScalar(0.8 + rng(i + 130) * 0.9);
        this.group.add(tree);
      }
      // A cone every so often near the road edge.
      if (i % 9 === 0) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.1, 8), coneMat);
        cone.position.copy(sm.pos).addScaledVector(r, side * (HALF_WIDTH + 1.6));
        cone.position.y += 0.55;
        this.group.add(cone);
      }
    }
  }
}
