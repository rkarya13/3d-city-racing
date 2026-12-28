import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/* ------------------------------------------------------------------ */
/* Directions, maths                                                    */
/* ------------------------------------------------------------------ */

/** Where the visible sun sits: low, straight down the shrine path. */
export const SUN_DIR = new THREE.Vector3(0.16, 0.27, -1).normalize();
/** The key light is cheated higher and to the side so forms still read. */
export const KEY_DIR = new THREE.Vector3(-0.62, 0.62, -0.48).normalize();

export const INK = '#1d0f28';
export const TAU = Math.PI * 2;
export const UP = new THREE.Vector3(0, 1, 0);

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const damp = (a: number, b: number, k: number, dt: number) => lerp(a, b, 1 - Math.exp(-k * dt));
export const dampV = (a: THREE.Vector3, b: THREE.Vector3, k: number, dt: number) => a.lerp(b, 1 - Math.exp(-k * dt));
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function rng(seed: number) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hex colour as a linear-space GLSL literal. */
export function glsl(hex: string, k = 1) {
  const c = new THREE.Color(hex);
  return `vec3(${(c.r * k).toFixed(4)},${(c.g * k).toFixed(4)},${(c.b * k).toFixed(4)})`;
}
export const v3 = (v: THREE.Vector3) => `vec3(${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)})`;

/* ------------------------------------------------------------------ */
/* Tileable noise, shared by the CPU (placement) and GPU (shading)      */
/* ------------------------------------------------------------------ */

const NS = 256;
const noiseBytes = new Uint8Array(NS * NS * 4);

function gradients(period: number, seed: number) {
  const r = rng(seed);
  const t = new Float32Array(period * period * 2);
  for (let i = 0; i < period * period; i++) {
    const a = r() * TAU;
    t[i * 2] = Math.cos(a);
    t[i * 2 + 1] = Math.sin(a);
  }
  return t;
}

function perlin(x: number, y: number, p: number, g: Float32Array) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const xa = x0 % p;
  const xb = (x0 + 1) % p;
  const ya = (y0 % p) * p;
  const yb = ((y0 + 1) % p) * p;
  const a = g[(ya + xa) * 2] * fx + g[(ya + xa) * 2 + 1] * fy;
  const b = g[(ya + xb) * 2] * (fx - 1) + g[(ya + xb) * 2 + 1] * fy;
  const c = g[(yb + xa) * 2] * fx + g[(yb + xa) * 2 + 1] * (fy - 1);
  const d = g[(yb + xb) * 2] * (fx - 1) + g[(yb + xb) * 2 + 1] * (fy - 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

(function bakeNoise() {
  const fbm = (base: number, oct: number, seed: number) => {
    const tables = Array.from({ length: oct }, (_, o) => gradients(base << o, seed + o * 17));
    return (u: number, v: number) => {
      let s = 0;
      let amp = 1;
      for (let o = 0; o < oct; o++) {
        const p = base << o;
        s += perlin(u * p, v * p, p, tables[o]) * amp;
        amp *= 0.5;
      }
      return clamp(0.5 + s * 0.72);
    };
  };
  const r = fbm(4, 5, 11);
  const g = fbm(6, 4, 97);
  const a = fbm(24, 2, 211);
  const cells = 10;
  const rand = rng(5);
  const pts = Array.from({ length: cells * cells }, () => [rand(), rand()]);
  for (let y = 0; y < NS; y++) {
    for (let x = 0; x < NS; x++) {
      const u = x / NS;
      const v = y / NS;
      const cx = Math.floor(u * cells);
      const cy = Math.floor(v * cells);
      let best = 9;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const p = pts[((cy + j + cells) % cells) * cells + ((cx + i + cells) % cells)];
          const dx = cx + i + p[0] - u * cells;
          const dy = cy + j + p[1] - v * cells;
          best = Math.min(best, dx * dx + dy * dy);
        }
      }
      const k = (y * NS + x) * 4;
      noiseBytes[k] = r(u, v) * 255;
      noiseBytes[k + 1] = g(u, v) * 255;
      noiseBytes[k + 2] = clamp(1 - Math.sqrt(best)) * 255;
      noiseBytes[k + 3] = a(u, v) * 255;
    }
  }
})();

/** Bilinear CPU lookup that matches texture2D(uNoise, vec2(u, v)). */
export function noiseAt(u: number, v: number, ch: 0 | 1 | 2 | 3) {
  const x = (u - Math.floor(u)) * NS - 0.5;
  const y = (v - Math.floor(v)) * NS - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const at = (i: number, j: number) => noiseBytes[(((j + NS) % NS) * NS + ((i + NS) % NS)) * 4 + ch] / 255;
  return lerp(lerp(at(x0, y0), at(x0 + 1, y0), fx), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), fx), fy);
}

