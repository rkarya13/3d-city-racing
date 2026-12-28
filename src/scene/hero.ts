import { smooth as smoothStep } from './shared';
import * as THREE from 'three';
import {
  TAU, V, addOutline, clamp, curveSweep, damp, glsl, gradient, lerp, loft, loftY, merge, paint, rng, sweep, toon,
} from './shared';
import { Ribbon } from './soft';

/* ------------------------------------------------------------------ */
/* Poses: hands and feet are targets, limbs are solved with IK          */
/* ------------------------------------------------------------------ */

const SWIM_LAY = 1.38;

const FIELDS = [
  'hx', 'hy', 'hz', 'hrx', 'hry', 'hrz', // hips offset + rotation
  'sx', 'sy', 'sz', // spine bend, twist, tilt
  'nx', 'ny', // head
  'lx', 'ly', 'lz', 'lp', 'lw', // left foot: position, pitch, yaw
  'rx', 'ry', 'rz', 'rp', 'rw', // right foot
  'gx', 'gy', 'gz', // sword grip
  'dx', 'dy', 'dz', // blade direction
  'two', 'fx', 'fy', 'fz', // left hand: 1 = on hilt, else free target
] as const;
type Field = (typeof FIELDS)[number];
export type Pose = Record<Field, number>;

const STANCE: Pose = {
  hx: 0, hy: -0.13, hz: 0, hrx: 0.05, hry: -0.42, hrz: 0,
  sx: 0.16, sy: 0.1, sz: 0, nx: -0.12, ny: 0.3,
  lx: 0.13, ly: 0, lz: 0.32, lp: 0, lw: 0.1,
  rx: -0.17, ry: 0, rz: -0.34, rp: 0.1, rw: -0.75,
  gx: -0.1, gy: 1.0, gz: 0.36, dx: 0.12, dy: 0.62, dz: 0.78,
  two: 1, fx: 0.34, fy: 0.95, fz: 0.1,
};
const P = (p: Partial<Pose>): Pose => ({ ...STANCE, ...p });

interface Key { t: number; p: Pose; snap?: boolean }
export interface Clip { dur: number; keys: Key[]; k: number }

const wide = { lx: 0.2, lz: 0.42, rx: -0.24, rz: -0.44, rw: -1, hy: -0.26 };

