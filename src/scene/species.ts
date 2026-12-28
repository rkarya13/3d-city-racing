import * as THREE from 'three';
import { addOutline, curveSweep, lerp, loft, merge, sweep, toon, V } from './shared';

/* ------------------------------------------------------------------ */
/* Ten species of wild beast. Each is modelled once, from primitives,   */
/* and then repeated across the land in different colourways: the same  */
/* sabertooth can prowl a burnt ridge in ochre or a dark wood in plum.   */
/* ------------------------------------------------------------------ */

export type SpeciesId = 'mammoth' | 'sabertooth' | 'trex' | 'raptor' | 'trike' | 'stego' | 'ankylo' | 'ptero' | 'croc' | 'bear';
export type Arch = 'hunt' | 'graze' | 'swim' | 'fly';

export interface Species {
  /** how the creature is listed */
  name: string;
  /** the title of a den's warden */
  warden: string;
  arch: Arch;
  /** rough height in metres, for reach */
  size: number;
  hp: number;
  /** walking and charging speed, metres per second */
  speed: number;
  run: number;
  /** how far it notices Ren */
  sight: number;
  bite: number;
  /** [body colour, accent colour] for each colourway */
  palettes: [string, string][];
}

export const SPECIES: Record<SpeciesId, Species> = {
  mammoth: { name: 'Woolly mammoth', warden: 'Matriarch mammoth', arch: 'graze', size: 3, hp: 9, speed: 1.6, run: 5, sight: 7, bite: 0.14, palettes: [['#6b4a33', '#f3e6c6'], ['#8a7360', '#f3e6c6'], ['#4f3a2e', '#e8c77a'], ['#b9a287', '#f3e6c6']] },
  sabertooth: { name: 'Sabertooth', warden: 'Matriarch sabertooth', arch: 'hunt', size: 1.5, hp: 5, speed: 2.4, run: 6.5, sight: 14, bite: 0.12, palettes: [['#c98a3e', '#f3e6c6'], ['#7d5a3e', '#f0e6cf'], ['#e0b56a', '#f3e6c6'], ['#4a3b5c', '#f3e6c6']] },
  trex: { name: 'Tyrannosaur', warden: 'Tyrant rex', arch: 'hunt', size: 3.6, hp: 10, speed: 2, run: 5.4, sight: 16, bite: 0.24, palettes: [['#5a7a3a', '#f1e6c8'], ['#7a5e3c', '#f1e6c8'], ['#3f5b4c', '#e9d7a8'], ['#8b3d33', '#f1e6c8']] },
  raptor: { name: 'Raptor', warden: 'Raptor pack-lead', arch: 'hunt', size: 1.3, hp: 3, speed: 3, run: 8, sight: 16, bite: 0.07, palettes: [['#3d6e5a', '#f3e2c0'], ['#a0632f', '#f3e2c0'], ['#2c4c7a', '#f3e2c0'], ['#6b3b6e', '#f3e2c0']] },
  trike: { name: 'Triceratops', warden: 'Triceratops elder', arch: 'graze', size: 2.4, hp: 8, speed: 1.8, run: 5, sight: 6, bite: 0.13, palettes: [['#7f8a54', '#f3e6c8'], ['#8c5e44', '#f3e6c8'], ['#5d7c8a', '#f3e6c8'], ['#a8a07a', '#f3e6c8']] },
  stego: { name: 'Stegosaur', warden: 'Patriarch stegosaur', arch: 'graze', size: 2.2, hp: 6, speed: 1.5, run: 3.8, sight: 6, bite: 0.1, palettes: [['#4f7a62', '#e2843a'], ['#7a6a4a', '#d84f3a'], ['#3e5f7e', '#e6b03a'], ['#8a5a6a', '#f0a33a']] },
  ankylo: { name: 'Ankylosaur', warden: 'Ankylosaur king', arch: 'graze', size: 1.3, hp: 8, speed: 1.2, run: 3.6, sight: 5, bite: 0.12, palettes: [['#6f6a48', '#d9b26a'], ['#55705a', '#d9b26a'], ['#7a5540', '#e6c27a'], ['#5a6878', '#d9b26a']] },
  ptero: { name: 'Pteranodon', warden: 'Pteranodon elder', arch: 'fly', size: 1, hp: 3, speed: 4, run: 13, sight: 17, bite: 0.08, palettes: [['#c9a86a', '#d9c7a0'], ['#8ea6c2', '#eaf0f7'], ['#b5704a', '#f2dcb8'], ['#6f8f9a', '#e8f0f0']] },
  croc: { name: 'Giant crocodile', warden: 'Elder crocodile', arch: 'swim', size: 1, hp: 6, speed: 1.6, run: 5.2, sight: 9, bite: 0.13, palettes: [['#4f7b4a', '#f1e6c8'], ['#5c6e3e', '#f1e6c8'], ['#3f6f6a', '#efe0b8'], ['#7a6a3c', '#f1e6c8']] },
  bear: { name: 'Cave bear', warden: 'Old cave bear', arch: 'hunt', size: 1.6, hp: 6, speed: 1.8, run: 5, sight: 11, bite: 0.14, palettes: [['#7a5a40', '#2b1d18'], ['#a68a6a', '#2b1d18'], ['#4a3a30', '#2b1d18'], ['#c9b08a', '#2b1d18']] },
};