function makeNoiseTexture() {
  const t = new THREE.DataTexture(noiseBytes, NS, NS, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Uniform objects shared by reference across every material. */
export const U = {
  uTime: { value: 0 },
  uWind: { value: 1 },
  uHero: { value: new THREE.Vector3(0, -50, 0) },
  uNoise: { value: makeNoiseTexture() as THREE.Texture },
};

/* ------------------------------------------------------------------ */
/* Endless terrain                                                      */
/*                                                                      */
/* Everything here is a pure function of position, so any part of the    */
/* world can be generated, thrown away and generated again identically.  */
/* ------------------------------------------------------------------ */

export const ARENA_R = 11;
/** Spacing of shrines. Each grid cell owns at most one. */
export const CELL = 160;
export const WATER = -10.6;

/* ------------------------------------------------------------------ */
/* The Demon Forest — a hexagon of six biomes, four belts, one dragon   */
/* ------------------------------------------------------------------ */

/** Circumradius of the demon forest, in metres. Nothing cursed lives outside it. */
export const HEX_R = 3600;
/** Belt radii in metres: each ring inward is a step up in danger (and in height). */
export const BELT = { crown: 468, inner: 1224, heart: 1656, warden: 2160, wild: 2880, veil: 3240 } as const;

/** One wedge per side of the hex; `normal` points outward through the middle of that side. */
const SIDES: { id: BiomeId; normal: number }[] = [
  { id: 'ridge', normal: Math.PI / 6 },            //  30°  SE  Cinder Ridge
  { id: 'fen', normal: Math.PI / 2 },              //  90°  S   Mirefen
  { id: 'glade', normal: (5 * Math.PI) / 6 },      // 150°  SW  Lantern Glade
  { id: 'barrens', normal: (7 * Math.PI) / 6 },    // 210°  NW  Ashbarrens
  { id: 'moor', normal: (3 * Math.PI) / 2 },       // 270°  N   Hearthmoor (the village)
  { id: 'desert', normal: (11 * Math.PI) / 6 },    // 330°  NE  Sunscale Desert
];

const wrapA = (a: number) => ((a % TAU) + TAU) % TAU;

/** The wedge (side) whose normal is nearest a bearing, and the angle to it. */
function sideAt(x: number, z: number) {
  const a = Math.atan2(z, x);
  let id = SIDES[0].id;
  let d = Math.PI;
  for (const s of SIDES) {
    const k = Math.abs(wrapA(a - s.normal + Math.PI) - Math.PI);
    if (k < d) {
      d = k;
      id = s.id;
    }
  }
  // d runs 0 at the middle of a wedge to pi/6 at a seam; `seam` flips it
  return { id, d, seam: Math.PI / 6 - d };
}

/** Which of the six lands owns this point. */
export const wedgeAt = (x: number, z: number): BiomeId => sideAt(x, z).id;
/** 0 on a seam between two lands, 1 in the middle of one. */
export const wedgeFade = (x: number, z: number) => smooth(0.005, 0.09, sideAt(x, z).seam);
/** Distance from the middle of the hex, in circumradii. */
export const beltAt = (x: number, z: number) => Math.hypot(x, z) / HEX_R;

/** The villages's clearing: the one safe ground inside the hex. */
export const VILLAGE = { x: 0, z: -2934 };

/** One of the eleven great beasts, and the ground it holds. */
export interface Throne {
  id: string;
  name: string;
  kanji: string;
  /** index into GUARDIANS; 10 is Homura */
  kind: number;
  ring: 'periphery' | 'inner' | 'heart';
  side: BiomeId | null;
  /** radians, the outward normal of its side; 0 for the heart */
  angle: number;
  /** metres from the middle of the hex */
  r: number;
}

const P = Math.PI;
/** Five periphery thrones on the outer ring, five inner thrones, one dragon at the middle. */
export const THRONES: Throne[] = [
  { id: 'kyubi', name: 'Kyubi', kanji: '九尾', kind: 0, ring: 'periphery', side: 'moor', angle: (3 * P) / 2, r: BELT.warden },
  { id: 'tengu', name: 'Tengu', kanji: '天狗', kind: 1, ring: 'periphery', side: 'ridge', angle: P / 6, r: BELT.warden },
  { id: 'jorogumo', name: 'Jorogumo', kanji: '絡新婦', kind: 3, ring: 'periphery', side: 'fen', angle: P / 2, r: BELT.warden },
  { id: 'suzaku', name: 'Suzaku', kanji: '朱雀', kind: 5, ring: 'periphery', side: 'barrens', angle: (7 * P) / 6, r: BELT.warden },
  { id: 'kirin', name: 'Kirin', kanji: '麒麟', kind: 8, ring: 'periphery', side: 'desert', angle: (11 * P) / 6, r: BELT.warden },
  { id: 'shuten', name: 'Shuten', kanji: '酒呑', kind: 2, ring: 'inner', side: 'ridge', angle: P / 6, r: BELT.inner },
  { id: 'orochi', name: 'Orochi', kanji: '大蛇', kind: 4, ring: 'inner', side: 'fen', angle: P / 2, r: BELT.inner },
  { id: 'genbu', name: 'Genbu', kanji: '玄武', kind: 7, ring: 'inner', side: 'glade', angle: (5 * P) / 6, r: BELT.inner },
  { id: 'akkoro', name: 'Akkoro', kanji: '大蛸', kind: 9, ring: 'inner', side: 'barrens', angle: (7 * P) / 6, r: BELT.inner },
  { id: 'gashadokuro', name: 'Gashadokuro', kanji: '餓者髑髏', kind: 6, ring: 'inner', side: 'desert', angle: (11 * P) / 6, r: BELT.inner },
  { id: 'homura', name: 'Homura', kanji: '焔龍', kind: 10, ring: 'heart', side: null, angle: 0, r: 0 },
];

/** The great beast whose gate this point stands at, if any. */
export function throneNear(x: number, z: number, within = 240): Throne | null {
  let best: Throne | null = null;
  let d = within;
  for (const t of THRONES) {
    const k = Math.hypot(Math.cos(t.angle) * t.r - x, Math.sin(t.angle) * t.r - z);
    if (k < d) {
      d = k;
      best = t;
    }
  }
  return best;
}

/** The name of the belt this point sits in. */
export function beltName(x: number, z: number): string {
  const r = Math.hypot(x, z);
  if (r > HEX_R) return 'the Satoyama';
  if (r > BELT.veil) return '結界 the Veil';
  if (r > BELT.wild) return '野環 the Wild Ring';
  if (r > BELT.heart) return '獣座 the Throne Ring';
  if (r > BELT.crown) return '内陣 the Heart Hex';
  return '溶冠 the Ember Crown';
}

/** "翠湿地 Mirefen · 野環 the Wild Ring" — what the HUD calls where you are. */
export function placeName(x: number, z: number): string {
  if (Math.hypot(x, z) > HEX_R) return 'the Satoyama';
  const b = BIOMES[wedgeAt(x, z)];
  return `${b.kanji} ${b.name} · ${beltName(x, z)}`;
}

const swellTable = gradients(256, 4711);
/** Smooth, non-repeating noise in roughly -0.7..0.7 with features `scale` metres wide. */
export const swell = (x: number, z: number, scale: number) =>
  perlin(x / scale + 25600, z / scale + 25600, 256, swellTable);

export function hash(i: number, j: number, k = 0) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k + 1, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 1911520717);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export interface Site {
  id: string;
  i: number;
  j: number;
  x: number;
  y: number;
  z: number;
  /** which of the ten guardians holds it */
  kind: number;
  /** already coiled on the gate, or arrives through it */
  coiled: boolean;
}

/* ------------------------------------------------------------------ */
/* Water: rivers and ponds laid over the native land.                  */
/* Rivers run diagonally between shrines, so they never meet the roads; */
/* each square where two rivers cross holds a pond. Every channel is    */
/* cut into a valley: a shallow bed, a shore, and banks that rise no    */
/* faster than one metre in five. Water fills only the lowest ground,   */
/* so nothing reads as a pit.                                           */
/* ------------------------------------------------------------------ */

const RIVER_P = 0.3;
const POND_P = 0.5;
const VALLEY = 58;
const BANK = 0.2;
const CLEAR = 44;

interface Channel {
  /** a river's centreline, or a pond's centre */
  pts: Float32Array;
  pond: boolean;
  /** half width of the water surface */
  hw: number;
  /** how far the bed sits below the surface */
  dp: number;
  /** box that holds every point this channel can touch */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

const chanCache = new Map<string, Channel | null>();

function river(i: number, j: number, east: boolean): Channel | null {
  const key = `r${i},${j},${east ? 1 : 0}`;
  const hit = chanCache.get(key);
  if (hit !== undefined) return hit;
  let c: Channel | null = null;
  const a = siteAt(i, j);
  const b = east ? siteAt(i + 1, j + 1) : siteAt(i + 1, j - 1);
  if (a && b && hash(i, j, east ? 90 : 91) < RIVER_P) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const nx = -dz / len;
    const nz = dx / len;
    const amp = 9 + hash(i, j, 92) * 12;
    const ph = hash(i, j, 93) * TAU;
    const waves = hash(i, j, 94) < 0.5 ? 1 : 2;
    const N = 12;
    const pts = new Float32Array((N + 1) * 2);
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      const bow = amp * Math.sin(Math.PI * t) * Math.sin(Math.PI * 2 * waves * t + ph);
      const x = a.x + dx * t + nx * bow;
      const z = a.z + dz * t + nz * bow;
      pts[2 * k] = x;
      pts[2 * k + 1] = z;
      x0 = Math.min(x0, x);
      z0 = Math.min(z0, z);
      x1 = Math.max(x1, x);
      z1 = Math.max(z1, z);
    }
    const pad = VALLEY + 12;
    c = { pts, pond: false, hw: 2.6 + hash(i, j, 95) * 1.4, dp: 1.1 + hash(i, j, 96) * 0.5, x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad };
  }
  chanCache.set(key, c);
  return c;
}