export const CLIPS = {
  slash1: {
    dur: 0.46, k: 46,
    keys: [
      { t: 0, p: P({ gx: -0.34, gy: 1.56, gz: -0.06, dx: -0.42, dy: 0.62, dz: -0.66, hry: -0.75, sy: -0.55, sx: -0.05, ny: 0.9 }) },
      { t: 0.07, p: P({ gx: -0.36, gy: 1.6, gz: -0.1, dx: -0.45, dy: 0.55, dz: -0.7, hry: -0.8, sy: -0.6, sx: -0.08, ny: 1 }) },
      { t: 0.13, p: P({ ...wide, gx: 0.02, gy: 1.18, gz: 0.55, dx: 0.3, dy: 0.02, dz: 0.95, hry: 0.05, sy: 0.25, sx: 0.3, ny: 0 }) },
      { t: 0.19, p: P({ ...wide, gx: 0.36, gy: 0.82, gz: 0.24, dx: 0.8, dy: -0.42, dz: 0.42, hry: 0.4, sy: 0.6, sx: 0.36, ny: -0.6 }) },
      { t: 0.46, p: P({ ...wide, gx: 0.38, gy: 0.8, gz: 0.2, dx: 0.84, dy: -0.44, dz: 0.3, hry: 0.42, sy: 0.62, sx: 0.34, ny: -0.6 }) },
    ],
  },
  slash2: {
    dur: 0.44, k: 46,
    keys: [
      { t: 0, p: P({ ...wide, gx: 0.36, gy: 1.05, gz: 0.1, dx: 0.8, dy: 0.12, dz: -0.55, hry: 0.5, sy: 0.7, ny: -0.8 }) },
      { t: 0.06, p: P({ ...wide, gx: 0.38, gy: 1.1, gz: 0.06, dx: 0.76, dy: 0.18, dz: -0.6, hry: 0.55, sy: 0.75, ny: -0.8 }) },
      { t: 0.12, p: P({ ...wide, gx: 0, gy: 1.16, gz: 0.58, dx: -0.1, dy: 0.06, dz: 1, hry: -0.2, sy: 0, sx: 0.22, ny: 0.1 }) },
      { t: 0.18, p: P({ ...wide, gx: -0.42, gy: 1.24, gz: 0.2, dx: -0.94, dy: 0.2, dz: 0.22, hry: -0.7, sy: -0.55, sx: 0.14, ny: 0.8 }) },
      { t: 0.44, p: P({ ...wide, gx: -0.45, gy: 1.26, gz: 0.14, dx: -0.96, dy: 0.24, dz: 0.08, hry: -0.75, sy: -0.6, sx: 0.12, ny: 0.85 }) },
    ],
  },
  slash3: {
    dur: 0.56, k: 44,
    keys: [
      { t: 0, p: P({ gx: -0.05, gy: 1.86, gz: -0.12, dx: 0, dy: 0.25, dz: -0.97, sx: -0.32, hry: -0.1, sy: 0, ny: 0, nx: 0.05, hy: -0.05 }) },
      { t: 0.1, p: P({ gx: -0.05, gy: 1.9, gz: -0.16, dx: 0, dy: 0.05, dz: -1, sx: -0.38, hry: -0.1, sy: 0, ny: 0, hy: 0 }) },
      { t: 0.17, p: P({ ...wide, gx: 0, gy: 1.2, gz: 0.62, dx: 0, dy: 0.1, dz: 1, sx: 0.4, hry: -0.05, sy: 0, ny: 0 }) },
      { t: 0.23, p: P({ ...wide, hy: -0.34, gx: 0.02, gy: 0.72, gz: 0.46, dx: 0.04, dy: -0.42, dz: 0.9, sx: 0.62, hry: -0.05, sy: 0, ny: 0, nx: -0.5 }) },
      { t: 0.56, p: P({ ...wide, hy: -0.34, gx: 0.02, gy: 0.72, gz: 0.44, dx: 0.04, dy: -0.44, dz: 0.88, sx: 0.6, hry: -0.05, sy: 0, ny: 0, nx: -0.5 }) },
    ],
  },
  crouch: {
    dur: 0.14, k: 30,
    keys: [
      { t: 0, p: P({ ...wide, hy: -0.42, sx: 0.5, gx: -0.38, gy: 0.75, gz: -0.12, dx: -0.4, dy: -0.2, dz: -0.9, nx: -0.6 }) },
      { t: 0.14, p: P({ ...wide, hy: -0.42, sx: 0.5, gx: -0.38, gy: 0.75, gz: -0.12, dx: -0.4, dy: -0.2, dz: -0.9, nx: -0.6 }) },
    ],
  },
  /** airborne wind-up, blade overhead */
  rise: {
    dur: 2, k: 16,
    keys: [
      { t: 0, p: P({ hry: -0.2, sy: -0.2, sx: -0.3, gx: -0.08, gy: 1.9, gz: -0.15, dx: -0.15, dy: 0.2, dz: -0.97, lx: 0.12, ly: 0.52, lz: 0.2, lp: 0.7, rx: -0.13, ry: 0.18, rz: -0.32, rp: 1.0, ny: 0.2, nx: 0.1 }) },
      { t: 2, p: P({ hry: -0.2, sy: -0.2, sx: -0.36, gx: -0.08, gy: 1.9, gz: -0.18, dx: -0.15, dy: 0.1, dz: -0.98, lx: 0.12, ly: 0.56, lz: 0.2, lp: 0.7, rx: -0.13, ry: 0.22, rz: -0.36, rp: 1.0, ny: 0.2, nx: 0.1 }) },
    ],
  },
  airslash: {
    dur: 0.5, k: 50,
    keys: [
      { t: 0, p: P({ sx: -0.3, gx: -0.08, gy: 1.85, gz: 0, dx: -0.1, dy: 0.7, dz: -0.7, ly: 0.5, lz: 0.2, lp: 0.6, ry: 0.2, rz: -0.35, rp: 1, ny: 0 }) },
      { t: 0.05, p: P({ sx: 0.3, gx: 0, gy: 1.3, gz: 0.6, dx: 0, dy: 0.2, dz: 1, ly: 0.34, lz: 0.1, lp: 0.6, ry: 0.3, rz: -0.4, rp: 1.1, ny: 0 }) },
      { t: 0.11, p: P({ sx: 0.72, gx: 0.05, gy: 0.7, gz: 0.42, dx: 0.1, dy: -0.62, dz: 0.76, ly: 0.3, lz: -0.05, lp: 0.9, ry: 0.42, rz: -0.46, rp: 1.3, ny: 0, nx: -0.5 }) },
      { t: 0.5, p: P({ sx: 0.66, gx: 0.05, gy: 0.7, gz: 0.4, dx: 0.1, dy: -0.66, dz: 0.72, ly: 0.26, lz: 0, lp: 0.8, ry: 0.36, rz: -0.4, rp: 1.2, ny: 0, nx: -0.4 }) },
    ],
  },
  fall: {
    dur: 2, k: 12,
    keys: [
      { t: 0, p: P({ sx: 0.1, hry: -0.3, gx: -0.42, gy: 1.15, gz: -0.05, dx: -0.7, dy: 0.35, dz: -0.6, two: 0, fx: 0.55, fy: 1.35, fz: 0.1, lx: 0.12, ly: 0.12, lz: 0.16, lp: 0.4, rx: -0.14, ry: 0.32, rz: -0.22, rp: 0.8 }) },
      { t: 2, p: P({ sx: 0.1, hry: -0.3, gx: -0.42, gy: 1.2, gz: -0.05, dx: -0.7, dy: 0.4, dz: -0.6, two: 0, fx: 0.55, fy: 1.4, fz: 0.1, lx: 0.12, ly: 0.1, lz: 0.16, lp: 0.4, rx: -0.14, ry: 0.3, rz: -0.22, rp: 0.8 }) },
    ],
  },
  land: {
    dur: 0.26, k: 34,
    keys: [
      { t: 0, p: P({ ...wide, hy: -0.46, sx: 0.55, gx: -0.5, gy: 0.75, gz: 0.05, dx: -0.8, dy: -0.12, dz: -0.55, two: 0, fx: 0.3, fy: 0.2, fz: 0.42, nx: -0.6 }) },
      { t: 0.14, p: P({ ...wide, hy: -0.44, sx: 0.5, gx: -0.5, gy: 0.78, gz: 0.05, dx: -0.8, dy: -0.1, dz: -0.55, two: 0, fx: 0.3, fy: 0.22, fz: 0.42, nx: -0.6 }) },
      { t: 0.26, p: P({}) },
    ],
  },
  dash: {
    dur: 0.3, k: 40,
    keys: [
      { t: 0, p: P({ hy: -0.3, hrx: 0.5, sx: 0.42, hry: 0, sy: -0.1, ny: 0, nx: -0.75, gx: -0.4, gy: 0.85, gz: -0.3, dx: -0.3, dy: 0.1, dz: -0.95, two: 0, fx: 0.36, fy: 0.9, fz: -0.36, lx: 0.1, ly: 0.05, lz: 0.4, lp: -0.1, rx: -0.12, ry: 0.22, rz: -0.72, rp: 1.1, rw: 0, lw: 0 }) },
      { t: 0.3, p: P({ hy: -0.28, hrx: 0.45, sx: 0.4, hry: 0, sy: -0.1, ny: 0, nx: -0.7, gx: -0.4, gy: 0.88, gz: -0.3, dx: -0.3, dy: 0.1, dz: -0.95, two: 0, fx: 0.36, fy: 0.9, fz: -0.36, lx: 0.1, ly: 0.02, lz: 0.44, lp: -0.1, rx: -0.12, ry: 0.18, rz: -0.76, rp: 1, rw: 0, lw: 0 }) },
    ],
  },
  /** iai: blade held at the hip while the technique gathers */
  charge: {
    dur: 4, k: 9,
    keys: [
      { t: 0, p: P({ ...wide, hy: -0.4, sx: 0.42, hry: 0.55, sy: 0.4, ny: -0.75, nx: -0.45, gx: 0.2, gy: 0.86, gz: 0.12, dx: 0.42, dy: -0.06, dz: -0.9, two: 1 }) },
      { t: 4, p: P({ ...wide, hy: -0.44, sx: 0.46, hry: 0.6, sy: 0.46, ny: -0.8, nx: -0.45, gx: 0.2, gy: 0.82, gz: 0.1, dx: 0.42, dy: -0.08, dz: -0.9, two: 1 }) },
    ],
  },
  release: {
    dur: 1.15, k: 60,
    keys: [
      { t: 0, p: P({ ...wide, hy: -0.4, sx: 0.36, hry: 0.3, sy: 0.3, gx: 0.12, gy: 0.95, gz: 0.4, dx: 0.6, dy: 0, dz: 0.8, two: 0, fx: 0.42, fy: 0.9, fz: -0.1 }) },
      { t: 0.05, p: P({ ...wide, hy: -0.38, sx: 0.26, hry: -0.4, sy: -0.4, ny: 0.7, gx: -0.4, gy: 1.3, gz: 0.4, dx: -0.8, dy: 0.32, dz: 0.5, two: 0, fx: 0.55, fy: 1.0, fz: -0.25 }) },
      { t: 0.1, p: P({ ...wide, hy: -0.36, sx: 0.2, hry: -0.75, sy: -0.6, ny: 1.1, gx: -0.55, gy: 1.5, gz: 0.02, dx: -0.82, dy: 0.52, dz: -0.25, two: 0, fx: 0.6, fy: 1.05, fz: -0.2 }) },
      { t: 1.15, p: P({ ...wide, hy: -0.35, sx: 0.18, hry: -0.78, sy: -0.62, ny: 1.1, gx: -0.56, gy: 1.52, gz: -0.02, dx: -0.82, dy: 0.54, dz: -0.3, two: 0, fx: 0.6, fy: 1.08, fz: -0.2 }) },
    ],
  },
  /** paddling loop; the duel restarts it when it ends */
  swim: {
    dur: 0.8, k: 11,
    keys: [
      { t: 0, p: P({ hy: -0.34, hrx: 0.62, sx: 0.55, nx: -0.62, lx: 0.1, ly: 0.34, lz: 0.52, lp: 0.5, rx: -0.12, ry: 0.3, rz: 0.44, rp: 0.7, gx: -0.56, gy: 1.12, gz: -0.06, dx: -0.7, dy: 0.34, dz: -0.62, two: 0, fx: 0.4, fy: 0.78, fz: -0.3 }) },
      { t: 0.4, p: P({ hy: -0.34, hrx: 0.62, sx: 0.55, nx: -0.62, lx: 0.12, ly: 0.3, lz: 0.44, lp: 0.9, rx: -0.14, ry: 0.26, rz: 0.5, rp: 0.3, gx: -0.2, gy: 1.42, gz: 0.28, dx: -0.2, dy: 0.5, dz: -0.84, two: 0, fx: 0.52, fy: 0.62, fz: 0.06 }) },
      { t: 0.8, p: P({ hy: -0.34, hrx: 0.62, sx: 0.55, nx: -0.62, lx: 0.1, ly: 0.34, lz: 0.52, lp: 0.5, rx: -0.12, ry: 0.3, rz: 0.44, rp: 0.7, gx: -0.56, gy: 1.12, gz: -0.06, dx: -0.7, dy: 0.34, dz: -0.62, two: 0, fx: 0.4, fy: 0.78, fz: -0.3 }) },
    ],
  },
  hurt: {
    dur: 0.42, k: 40,
    keys: [
      { t: 0, p: P({ sx: -0.45, hrx: -0.25, hy: -0.12, gx: -0.55, gy: 1.2, gz: 0.1, dx: -0.8, dy: 0.5, dz: 0.2, two: 0, fx: 0.55, fy: 1.25, fz: 0.2, nx: 0.35, lz: 0.4, ly: 0.12, rz: -0.36 }) },
      { t: 0.42, p: P({ sx: 0.3, hy: -0.32, gx: -0.4, gy: 0.9, gz: 0.2, dx: -0.6, dy: -0.2, dz: 0.5, two: 0, fx: 0.4, fy: 0.9, fz: 0.2, nx: 0 }) },
    ],
  },
  kneel: {
    dur: 3, k: 7,
    keys: [
      { t: 0, p: P({ hy: -0.5, sx: 0.62, hrx: 0.12, hry: 0, lx: 0.15, lz: 0.3, rx: -0.14, rz: -0.34, rp: 1.2, ry: 0.05, gx: -0.26, gy: 0.98, gz: 0.4, dx: 0.02, dy: -1, dz: 0.06, two: 0, fx: 0.2, fy: 0.55, fz: 0.34, nx: 0.1, ny: 0 }) },
      { t: 3, p: P({ hy: -0.5, sx: 0.55, hrx: 0.12, hry: 0, lx: 0.15, lz: 0.3, rx: -0.14, rz: -0.34, rp: 1.2, ry: 0.05, gx: -0.26, gy: 1.0, gz: 0.4, dx: 0.02, dy: -1, dz: 0.06, two: 0, fx: 0.2, fy: 0.55, fz: 0.34, nx: -0.2, ny: 0 }) },
    ],
  },
  /** blade flicked low, standing tall against the sun */
  victory: {
    dur: 6, k: 6,
    keys: [
      { t: 0, p: P({ hy: -0.03, hrx: 0, hry: -0.25, sx: -0.04, sy: 0, lx: 0.12, lz: 0.08, rx: -0.13, rz: -0.08, rp: 0, rw: -0.4, gx: -0.36, gy: 0.86, gz: 0.1, dx: -0.42, dy: -0.8, dz: 0.38, two: 0, fx: 0.26, fy: 0.8, fz: 0.06, nx: -0.1, ny: 0.2 }) },
      { t: 6, p: P({ hy: -0.03, hrx: 0, hry: -0.25, sx: -0.06, sy: 0, lx: 0.12, lz: 0.08, rx: -0.13, rz: -0.08, rp: 0, rw: -0.4, gx: -0.36, gy: 0.86, gz: 0.1, dx: -0.42, dy: -0.8, dz: 0.38, two: 0, fx: 0.26, fy: 0.8, fz: 0.06, nx: -0.16, ny: 0.2 }) },
    ],
  },
} satisfies Record<string, Clip>;
export type ClipName = keyof typeof CLIPS;