/* ---------------- geometry helpers, all in metres, feet at y = 0 ---------------- */

const ball = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) =>
  new THREE.SphereGeometry(r, 12, 9).scale(sx, sy, sz).translate(x, y, z);
/** A cone whose apex points up, tilted by `pitch` about X (Math.PI points it down). */
const cone = (r: number, h: number, x: number, y: number, z: number, pitch = 0) =>
  new THREE.ConeGeometry(r, h, 6).rotateX(pitch).translate(x, y, z);
const ctube = (ctrl: THREE.Vector3[], r0: number, r1: number, seg = 8) =>
  curveSweep(ctrl, 10, (t) => lerp(r0, r1, t), undefined, seg);
/** A leg from its hip (the origin) down to the ground. */
const limb = (len: number, r0: number, r1: number) =>
  sweep([V(0, 0, 0), V(0, -len * 0.5, 0), V(0, -len, 0)], (t) => lerp(r0, r1, t), undefined, 8);

interface Piece {
  g: THREE.BufferGeometry;
  /** painted with the accent colour */
  acc?: boolean;
  /** a see-through membrane */
  mem?: boolean;
  /** position: absolute, or relative to the parent's pivot */
  at: [number, number, number];
  parent?: number;
  role?: 'leg' | 'head' | 'jaw' | 'tail' | 'wing';
  side?: number;
  amp?: number;
  ph?: number;
}

interface Build {
  body: THREE.BufferGeometry;
  accent: THREE.BufferGeometry | null;
  pieces: Piece[];
}

function mammoth(): Build {
  const body = [
    loft([
      { z: -1.9, y: 2.25, w: 0.62, t: 0.55, b: 0.5, e: 0.7 },
      { z: -1.1, y: 2.1, w: 0.85, t: 0.75, b: 0.62 },
      { z: -0.1, y: 2.05, w: 0.9, t: 0.85, b: 0.62 },
      { z: 0.8, y: 2.2, w: 0.8, t: 0.9, b: 0.6, e: 0.8 },
      { z: 1.4, y: 2.1, w: 0.62, t: 0.8, b: 0.55, e: 0.8 },
    ], 20, 2),
  ];
  for (let i = 0; i < 12; i++) body.push(cone(0.2, 0.75, i % 2 ? 0.72 : -0.72, 1.25, -1.6 + i * 0.26, Math.PI));
  const pieces: Piece[] = [];
  for (const [x, z] of [[-0.55, 1], [0.55, 1], [-0.55, -1.05], [0.55, -1.05]]) {
    pieces.push({ g: merge([limb(1.45, 0.36, 0.26), ball(0.3, 0, -1.45, 0.08, 1, 0.5, 1.2)]), at: [x, 1.45, z], role: 'leg', amp: 0.42, ph: (x > 0) !== (z > 0) ? 0 : Math.PI });
  }
  const head = pieces.length;
  pieces.push({ g: merge([ball(0.56, 0, 0, 0, 1, 1.05, 1), ball(0.3, 0, -0.2, 0.42, 1, 0.9, 1.1), ball(0.3, 0.52, 0.05, -0.05, 0.3, 0.9, 0.5), ball(0.3, -0.52, 0.05, -0.05, 0.3, 0.9, 0.5)]), at: [0, 2.45, 1.75], role: 'head' });
  pieces.push({ g: ctube([V(0, -0.1, 0.4), V(0, -0.8, 0.8), V(0, -1.45, 0.9), V(0, -1.7, 0.8)], 0.26, 0.09), at: [0, 0, 0], parent: head });
  pieces.push({ g: merge([ctube([V(0.3, -0.1, 0.5), V(0.55, -0.45, 1), V(0.45, -0.6, 1.3)], 0.13, 0.02), ctube([V(-0.3, -0.1, 0.5), V(-0.55, -0.45, 1), V(-0.45, -0.6, 1.3)], 0.13, 0.02)]), acc: true, at: [0, 0, 0], parent: head });
  pieces.push({ g: merge([ctube([V(0, 0, 0), V(0, -0.5, -0.35), V(0, -1, -0.45)], 0.08, 0.035), ball(0.14, 0, -1.08, -0.5)]), at: [0, 2.5, -1.95], role: 'tail' });
  return { body: merge(body), accent: null, pieces };
}