function mkPond(x: number, z: number, R: number, dp: number): Channel {
  const pad = R + VALLEY + 12;
  return { pts: new Float32Array([x, z]), pond: true, hw: R, dp, x0: x - pad, z0: z - pad, x1: x + pad, z1: z + pad };
}

function pond(i: number, j: number): Channel | null {
  const key = `p${i},${j}`;
  const hit = chanCache.get(key);
  if (hit !== undefined) return hit;
  let c: Channel | null = null;
  if (hash(i, j, 97) < POND_P && river(i, j, true) && river(i, j + 1, false)) {
    const x = (i + 0.5) * CELL + (hash(i, j, 98) - 0.5) * 12;
    const z = (j + 0.5) * CELL + (hash(i, j, 99) - 0.5) * 12;
    c = mkPond(x, z, 7 + hash(i, j, 100) * 4, 1.6);
  }
  chanCache.set(key, c);
  return c;
}

/** The great lake below the first shrine, where the sun lands. */
const GATE = mkPond(8, -130, 34, 2.2);

const nearCache = new Map<number, Channel[]>();

/** Every channel that could reach this point, gathered once per shrine cell. */
function channelsAt(x: number, z: number): Channel[] {
  const ci = Math.round(x / CELL);
  const cj = Math.round(z / CELL);
  const key = (ci + 5000) * 10007 + (cj + 5000);
  const hit = nearCache.get(key);
  if (hit) return hit;
  const list: Channel[] = [];
  for (let j = cj - 2; j <= cj + 2; j++) {
    for (let i = ci - 2; i <= ci + 2; i++) {
      const r1 = river(i, j, true);
      if (r1) list.push(r1);
      const r2 = river(i, j, false);
      if (r2) list.push(r2);
      const p = pond(i, j);
      if (p) list.push(p);
    }
  }
  if (Math.abs(ci * CELL - 8) < 320 && Math.abs(cj * CELL + 130) < 320) list.push(GATE);
  nearCache.set(key, list);
  return list;
}

/** Distance from a point to a channel's centreline, or to a pond's centre. */
function channelDist(c: Channel, x: number, z: number) {
  if (c.pond) return Math.hypot(x - c.pts[0], z - c.pts[1]);
  const p = c.pts;
  let best = Infinity;
  for (let k = 0; k < p.length / 2 - 1; k++) {
    const ax = p[2 * k];
    const az = p[2 * k + 1];
    const vx = p[2 * k + 2] - ax;
    const vz = p[2 * k + 3] - az;
    const l2 = vx * vx + vz * vz || 1;
    const t = clamp(((x - ax) * vx + (z - az) * vz) / l2);
    best = Math.min(best, Math.hypot(ax + vx * t - x, az + vz * t - z));
  }
  return best;
}

/** Pull the ground toward the channel's profile; the pull fades out across the valley. */
function cutValley(c: Channel, dc: number, h: number, mask: number) {
  const dw = dc - c.hw;
  let target: number;
  if (dw < 0) {
    const u = Math.max(0, dc) / c.hw;
    target = WATER - c.dp * (1 - u * u * (3 - 2 * u));
  } else target = Math.min(h, WATER + BANK * dw);
  return lerp(h, target, mask * (1 - smooth(0, VALLEY, Math.max(0, dw))));
}

const clearingMask = (x: number, z: number) => smooth(CLEAR - 4, 60, siteDist(x, z));

function softMax(a: number, b: number, k: number) {
  return (a + b + Math.sqrt((a - b) * (a - b) + k * k)) / 2;
}

/**
 * The shape of the demon forest itself: the veil is a wall of hills around the rim,
 * each belt inward sits a step higher, and the middle falls away into the caldera
 * the dragon sleeps in.
 */