function sample(clip: Clip, t: number, out: Pose) {
  const ks = clip.keys;
  let i = 0;
  while (i < ks.length - 2 && t > ks[i + 1].t) i++;
  const a = ks[i];
  const b = ks[Math.min(i + 1, ks.length - 1)];
  const f = b.t > a.t ? clamp((t - a.t) / (b.t - a.t)) : 1;
  for (const k of FIELDS) out[k] = lerp(a.p[k], b.p[k], f);
}

function runPose(ph: number, out: Pose) {
  Object.assign(out, STANCE);
  const foot = (p: number) => {
    const q = p - Math.floor(p);
    if (q < 0.42) return { z: lerp(0.4, -0.46, q / 0.42), y: 0, p: lerp(-0.1, 0.6, q / 0.42) };
    const s = (q - 0.42) / 0.58;
    return { z: lerp(-0.46, 0.4, s * s * (3 - 2 * s)), y: Math.sin(s * Math.PI) * 0.26 + Math.sin(clamp(s * 1.9) * Math.PI) * 0.16, p: lerp(1.3, -0.25, s) };
  };
  const l = foot(ph);
  const r = foot(ph + 0.5);
  const sw = Math.sin(ph * TAU);
  Object.assign(out, {
    hy: -0.14 + Math.abs(Math.sin(ph * TAU + 0.6)) * 0.07, hrx: 0.24, hry: sw * 0.16, sx: 0.34, sy: -sw * 0.28, nx: -0.45, ny: sw * 0.12,
    lx: 0.09, ly: l.y, lz: l.z, lp: l.p, lw: 0, rx: -0.09, ry: r.y, rz: r.z, rp: r.p, rw: 0,
    gx: -0.42, gy: 0.94 + Math.abs(sw) * 0.03, gz: -0.18, dx: -0.36, dy: -0.06, dz: -0.93,
    two: 0, fx: 0.36, fy: 1.0, fz: -0.12 - sw * 0.26,
  });
}