function sabertooth(): Build {
  const body = [
    loft([
      { z: -1, y: 0.95, w: 0.22, t: 0.22, b: 0.2, e: 0.9 },
      { z: -0.2, y: 0.98, w: 0.3, t: 0.3, b: 0.24 },
      { z: 0.5, y: 1, w: 0.32, t: 0.34, b: 0.26 },
      { z: 0.95, y: 0.92, w: 0.25, t: 0.26, b: 0.2 },
    ], 16, 2),
  ];
  for (let i = 0; i < 6; i++) body.push(cone(0.09, 0.4, i % 2 ? 0.2 : -0.2, 1.28, 0.35 - i * 0.14, -0.9));
  const pieces: Piece[] = [];
  for (const [x, z] of [[-0.22, 0.55], [0.22, 0.55], [-0.22, -0.55], [0.22, -0.55]]) {
    pieces.push({ g: merge([limb(0.9, 0.11, 0.07), ball(0.13, 0, -0.92, 0.06, 1, 0.5, 1.3)]), at: [x, 0.88, z], role: 'leg', amp: 0.6, ph: (x > 0) !== (z > 0) ? 0 : Math.PI });
  }
  const head = pieces.length;
  pieces.push({ g: merge([ball(0.2, 0, 0, 0, 1, 0.9, 1.25), ball(0.13, 0, -0.06, 0.22, 1, 0.8, 1.3), ball(0.07, 0, 0.02, 0.4, 1, 0.8, 0.9)]), at: [0, 1.15, 1.25], role: 'head' });
  pieces.push({ g: merge([cone(0.05, 0.42, -0.1, -0.22, 0.34, Math.PI), cone(0.05, 0.42, 0.1, -0.22, 0.34, Math.PI), ball(0.03, -0.11, 0.1, 0.36), ball(0.03, 0.11, 0.1, 0.36)]), acc: true, at: [0, 0, 0], parent: head });
  pieces.push({ g: ball(0.11, 0, 0, 0.1, 0.8, 0.45, 1.4), at: [0, -0.12, 0.32], parent: head, role: 'jaw' });
  pieces.push({ g: merge([ctube([V(0, 0, 0), V(0.05, -0.25, -0.55), V(0.12, -0.55, -0.95)], 0.07, 0.02), ball(0.08, 0.12, -0.58, -1)]), at: [0, 1, -1.1], role: 'tail' });
  return { body: merge(body), accent: null, pieces };
}