function hexShape(x: number, z: number) {
  const r = Math.hypot(x, z);
  if (r > HEX_R * 1.16) return 0;
  let h = 0;
  // the veil: a raised, ragged wall of hills just inside the rim
  const wall = smooth(HEX_R * 0.86, HEX_R * 0.985, r) * (1 - smooth(HEX_R, HEX_R * 1.12, r));
  h += wall * (13 + swell(x, z, 46) * 7);
  // terraces: the warden ring and the heart hex each stand a step above the land outside them
  h += 9 * (1 - smooth(BELT.warden - 60, BELT.warden + 70, r));
  h += 8 * (1 - smooth(BELT.heart - 50, BELT.heart + 60, r));
  // the crown: a rim lip, then the bowl
  h += 5 * smooth(BELT.crown * 0.8, BELT.crown * 1.25, r) * (1 - smooth(BELT.crown * 1.25, BELT.crown * 2.1, r));
  h -= 24 * (1 - smooth(BELT.crown * 0.15, BELT.crown * 1.1, r));
  return h;
}

/** Native land, before any water is cut into it. */
function wildBase(x: number, z: number) {
  return 5.4 + swell(x, z, 108) * 13 + swell(x + 900, z - 300, 37) * 3.2 + swell(x, z, 12) * 0.35 + hexShape(x, z);
}

