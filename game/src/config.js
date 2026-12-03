// APEX VELOCITY GP — config.js
// Every tunable constant of the game: tracks, cars, modes, points, keys.
// Nothing here touches the DOM or Three.js; every other module reads from it.

/** Fixed physics step (seconds). The loop runs in 1/60 s steps. */
export const STEP = 1 / 60;
/** Race length in laps for every mode. */
export const RACE_LAPS = 3;
/** How many cars line up on the grid (player + 7 AI). */
export const RACER_COUNT = 8;
/** Half the drivable road width, in metres. */
export const HALF_WIDTH = 8;
/** Points for 1st..8th in a championship race. */
export const CHAMP_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
/** localStorage key prefix for best laps. */
export const BEST_KEY_PREFIX = 'apex-velocity-gp-best-';

/** The three circuits. `points` are [x, y, z] control points of a closed spline. */
export const TRACKS = [
  {
    id: 'coast',
    name: 'Solar Coast Circuit',
    short: 'SOLAR COAST',
    laps: 3,
    sky: 0x87bfe8,
    fog: 0x9fc8e8,
    fogNear: 120,
    fogFar: 700,
    sun: 0xfff2cc,
    sunIntensity: 1.25,
    hemiSky: 0xbfd9ff,
    hemiGround: 0x3d5a3a,
    ground: 0x4d7a44,
    road: 0x3a3f46,
    shoulder: 0x8a7f6a,
    wall: 0xd8d8d0,
    weather: 'clear',
    tension: 0.5,
    points: [
      [0, 0, 0], [170, 0, -30], [310, 1, -110], [370, 3, -250],
      [300, 5, -380], [130, 7, -430], [-60, 6, -400], [-210, 4, -320],
      [-290, 2, -170], [-250, 1, -40], [-140, 0, 40], [-60, 0, 30],
    ],
  },
  {
    id: 'city',
    name: 'Neon City GP',
    short: 'NEON CITY',
    laps: 3,
    sky: 0x2a1e4a,
    fog: 0x241a3e,
    fogNear: 90,
    fogFar: 520,
    sun: 0xff9a5c,
    sunIntensity: 0.85,
    hemiSky: 0x6a5acd,
    hemiGround: 0x1a1a26,
    ground: 0x23232e,
    road: 0x2e2e38,
    shoulder: 0x1c1c24,
    wall: 0x3a3a4a,
    weather: 'rain',
    tension: 0.12,
    points: [
      [0, 0, 0], [190, 0, 0], [360, 0, 0], [420, 0, 30], [430, 0, 190],
      [400, 0, 250], [230, 0, 250], [180, 0, 300], [170, 0, 410],
      [120, 0, 450], [-60, 0, 450], [-110, 0, 400], [-110, 0, 130],
      [-70, 0, 60], [-30, 0, 20],
    ],
  },
  {
    id: 'ridge',
    name: 'Volcano Ridge',
    short: 'VOLCANO RIDGE',
    laps: 3,
    sky: 0xd86a2e,
    fog: 0xc96a3a,
    fogNear: 100,
    fogFar: 620,
    sun: 0xff7733,
    sunIntensity: 1.1,
    hemiSky: 0xffb080,
    hemiGround: 0x40281e,
    ground: 0x5a4034,
    road: 0x3f3a36,
    shoulder: 0x6a4a38,
    wall: 0x8a7a6a,
    weather: 'ash',
    tension: 0.5,
    points: [
      [0, 0, 0], [150, 6, -60], [260, 18, -180], [220, 34, -320],
      [90, 48, -380], [-60, 58, -330], [-180, 46, -240], [-260, 30, -120],
      [-300, 18, 20], [-220, 8, 120], [-120, 2, 90], [-40, 0, 40],
    ],
  },
];

/** The four cars: genuinely different handling, told apart by colour and body. */
export const CARS = [
  {
    id: 'falcon',
    name: 'Falcon GT',
    tag: 'BALANCED',
    color: 0xe8362a,
    accent: 0x1a1a1a,
    topSpeed: 62, // m/s (~223 km/h)
    accel: 22,
    grip: 1.0,
    drift: 1.0,
    length: 4.4,
    width: 2.0,
    spoiler: true,
  },
  {
    id: 'comet',
    name: 'Comet R',
    tag: 'TOP SPEED',
    color: 0x2f7bff,
    accent: 0xd8e8ff,
    topSpeed: 70, // ~252 km/h
    accel: 18,
    grip: 0.82,
    drift: 0.9,
    length: 4.7,
    width: 1.9,
    spoiler: true,
  },
  {
    id: 'bulldog',
    name: 'Bulldog X',
    tag: 'MAX GRIP',
    color: 0x27c24c,
    accent: 0x10240f,
    topSpeed: 56, // ~202 km/h
    accel: 26,
    grip: 1.25,
    drift: 0.75,
    length: 4.2,
    width: 2.2,
    spoiler: false,
  },
  {
    id: 'phantom',
    name: 'Phantom S',
    tag: 'DRIFT KING',
    color: 0xb44dff,
    accent: 0xffd24d,
    topSpeed: 64, // ~230 km/h
    accel: 20,
    grip: 0.9,
    drift: 1.5,
    length: 4.5,
    width: 2.0,
    spoiler: true,
  },
];

/** AI driver names and colours (the player is always car 0). */
export const AI_DRIVERS = [
  { name: 'VEX', color: 0xffb020, skill: 0.97, aggression: 0.9 },
  { name: 'NOVA', color: 0x20d8ff, skill: 0.94, aggression: 0.7 },
  { name: 'ORION', color: 0xff5c8a, skill: 0.91, aggression: 0.6 },
  { name: 'LYNX', color: 0x9dff20, skill: 0.88, aggression: 0.8 },
  { name: 'BLAZE', color: 0xff6a20, skill: 0.85, aggression: 0.95 },
  { name: 'ECHO', color: 0x8a7bff, skill: 0.82, aggression: 0.5 },
  { name: 'FROST', color: 0xe8f4ff, skill: 0.79, aggression: 0.4 },
];

/** The three modes. */
export const MODES = {
  quick: { id: 'quick', name: 'Quick Race', desc: '8 cars, 3 laps, pick any track and car.' },
  trial: { id: 'trial', name: 'Time Trial', desc: 'Solo run against the clock. Beat your best lap — a ghost car replays it.' },
  champ: { id: 'champ', name: 'Championship', desc: 'All 3 tracks in a row. Points 10-8-6-5-4-3-2-1. Most points wins.' },
};

/** Rubber-banding: AI target speed multiplier by gap to the player (metres, + = AI behind). */
export function rubberBandFactor(gapMetres) {
  const clamped = Math.max(-400, Math.min(400, gapMetres));
  return 1 + clamped * 0.00035;
}

/** Deterministic RNG (mulberry32) so ?shot= staging is identical every run. */
export function createRandom(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Clamp a number into [lo, hi]. */
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
/** Wrap an angle into [-PI, PI]. */
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
/** Format seconds as M:SS.mmm. */
export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(3)}`;
}
/** Format a gap in seconds as +X.XXX. */
export function formatGap(seconds) {
  if (!Number.isFinite(seconds)) return '';
  return `+${seconds.toFixed(3)}`;
}
/** Ordinal: 1 -> 1st, 2 -> 2nd, 3 -> 3rd, 4 -> 4th ... */
export function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}