function trex(): Build {
  const body = [
    curveSweep([V(0, 2.1, -2.8), V(0, 2.3, -1.4), V(0, 2.45, -0.2), V(0, 2.7, 0.5)], 14, (t) => lerp(0.34, 0.74, t), (t) => lerp(0.4, 0.8, t), 12),
    ball(0.7, 0, 2.3, -0.9, 0.9, 0.95, 1.3),
    ctube([V(0, 2.7, 0.4), V(0, 3, 0.8)], 0.6, 0.5, 12),
  ];
  const pieces: Piece[] = [];
  for (const x of [-0.5, 0.5]) {
    const leg = pieces.length;
    pieces.push({ g: merge([limb(1.7, 0.42, 0.28), ball(0.42, 0, -1.7, 0.2, 0.9, 0.5, 1.6)]), at: [x, 1.75, -0.3], role: 'leg', amp: 0.5, ph: x > 0 ? 0 : Math.PI });
    pieces.push({ g: merge([cone(0.05, 0.18, -0.12, -1.8, 0.7, Math.PI), cone(0.05, 0.18, 0, -1.8, 0.7, Math.PI), cone(0.05, 0.18, 0.12, -1.8, 0.7, Math.PI)]), acc: true, at: [0, 0, 0], parent: leg });
  }
  for (const x of [-0.55, 0.55]) pieces.push({ g: limb(0.55, 0.09, 0.07), at: [x, 2.45, 0.5] });
  const head = pieces.length;
  pieces.push({ g: merge([ball(0.55, 0, 0, 0.1, 0.95, 0.9, 1.35), ball(0.38, 0, -0.1, 0.9, 0.85, 0.75, 1.5)]), at: [0, 3.05, 0.9], role: 'head' });
  const teeth: THREE.BufferGeometry[] = [ball(0.07, -0.36, 0.3, 0.5), ball(0.07, 0.36, 0.3, 0.5)];
  for (let i = 0; i < 6; i++) teeth.push(cone(0.06, 0.26, 0, -0.32, 0.8 + i * 0.16, Math.PI));
  pieces.push({ g: merge(teeth), acc: true, at: [0, 0, 0], parent: head });
  const jaw = pieces.length;
  pieces.push({ g: ball(0.3, 0, -0.1, 0.7, 0.8, 0.5, 2), at: [0, -0.3, 0.6], parent: head, role: 'jaw' });
  const low: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) low.push(cone(0.05, 0.2, 0, 0.12, 0.45 + i * 0.2));
  pieces.push({ g: merge(low), acc: true, at: [0, 0, 0], parent: jaw });
  pieces.push({ g: ctube([V(0, 0, 0), V(0, -0.35, -1.2), V(0, -0.7, -2.4), V(0, -0.9, -3.2)], 0.5, 0.06), at: [0, 2.2, -2.6], role: 'tail' });
  return { body: merge(body), accent: null, pieces };
}

function raptor(): Build {
  const body = [
    curveSweep([V(0, 0.98, -0.5), V(0, 1.06, -0.1), V(0, 1.14, 0.22)], 9, (t) => lerp(0.17, 0.2, t), undefined, 9),
    ball(0.2, 0, 1.02, 0.12, 0.9, 0.9, 1.3),
    ctube([V(0, 1.2, 0.3), V(0, 1.38, 0.5)], 0.11, 0.08),
  ];
  const pieces: Piece[] = [];
  for (const x of [-0.14, 0.14]) {
    const leg = pieces.length;
    pieces.push({ g: merge([limb(0.85, 0.07, 0.04), ball(0.1, 0, -0.85, 0.08, 0.8, 0.4, 1.8)]), at: [x, 0.92, -0.05], role: 'leg', amp: 0.7, ph: x > 0 ? 0 : Math.PI });
    pieces.push({ g: cone(0.035, 0.16, 0, -0.9, -0.12, Math.PI * 0.85), acc: true, at: [0, 0, 0], parent: leg });
  }
  for (const x of [-0.2, 0.2]) pieces.push({ g: limb(0.3, 0.04, 0.03), at: [x, 1.18, 0.2] });
  const head = pieces.length;
  pieces.push({ g: merge([ball(0.14, 0, 0, 0.05, 1, 0.9, 1.3), ctube([V(0, -0.02, 0.12), V(0, -0.06, 0.38)], 0.08, 0.04)]), at: [0, 1.5, 0.6], role: 'head' });
  pieces.push({ g: merge([ball(0.035, -0.1, 0.06, 0.02), ball(0.035, 0.1, 0.06, 0.02)]), acc: true, at: [0, 0, 0], parent: head });
  const jaw = pieces.length;
  pieces.push({ g: ball(0.07, 0, 0, 0.12, 0.7, 0.4, 1.8), at: [0, -0.1, 0.2], parent: head, role: 'jaw' });
  const teeth: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) teeth.push(cone(0.02, 0.07, 0, 0.06, 0.1 + i * 0.07));
  pieces.push({ g: merge(teeth), acc: true, at: [0, 0, 0], parent: jaw });
  pieces.push({ g: ctube([V(0, 0, 0), V(0, -0.05, -0.6), V(0, -0.12, -1.05)], 0.12, 0.02), at: [0, 0.95, -0.35], role: 'tail' });
  return { body: merge(body), accent: null, pieces };
}