/** Native land with the water network cut into it. */
function wild(x: number, z: number) {
  // natural hollows are lifted, so water comes only from the network
  let h = softMax(wildBase(x, z), WATER + 0.6, 1.2);
  const list = channelsAt(x, z);
  if (list.length) {
    const mask = clearingMask(x, z);
    if (mask > 0) {
      for (const c of list) {
        if (x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue;
        h = cutValley(c, channelDist(c, x, z), h, mask);
      }
    }
  }
  return h;
}

/** Metres from the nearest shoreline; negative under water. */
export function shoreDist(x: number, z: number) {
  let best = 1e9;
  for (const c of channelsAt(x, z)) {
    if (x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue;
    best = Math.min(best, channelDist(c, x, z) - c.hw);
  }
  return best;
}

/** The shape of a shrine clearing: flat arena, sheltering hills, a gap falling away toward the sun. */
function clearing(x: number, z: number) {
  const r = Math.hypot(x, z);
  const g = r > 0.001 ? -z / r : 0;
  const gap = smooth(0.8, 0.965, g);
  const hill =
    smooth(14, 50, r) * 6.2 + smooth(12, 26, r) * Math.sin(x * 0.21 + 1.7) * Math.cos(z * 0.17) * 0.9;
  const fall = -smooth(21, 95, r) * 12;
  const bumps = 0.08 * Math.sin(x * 0.55 + 0.6) * Math.cos(z * 0.47) + 0.04 * Math.sin(x * 1.3 + z * 0.9);
  return lerp(hill, fall, gap) + bumps;
}

/** Homura's number; `duel.ts` uses the same value for the eleventh face. */
export const HOMURA_KIND = 10;

/** The grid cell each great beast's gate stands in. */
const throneCells = new Map<number, Throne>();
for (const t of THRONES) {
  const x = Math.cos(t.angle) * t.r;
  const z = Math.sin(t.angle) * t.r;
  throneCells.set(Math.round(x / CELL) * 65536 + Math.round(z / CELL), t);
}
/** The village stands in its own cell, with no gate and no guardian. */
const VILLAGE_CELL = Math.round(VILLAGE.x / CELL) * 65536 + Math.round(VILLAGE.z / CELL);

const sites = new Map<number, Site | null>();
export function siteAt(i: number, j: number): Site | null {
  const k = i * 65536 + j;
  let s = sites.get(k);
  if (s !== undefined) return s;
  const throne = throneCells.get(k);
  if (i === 0 && j === 0) {
    // the first shrine stands at the exact middle of the hex: Homura's own gate
    s = { id: '0,0', i, j, x: 0, y: 0, z: 0, kind: HOMURA_KIND, coiled: true };
  } else if (throne) {
    // a throne stands where the design says it stands, not on the lattice
    const x = throne.kind === HOMURA_KIND ? 0 : Math.cos(throne.angle) * throne.r;
    const z = throne.kind === HOMURA_KIND ? 0 : Math.sin(throne.angle) * throne.r;
    s = {
      id: `throne:${throne.id}`, i, j, x, y: Math.max(wildBase(x, z), WATER + 5), z,
      kind: throne.kind, coiled: throne.kind === HOMURA_KIND,
    };
  } else if (k === VILLAGE_CELL) {
    s = {
      id: 'village', i, j, x: VILLAGE.x, z: VILLAGE.z,
      y: Math.max(wildBase(VILLAGE.x, VILLAGE.z), WATER + 5), kind: -1, coiled: false,
    };
  } else if (i === 0 && j === -1) s = null; // open water
  else if (Math.abs(i * CELL) < HEX_R && Math.abs(j * CELL) < HEX_R && Math.hypot(i * CELL, j * CELL) < HEX_R - 80) {
    // inside the demon forest only the thrones are shrines: everywhere else is wild
    s = null;
  } else {
    const x = i * CELL + (hash(i, j, 1) - 0.5) * 40;
    const z = j * CELL + (hash(i, j, 2) - 0.5) * 40;
    // beyond the veil the old lattice still holds, but its gates stand empty
    s = { id: `${i},${j}`, i, j, x, y: Math.max(wildBase(x, z), WATER + 5), z, kind: -1, coiled: hash(i, j, 3) < 0.5 };
  }
  sites.set(k, s);
  return s;
}
export const cellOf = (v: number) => Math.round(v / CELL);

export type BiomeId = 'dusk' | 'fen' | 'barrens' | 'glade' | 'ridge' | 'moor' | 'desert';

export interface Biome {
  id: BiomeId;
  name: string;
  kanji: string;
  /** what stalks this ground */
  roster: readonly string[];
  /** ground colour in linear space */
  ground: THREE.Color;
  /** the corrupted colour of the same land's inner half */
  blight: THREE.Color;
  /** how much of the ground colour replaces the default */
  paint: number;
  /** crown palette index into the foliage shader ramp */
  pal: number;
  /** share of the land that grows trees */
  dense: number;
  /** bare, skeletal crowns */
  dead: boolean;
}

export const BIOMES: Record<BiomeId, Biome> = {
  dusk: { id: 'dusk', name: 'Satoyama wood', kanji: '', roster: [], ground: new THREE.Color('#3c5a3e'), blight: new THREE.Color('#3c5a3e'), paint: 0, pal: 0, dense: 0.92, dead: false },
  fen: { id: 'fen', name: 'Mirefen', kanji: '翠湿地', roster: ['croc', 'raptor', 'stego'], ground: new THREE.Color('#1d6b5c'), blight: new THREE.Color('#0f2a27'), paint: 0.95, pal: 3, dense: 0.85, dead: false },
  barrens: { id: 'barrens', name: 'Ashbarrens', kanji: '灰野', roster: ['sabertooth', 'bear', 'trex'], ground: new THREE.Color('#cfc5ad'), blight: new THREE.Color('#2a2823'), paint: 0.92, pal: 4, dense: 0.5, dead: true },
  glade: { id: 'glade', name: 'Lantern Glade', kanji: '霊林', roster: ['mammoth', 'trike', 'ptero'], ground: new THREE.Color('#5b2f96'), blight: new THREE.Color('#1c1230'), paint: 0.95, pal: 2, dense: 0.72, dead: false },
  ridge: { id: 'ridge', name: 'Cinder Ridge', kanji: '焦崖', roster: ['ankylo', 'raptor', 'trex'], ground: new THREE.Color('#2b1418'), blight: new THREE.Color('#1b1012'), paint: 0.95, pal: 5, dense: 0.4, dead: false },
  moor: { id: 'moor', name: 'Hearthmoor', kanji: '竈野', roster: ['bear'], ground: new THREE.Color('#4f6d3f'), blight: new THREE.Color('#232d21'), paint: 0.9, pal: 0, dense: 0.88, dead: false },
  desert: { id: 'desert', name: 'Sunscale Desert', kanji: '陽鱗砂', roster: ['sabertooth', 'raptor', 'ankylo'], ground: new THREE.Color('#c9a25e'), blight: new THREE.Color('#4b3324'), paint: 0.95, pal: 4, dense: 0.1, dead: true },
};

/**
 * The biome that owns this point. Outside the hex is the ordinary Satoyama; inside
 * it is always the wedge you stand in, except along a seam, where the two lands
 * give up and ordinary forest shows between them.
 */
export function biomeAt(x: number, z: number): Biome {
  const r = Math.hypot(x, z);
  if (r > HEX_R) return BIOMES.dusk;
  const { id, seam } = sideAt(x, z);
  if (seam < 0.005) return BIOMES.dusk;   // the seams are ordinary wood
  return BIOMES[id];
}

/**
 * Ground colour override for the shaders: rgb is the land's colour, w is how far
 * it has claimed the point. The claim deepens toward the middle of the hex, where
 * every wedge turns into its own blighted version of itself.
 */
export function biomePaint(x: number, z: number, out: THREE.Vector4) {
  const r = Math.hypot(x, z);
  if (r > HEX_R) return out.set(0, 0, 0, 0);
  const { id, seam: toSeam } = sideAt(x, z);
  const b = BIOMES[id];
  const seam = smooth(0.005, 0.09, toSeam);
  const blight = 1 - smooth(BELT.heart * 0.35, BELT.heart * 1.05, r);
  const k = blight * 0.8;
  out.set(
    lerp(b.ground.r, b.blight.r, k),
    lerp(b.ground.g, b.blight.g, k),
    lerp(b.ground.b, b.blight.b, k),
    b.paint * seam * (1 - smooth(HEX_R * 0.965, HEX_R, r) * 0.45),
  );
  return out;
}

/** Metres of water standing on the ground here, 0 when dry. */
export function waterDepth(x: number, z: number) {
  return Math.max(0, WATER - groundHeight(x, z));
}

/** The only shrine whose clearing can reach this point. */
export function siteNear(x: number, z: number) {
  return siteAt(cellOf(x), cellOf(z));
}

export function groundHeight(x: number, z: number) {
  const s = siteNear(x, z);
  if (!s) return wild(x, z);
  const lx = x - s.x;
  const lz = z - s.z;
  const r = Math.hypot(lx, lz);
  if (r < 34) return s.y + clearing(lx, lz);
  if (r >= 56) return wild(x, z);
  return lerp(s.y + clearing(lx, lz), wild(x, z), smooth(34, 56, r));
}

export const GROUND_GLSL = /* glsl */ `
// d is pathDist() interpolated across the mesh; noise keeps the edge ragged and crisp
float pathMask(vec2 p, float d) {
  return 1. - smoothstep(1., 1.9, d + (texture2D(uNoise, p * .06).g - .5) * 1.6);
}
/** bm is the biome paint from biomePaint(): rgb colour, w how far it has claimed the point */
vec3 groundTint(vec2 p, float d, vec4 bm) {
  float a = texture2D(uNoise, p * .017).r;
  float b = texture2D(uNoise, p * .055 + .31).g;
  vec3 c = mix(${glsl('#2f4f45')}, ${glsl('#57723d')}, smoothstep(.42, .5, a));
  c = mix(c, ${glsl('#8f9a47')}, smoothstep(.52, .58, b) * .75);
  // keep the patchy light of the base and steer the hue toward the biome
  float lum = dot(c, vec3(.333));
  c = mix(c, bm.rgb * (.55 + lum * 1.05), bm.w);
  vec3 dirt = mix(${glsl('#8a5f4c')}, ${glsl('#b98562')}, smoothstep(.46, .54, texture2D(uNoise, p * .12).r));
  dirt = mix(dirt, dirt * (.5 + lum), bm.w * .6);
  return mix(c, dirt, pathMask(p, d));
}
`;

/** Distance to the nearest shrine centre, uncapped. */
export function shrineGap(x: number, z: number) {
  const ci = cellOf(x);
  const cj = cellOf(z);
  let best = 1e9;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const s = siteAt(ci + i, cj + j);
      if (s) best = Math.min(best, Math.hypot(x - s.x, z - s.z));
    }
  }
  return best;
}

/** True when water lies within `r` metres of the point. */
export function waterNear(x: number, z: number, r: number) {
  if (groundHeight(x, z) < WATER + 0.3) return true;
  for (let k = 0; k < 8; k++) {
    const a = (k * TAU) / 8;
    if (groundHeight(x + Math.cos(a) * r, z + Math.sin(a) * r) < WATER + 0.3) return true;
  }
  return false;
}

