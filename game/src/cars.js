// APEX VELOCITY GP — cars.js
// Car models: every car is built from boxes, cylinders and a spoiler, in its
// own colour and silhouette, so the four cars are told apart at a glance.
// A mesh group is: body, nose, cabin, spoiler (some cars), 4 wheels, headlights,
// taillights and a soft blob shadow. The ghost car is a translucent copy.

/** Build a car mesh for a car definition. `colorOverride` recolours it (AI drivers). */
export function buildCarMesh(carDef, colorOverride) {
  const color = colorOverride ?? carDef.color;
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.55 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.4, metalness: 0.3 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x182838, roughness: 0.15, metalness: 0.7 });
  const accentMat = new THREE.MeshStandardMaterial({ color: carDef.accent, roughness: 0.5, metalness: 0.3 });

  const L = carDef.length;
  const W = carDef.width;

  // Main body.
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, 0.62, L), bodyMat);
  body.position.y = 0.62;
  group.add(body);
  // Nose: lower, tapered front.
  const nose = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, 0.42, L * 0.22), bodyMat);
  nose.position.set(0, 0.5, L * 0.48);
  group.add(nose);
  // Cabin / glasshouse.
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(W * 0.78, 0.55, L * 0.42), glassMat);
  cabin.position.set(0, 1.18, -L * 0.06);
  group.add(cabin);
  // Roof panel in body colour.
  const roof = new THREE.Mesh(new THREE.BoxGeometry(W * 0.7, 0.1, L * 0.36), bodyMat);
  roof.position.set(0, 1.48, -L * 0.06);
  group.add(roof);
  // Front splitter + rear diffuser in accent colour.
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(W * 0.95, 0.16, 0.5), accentMat);
  splitter.position.set(0, 0.32, L * 0.55);
  group.add(splitter);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(W * 0.95, 0.16, 0.4), accentMat);
  diffuser.position.set(0, 0.32, -L * 0.55);
  group.add(diffuser);
  // Racing stripe down the middle.
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, L * 0.98), accentMat);
  stripe.position.set(0, 0.95, 0);
  group.add(stripe);

  // Spoiler (Falcon, Comet and Phantom; the Bulldog runs a ducktail lip).
  if (carDef.spoiler) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(W * 0.98, 0.08, 0.55), darkMat);
    wing.position.set(0, 1.28, -L * 0.52);
    group.add(wing);
    for (const x of [-W * 0.36, W * 0.36]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 0.12), darkMat);
      strut.position.set(x, 1.05, -L * 0.52);
      group.add(strut);
    }
  } else {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.14, 0.3), darkMat);
    lip.position.set(0, 1.0, -L * 0.52);
    group.add(lip);
  }

  // Wheels: dark cylinders with a lighter hub, spun around the X axis.
  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.32, 10);
  hubGeo.rotateZ(Math.PI / 2);
  const wheels = [];
  for (const [x, z] of [
    [-W / 2, L * 0.32], [W / 2, L * 0.32],
    [-W / 2, -L * 0.32], [W / 2, -L * 0.32],
  ]) {
    const wheel = new THREE.Group();
    const tyre = new THREE.Mesh(wheelGeo, darkMat);
    const hub = new THREE.Mesh(hubGeo, accentMat);
    wheel.add(tyre);
    wheel.add(hub);
    wheel.position.set(x, 0.36, z);
    group.add(wheel);
    wheels.push(wheel);
  }

  // Headlights (front) and taillights (rear, emissive red).
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff6c8 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2020 });
  for (const x of [-W * 0.32, W * 0.32]) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.06), headMat);
    head.position.set(x, 0.72, L * 0.59);
    group.add(head);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.06), tailMat);
    tail.position.set(x, 0.78, -L * 0.59);
    group.add(tail);
  }

  // Soft blob shadow under the car (real shadows are off for speed).
  const shadowTex = (() => {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(W + 1.2, L + 1.2),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  group.add(shadow);

  group.userData.wheels = wheels;
  group.userData.bodyMat = bodyMat;
  return group;
}

/** Make a translucent ghost copy of a car mesh (time trial best lap). */
export function buildGhostMesh(carDef) {
  const ghost = buildCarMesh(carDef);
  ghost.traverse((obj) => {
    if (obj.isMesh) {
      obj.material = obj.material.clone();
      obj.material.transparent = true;
      obj.material.opacity = 0.35;
      obj.material.depthWrite = false;
    }
  });
  return ghost;
}

/** A small floating name plate above an AI car (canvas sprite). */
export function buildNameSprite(text, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 40px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.strokeText(text, 128, 32);
  ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
  ctx.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sprite.scale.set(4.4, 1.1, 1);
  sprite.position.y = 2.6;
  return sprite;
}