function trike(): Build {
  const body = [
    loft([
      { z: -1.7, y: 1.2, w: 0.42, t: 0.46, b: 0.42, e: 0.8 },
      { z: -0.6, y: 1.2, w: 0.62, t: 0.62, b: 0.52 },
      { z: 0.4, y: 1.2, w: 0.7, t: 0.7, b: 0.56 },
      { z: 1.1, y: 1.16, w: 0.58, t: 0.62, b: 0.5, e: 0.9 },
    ], 18, 2),
  ];
  const pieces: Piece[] = [];
  for (const [x, z] of [[-0.6, 0.95], [0.6, 0.95], [-0.6, -0.95], [0.6, -0.95]]) {
    pieces.push({ g: merge([limb(0.95, 0.24, 0.17), ball(0.2, 0, -0.95, 0.06, 1, 0.5, 1.2)]), at: [x, 0.95, z], role: 'leg', amp: 0.38, ph: (x > 0) !== (z > 0) ? 0 : Math.PI });
  }
  const head = pieces.length;
  pieces.push({ g: merge([ball(0.45, 0, 0, 0.2, 0.9, 0.8, 1.2), ball(0.2, 0, -0.05, 0.35, 1, 0.9, 1.1)]), at: [0, 1.25, 1.5], role: 'head' });
  // the frill: a flat shield behind the skull
  pieces.push({ g: new THREE.CylinderGeometry(1, 1, 0.07, 18, 1).rotateX(Math.PI / 2).translate(0, 0.2, -0.2), at: [0, 0, 0], parent: head });
  const accent: THREE.BufferGeometry[] = [ball(0.22, 0, -0.12, 0.72, 0.9, 0.6, 1.1), cone(0.1, 0.42, 0, -0.02, 1.1, Math.PI / 2)];
  for (let i = 0; i < 6; i++) {
    const a = (i / 5) * Math.PI;
    accent.push(cone(0.05, 0.22, Math.cos(a) * 1.0, 0.2 + Math.sin(a) * 1.0, -0.22, -Math.PI / 2));
  }
  pieces.push({ g: merge(accent), acc: true, at: [0, 0, 0], parent: head });
  for (const s of [-1, 1]) {
    pieces.push({ g: ctube([V(s * 0.3, 0.1, 0.25), V(s * 0.42, 0.5, 0.7), V(s * 0.36, 0.85, 0.95)], 0.1, 0.02), acc: true, at: [0, 0, 0], parent: head });
  }
  pieces.push({ g: ctube([V(0, 0, 0), V(0, -0.1, -0.7), V(0, -0.2, -1.3)], 0.22, 0.05), at: [0, 1.2, -1.6], role: 'tail' });
  return { body: merge(body), accent: null, pieces };
}