/* Roads run from each shrine to its neighbours. */
export interface Road { ax: number; az: number; dx: number; dz: number; len: number; amp: number; ph: number; n: number; gates: number }
const roads = new Map<string, Road | null>();
export function roadFrom(i: number, j: number, east: boolean): Road | null {
  const id = `${i},${j},${east ? 1 : 0}`;
  let r = roads.get(id);
  if (r !== undefined) return r;
  const a = siteAt(i, j);
  const b = east ? siteAt(i + 1, j) : siteAt(i, j + 1);
  r = null;
  if (a && b) {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const k = east ? 11 : 17;
    r = {
      ax: a.x, az: a.z, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len, len,
      amp: 7 + hash(i, j, k) * 7, ph: hash(i, j, k + 1) * TAU, n: 4 + hash(i, j, k + 2) * 5,
      // where along the road its tunnel of gates stands, or -1 for none
      gates: hash(i, j, k + 3) < 0.7 ? 0.38 + hash(i, j, k + 4) * 0.24 : -1,
    };
  }
  roads.set(id, r);
  return r;
}
const bow = (r: Road, t: number) => r.amp * Math.sin(Math.PI * t) ** 2 * Math.sin(t * r.n + r.ph);
export function roadPoint(r: Road, t: number, side = 0) {
  const w = bow(r, t) + side;
  return { x: r.ax + r.dx * r.len * t - r.dz * w, z: r.az + r.dz * r.len * t + r.dx * w };
}
export function roadsNear(x: number, z: number) {
  const i = cellOf(x);
  const j = cellOf(z);
  return [roadFrom(i, j, true), roadFrom(i - 1, j, true), roadFrom(i, j, false), roadFrom(i, j - 1, false)];
}
/** How far along a road a point is, 0..1. */
export const roadParam = (r: Road, x: number, z: number) => clamp(((x - r.ax) * r.dx + (z - r.az) * r.dz) / r.len);

export function roadDist(r: Road, x: number, z: number) {
  const px = x - r.ax;
  const pz = z - r.az;
  const along = px * r.dx + pz * r.dz;
  const t = clamp(along / r.len);
  return Math.hypot(px * -r.dz + pz * r.dx - bow(r, t), along - t * r.len);
}

const SPIRAL_SWEEP = TAU * 2.5;
/** How far a point is from the Pilgrim's Spiral — the gold road that winds inward. */
function spiralDist(x: number, z: number) {
  const r = Math.hypot(x, z);
  if (r > HEX_R * 1.02) return Infinity;
  const swept = wrapA(-Math.PI / 2 - Math.atan2(z, x));
  let best = Infinity;
  for (let k = 0; k < 3; k++) {
    const t = (swept + k * TAU) / SPIRAL_SWEEP;
    if (t < 0 || t > 1) continue;
    const rs = HEX_R * (0.93 - 0.845 * Math.pow(t, 0.96));
    best = Math.min(best, Math.abs(r - rs));
  }
  return best;
}

/** The sealed straight road: village gate to the crown, down the north normal. */
function straightDist(x: number, z: number) {
  if (z > 40 || z < VILLAGE.z - 40) return Infinity;
  return Math.abs(x);
}

/** Metres from the middle of the nearest trodden earth. */
export function pathDist(x: number, z: number) {
  let d = 40;
  if (Math.hypot(x, z) < HEX_R * 1.02) d = Math.min(d, spiralDist(x, z), straightDist(x, z));
  const i = cellOf(x);
  const j = cellOf(z);
  for (let k = 0; k < 4; k++) {
    const r = k === 0 ? roadFrom(i, j, true) : k === 1 ? roadFrom(i - 1, j, true) : k === 2 ? roadFrom(i, j, false) : roadFrom(i, j - 1, false);
    if (r) d = Math.min(d, roadDist(r, x, z));
  }
  const s = siteAt(i, j);
  if (s) {
    const lx = x - s.x;
    const lz = z - s.z;
    d = Math.min(d, 1 + (Math.hypot(lx * 0.82, lz - 1) - 3.6) * 0.346);
    // the stone path through the gate
    d = Math.min(d, Math.abs(lx - Math.sin(lz * 0.22) * 1.1) + smooth(-9, -5, lz) * 4 + Math.max(0, -44 - lz) * 0.3);
  }
  return d;
}

export function siteDist(x: number, z: number) {
  const s = siteNear(x, z);
  return s ? Math.min(60, Math.hypot(x - s.x, z - s.z)) : 60;
}

export const pathMask = (x: number, z: number, d = pathDist(x, z)) =>
  1 - smooth(1.0, 1.9, d + (noiseAt(x * 0.06, z * 0.06, 1) - 0.5) * 1.6);

/* ------------------------------------------------------------------ */
/* Dusk fog: golden toward the sun, mauve away from it, mist near ground */
/* ------------------------------------------------------------------ */

const chunk = THREE.ShaderChunk as unknown as Record<string, string>;
chunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vFogView;
#endif
`;
chunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogView = mvPosition.xyz;
#endif
`;
chunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogDensity;
  varying vec3 vFogView;
  vec4 duskFog() {
    float d = length(vFogView);
    vec3 wd = (vec4(vFogView, 0.) * viewMatrix).xyz / max(d, 1e-4);
    float wy = cameraPosition.y + wd.y * d;
    float s = dot(wd, ${v3(SUN_DIR)});
    float f = 1. - exp(-fogDensity * fogDensity * d * d);
    float mist = smoothstep(16., 62., d) * exp(-max(wy + 1.5, 0.) * .15) * .6;
    f = clamp(f + mist * (1. - f), 0., 1.);
    vec3 c = mix(${glsl('#7fb8ea')}, ${glsl('#cfe9fb')}, smoothstep(.05, .82, s * .5 + .5));
    c = mix(c, ${glsl('#fff1d2')}, pow(max(s, 0.), 7.));
    return vec4(c, f);
  }
#endif
`;
chunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  vec4 dusk = duskFog();
  gl_FragColor.rgb = mix(gl_FragColor.rgb, dusk.rgb, dusk.a);
#endif
`;

/** Fog uniforms for custom ShaderMaterials (`fog: true`). */
export const fogUniforms = () => THREE.UniformsUtils.clone(THREE.UniformsLib.fog);

/* ------------------------------------------------------------------ */
/* Cel shading                                                          */
/* ------------------------------------------------------------------ */