/* ------------------------------------------------------------------ */
/* Textures                                                             */
/* ------------------------------------------------------------------ */

function canvasTex(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** White haori with a blue saw-tooth hem. v = 1 is the shoulder end. */
const haoriTex = () =>
  canvasTex(256, 512, (x) => {
    x.fillStyle = '#f7f1e6';
    x.fillRect(0, 0, 256, 512);
    x.fillStyle = '#2d86d0';
    x.beginPath();
    x.moveTo(0, 512);
    x.lineTo(0, 404);
    for (let i = 0; i < 4; i++) {
      x.lineTo(i * 64 + 32, 318);
      x.lineTo(i * 64 + 64, 404);
    }
    x.lineTo(256, 512);
    x.fill();
    x.fillStyle = '#173a78';
    x.fillRect(0, 494, 256, 18);
  });

const faceTex = () =>
  canvasTex(512, 512, (x) => {
    x.fillStyle = '#ffd6b6';
    x.fillRect(0, 0, 512, 512);
    const blush = x.createRadialGradient(256, 330, 20, 256, 330, 190);
    blush.addColorStop(0, 'rgba(255,150,120,.0)');
    blush.addColorStop(0.7, 'rgba(255,140,110,.22)');
    blush.addColorStop(1, 'rgba(255,140,110,0)');
    x.fillStyle = blush;
    x.fillRect(80, 250, 352, 160);
    x.fillStyle = '#e8a98d'; // hair shadow
    x.fillRect(60, 90, 392, 92);
    for (const s of [-1, 1]) {
      x.save();
      x.translate(256 + s * 92, 268);
      x.scale(s, 1);
      x.fillStyle = '#fffaf2';
      x.beginPath();
      x.moveTo(-46, 6);
      x.quadraticCurveTo(-10, -44, 48, -26);
      x.quadraticCurveTo(50, 24, 10, 34);
      x.quadraticCurveTo(-30, 34, -46, 6);
      x.fill();
      x.save();
      x.clip();
      const iris = x.createLinearGradient(0, -36, 0, 34);
      iris.addColorStop(0, '#123a72');
      iris.addColorStop(0.55, '#2f9be0');
      iris.addColorStop(1, '#a8f1ff');
      x.fillStyle = iris;
      x.beginPath();
      x.ellipse(2, -2, 25, 36, 0, 0, TAU);
      x.fill();
      x.fillStyle = '#0b1636';
      x.beginPath();
      x.ellipse(2, -4, 10, 16, 0, 0, TAU);
      x.fill();
      x.fillStyle = '#fff';
      x.beginPath();
      x.arc(-8, -18, 8, 0, TAU);
      x.fill();
      x.restore();
      x.strokeStyle = '#241531';
      x.lineCap = 'round';
      x.lineWidth = 13;
      x.beginPath();
      x.moveTo(-50, 8);
      x.quadraticCurveTo(-12, -48, 58, -30);
      x.stroke();
      x.lineWidth = 4;
      x.beginPath();
      x.moveTo(-18, 34);
      x.quadraticCurveTo(14, 42, 42, 18);
      x.stroke();
      x.lineWidth = 14; // determined brow
      x.beginPath();
      x.moveTo(-54, -44);
      x.quadraticCurveTo(0, -74, 62, -82);
      x.stroke();
      x.restore();
    }
    x.strokeStyle = '#c67d66';
    x.lineWidth = 5;
    x.beginPath();
    x.moveTo(262, 318);
    x.lineTo(252, 336);
    x.stroke();
    x.strokeStyle = '#6a2c34';
    x.lineWidth = 6;
    x.beginPath();
    x.moveTo(226, 388);
    x.quadraticCurveTo(256, 380, 288, 384);
    x.stroke();
  });

/* ------------------------------------------------------------------ */
/* Body parts                                                           */
/* ------------------------------------------------------------------ */

function hairGeometry() {
  const out: THREE.BufferGeometry[] = [];
  const r = rng(19);
  const tint = gradient('#1b1a38', '#2a2a55', '#3d4582');
  out.push(
    paint(
      loftY(
        [
          { z: 0.03, w: 0.08, t: 0.1, b: 0.0 }, { z: 0.1, w: 0.109, t: 0.128, b: 0.01 }, { z: 0.165, w: 0.117, t: 0.134, b: 0.03 },
          { z: 0.215, w: 0.117, t: 0.133, b: 0.09 }, { z: 0.25, w: 0.106, t: 0.122, b: 0.112 }, { z: 0.285, w: 0.076, t: 0.088, b: 0.082 },
          { z: 0.305, w: 0.03, t: 0.035, b: 0.034 }, { z: 0.309, w: 0.002, t: 0.002, b: 0.002 },
        ], 18, 2,
      ),
      '#24244a',
    ),
  );
  const lock = (pts: THREE.Vector3[], w: number, d: number, segs = 7) =>
    out.push(paint(curveSweep(pts, segs, (t) => w * Math.pow(Math.max(0, 1 - t), 0.95) * (0.62 + 1.5 * t), (t) => d * (1 - t) + 0.001, 6, V(0, 0, 1)), tint));
  // fringe
  const bang = [-0.088, -0.055, -0.02, 0.018, 0.052, 0.086];
  bang.forEach((bx, i) => {
    const l = [0.098, 0.086, 0.118, 0.076, 0.1, 0.096][i];
    const k = (i % 2 ? 1 : -1) * 0.012 + bx * 0.35;
    lock([V(bx * 0.7, 0.285, 0.05), V(bx * 1.08, 0.262, 0.112), V(bx * 1.15 + k * 0.4, 0.262 - l * 0.55, 0.13), V(bx * 1.1 + k, 0.262 - l, 0.116)], 0.032, 0.013);
  });
  for (const s of [-1, 1]) {
    lock([V(s * 0.09, 0.26, 0.04), V(s * 0.126, 0.2, 0.062), V(s * 0.124, 0.12, 0.066), V(s * 0.104, 0.045, 0.074)], 0.026, 0.014);
    lock([V(s * 0.1, 0.22, 0), V(s * 0.138, 0.15, 0.014), V(s * 0.15, 0.07, 0.0)], 0.03, 0.016);
  }
  // crown and back: big swept spikes
  const c = V(0, 0.18, -0.01);
  for (let i = 0; i < 26; i++) {
    const row = i < 7 ? 0 : i < 17 ? 1 : 2;
    const n = [7, 10, 9][row];
    const k = [i, i - 7, i - 17][row];
    const spread = [1.5, 2.0, 1.75][row];
    const az = Math.PI + lerp(-spread, spread, n > 1 ? k / (n - 1) : 0.5) + (r() - 0.5) * 0.16;
    const el = [1.12, 0.55, -0.12][row] + (r() - 0.5) * 0.2;
    const d = V(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const l = [0.21, 0.25, 0.17][row] * (0.78 + r() * 0.5);
    const o = c.clone().addScaledVector(d, 0.085);
    lock(
      [o, o.clone().addScaledVector(d, l * 0.4).add(V(0, 0.03, 0)), o.clone().addScaledVector(d, l * 0.75).add(V(0.01, row === 2 ? -0.03 : 0.035, -0.02)), o.clone().addScaledVector(d, l * 1.05).add(V(0.025, row === 2 ? -0.08 : 0.02, -0.06))],
      0.06, 0.034,
    );
  }
  return merge(out);
}

function headGeometry() {
  const g = loftY(
    [
      { z: 0, y: -0.066, w: 0.02, t: 0.02, b: 0.022 }, { z: 0.025, y: -0.046, w: 0.05, t: 0.05, b: 0.046 },
      { z: 0.06, y: -0.028, w: 0.078, t: 0.082, b: 0.07 }, { z: 0.1, y: -0.014, w: 0.096, t: 0.104, b: 0.087 },
      { z: 0.145, y: -0.004, w: 0.104, t: 0.115, b: 0.097 }, { z: 0.19, w: 0.104, t: 0.118, b: 0.101 },
      { z: 0.23, w: 0.095, t: 0.108, b: 0.093 }, { z: 0.265, w: 0.07, t: 0.08, b: 0.07 }, { z: 0.29, w: 0.01, t: 0.01, b: 0.01 },
    ], 24, 2,
  );
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    if (p.getZ(i) > 0.012) uv.setXY(i, 0.5 + p.getX(i) / 0.26, p.getY(i) / 0.3);
    else uv.setXY(i, 0.04, 0.9);
  }
  return g;
}

/* ------------------------------------------------------------------ */
/* Rig                                                                  */
/* ------------------------------------------------------------------ */

const HIP_Y = 0.95;
/** heroic scale: a touch larger than life so he holds the frame */
export const HERO_S = 1.28;
const THIGH = 0.44;
const SHIN = 0.44;
const ARM = 0.27;
const FORE = 0.27;
const DOWN = V(0, -1, 0);

function bone(S: THREE.Vector3, target: THREE.Vector3, a: number, b: number, pole: THREE.Vector3, up: THREE.Object3D, low: THREE.Object3D, end: THREE.Vector3) {
  const d = target.clone().sub(S);
  const L = clamp(d.length(), Math.abs(a - b) + 0.02, a + b - 0.004);
  d.normalize();
  const x = (a * a - b * b + L * L) / (2 * L);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  const q = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  const E = S.clone().addScaledVector(d, x).addScaledVector(q, h);
  end.copy(S).addScaledVector(d, L);
  up.position.copy(S);
  up.quaternion.setFromUnitVectors(DOWN, E.clone().sub(S).normalize());
  low.position.copy(E);
  low.quaternion.setFromUnitVectors(DOWN, end.clone().sub(E).normalize());
}

export class Hero {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private hips = new THREE.Group();
  private spine = new THREE.Group();
  private chest = new THREE.Group();
  private head = new THREE.Group();
  private limbs: Record<'ua' | 'fa' | 'ub' | 'fb' | 'ta' | 'sa' | 'tb' | 'sb' | 'fa2' | 'fb2' | 'ha' | 'hb', THREE.Object3D>;
  readonly sword = new THREE.Group();
  private eyes = { uEyes: { value: 0 } };
  private bladeMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  private sheathGlow: THREE.Mesh;
  private ribbons: { r: Ribbon; at: THREE.Vector3; node: THREE.Object3D; dir: THREE.Vector3; side: THREE.Vector3 }[] = [];
  readonly parts: THREE.Mesh[] = [];

  pos = V();
  vel = V();
  yaw = 0;
  /** somersault angle about the hips */
  flip = 0;
  /** desired head turn toward the dragon */
  gaze = 0;
  /** 0..1 extra blade light */
  power = 0;
  clip: ClipName | null = null;
  clipT = 0;
  /** swimming: a procedural stroke, with the body laid flat on the water */
  swimming = false;
  lay = 0;
  swimPh = 0;
  /** counts each time an arm enters the water, for splashes */
  entries = 0;
  private lastHalf = 0;
  /** current blended pose; the first-person hands read it too */
  readonly cur: Pose = { ...STANCE };
  private goal: Pose = { ...STANCE };
  private phase = 0;
  private time = 0;

  constructor(scene: THREE.Scene) {
    const plain = toon({ key: 'hero', vertexColors: true, rim: 1.25, emissive: '#2a1a2c', emissiveIntensity: 0.5 });
    const haori = toon({ key: 'heroCloth', map: haoriTex(), rim: 0.45, side: THREE.DoubleSide, emissive: '#3a2c3c', emissiveIntensity: 0.6 });
    const face = toon({
      key: 'heroFace', map: faceTex(), rim: 0.7, emissive: '#5a2f2a', emissiveIntensity: 0.6, uniforms: this.eyes, fragPars: 'uniform float uEyes;',
      // only the irises are bluer than they are red, so they can be lit on their own
      fragEnd: `outgoingLight += ${glsl('#58d8ff', 2.6)} * smoothstep(.06, .4, diffuseColor.b - diffuseColor.r) * uEyes;`,
    });
    const add = (to: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material = plain, line = 0.011) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = true;
      if (line) addOutline(mesh, line);
      this.parts.push(mesh);
      to.add(mesh);
      return mesh;
    };
    const flat = (g: THREE.BufferGeometry, v0: number, v1: number, uMul = 2) => {
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uMul, lerp(v0, v1, uv.getY(i)));
      return g;
    };

    /* torso */
    add(this.hips, paint(loftY([{ z: -0.2, w: 0.155, t: 0.13, b: 0.125 }, { z: -0.06, w: 0.162, t: 0.13, b: 0.125 }, { z: 0.06, w: 0.138, t: 0.11, b: 0.105 }, { z: 0.1, w: 0.128, t: 0.1, b: 0.096 }], 20, 2), '#2b2f57'));
    add(this.spine, paint(loftY([{ z: -0.03, w: 0.139, t: 0.11, b: 0.106 }, { z: 0.05, w: 0.143, t: 0.113, b: 0.109 }, { z: 0.12, w: 0.136, t: 0.106, b: 0.1 }], 20, 2), '#c9952f'));
    const white = new THREE.Color('#f7f1e6');
    const blue = new THREE.Color('#2d86d0');
    const navy = new THREE.Color('#29407f');
    add(
      this.chest,
      paint(
        loftY([{ z: -0.13, w: 0.137, t: 0.106, b: 0.1 }, { z: -0.04, w: 0.15, t: 0.11, b: 0.106 }, { z: 0.06, w: 0.18, t: 0.116, b: 0.116 }, { z: 0.14, w: 0.196, t: 0.112, b: 0.112 }, { z: 0.2, w: 0.176, t: 0.096, b: 0.094 }, { z: 0.245, w: 0.092, t: 0.068, b: 0.064 }, { z: 0.262, w: 0.05, t: 0.05, b: 0.05 }], 40, 4),
        (x, y, z) => {
          if (z < 0.02) return white;
          const d = Math.abs(x) - (0.012 + (y + 0.13) * 0.17);
          return d < 0 ? navy : d < 0.02 ? blue : white;
        },
      ),
    );
    // crescent-and-blade crest between the shoulders
    const crest = merge([
      new THREE.RingGeometry(0.05, 0.061, 28), new THREE.RingGeometry(0.024, 0.036, 18, 1, 0.9, 4.2), new THREE.PlaneGeometry(0.009, 0.088).rotateZ(-0.6),
    ]).rotateY(Math.PI).translate(0, 0.07, -0.1215);
    add(this.chest, crest, new THREE.MeshBasicMaterial({ color: '#2d6fb8' }), 0);

    add(this.chest, paint(sweep([V(0, 0.2, -0.008), V(0, 0.3, 0.0), V(0, 0.34, 0.004)], () => 0.043, undefined, 10), '#f2bd9c'));
    this.head.position.set(0, 0.3, 0.012);
    add(this.head, headGeometry(), face);
    add(this.head, hairGeometry(), toon({
      key: 'heroHair', vertexColors: true, rim: 0.7, emissive: '#14122c', emissiveIntensity: 0.8,
      vert: '{ float k = uv.y * uv.y; transformed.x += sin(uTime * 6. + position.y * 30.) * .014 * k * uWind; transformed.y += cos(uTime * 5. + position.x * 34.) * .009 * k * uWind; }',
    }), 0.01);

    /* limbs */
    const sleeve = (l: number, a: number, b: number, v0: number, v1: number) =>
      flat(sweep([0.055, 0.045, 0.02, -0.03, -l * 0.5, -l * 0.8, -l].map((y) => V(0, y, 0)), (t) => [0.012, 0.04, a * 0.88, a, lerp(a, b, 0.5), lerp(a, b, 0.8), b][Math.round(t * 6)], undefined, 18), v0, v1);
    const leg = () => paint(sweep([V(0, 0.03, 0), V(0, -0.2, 0), V(0, -THIGH - 0.02, 0)], (t) => 0.094 + t * 0.034, undefined, 14), '#2b2f57');
    const shin = () => {
      const pts = [0.02, -0.08, -0.17, -0.235, -0.27, -0.275, -0.35, -0.43].map((y) => V(0, y, 0));
      const rad = [0.126, 0.134, 0.13, 0.104, 0.07, 0.056, 0.05, 0.043];
      return paint(sweep(pts, (t) => rad[Math.round(t * 7)], undefined, 14), (_x, y) => (y > -0.268 ? new THREE.Color('#2b2f57') : new THREE.Color(Math.floor(y * 28) % 2 ? '#dcccb4' : '#c3ae94')));
    };
    const foot = () =>
      paint(loft([{ z: -0.075, w: 0.03, t: 0.05, b: 0.05 }, { z: -0.04, w: 0.043, t: 0.075, b: 0.062 }, { z: 0.03, w: 0.045, t: 0.045, b: 0.064 }, { z: 0.1, w: 0.05, t: 0.012, b: 0.064 }, { z: 0.16, w: 0.042, t: -0.01, b: 0.064 }, { z: 0.182, w: 0.012, t: -0.03, b: 0.058 }], 12, 2), (_x, y) => new THREE.Color(y < -0.045 ? '#c8a86e' : '#33264a'));
    const hand = () => merge([
      paint(sweep([V(0, -0.15, 0), V(0, -0.265, 0)], () => 0.034, undefined, 9), '#29407f'),
      paint(new THREE.SphereGeometry(0.046, 10, 8).scale(0.9, 1.1, 1).translate(0, -0.29, 0), '#ffd0ab'),
    ]);
    const grp = () => { const g = new THREE.Group(); this.body.add(g); return g; };
    this.limbs = { ua: grp(), fa: grp(), ub: grp(), fb: grp(), ta: grp(), sa: grp(), tb: grp(), sb: grp(), fa2: grp(), fb2: grp(), ha: grp(), hb: grp() };
    for (const k of ['ua', 'ub'] as const) add(this.limbs[k], sleeve(ARM + 0.02, 0.07, 0.088, 0.98, 0.7), haori);
    for (const k of ['fa', 'fb'] as const) {
      add(this.limbs[k], sleeve(0.2, 0.08, 0.1, 1.0, 0.14), haori);
      add(this.limbs[k], hand());
    }
    for (const k of ['ta', 'tb'] as const) add(this.limbs[k], leg());
    for (const k of ['sa', 'sb'] as const) add(this.limbs[k], shin());
    for (const k of ['fa2', 'fb2'] as const) add(this.limbs[k], foot());

    /* katana: grip at the origin, blade along +Y */
    const edge = new THREE.Color('#d8fbff').multiplyScalar(2.6);
    const spineC = new THREE.Color('#39b8ff').multiplyScalar(1.5);
    const mix = new THREE.Color();
    const blade = loftY([{ z: 0.1, w: 0.006, t: 0.018, b: 0.018 }, { z: 0.5, y: 0.012, w: 0.006, t: 0.017, b: 0.018 }, { z: 0.9, y: 0.05, w: 0.005, t: 0.015, b: 0.016 }, { z: 1.08, y: 0.078, w: 0.004, t: 0.012, b: 0.012 }, { z: 1.16, y: 0.096, w: 0.001, t: 0.001, b: 0.001 }], 8, 3);
    const bm = new THREE.Mesh(paint(blade, (_x, y, z) => mix.copy(edge).lerp(spineC, clamp(0.5 - (z + y * y * 0.075) * 26))), this.bladeMat);
    const hilt = new THREE.Mesh(
      merge([
        paint(sweep([V(0, -0.17, 0), V(0, -0.05, 0), V(0, 0.085, 0)], () => 0.016, () => 0.02, 8), (_x, y) => new THREE.Color(Math.floor(y * 46) % 2 ? '#1c2c5a' : '#efe6d4')),
        paint(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 14).translate(0, 0.09, 0), '#e8b849'),
        paint(new THREE.SphereGeometry(0.021, 8, 6).translate(0, -0.175, 0), '#e8b849'),
      ]),
      plain,
    );
    addOutline(hilt, 0.008);
    this.sheathGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.34, 1.35).translate(0, 0.62, 0),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uP: { value: 0.4 } },
        vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv;
          vec3 a = (modelViewMatrix * vec4(0.,0.,0.,1.)).xyz; vec3 y = normalize((modelViewMatrix * vec4(0.,1.,0.,0.)).xyz);
          vec3 x = normalize(cross(y, normalize(-a))); gl_Position = projectionMatrix * vec4(a + x * position.x + y * position.y, 1.); }`,
        fragmentShader: `varying vec2 vUv; uniform float uP; void main(){ float x = abs(vUv.x - .5) * 2.; float e = smoothstep(0., .16, vUv.y) * smoothstep(1., .8, vUv.y);
          gl_FragColor = vec4(${glsl('#49c8ff')} * (exp(-x * 5.) - .007) * e * uP, 1.); }`,
      }),
    );
    this.sword.add(bm, hilt, this.sheathGlow);
    this.parts.push(bm);
    this.body.add(this.sword);
    const saya = paint(sweep([V(0.15, 0.03, 0.16), V(0.185, -0.03, -0.1), V(0.2, -0.13, -0.46), V(0.205, -0.21, -0.72)], () => 0.021, () => 0.026, 8), (_x, _y, z) => new THREE.Color(z > 0.12 || z < -0.68 ? '#e8b849' : '#26305e'));
    add(this.hips, saya);

    /* scarf wrap + cloth */
    const red = '#e0263f';
    add(this.chest, merge([
      paint(new THREE.TorusGeometry(0.078, 0.036, 8, 22).rotateX(Math.PI / 2).scale(1.12, 1, 1.15).translate(0, 0.262, 0.004), red),
      paint(new THREE.TorusGeometry(0.07, 0.03, 8, 22).rotateX(Math.PI / 2 + 0.16).scale(1.12, 1, 1.15).translate(0, 0.305, 0.006), '#c81d38'),
    ]));
    const scarfMat = toon({ key: 'heroCloth2', color: red, side: THREE.DoubleSide, rim: 0.12, emissive: '#5a0c1c', emissiveIntensity: 0.6 });
    for (const s of [-1, 1]) {
      this.ribbons.push({
        r: new Ribbon(20, s < 0 ? 2.7 : 2.1, (t) => (0.13 + 0.06 * Math.sin(t * 3) - 0.05 * t) * HERO_S, scarfMat, { gravity: 3.2, wind: 1.25, drag: 1.7, flutter: 1.7, stiff: 0.12, ph: s * 1.4 }),
        node: this.chest, at: V(s * 0.045, 0.26, -0.09), dir: V(s * 0.25, 0.1, -1).normalize(), side: V(0.55, 0.8, s * 0.2).normalize(),
      });
    }
    const panels = [-2.55, -1.62, -0.72, 0.72, 1.62, 2.55]; // angle from the back
    panels.forEach((a, i) => {
      const x = Math.sin(a) * 0.15;
      const z = -Math.cos(a) * 0.125;
      this.ribbons.push({
        r: new Ribbon(8, (Math.abs(a) > 2 ? 0.6 : 0.74) * HERO_S, (t) => (0.17 + t * 0.12) * HERO_S, haori, { gravity: 9, wind: 0.75, drag: 3, flutter: 0.9, stiff: 0.32, ph: i }),
        node: this.hips, at: V(x, 0.1, z), dir: V(Math.sin(a) * 0.5, -1, -Math.cos(a) * 0.5).normalize(), side: V(Math.cos(a), 0, Math.sin(a)),
      });
    });

    this.spine.position.y = 0.1;
    this.chest.position.y = 0.19;
    this.chest.add(this.head);
    this.spine.add(this.chest);
    this.hips.add(this.spine);
    this.body.add(this.hips);
    this.root.add(this.body);
    this.root.scale.setScalar(HERO_S);
    scene.add(this.root, ...this.ribbons.map((r) => r.r.mesh));
    this.solve();
    this.resetCloth();
  }

  /** In first person the body turns invisible but keeps its shadow. */
  setHidden(on: boolean) {
    const mats = new Set<THREE.Material>();
    const visit = (o: THREE.Object3D) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (o.userData.outline || m === this.sheathGlow) o.visible = !on;
      else mats.add(m.material as THREE.Material);
    };
    this.root.traverse(visit);
    this.ribbons.forEach((r) => visit(r.r.mesh));
    mats.forEach((m) => { m.colorWrite = !on; m.depthWrite = !on; });
  }

  /** Copies of the forearms and katana for the first-person view, with their own materials. */
  spareParts() {
    const mats = new Map<THREE.Material, THREE.Material>();
    const own = (m: THREE.Material) => {
      let c = mats.get(m);
      if (!c) {
        c = m.clone();
        c.onBeforeCompile = m.onBeforeCompile;
        c.customProgramCacheKey = m.customProgramCacheKey;
        mats.set(m, c);
      }
      return c;
    };
    const copy = (src: THREE.Object3D, line: number) => {
      const g = new THREE.Group();
      for (const o of src.children) {
        const m = o as THREE.Mesh;
        if (!m.isMesh || o.userData.outline) continue;
        const k = new THREE.Mesh(m.geometry, own(m.material as THREE.Material));
        if (line && m !== this.sheathGlow && m.material !== this.bladeMat) addOutline(k, line);
        g.add(k);
      }
      return g;
    };
    return { right: copy(this.limbs.fa, 0.02), left: copy(this.limbs.fb, 0.02), sword: copy(this.sword, 0.014), blade: own(this.bladeMat) as THREE.MeshBasicMaterial };
  }

  /** Freestyle in the body's own frame. solve() lays that frame flat, so this reads as a prone stroke. */
  private swimPose(out: Pose, ph: number) {
    Object.assign(out, STANCE);
    const s = Math.sin(ph);
    const c = Math.cos(ph);
    out.hy = -0.02;
    out.sx = 0.12;
    out.sy = 0.4 * s;
    // breathing: the head turns toward the arm that is coming up
    out.nx = -0.22 - 0.3 * Math.max(0, s);
    out.ny = 0.75 * c;
    // flutter kick, the two legs in antiphase
    out.lx = 0.1;
    out.ly = 0.02;
    out.lz = 0.02 + 0.12 * Math.sin(2 * ph);
    out.lp = 0.45;
    out.lw = 0;
    out.rx = -0.1;
    out.ry = 0.02;
    out.rz = 0.02 - 0.12 * Math.sin(2 * ph);
    out.rp = 0.45;
    out.rw = 0;
    const r = this.armAt(ph, -1);
    const l = this.armAt(ph + Math.PI, 1);
    out.gx = r.x;
    out.gy = r.y;
    out.gz = r.z;
    out.fx = l.x;
    out.fy = l.y;
    out.fz = l.z;
    out.two = 0;
    return out;
  }

  /** One arm through a stroke: reach forward, pull under the body, recover over the surface. */
  armAt(ph: number, side: number) {
    const u = ((((ph / TAU) % 1) + 1) % 1);
    if (u < 0.5) {
      const e = smoothStep(0, 0.5, u);
      const p = Math.sin(Math.PI * (u / 0.5));
      return { x: side * (0.2 - 0.06 * e), y: lerp(1.85, 1, e), z: -0.1 + 0.4 * p };
    }
    const e = smoothStep(0.5, 1, u);
    const p = Math.sin(Math.PI * ((u - 0.5) / 0.5));
    return { x: side * (0.14 + 0.06 * e), y: lerp(1, 1.85, e), z: -0.1 - 0.25 * p };
  }

  /** Where the right hand is in the world, for splashes. */
  handWorld(out: THREE.Vector3) {
    return this.body.localToWorld(out.set(this.cur.gx, this.cur.gy, this.cur.gz));
  }

  play(name: ClipName | null, from = 0) {
    this.clip = name;
    this.clipT = from;
  }
  get done() {
    return !this.clip || this.clipT >= CLIPS[this.clip].dur;
  }

  step(dt: number) {
    this.time += dt;
    let k = 14;
    if (this.swimming) {
      this.swimPh += dt * (2.2 + Math.min(Math.hypot(this.vel.x, this.vel.z), 6) * 0.2);
      const half = Math.floor(this.swimPh / Math.PI);
      if (half !== this.lastHalf) {
        this.lastHalf = half;
        this.entries++;
      }
      this.swimPose(this.goal, this.swimPh);
      k = 9;
    } else if (this.clip) {
      this.clipT += dt;
      const c: Clip = CLIPS[this.clip];
      sample(c, Math.min(this.clipT, c.dur), this.goal);
      k = c.k;
    } else {
      const v = Math.hypot(this.vel.x, this.vel.z);
      if (v > 0.8) {
        this.phase += dt * lerp(1.3, 2.15, Math.min(v / 7, 1.75));
        runPose(this.phase, this.goal);
        k = 24;
      } else {
        Object.assign(this.goal, STANCE);
        const b = Math.sin(this.time * 2.4);
        this.goal.hy += b * 0.012;
        this.goal.gy += b * 0.018;
        this.goal.dy += b * 0.03;
        k = 13;
      }
    }
    for (const f of FIELDS) this.cur[f] = damp(this.cur[f], this.goal[f], k, dt);
    this.lay = damp(this.lay, this.swimming ? SWIM_LAY : 0, 5, dt);
    this.solve();
    this.sword.visible = !this.swimming;
    const m = new THREE.Vector3();
    const d = new THREE.Vector3();
    const s = new THREE.Vector3();
    for (const r of this.ribbons) {
      r.node.localToWorld(m.copy(r.at));
      d.copy(r.dir).transformDirection(r.node.matrixWorld);
      s.copy(r.side).transformDirection(r.node.matrixWorld);
      r.r.step(dt, m, d, s);
    }
  }

  resetCloth() {
    for (const r of this.ribbons) {
      const m = r.node.localToWorld(r.at.clone());
      r.r.reset(m, r.dir.clone().transformDirection(r.node.matrixWorld).add(V(0.5, 0, 0.2)).normalize());
    }
  }

  private solve() {
    const p = this.cur;
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    // somersaults pivot at hip height
    const tilt = this.flip + this.lay;
    this.body.position.set(0, 0.9 - Math.cos(tilt) * 0.9, -Math.sin(tilt) * 0.9);
    this.body.rotation.x = tilt;
    this.hips.position.set(p.hx, HIP_Y + p.hy, p.hz);
    this.hips.rotation.set(p.hrx, p.hry, p.hrz, 'YXZ');
    this.spine.rotation.set(p.sx * 0.45, p.sy * 0.45, p.sz * 0.5, 'YXZ');
    this.chest.rotation.set(p.sx * 0.55, p.sy * 0.55, p.sz * 0.5, 'YXZ');
    this.head.rotation.set(p.nx - p.hrx * 0.5, clamp(p.ny + this.gaze, -1.15, 1.15), 0, 'YXZ');
    for (const o of [this.hips, this.spine, this.chest]) o.updateMatrix();
    const H = this.hips.matrix;
    const C = H.clone().multiply(this.spine.matrix).multiply(this.chest.matrix);

    const { ua, fa, ub, fb, ta, sa, tb, sb, fa2, fb2 } = this.limbs;
    const dir = V(p.dx, p.dy, p.dz).normalize();
    const grip = V(p.gx, p.gy, p.gz);
    const end = V();
    const side = V(1, 0, 0).applyQuaternion(this.hips.quaternion);
    // right arm carries the sword (character's right is -X)
    const poleR = V(-0.7, -0.7, -0.45).applyQuaternion(this.hips.quaternion);
    const poleL = V(0.7, -0.7, -0.45).applyQuaternion(this.hips.quaternion);
    bone(V(-0.185, 0.165, 0).applyMatrix4(C), grip, ARM, FORE + 0.02, poleR, ua, fa, end);
    this.sword.position.copy(end);
    const z = V().crossVectors(side, dir);
    if (z.lengthSq() < 1e-3) z.set(0, 0, 1);
    z.normalize();
    const x = V().crossVectors(dir, z);
    this.sword.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, dir, z));
    const lt = V(p.fx, p.fy, p.fz).lerp(end.clone().addScaledVector(dir, -0.13), clamp(p.two));
    bone(V(0.185, 0.165, 0).applyMatrix4(C), lt, ARM, FORE + 0.02, poleL, ub, fb, end);

    const legIK = (sx: number, fx: number, fy: number, fz: number, pitch: number, yaw: number, th: THREE.Object3D, sh: THREE.Object3D, ft: THREE.Object3D) => {
      const S = V(sx, -0.03, 0).applyMatrix4(H);
      const pole = V(Math.sin(yaw) * 0.7 + sx * 1.4, 0.15, Math.cos(yaw)).normalize();
      bone(S, V(fx, fy + 0.078 + Math.sin(Math.max(0, pitch)) * 0.07, fz), THIGH, SHIN, pole, th, sh, end);
      ft.position.copy(end);
      ft.rotation.set(pitch, yaw, 0, 'YXZ');
    };
    legIK(0.09, p.lx, p.ly, p.lz, p.lp, p.lw, ta, sa, fa2);
    legIK(-0.09, p.rx, p.ry, p.rz, p.rp, p.rw, tb, sb, fb2);
    this.root.updateMatrixWorld(true);
  }

  present() {
    for (const r of this.ribbons) r.r.write();
    const k = 0.88 + this.power * 0.35 + Math.sin(this.time * 9) * 0.06;
    this.bladeMat.color.setScalar(k);
    this.eyes.uEyes.value = this.power;
    ((this.sheathGlow.material as THREE.ShaderMaterial).uniforms.uP as { value: number }).value = 0.32 + this.power * 0.5;
  }

  tip(out: THREE.Vector3) { return this.sword.localToWorld(out.set(0, 1.12, -0.08)); }
  guard(out: THREE.Vector3) { return this.sword.localToWorld(out.set(0, 0.2, 0)); }
  heart(out: THREE.Vector3) { return out.copy(this.pos).add(V(0, 1.15 * HERO_S, 0)); }
}