function stego(): Build {
  const body = [
    loft([
      { z: -1.6, y: 1.1, w: 0.36, t: 0.38, b: 0.34, e: 0.8 },
      { z: -0.6, y: 1.12, w: 0.5, t: 0.44, b: 0.4 },
      { z: 0.4, y: 1.12, w: 0.55, t: 0.46, b: 0.42 },
      { z: 1.2, y: 1.05, w: 0.4, t: 0.4, b: 0.36, e: 0.9 },
    ], 16, 2),
  ];
  const acc: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const s = 0.8 + ((i * 37) % 5) * 0.08;
    acc.push(new THREE.ConeGeometry(0.4, 0.85, 4).rotateY(Math.PI / 4).scale(0.22, s, 1).translate(0, 1.5 + 0.42 * s, -1 + i * 0.36));
  }
  for (const x of [-0.25, 0.25]) {
    for (let i = 0; i < 2; i++) acc.push(cone(0.1, 0.55, x, 1.0, -1.9 - i * 0.24, -Math.PI / 2));
  }
  const pieces: Piece[] = [];
  for (const [x, z] of [[-0.36, 0.85], [0.36, 0.85], [-0.36, -0.85], [0.36, -0.85]]) {
    pieces.push({ g: merge([limb(0.8, 0.13, 0.1), ball(0.14, 0, -0.8, 0.06, 1, 0.5, 1.3)]), at: [x, 0.8, z], role: 'leg', amp: 0.4, ph: (x > 0) !== (z > 0) ? 0 : Math.PI });
  }
  pieces.push({ g: merge([ball(0.24, 0, 0, 0.2, 0.9, 0.8, 1.2), ball(0.13, 0, -0.02, 0.42, 0.9, 0.7, 1.1)]), at: [0, 1.1, 1.5], role: 'head' });
  pieces.push({ g: merge(acc), acc: true, at: [0, 0, 0] });
  pieces.push({ g: ctube([V(0, 0, 0), V(0, -0.1, -0.8), V(0, -0.15, -1.6)], 0.2, 0.04), at: [0, 1.1, -1.7], role: 'tail' });
  return { body: merge(body), accent: null, pieces };
}

function ankylo(): Build {
  const body = [
    loft([
      { z: -1.4, y: 0.9, w: 0.7, t: 0.45, b: 0.42, e: 0.9 },
      { z: -0.3, y: 0.92, w: 0.95, t: 0.5, b: 0.45, e: 0.8 },
      { z: 0.7, y: 0.85, w: 0.9, t: 0.46, b: 0.42 },
      { z: 1.3, y: 0.75, w: 0.6, t: 0.42, b: 0.38, e: 0.9 },
    ], 18, 2),
  ];
  const studs: THREE.BufferGeometry[] = [];
  for (let z = -1.2; z <= 1.1; z += 0.36) {
    for (let x = -0.6; x <= 0.61; x += 0.3) studs.push(ball(0.1, x, 1.38 - 0.4 * x * x, z, 1, 0.7, 1));
  }
  const pieces: Piece[] = [];
  for (const [x, z] of [[-0.6, 0.9], [0.6, 0.9], [-0.6, -0.9], [0.6, -0.9]]) {
    pieces.push({ g: merge([limb(0.42, 0.21, 0.16), ball(0.22, 0, -0.42, 0.06, 1, 0.5, 1.2)]), at: [x, 0.4, z], role: 'leg', amp: 0.3, ph: (x > 0) !== (z > 0) ? 0 : Math.PI });
  }
  const head = pieces.length;
  pieces.push({ g: ball(0.36, 0, 0, 0, 0.9, 0.75, 1.2), at: [0, 0.78, 1.8], role: 'head' });
  pieces.push({ g: merge([ball(0.05, -0.18, 0.2, 0.2), ball(0.05, 0.18, 0.2, 0.2)]), acc: true, at: [0, 0, 0], parent: head });
  pieces.push({ g: merge(studs), acc: true, at: [0, 0, 0] });
  const tail = pieces.length;
  pieces.push({ g: ctube([V(0, 0, 0), V(0, -0.1, -0.8), V(0, -0.15, -1.1)], 0.2, 0.12), at: [0, 0.9, -1.5], role: 'tail' });
  pieces.push({ g: ball(0.36, 0, -0.18, -1.2, 1, 0.9, 1.2), acc: true, at: [0, 0, 0], parent: tail });
  return { body: merge(body), accent: null, pieces };
}

/** A flat membrane for one wing, pinned at the shoulder. */
function membrane(side: number) {
  const g = new THREE.BufferGeometry();
  const p = [0, 0, 0, side * 2.2, 0.9, 0.3, side * 1.6, 0.6, -0.6, 0, 0, 0, side * 1.6, 0.6, -0.6, side * 0.4, 0.15, -0.9];
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0.5, 0], 2));
  g.setIndex([0, 1, 2, 3, 4, 5]);
  return g;
}