/** 1D light ramp; `edges` are [position 0..1, value above it]. */
export function ramp(base: number, edges: [number, number][], soft = 0.012) {
  const n = 128;
  const data = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1);
    let v = base;
    for (const [e, val] of edges) v = lerp(v, val, smooth(e - soft, e + soft, x));
    data[i] = v * 255;
  }
  const t = new THREE.DataTexture(data, n, 1, THREE.RedFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const RAMP_CHAR = ramp(0.04, [
  [0.53, 0.62],
  [0.74, 1],
]);

export interface ToonOpts {
  key: string;
  color?: THREE.ColorRepresentation;
  vertexColors?: boolean;
  map?: THREE.Texture;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  ramp?: THREE.Texture;
  rim?: number;
  side?: THREE.Side;
  uniforms?: Record<string, { value: unknown }>;
  vertPars?: string;
  /** runs after `transformed` is declared */
  vert?: string;
  /** runs after `objectNormal` is declared */
  vertNormal?: string;
  fragPars?: string;
  /** may edit `diffuseColor` */
  frag?: string;
  /** may edit `normal` (view space) */
  fragNormal?: string;
  /** may edit `outgoingLight` */
  fragEnd?: string;
}

/** MeshToonMaterial with a hard sun-side rim light and shader hooks. */
export function toon(o: ToonOpts) {
  const m = new THREE.MeshToonMaterial({
    color: o.color ?? '#ffffff',
    vertexColors: o.vertexColors ?? false,
    map: o.map ?? null,
    emissive: o.emissive ?? '#000000',
    emissiveIntensity: o.emissiveIntensity ?? 1,
    gradientMap: o.ramp ?? RAMP_CHAR,
    side: o.side ?? THREE.FrontSide,
  });
  const rim = { value: o.rim ?? 1 };
  m.userData.rim = rim;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, { uRim: rim }, o.uniforms);
    const pars = 'uniform float uTime; uniform float uWind; uniform vec3 uHero; uniform sampler2D uNoise;\n';
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${pars}${o.vertPars ?? ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${o.vertNormal ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vert ?? ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${pars}uniform float uRim;\n${o.fragPars ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${o.frag ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.fragNormal ?? ''}`)
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        {
          float fr = 1. - saturate(dot(normal, normalize(vViewPosition)));
          vec3 kv = normalize((viewMatrix * vec4(${v3(KEY_DIR)}, 0.)).xyz);
          float rim = smoothstep(.55, .62, fr) * smoothstep(.0, .2, dot(normal, kv));
          outgoingLight += ${glsl('#ffb469')} * rim * uRim;
        }
        ${o.fragEnd ?? ''}
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => `toon-${o.key}`;
  return m;
}

/** Inverted-hull ink line with roughly constant screen width. */
export function outlineMat(o: {
  key: string;
  width?: number;
  color?: string;
  uniforms?: Record<string, { value: unknown }>;
  pars?: string;
  vert?: string;
  fragPars?: string;
  frag?: string;
}) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    fog: true,
    uniforms: {
      ...fogUniforms(),
      ...U,
      uWidth: { value: o.width ?? 0.018 },
      uInk: { value: new THREE.Color(o.color ?? INK) },
      ...o.uniforms,
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uWind, uWidth; uniform vec3 uHero; uniform sampler2D uNoise;
      #include <common>
      #include <fog_pars_vertex>
      ${o.pars ?? ''}
      void main() {
        vec3 transformed = position;
        vec3 objectNormal = normal;
        float inkW = 1.;
        ${o.vert ?? ''}
        #ifdef USE_INSTANCING
          transformed = (instanceMatrix * vec4(transformed, 1.)).xyz;
          objectNormal = mat3(instanceMatrix) * objectNormal;
        #endif
        vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.);
        vec3 n = normalize(normalMatrix * objectNormal);
        mvPosition.xyz += n * uWidth * inkW * clamp(-mvPosition.z * .1, .3, 3.4);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uInk; uniform float uTime; uniform sampler2D uNoise;
      #include <common>
      #include <fog_pars_fragment>
      ${o.fragPars ?? ''}
      void main() {
        ${o.frag ?? ''}
        gl_FragColor = vec4(uInk, 1.);
        #include <fog_fragment>
      }`,
    // give shared code paths their own program
    defines: { [`OUTLINE_${o.key.toUpperCase()}`]: 1 },
  });
}

const plainOutline = new Map<string, THREE.ShaderMaterial>();
export function addOutline(mesh: THREE.Mesh, width = 0.018, color = INK, weld = false) {
  const id = `${width}|${color}`;
  let mat = plainOutline.get(id);
  if (!mat) {
    mat = outlineMat({ key: 'plain', width, color });
    plainOutline.set(id, mat);
  }
  const line = new THREE.Mesh(weld ? weldNormals(mesh.geometry) : mesh.geometry, mat);
  line.userData.outline = true;
  line.frustumCulled = mesh.frustumCulled;
  mesh.add(line);
  return line;
}

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                     */
/* ------------------------------------------------------------------ */

/** Position-only weld so hard-edged shapes still get an unbroken outline. */
export function weldNormals(g: THREE.BufferGeometry) {
  const c = new THREE.BufferGeometry();
  c.setAttribute('position', (g.getAttribute('position') as THREE.BufferAttribute).clone());
  if (g.index) c.setIndex(g.index.clone());
  const w = mergeVertices(c, 1e-3);
  w.computeVertexNormals();
  return w;
}

/** Flat facets for cut stone and timber. */
export function facet(g: THREE.BufferGeometry) {
  const f = g.toNonIndexed();
  f.computeVertexNormals();
  return f;
}

type Tint = string | ((x: number, y: number, z: number, t: number) => THREE.Color);

export function paint(g: THREE.BufferGeometry, tint: Tint) {
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  const out = new Float32Array(p.count * 3);
  const flat = typeof tint === 'string' ? new THREE.Color(tint) : null;
  for (let i = 0; i < p.count; i++) {
    const c = flat ?? (tint as Exclude<Tint, string>)(p.getX(i), p.getY(i), p.getZ(i), uv ? uv.getY(i) : 0);
    out[i * 3] = c.r;
    out[i * 3 + 1] = c.g;
    out[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return g;
}

/** Vertical/along-length gradient between hex colours, driven by uv.y. */
export function gradient(...hex: string[]) {
  const cols = hex.map((h) => new THREE.Color(h));
  const out = new THREE.Color();
  return (_x: number, _y: number, _z: number, t: number) => {
    const f = clamp(t) * (cols.length - 1);
    const i = Math.min(cols.length - 2, Math.floor(f));
    return out.copy(cols[i]).lerp(cols[i + 1], f - i);
  };
}

export function merge(list: THREE.BufferGeometry[]) {
  const g = mergeGeometries(list, false);
  if (!g) throw new Error('merge: attribute mismatch');
  return g;
}

export function place(g: THREE.BufferGeometry, p: THREE.Vector3, r?: THREE.Euler, s: number | THREE.Vector3 = 1) {
  const m = new THREE.Matrix4().compose(
    p,
    new THREE.Quaternion().setFromEuler(r ?? new THREE.Euler()),
    typeof s === 'number' ? V(s, s, s) : s,
  );
  return g.applyMatrix4(m);
}

function finishRings(pos: number[], uv: number[], idx: number[], rings: number, radial: number) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // average the duplicated seam so there is no lighting crease
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  const a = V();
  const b = V();
  for (let i = 0; i < rings; i++) {
    const s = i * (radial + 1);
    a.fromBufferAttribute(n, s);
    b.fromBufferAttribute(n, s + radial);
    a.add(b).normalize();
    n.setXYZ(s, a.x, a.y, a.z);
    n.setXYZ(s + radial, a.x, a.y, a.z);
  }
  return g;
}

function ringIndices(rings: number, radial: number, capA: number, capB: number) {
  const idx: number[] = [];
  const w = radial + 1;
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * w + j;
      idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
  }
  for (let j = 0; j < radial; j++) {
    if (capA >= 0) idx.push(capA, j + 1, j);
    if (capB >= 0) idx.push(capB, (rings - 1) * w + j, (rings - 1) * w + j + 1);
  }
  return idx;
}

/** Tapered tube along a polyline: horns, hair, claws, roots, trunks. uv.y runs 0..1. */
export function sweep(
  pts: THREE.Vector3[],
  rx: (t: number) => number,
  ry: (t: number) => number = rx,
  radial = 8,
  hint = UP,
) {
  const n = pts.length;
  const pos: number[] = [];
  const uv: number[] = [];
  const T = V();
  const pT = V();
  const N = V();
  const B = V();
  const ax = V();
  for (let i = 0; i < n; i++) {
    T.subVectors(pts[Math.min(i + 1, n - 1)], pts[Math.max(i - 1, 0)]).normalize();
    if (i === 0) {
      N.copy(hint).addScaledVector(T, -hint.dot(T));
      if (N.lengthSq() < 1e-3) N.set(1, 0, 0).addScaledVector(T, -T.x);
      N.normalize();
    } else {
      ax.crossVectors(pT, T);
      const l = ax.length();
      if (l > 1e-6) N.applyAxisAngle(ax.divideScalar(l), Math.atan2(l, pT.dot(T)));
      N.addScaledVector(T, -N.dot(T)).normalize();
    }
    B.crossVectors(T, N);
    pT.copy(T);
    const t = i / (n - 1);
    const a = Math.max(rx(t), 1e-4);
    const b = Math.max(ry(t), 1e-4);
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * TAU;
      const c = Math.cos(th) * b;
      const s = Math.sin(th) * a;
      pos.push(pts[i].x + N.x * c + B.x * s, pts[i].y + N.y * c + B.y * s, pts[i].z + N.z * c + B.z * s);
      uv.push(j / radial, t);
    }
  }
  const capA = pos.length / 3;
  pos.push(pts[0].x, pts[0].y, pts[0].z, pts[n - 1].x, pts[n - 1].y, pts[n - 1].z);
  uv.push(0.5, 0, 0.5, 1);
  return finishRings(pos, uv, ringIndices(n, radial, capA, capA + 1), n, radial);
}

/** Smooth curve through control points, then swept. */
export function curveSweep(
  ctrl: THREE.Vector3[],
  segs: number,
  rx: (t: number) => number,
  ry: (t: number) => number = rx,
  radial = 7,
  hint = UP,
) {
  const c = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal');
  return sweep(c.getPoints(segs), rx, ry, radial, hint);
}

export interface Sec {
  z: number;
  x?: number;
  y?: number;
  /** half width */
  w: number;
  /** extent above / below centre */
  t: number;
  b: number;
  /** superellipse exponent: 1 = ellipse, ~0.3 = box */
  e?: number;
}

const spow = (v: number, e: number) => Math.sign(v) * Math.pow(Math.abs(v), e);

/** Skin a stack of superellipse sections along +Z, Catmull-Rom smoothed. */
export function loft(secs: Sec[], radial = 16, sub = 1) {
  const full = secs.map((s) => [s.z, s.x ?? 0, s.y ?? 0, s.w, s.t, s.b, s.e ?? 1]);
  const rows: number[][] = [];
  const cr = (a: number, b: number, c: number, d: number, t: number) =>
    0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let i = 0; i < full.length - 1; i++) {
    const p0 = full[Math.max(0, i - 1)];
    const p3 = full[Math.min(full.length - 1, i + 2)];
    for (let k = 0; k < sub; k++) rows.push(full[i].map((v, q) => cr(p0[q], v, full[i + 1][q], p3[q], k / sub)));
  }
  rows.push(full[full.length - 1]);
  const pos: number[] = [];
  const uv: number[] = [];
  rows.forEach(([z, x, y, w, t, b, e], i) => {
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * TAU;
      const s = Math.sin(th);
      pos.push(x + Math.max(w, 1e-4) * spow(Math.cos(th), e), y + Math.max(s > 0 ? t : b, 1e-4) * spow(s, e), z);
      uv.push(j / radial, i / (rows.length - 1));
    }
  });
  const cap = pos.length / 3;
  const first = rows[0];
  const last = rows[rows.length - 1];
  pos.push(first[1], first[2], first[0], last[1], last[2], last[0]);
  uv.push(0.5, 0, 0.5, 1);
  return finishRings(pos, uv, ringIndices(rows.length, radial, cap, cap + 1), rows.length, radial);
}

/** Loft along +Y. Section `z` is height, `b` is front (+Z) depth, `t` is back depth. */
export const loftY = (secs: Sec[], radial = 16, sub = 1) => loft(secs, radial, sub).rotateX(-Math.PI / 2);

export function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
  });
}