function ptero(): Build {
  const body = [ctube([V(0, 1, 0.55), V(0, 1, -0.2), V(0, 0.95, -0.9)], 0.16, 0.08, 8)];
  const pieces: Piece[] = [];
  const head = pieces.length;
  pieces.push({ g: ball(0.16, 0, 0, 0.05, 0.8, 0.8, 1.2), at: [0, 1.1, 0.7], role: 'head' });
  pieces.push({ g: merge([ctube([V(0, 0, 0.1), V(0, -0.03, 0.9), V(0, -0.06, 1.6)], 0.1, 0.015), ctube([V(0, 0.08, -0.05), V(0, 0.3, -0.5), V(0, 0.45, -0.9)], 0.09, 0.02)]), acc: true, at: [0, 0, 0], parent: head });
  for (const side of [-1, 1]) {
    const w = pieces.length;
    pieces.push({ g: membrane(side), mem: true, at: [side * 0.14, 1.05, 0.2], role: 'wing', side });
    pieces.push({ g: ctube([V(0, 0, 0), V(side * 1.1, 0.45, 0.1), V(side * 2.2, 0.9, 0.3)], 0.05, 0.02), acc: true, at: [0, 0, 0], parent: w });
  }
  return { body: merge(body), accent: null, pieces };
}

function croc(): Build {
  const body = [
    loft([
      { z: -2.6, y: 0.32, w: 0.08, t: 0.1, b: 0.08, e: 0.7 },
      { z: -1.4, y: 0.35, w: 0.3, t: 0.22, b: 0.16 },
      { z: -0.2, y: 0.4, w: 0.36, t: 0.26, b: 0.2 },
      { z: 0.9, y: 0.4, w: 0.3, t: 0.22, b: 0.17 },
      { z: 1.8, y: 0.36, w: 0.2, t: 0.14, b: 0.12 },
      { z: 2.4, y: 0.3, w: 0.14, t: 0.1, b: 0.1, e: 0.9 },
    ], 14, 2),
  ];
  const acc: THREE.BufferGeometry[] = [ball(0.06, -0.2, 0.66, 1.2), ball(0.06, 0.2, 0.66, 1.2)];
  for (let i = 0; i < 9; i++) acc.push(cone(0.05, 0.14, 0, 0.62, -1.6 + i * 0.4));
  for (let i = 0; i < 6; i++) acc.push(cone(0.035, 0.12, -0.12, 0.24, 1 + i * 0.25, Math.PI), cone(0.035, 0.12, 0.12, 0.24, 1 + i * 0.25, Math.PI));
  const pieces: Piece[] = [];
  for (const [x, z] of [[-0.38, 0.9], [0.38, 0.9], [-0.38, -0.9], [0.38, -0.9]]) {
    pieces.push({ g: merge([limb(0.3, 0.12, 0.09), ball(0.12, 0, -0.3, 0.06, 1, 0.5, 1.4)]), at: [x, 0.3, z], role: 'leg', amp: 0.5, ph: (x > 0) !== (z > 0) ? 0 : Math.PI });
  }
  const jaw = pieces.length;
  pieces.push({ g: ball(0.13, 0, -0.03, 0.6, 0.8, 0.5, 2.6), at: [0, 0.22, 1.2], role: 'jaw' });
  const lower: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) lower.push(cone(0.035, 0.12, -0.11, 0.06, 0.3 + i * 0.22), cone(0.035, 0.12, 0.11, 0.06, 0.3 + i * 0.22));
  pieces.push({ g: merge(lower), acc: true, at: [0, 0, 0], parent: jaw });
  return { body: merge(body), accent: merge(acc), pieces };
}

function bear(): Build {
  const body = [
    loft([
      { z: -1.1, y: 1.05, w: 0.5, t: 0.6, b: 0.5, e: 0.85 },
      { z: -0.1, y: 1.1, w: 0.7, t: 0.75, b: 0.6 },
      { z: 0.8, y: 1.2, w: 0.72, t: 0.85, b: 0.6, e: 0.9 },
    ], 18, 2),
    ball(0.55, 0, 1.45, 0.5, 1, 0.8, 0.95),
  ];
  for (let i = 0; i < 10; i++) body.push(cone(0.18, 0.5, i % 2 ? 0.55 : -0.55, 0.85, -0.9 + i * 0.2, Math.PI));
  const pieces: Piece[] = [];
  for (const [x, z] of [[-0.5, 0.8], [0.5, 0.8], [-0.5, -0.8], [0.5, -0.8]]) {
    pieces.push({ g: merge([limb(0.95, 0.24, 0.2), ball(0.24, 0, -0.95, 0.08, 1, 0.55, 1.2)]), at: [x, 0.95, z], role: 'leg', amp: 0.36, ph: (x > 0) !== (z > 0) ? 0 : Math.PI });
  }
  const head = pieces.length;
  pieces.push({ g: merge([ball(0.42, 0, 0, 0, 1, 0.9, 1.05), ball(0.24, 0, -0.12, 0.42, 1, 0.8, 1.2), ball(0.14, -0.3, 0.28, -0.05, 1, 1, 0.5), ball(0.14, 0.3, 0.28, -0.05, 1, 1, 0.5)]), at: [0, 1.55, 1.25], role: 'head' });
  pieces.push({ g: merge([ball(0.09, 0, -0.02, 0.66, 1, 0.7, 0.8), ball(0.05, -0.18, 0.12, 0.25), ball(0.05, 0.18, 0.12, 0.25)]), acc: true, at: [0, 0, 0], parent: head });
  pieces.push({ g: ball(0.18, 0, 0, 0), at: [0, 1.1, -1.2], role: 'tail' });
  return { body: merge(body), accent: null, pieces };
}

const BUILD: Record<SpeciesId, () => Build> = { mammoth, sabertooth, trex, raptor, trike, stego, ankylo, ptero, croc, bear };
const built = new Map<SpeciesId, Build>();
function parts(id: SpeciesId) {
  let b = built.get(id);
  if (!b) {
    b = BUILD[id]();
    built.set(id, b);
  }
  return b;
}

const mats = new Map<string, THREE.Material>();
function mat(key: string, color: string, side: THREE.Side) {
  let m = mats.get(key);
  if (!m) {
    m = toon({ key: side === THREE.DoubleSide ? 'beast-membrane' : 'beast', color, rim: 0.6, side });
    mats.set(key, m);
  }
  return m;
}

export interface Model {
  root: THREE.Group;
  body: THREE.Mesh;
  legs: { g: THREE.Object3D; amp: number; ph: number }[];
  head: THREE.Object3D | null;
  jaw: THREE.Object3D | null;
  tail: THREE.Object3D | null;
  wings: { g: THREE.Object3D; side: number }[];
}

/** One creature of a species, in one colourway, scaled. Geometry is shared between all of them. */
export function buildModel(id: SpeciesId, pal: number, scale: number): Model {
  const P = parts(id);
  const [bodyCol, accCol] = SPECIES[id].palettes[pal % SPECIES[id].palettes.length];
  const bodyMat = mat(`${id}-${pal}`, bodyCol, THREE.FrontSide);
  const accMat = mat(`${id}-${pal}-a`, accCol, THREE.FrontSide);
  const memMat = mat(`${id}-${pal}-m`, bodyCol, THREE.DoubleSide);
  const root = new THREE.Group();
  root.scale.setScalar(scale);
  const body = new THREE.Mesh(P.body, bodyMat);
  root.add(body);
  addOutline(body, 0.02);
  if (P.accent) root.add(new THREE.Mesh(P.accent, accMat));
  const groups: THREE.Group[] = [];
  const m: Model = { root, body, legs: [], head: null, jaw: null, tail: null, wings: [] };
  for (const p of P.pieces) {
    const g = new THREE.Group();
    g.position.set(p.at[0], p.at[1], p.at[2]);
    (p.parent !== undefined ? groups[p.parent] : root).add(g);
    groups.push(g);
    g.add(new THREE.Mesh(p.g, p.mem ? memMat : p.acc ? accMat : bodyMat));
    if (p.role === 'leg') m.legs.push({ g, amp: p.amp ?? 0.4, ph: p.ph ?? 0 });
    if (p.role === 'head') m.head = g;
    if (p.role === 'jaw') m.jaw = g;
    if (p.role === 'tail') m.tail = g;
    if (p.role === 'wing') m.wings.push({ g, side: p.side ?? 1 });
  }
  return m;
}
