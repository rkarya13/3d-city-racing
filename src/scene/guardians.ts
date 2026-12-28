import * as THREE from 'three';
import { TAU, V, clamp, gradient, groundHeight, lerp, rng, smooth } from './shared';
import type { Tube } from './soft';
import {
  Leg, ball, blink, both, breath, horn, hull, lock, pipe, pounce, rain, rush, slam, spiral, swoop, tower, volley, whirl,
  type Boss, type BossSpec, type Hue, type Limb,
} from './boss';

/* ------------------------------------------------------------------ */
/* The ten guardians. Each has its own skeleton, not just its own paint. */
/* ------------------------------------------------------------------ */

const col = (h: string) => new THREE.Color(h);
/** Pick between two colours by position. */
const where = (a: string, c: string, f: (x: number, y: number, z: number) => boolean): Hue => {
  const A = col(a);
  const C = col(c);
  return (x, y, z) => (f(x, y, z) ? C : A);
};
const frame = (b: Boss, h: number, sag = 0.9) => {
  const bob = Math.sin(b.time * 2.1) * 0.04 + Math.abs(Math.sin(b.time * 6)) * 0.05 * Math.min(1, b.speed / 3);
  b.body.position.y = h + bob - b.droop * h * 0.32 * sag - b.crouch * h * 0.2;
  b.body.rotation.x = -b.rear * 0.24 + b.lunge * 0.16 + b.crouch * 0.08 + b.droop * 0.12;
  b.body.rotation.z = Math.sin(b.time * 1.3) * 0.012;
};
const gaze = (b: Boss, o: THREE.Object3D, k = 1, down = 0) => {
  o.rotation.set(-b.lookY * 0.8 * k + b.rear * 0.24 - b.lunge * 0.1 + b.droop * 0.5 + down, b.lookX * k, Math.sin(b.time * 0.9) * 0.05, 'YXZ');
};
const chew = (b: Boss, open = 0.6) => { if (b.jawNode) b.jawNode.rotation.x = 0.04 + b.jaw * open + Math.sin(b.time * 2) * 0.015; };

/** Four walking legs; `f` and `r` are front and rear hip heights and positions. */
function quad(b: Boss, make: () => Limb, o: { x: number; zf: number; zr: number; y: number; stride: number; out?: number; lift?: number }) {
  const legs: Leg[] = [];
  for (const [s, z, g] of [[-1, o.zf, 0], [1, o.zf, 1], [-1, o.zr, 1], [1, o.zr, 0]] as const) {
    legs.push(new Leg(b, b.body, make(), {
      hip: V(s * o.x, o.y, z), rest: V(s * (o.x + (o.out ?? 0.08)), 0, z + (z > 0 ? 0.15 : -0.2)),
      pole: V(s * 0.12, 0.1, z > 0 ? 1 : -1), group: g as 0 | 1, stride: o.stride, lift: o.lift ?? 0.5,
    }));
  }
  return (dt: number) => legs.forEach((l) => l.step(dt));
}

/** Lay a cord along a function given in the creature's own space. */
const lay = (b: Boss, t: Tube, f: (u: number, out: THREE.Vector3) => void, r: (u: number) => number, floor = 0) => {
  for (let i = 0; i < t.rings; i++) {
    const u = i / (t.rings - 1);
    f(u, t.C[i]);
    b.root.localToWorld(t.C[i]);
    if (floor) t.C[i].y = Math.max(t.C[i].y, groundHeight(t.C[i].x, t.C[i].z) + floor * r(u));
    t.R[i] = Math.max(0.006, r(u));
  }
};

/* 1 ---------------------------------------------------------------- Kyubi */

function kyubi(b: Boss) {
  const FUR = gradient('#fffdf6', '#fff3e2', '#eccfc4');
  const RED = '#d3304e';
  const mark: Hue = where('#fff6ea', RED, (x, y, z) => y > 0.34 && Math.abs(x) < 0.3 && Math.sin(z * 6.5) > 0.35);
  b.mesh(b.body, [
    hull([
      { z: -1.75, y: 0.05, w: 0.3, t: 0.3, b: 0.28 }, { z: -1.25, y: 0.08, w: 0.52, t: 0.5, b: 0.44 }, { z: -0.4, y: 0, w: 0.46, t: 0.44, b: 0.34 },
      { z: 0.6, y: 0.06, w: 0.55, t: 0.52, b: 0.56 }, { z: 1.2, y: 0.2, w: 0.5, t: 0.5, b: 0.56 }, { z: 1.55, y: 0.36, w: 0.3, t: 0.34, b: 0.36 },
    ], mark),
    pipe([V(0, 0.35, 1.15), V(0, 0.8, 1.6), V(0, 1.25, 1.85)], (t) => 0.44 - t * 0.14, FUR, 14),
    ...both((s) => [ball(0.4, s * 0.38, -0.12, -1.2, FUR, 0.65, 1.25, 1), ball(0.32, s * 0.4, -0.1, 0.95, FUR, 0.6, 1.2, 0.9)]),
  ]);
  const ruff: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 17; i++) {
    const a = -2.2 + (i / 16) * 4.4 - Math.PI / 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    ruff.push(lock([V(c * 0.34, 0.95 + s * 0.3, 1.62), V(c * 0.62, 0.62 + s * 0.5, 1.72), V(c * 0.66, 0.2 + s * 0.62, 1.46)], 0.17, 0.07, gradient('#fff8ee', '#fff8ee', '#f2b9c4')));
  }
  b.mesh(b.body, ruff, 0.02, true);
  b.head = b.part(b.body, V(0, 1.42, 2.0), [
    hull([
      { z: -0.48, y: 0.02, w: 0.3, t: 0.28, b: 0.28 }, { z: -0.1, y: 0.06, w: 0.45, t: 0.34, b: 0.32 }, { z: 0.22, y: 0.0, w: 0.38, t: 0.26, b: 0.26 },
      { z: 0.55, y: -0.09, w: 0.18, t: 0.14, b: 0.12 }, { z: 0.98, y: -0.13, w: 0.1, t: 0.085, b: 0.07 }, { z: 1.1, y: -0.12, w: 0.03, t: 0.03, b: 0.03 },
    ], where('#fff8ee', RED, (x, y, z) => (z < 0.3 && y > 0.2 && Math.abs(Math.abs(x) - 0.09) < 0.035) || (z > 0.1 && z < 0.42 && Math.abs(x) > 0.27 && y > -0.02 && y < 0.05))),
    ball(0.055, 0, -0.08, 1.08, '#2b1626'),
    ...both((s) => [
      lock([V(s * 0.24, 0.26, -0.16), V(s * 0.36, 0.66, -0.2), V(s * 0.46, 1.12, -0.34)], 0.2, 0.07, gradient('#fff8ee', '#fff8ee', RED)),
      lock([V(s * 0.25, 0.3, -0.1), V(s * 0.35, 0.62, -0.13), V(s * 0.43, 0.94, -0.25)], 0.11, 0.05, '#e7607a'),
      ...[0, 1, 2].map((i) => lock([V(s * 0.36, 0.02 - i * 0.12, 0.02), V(s * 0.6, -0.04 - i * 0.16, -0.2), V(s * 0.78, 0.02 - i * 0.2, -0.52)], 0.12, 0.04, gradient('#fff8ee', '#f6c3cd'))),
    ]),
  ]);
  b.mesh(b.head, both((s) => [ball(0.115, s * 0.235, 0.1, 0.32, '#2b1626', 0.75, 0.62, 1.3), lock([V(s * 0.1, 0.13, 0.46), V(s * 0.26, 0.25, 0.32), V(s * 0.4, 0.38, 0.08)], 0.06, 0.05, RED)]), 0);
  b.glow(b.head, both((s) => [ball(0.085, s * 0.262, 0.1, 0.36, '#ffffff', 0.8, 0.6, 1.1)]));
  b.jawNode = b.part(b.head, V(0, -0.2, 0.12), [
    hull([{ z: 0, w: 0.2, t: 0.05, b: 0.12 }, { z: 0.45, w: 0.11, t: 0.03, b: 0.06 }, { z: 0.82, w: 0.05, t: 0.02, b: 0.035 }], '#ffe9df'),
  ]);
  b.snout.set(0, -0.12, 1.1);
  const paw = (g: THREE.BufferGeometry) => [g, ball(0.14, 0, 0, 0, '#fff6ea'), ball(0.17, 0, -1.22, 0.1, '#3a2036', 0.95, 0.6, 1.35)];
  const legs = quad(b, () => b.limbOf(
    [pipe([V(0, 0.1, 0), V(0, -0.55, 0.04), V(0, -1.2, 0)], (t) => 0.24 - t * 0.11, '#fff6ea')],
    paw(pipe([V(0, 0, 0), V(0, -0.6, 0), V(0, -1.2, 0)], (t) => 0.13 - t * 0.035, where('#fff6ea', '#3a2036', (_x, y) => y < -0.5))), 1.2, 1.2,
  ), { x: 0.36, zf: 0.95, zr: -1.2, y: -0.15, stride: 0.75 });
  const tails = Array.from({ length: 9 }, () => b.cord(20, { c: ['#fff6ea', '#ff5f9e', '#ffe3dc'], mix: [0.62, 0.9, 0.3, 0], glow: 0.75 }));
  b.sphere(b.body, 0, 0.1, -1, 0.65); b.sphere(b.body, 0, 0.1, 0.4, 0.7); b.sphere(b.head, 0, 0, 0.2, 0.6);
  return (dt: number) => {
    frame(b, 2.15);
    gaze(b, b.head);
    chew(b);
    legs(dt);
    const T = b.time;
    const flare = 1 + b.charge * 0.25 - b.droop * 0.5;
    tails.forEach((t, i) => {
      const a = (i - 4) * 0.31 * flare;
      const L = 4.3 - Math.abs(i - 4) * 0.12;
      const y0 = b.body.position.y + 0.2;
      lay(b, t, (u, o) => {
        const w = T * 1.7 + i * 0.8 - u * 3.4;
        const s = u * u * (3 - 2 * u);
        o.set(
          Math.sin(a) * L * (0.25 * u + 0.65 * s) + Math.sin(w) * 0.32 * u,
          y0 + Math.cos(a) * L * (0.9 * s) * (1 - b.droop * 0.75) - Math.sin(u * Math.PI) * 0.25 + Math.cos(w * 0.8) * 0.16 * u,
          -1.65 - 1.75 * Math.sin(u * 1.75) + 0.7 * s * b.charge,
        );
      }, (u) => 0.1 + 0.36 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.85)), 1.1) * (1 - 0.1 * u) - 0.1 * smooth(0.85, 1, u), 0.9);
    });
  };
}

/* 2 ---------------------------------------------------------------- Tengu */

function wing(b: Boss, s: number, o: { span: number; chord: number; c: [string, string, string]; bone: string; n: number }) {
  const inner = b.part(b.body, V(s * 0.3, 0.45, -0.45), []);
  const outer = b.part(inner, V(s * o.span * 0.42, o.span * 0.1, 0), []);
  const feathers = (len: number, k0: number, n: number, spread: number) =>
    Array.from({ length: n }, (_, i) => {
      const u = i / (n - 1);
      const x = s * u * len;
      const L = o.chord * lerp(k0, 1, u);
      const dx = s * u * u * spread;
      return pipe([V(x, 0.05, -0.02 * (i % 3)), V(x + dx * 0.4, -L * 0.5, -0.12 - 0.1 * u), V(x + dx, -L, -0.2 - 0.12 * u)], (t) => (len / n) * 0.98 * Math.pow(Math.max(0, 1 - t), 0.42) * (0.8 + 0.5 * t), gradient(...o.c), 6, 10, (t) => 0.035 * (1 - t) + 0.006);
    });
  const cover = (len: number, n: number) =>
    Array.from({ length: n }, (_, i) => {
      const x = s * (i / (n - 1)) * len;
      return pipe([V(x, 0.1, 0.03), V(x + s * 0.03, -o.chord * 0.16, 0.05), V(x + s * 0.08, -o.chord * 0.36, 0.0)], (t) => (len / n) * 0.95 * Math.pow(Math.max(0, 1 - t), 0.45), gradient(o.c[0], o.c[0], o.c[1]), 6, 8, (t) => 0.06 * (1 - t) + 0.006);
    });
  b.mesh(inner, [pipe([V(0, 0, 0), V(s * o.span * 0.2, o.span * 0.12, 0), V(s * o.span * 0.42, o.span * 0.1, 0)], (t) => 0.15 - t * 0.04, o.bone, 8), ...feathers(o.span * 0.42, 0.62, o.n, 0.2), ...cover(o.span * 0.42, 6)], 0.02, 'still');
  b.mesh(outer, [pipe([V(0, 0, 0), V(s * o.span * 0.3, 0.06, 0), V(s * o.span * 0.56, -0.12, 0)], (t) => 0.11 - t * 0.08, o.bone, 8), ...feathers(o.span * 0.56, 1, o.n + 2, o.chord * 0.75), ...cover(o.span * 0.5, 7)], 0.02, 'still');
  return (beat: number, fold: number, sweep: number) => {
    inner.rotation.set(0, s * (0.35 + sweep), s * (0.35 + beat * 0.55 - fold * 0.9), 'YXZ');
    outer.rotation.set(0, s * sweep * 0.6, s * (beat * 0.45 - 0.25 - fold * 0.9), 'YXZ');
  };
}

function tengu(b: Boss) {
  const RED = '#c8372c';
  const ROBE = where('#2e3a63', '#d8a63f', (_x, _y, z) => z > 0.02 && z < 0.16);
  b.mesh(b.body, [
    tower([{ z: -0.3, w: 0.42, t: 0.32, b: 0.34 }, { z: 0.06, w: 0.36, t: 0.28, b: 0.3 }, { z: 0.6, w: 0.56, t: 0.38, b: 0.42 }, { z: 0.95, w: 0.5, t: 0.34, b: 0.36 }, { z: 1.12, w: 0.2, t: 0.2, b: 0.2 }], ROBE),
    tower([{ z: -1.25, w: 0.72, t: 0.52, b: 0.5 }, { z: -0.8, w: 0.6, t: 0.46, b: 0.46 }, { z: -0.2, w: 0.42, t: 0.33, b: 0.35 }], '#ece4d2'),
    // the pompoms of a mountain ascetic
    ...both((s) => [ball(0.12, s * 0.2, 0.75, 0.4, '#fff6e6'), ball(0.12, s * 0.17, 0.42, 0.36, '#fff6e6')]),
    pipe([V(0, 1.02, 0), V(0, 1.3, 0.05)], () => 0.17, RED),
  ]);
  b.head = b.part(b.body, V(0, 1.55, 0.1), [
    ball(0.38, 0, 0, 0, RED, 0.95, 1.08, 1),
    ball(0.2, 0, -0.22, 0.14, RED, 1.15, 0.75, 1),
    pipe([V(0, -0.02, 0.3), V(0, 0.02, 0.8), V(0, 0.08, 1.28)], (t) => 0.105 - t * 0.035, gradient('#c8372c', '#e2553c'), 10),
    ...both((s) => [
      lock([V(s * 0.05, 0.13, 0.36), V(s * 0.24, 0.26, 0.36), V(s * 0.5, 0.42, 0.2)], 0.09, 0.07, '#fff9ee'),
      lock([V(s * 0.06, -0.12, 0.38), V(s * 0.3, -0.26, 0.38), V(s * 0.5, -0.46, 0.26)], 0.08, 0.05, '#fff9ee'),
      ball(0.1, s * 0.37, 0, -0.02, RED, 0.5, 1.2, 0.8),
    ]),
    // the small black cap
    tower([{ z: 0.32, w: 0.15, t: 0.15, b: 0.15, e: 0.4 }, { z: 0.52, w: 0.13, t: 0.13, b: 0.13, e: 0.4 }, { z: 0.6, w: 0.04, t: 0.04, b: 0.04 }], '#1b1626', 12),
  ]);
  const mane: THREE.BufferGeometry[] = [];
  const r = rng(6);
  for (let i = 0; i < 30; i++) {
    const a = lerp(-0.4, Math.PI + 0.4, (i % 15) / 14);
    const c = Math.cos(a);
    const s = Math.sin(a);
    const l = 0.75 + r() * 0.5;
    const z = i < 15 ? -0.05 : -0.22;
    mane.push(lock([V(c * 0.33, s * 0.33, z), V(c * (0.4 + l * 0.35), s * (0.4 + l * 0.28), z - 0.3), V(c * (0.35 + l * 0.45), s * (0.3 + l * 0.22) - 0.15, z - l)], 0.12, 0.05, gradient('#fff9ee', '#f1ead9', '#c9d3e6')));
  }
  for (let i = -3; i <= 3; i++) mane.push(lock([V(i * 0.07, -0.33, 0.26), V(i * 0.1, -0.7, 0.34), V(i * 0.12, -1.15 + Math.abs(i) * 0.09, 0.24)], 0.09, 0.05, gradient('#fff9ee', '#d8dfee')));
  b.mesh(b.head, mane, 0.018, true);
  b.glow(b.head, both((s) => [ball(0.065, s * 0.16, 0.08, 0.34, '#fff', 1.2, 0.75, 0.6)]));
  b.snout.set(0, -0.2, 0.5);
  const wings = [-1, 1].map((s) => wing(b, s, { span: 4.6, chord: 2.1, c: ['#2a2444', '#3b3763', '#6f7fb5'], bone: '#1b1626', n: 7 }));
  const sleeve = (s: number) => b.part(b.body, V(s * 0.5, 0.8, 0.05), [
    pipe([V(0, 0, 0), V(s * 0.25, -0.35, 0.1), V(s * 0.3, -0.75, 0.38)], (t) => 0.17 + t * 0.17, '#2e3a63', 12),
    pipe([V(s * 0.3, -0.7, 0.34), V(s * 0.3, -0.85, 0.6)], () => 0.09, RED),
    ball(0.12, s * 0.3, -0.87, 0.66, RED),
  ]);
  const armR = sleeve(-1);
  const armL = sleeve(1);
  // ringed staff
  b.part(armR, V(-0.3, -0.87, 0.68), [
    pipe([V(0, -1.5, 0), V(0, 0, 0), V(0, 1.7, 0)], () => 0.045, '#6b4630', 7),
    paintRing(0.26, V(0, 1.86, 0), '#e8b849'), paintRing(0.1, V(0.2, 1.72, 0), '#e8b849'), paintRing(0.1, V(-0.2, 1.72, 0), '#e8b849'),
  ], 0.018);
  // feather fan
  const fan = b.part(armL, V(0.3, -0.87, 0.7), Array.from({ length: 7 }, (_, i) => {
    const a = (i - 3) * 0.27;
    return lock([V(0, 0, 0), V(Math.sin(a) * 0.55, Math.cos(a) * 0.55, 0.02), V(Math.sin(a) * 1.15, Math.cos(a) * 1.15, 0)], 0.21, 0.03, gradient('#f3ead6', '#f3ead6', '#c8372c'));
  }), 0.018);
  const feet = [-1, 1].map((s) => b.part(b.body, V(s * 0.24, -1.1, 0), [
    pipe([V(0, 0, 0), V(0, -0.45, 0.06), V(0, -0.85, -0.05)], (t) => 0.13 - t * 0.05, RED),
    ball(0.13, 0, -0.9, 0.08, RED, 0.8, 0.5, 1.6),
    // one-toothed geta
    hull([{ z: -0.2, y: -1, w: 0.13, t: 0.03, b: 0.03, e: 0.4 }, { z: 0.36, y: -1, w: 0.13, t: 0.03, b: 0.03, e: 0.4 }], '#4a2f22', 12),
    ball(0.1, 0, -1.12, 0.06, '#4a2f22', 1.1, 1.3, 0.4),
  ]));
  b.sphere(b.body, 0, 0.4, 0, 0.75); b.sphere(b.head, 0, 0, 0, 0.55); b.sphere(b.body, 0, -0.8, 0, 0.6);
  return () => {
    b.body.scale.setScalar(1.35);
    b.body.position.y = 1.9 + Math.sin(b.time * 1.9) * 0.16 - b.droop * 0.5;
    b.body.rotation.x = 0.06 + b.lunge * 0.95 - b.rear * 0.25 + b.droop * 0.5 + Math.min(b.speed, 6) * 0.03;
    gaze(b, b.head, 1, -b.lunge * 0.7);
    const f = b.time * (4.2 + b.rear * 5);
    const beat = Math.sin(f) * (1 - b.lunge * 0.8);
    wings.forEach((w) => w(beat + b.lunge * 0.4, b.droop, b.lunge * 0.55));
    armR.rotation.set(-0.35 - b.rear * 1.5 + b.lunge * 0.5, 0, 0.15);
    armL.rotation.set(-0.3 - b.charge * 1.7 + Math.max(0, b.jaw - 0.2) * 1.4, 0, -0.2);
    fan.rotation.set(0.7 + Math.sin(b.time * 3) * 0.12, 0, 0);
    feet.forEach((o, i) => o.rotation.set(0.15 + Math.sin(b.time * 1.7 + i * 2) * 0.12 + b.lunge * 0.4, 0, 0));
  };
}

const paintRing = (r: number, p: THREE.Vector3, c: string) =>
  pipe(Array.from({ length: 13 }, (_, i) => V(p.x + Math.cos((i / 12) * TAU) * r, p.y + Math.sin((i / 12) * TAU) * r, p.z)), () => r * 0.13, c, 6, 24);

/* 3 --------------------------------------------------------------- Shuten */

function shuten(b: Boss) {
  const SKIN = gradient('#4a7fc4', '#3763a8', '#2a4a86');
  const FLAT = '#3763a8';
  const pelt = where('#f0b03c', '#2a1a1c', (x, y, z) => Math.sin(y * 13 + Math.atan2(x, z) * 3) > 0.45);
  b.mesh(b.body, [
    tower([{ z: -0.35, w: 0.62, t: 0.5, b: 0.5 }, { z: 0.1, w: 0.68, t: 0.52, b: 0.62 }, { z: 0.6, w: 0.72, t: 0.52, b: 0.62 }, { z: 1.2, w: 1.0, t: 0.62, b: 0.62 }, { z: 1.7, w: 0.98, t: 0.55, b: 0.5 }, { z: 2.0, w: 0.5, t: 0.4, b: 0.36 }], SKIN),
    ...both((s) => [
      ball(0.44, s * 1.05, 1.62, 0, SKIN, 1, 0.95, 0.95), ball(0.42, s * 0.42, 1.32, 0.4, FLAT, 1.05, 0.72, 0.6),
      ball(0.17, s * 0.2, 0.75, 0.56, FLAT, 1, 0.8, 0.5), ball(0.17, s * 0.2, 0.42, 0.58, FLAT, 1, 0.8, 0.5),
    ]),
    tower([{ z: -0.95, w: 0.95, t: 0.72, b: 0.74 }, { z: -0.5, w: 0.8, t: 0.64, b: 0.68 }, { z: 0.02, w: 0.7, t: 0.55, b: 0.64 }], pelt),
    // the thick rope of a mountain king
    pipe(Array.from({ length: 13 }, (_, i) => V(Math.cos((i / 12) * TAU) * 0.74, 0.02, Math.sin((i / 12) * TAU) * 0.64)), () => 0.13, '#efe3c4', 8, 28),
  ], 0.036);
  b.head = b.part(b.body, V(0, 2.25, 0.34), [
    ball(0.5, 0, 0, 0, SKIN, 0.95, 1, 0.95),
    ball(0.33, 0, -0.27, 0.2, FLAT, 1.15, 0.72, 0.95),
    ball(0.13, 0, -0.02, 0.5, FLAT, 1.25, 0.8, 0.8),
    ...both((s) => [
      lock([V(s * 0.04, 0.12, 0.47), V(s * 0.24, 0.24, 0.45), V(s * 0.48, 0.4, 0.26)], 0.13, 0.1, '#241a30'),
      horn([V(s * 0.26, 0.38, 0.14), V(s * 0.46, 0.76, 0.24), V(s * 0.4, 1.28, 0.34)], 0.15, gradient('#7a5a2c', '#f0c860', '#fff3cf')),
      horn([V(s * 0.17, -0.3, 0.45), V(s * 0.23, -0.12, 0.56), V(s * 0.21, 0.08, 0.56)], 0.07, '#fff5df'),
      lock([V(s * 0.46, 0, -0.02), V(s * 0.7, 0.1, -0.08), V(s * 0.9, 0.24, -0.2)], 0.13, 0.06, FLAT),
    ]),
  ], 0.032);
  const hair: THREE.BufferGeometry[] = [];
  const r = rng(12);
  for (let i = 0; i < 38; i++) {
    const a = lerp(-0.55, Math.PI + 0.55, (i % 19) / 18);
    const c = Math.cos(a);
    const s = Math.sin(a);
    const l = 0.7 + r() * 0.65;
    const z = i < 19 ? 0 : -0.28;
    hair.push(lock([V(c * 0.42, s * 0.42, z), V(c * (0.5 + l * 0.5), s * (0.5 + l * 0.42), z - 0.26), V(c * (0.5 + l * 0.7), s * (0.42 + l * 0.52) - 0.1, z - l * 0.95)], 0.2, 0.09, gradient('#7a1f1c', '#d8462a', '#ff9a3c')));
  }
  b.mesh(b.head, hair, 0.022, true);
  b.glow(b.head, both((s) => [ball(0.085, s * 0.19, 0.06, 0.43, '#fff', 1.1, 0.75, 0.6)]));
  b.jawNode = b.part(b.head, V(0, -0.36, 0.2), [ball(0.26, 0, -0.02, 0.1, '#2f558f', 1.05, 0.5, 1)]);
  b.snout.set(0, -0.3, 0.75);
  const legs = [-1, 1].map((s, i) => new Leg(b, b.body, b.limbOf(
    [pipe([V(0, 0.15, 0), V(0, -0.5, 0.06), V(0, -1.05, 0)], (t) => 0.42 - t * 0.16, SKIN, 12)],
    [ball(0.29, 0, 0, 0.03, FLAT), pipe([V(0, 0, 0), V(0, -0.45, -0.05), V(0, -1.05, 0)], (t) => 0.27 - t * 0.08, where(FLAT, '#efe3c4', (_x, y) => y < -0.45 && y > -0.85), 12), ball(0.28, 0, -1.04, 0.2, FLAT, 0.9, 0.5, 1.5), ...[-1, 0, 1].map((k) => ball(0.07, k * 0.13, -1.08, 0.58, '#fff5df'))],
    1.05, 1.1,
  ), { hip: V(s * 0.42, -0.5, 0), rest: V(s * 0.72, 0, 0.1), pole: V(s * 0.5, 0, 1), group: i as 0 | 1, stride: 0.7, lift: 0.5 }));
  const arm = () => b.limbOf(
    [pipe([V(0, 0.05, 0), V(0, -0.5, 0.05), V(0, -1.15, 0)], (t) => 0.32 - 0.1 * t + 0.08 * Math.sin(t * 3), SKIN, 12)],
    [ball(0.27, 0, 0, 0, FLAT), pipe([V(0, 0, 0), V(0, -0.45, 0), V(0, -1.1, 0)], (t) => 0.23 + 0.1 * Math.sin(t * 2.6), where(FLAT, '#d8a63f', (_x, y) => y < -0.72 && y > -0.95), 12), ball(0.25, 0, -1.22, 0.02, FLAT, 1, 1.1, 1.05)],
    1.15, 1.25,
  );
  const aR = arm();
  const aL = arm();
  // the iron club
  const club = new THREE.Group();
  const studs = Array.from({ length: 24 }, (_, i) => {
    const a = (i % 6) * (TAU / 6) + Math.floor(i / 6) * 0.5;
    const y = 1 + Math.floor(i / 6) * 0.42;
    const w = 0.2 + (y - 0.7) * 0.11;
    return ball(0.085, Math.cos(a) * w, y, Math.sin(a) * w, '#c9ccd8');
  });
  b.mesh(club, [
    pipe([V(0, -0.45, 0), V(0, 0.5, 0), V(0, 0.75, 0)], () => 0.09, '#8c3a2c', 8),
    tower([{ z: 0.6, w: 0.13, t: 0.13, b: 0.13 }, { z: 1, w: 0.23, t: 0.23, b: 0.23 }, { z: 2.4, w: 0.36, t: 0.36, b: 0.36 }, { z: 2.6, w: 0.25, t: 0.25, b: 0.25 }], '#3f4152', 10),
    ball(0.14, 0, -0.5, 0, '#e8b849'), ...studs,
  ], 0.03);
  b.group.add(club);
  b.sphere(b.body, 0, 0.3, 0, 0.8); b.sphere(b.body, 0, 1.4, 0, 0.95); b.sphere(b.head, 0, 0, 0, 0.6);
  const hand = V(-1.5, 1.5, 0.8);
  const dir = V(0, 1, 0);
  return (dt: number) => {
    frame(b, 2.25, 0.7);
    gaze(b, b.head);
    chew(b);
    legs.forEach((l) => l.step(dt));
    const L = b.limb;
    const h = b.body.position.y;
    const idle = Math.sin(b.time * 1.5) * 0.08;
    // club: shouldered, hauled overhead, then buried in the ground
    const g = V(-1.25, h + 0.55 + idle, 0.95).lerp(V(-0.75, h + 2.9, -0.2), Math.max(L.wind, b.rear * 0.8, b.tuck * 0.9)).lerp(V(-0.25, h - 0.95, 2.0), L.swing);
    const d = V(-0.25, 0.95, -0.35).lerp(V(0.1, 0.45, -1), Math.max(L.wind, b.tuck)).lerp(V(0.08, -0.42, 1), L.swing).normalize();
    hand.lerp(g, 1 - Math.exp(-22 * dt));
    dir.lerp(d, 1 - Math.exp(-22 * dt)).normalize();
    const X = (x: number, y: number, z: number) => b.body.localToWorld(V(x, y, z));
    const out = V(-1, -0.4, -0.3).transformDirection(b.root.matrixWorld);
    const hw = b.root.localToWorld(hand.clone());
    aR.solve(X(-1.08, 1.6, 0), hw, out, b.fwd);
    club.position.copy(aR.end);
    club.quaternion.setFromUnitVectors(V(0, 1, 0), dir.clone().transformDirection(b.root.matrixWorld));
    const l = V(1.45, h + 0.05 - idle, 0.75).lerp(hand.clone().add(V(0.5, 0.1, 0.1)), Math.max(L.wind, L.swing) * 0.9).lerp(V(1.7, h + 1.6, 0.9), b.charge * 0.7);
    aL.solve(X(1.08, 1.6, 0), b.root.localToWorld(l), V(1, -0.4, -0.3).transformDirection(b.root.matrixWorld), b.fwd);
  };
}

/* 4 ------------------------------------------------------------- Jorogumo */

function jorogumo(b: Boss) {
  const SILK = gradient('#d14a7c', '#8e2f73', '#4a2160');
  const band = where('#241630', '#f2b53a', (_x, y) => Math.sin(y * 7.5) > 0.35);
  b.mesh(b.body, [
    ball(0.85, 0, -0.1, 0.1, '#2b1a38', 1, 0.62, 1.15),
    hull([
      { z: -3.5, y: 1.05, w: 0.12, t: 0.12, b: 0.12 }, { z: -3.1, y: 0.95, w: 0.75, t: 0.7, b: 0.65 }, { z: -2.1, y: 0.7, w: 1.2, t: 1.15, b: 0.95 },
      { z: -1.2, y: 0.25, w: 0.9, t: 0.85, b: 0.65 }, { z: -0.65, y: 0, w: 0.3, t: 0.28, b: 0.25 },
    ], where('#2b1a38', '#f2b53a', (x, y, z) => (y > 0.75 && Math.sin(z * 6) > 0.5) || (y > 1 && Math.abs(x) < 0.16)), 26),
    ball(0.3, 0, 1.72, -2.3, '#d1304a', 0.9, 0.4, 1.7),
  ], 0.034);
  // the woman above
  const torso = b.part(b.body, V(0, 0.2, 0.55), [
    tower([{ z: -0.1, w: 0.52, t: 0.42, b: 0.42 }, { z: 0.5, w: 0.33, t: 0.26, b: 0.27 }, { z: 1.0, w: 0.42, t: 0.3, b: 0.33 }, { z: 1.35, w: 0.42, t: 0.26, b: 0.27 }, { z: 1.52, w: 0.18, t: 0.16, b: 0.16 }], SILK),
    tower([{ z: 0.4, w: 0.36, t: 0.29, b: 0.3 }, { z: 0.76, w: 0.37, t: 0.29, b: 0.31 }], '#f2b53a'),
    ball(0.26, 0, 0.62, -0.36, '#f2b53a', 1.5, 0.95, 0.5),
    pipe([V(0, 1.45, 0), V(0, 1.75, 0.04)], () => 0.1, '#f7e8e6'),
  ]);
  b.head = b.part(torso, V(0, 1.95, 0.08), [
    ball(0.27, 0, 0, 0.02, '#fbf1ee', 0.9, 1.1, 0.95),
    ball(0.33, 0, 0.1, -0.09, '#1b1226', 0.98, 1, 0.92),
    ball(0.17, 0, 0.44, -0.12, '#1b1226', 1.25, 0.85, 1),
    ball(0.035, 0, -0.14, 0.27, '#c21d3a', 1.3, 0.8, 0.6),
    ...both((s) => [ball(0.062, s * 0.1, 0.02, 0.232, '#2a1030', 1.35, 0.72, 0.5), ball(0.036, s * 0.07, 0.15, 0.236, '#2a1030'), ball(0.033, s * 0.15, 0.13, 0.205, '#2a1030')]),
    ...both((s) => [
      horn([V(s * 0.12, 0.42, -0.08), V(s * 0.42, 0.56, -0.05), V(s * 0.66, 0.82, 0)], 0.03, '#f2b53a'),
      ball(0.06, s * 0.36, 0.55, -0.05, '#d1304a'),
      lock([V(s * 0.17, 0.25, 0.18), V(s * 0.27, -0.05, 0.19), V(s * 0.25, -0.5, 0.17)], 0.08, 0.04, '#1b1226'),
    ]),
  ], 0.02);
  const hair = Array.from({ length: 13 }, (_, i) => {
    const a = (i - 6) * 0.24;
    return lock([V(Math.sin(a) * 0.28, 0.08, -Math.cos(a) * 0.3), V(Math.sin(a) * 0.45, -0.7, -0.45 - Math.cos(a) * 0.15), V(Math.sin(a) * 0.6, -1.75, -0.55)], 0.13, 0.07, gradient('#1b1226', '#2a1a3c', '#7b2f7a'));
  });
  b.mesh(b.head, hair, 0.016, true);
  b.glow(b.head, [
    ...both((s) => [ball(0.045, s * 0.1, 0.02, 0.25, '#fff', 1.2, 0.55, 0.5), ball(0.024, s * 0.07, 0.15, 0.25, '#fff'), ball(0.022, s * 0.15, 0.13, 0.22, '#fff')]),
  ]);
  b.snout.set(0, -0.12, 0.4);
  const arms = [-1, 1].map((s) => b.part(torso, V(s * 0.42, 1.3, 0.02), [
    pipe([V(0, 0, 0), V(s * 0.3, -0.35, 0.12), V(s * 0.42, -0.55, 0.5)], (t) => 0.13 + t * 0.05, SILK, 10),
    // the hanging sleeve
    hull([{ z: 0.15, x: s * 0.36, y: -0.62, w: 0.05, t: 0.12, b: 0.3 }, { z: 0.5, x: s * 0.42, y: -0.7, w: 0.07, t: 0.18, b: 0.75, e: 0.6 }, { z: 0.72, x: s * 0.43, y: -0.68, w: 0.05, t: 0.14, b: 0.7, e: 0.6 }], gradient('#8e2f73', '#f0a24a'), 14),
    pipe([V(s * 0.42, -0.55, 0.5), V(s * 0.42, -0.52, 0.85)], () => 0.055, '#f7e8e6', 7),
    ...[-1, 0, 1].map((k) => horn([V(s * 0.42 + k * 0.04, -0.52, 0.84), V(s * 0.42 + k * 0.07, -0.5, 1.02), V(s * 0.42 + k * 0.08, -0.6, 1.16)], 0.028, '#f7e8e6')),
  ], 0.02));
  const legs = Array.from({ length: 8 }, (_, i) => {
    const s = i % 2 ? 1 : -1;
    const row = Math.floor(i / 2);
    const a = [0.55, 1.15, 1.8, 2.45][row];
    const R = [3.3, 3.2, 3.1, 3.5][row];
    return new Leg(b, b.body, b.limbOf(
      [pipe([V(0, 0, 0), V(0, -0.9, 0), V(0, -1.95, 0)], (t) => 0.2 - t * 0.05, band, 9)],
      [pipe([V(0, 0, 0), V(0, -1.2, 0.08), V(0, -2.75, 0)], (t) => 0.15 * (1 - t) + 0.02, band, 9, 18), ball(0.17, 0, 0, 0, '#f2b53a')],
      1.95, 2.75, 0.024,
    ), { hip: V(s * 0.6, -0.1, 0.5 - row * 0.3), rest: V(s * Math.sin(a) * R, 0, Math.cos(a) * R), pole: V(s * 0.45, 1, 0), group: ((row + (s > 0 ? 1 : 0)) % 2) as 0 | 1, stride: 0.95, lift: 0.8 });
  });
  b.sphere(b.body, 0, 0, 0.1, 0.9); b.sphere(b.body, 0, 0.6, -2.1, 1.2); b.sphere(torso, 0, 0.8, 0, 0.5); b.sphere(b.head, 0, 0, 0, 0.4);
  return (dt: number) => {
    frame(b, 1.7);
    torso.rotation.set(-b.body.rotation.x * 0.8 + b.lunge * 0.4 + b.droop * 0.7 + Math.sin(b.time * 1.6) * 0.03, b.lookX * 0.5, 0);
    gaze(b, b.head, 0.5);
    arms.forEach((o, i) => {
      const s = i ? 1 : -1;
      o.rotation.set(-0.1 - b.rear * 1.3 - b.charge * 0.6 + Math.sin(b.time * 1.8 + i * 2) * 0.09, s * (0.1 - b.jaw * 0.35), s * b.rear * 0.3);
    });
    legs.forEach((l) => l.step(dt));
  };
}

/* 5 --------------------------------------------------------------- Orochi */

function orochi(b: Boss) {
  const SCALE = where('#2f8a5e', '#16513f', (x, y, z) => Math.sin(Math.atan2(x, z) * 34) * Math.sin(y * 19) > 0.25);
  // coils heaped before the gate, moss and pines growing on them
  const loop = (R: number, y: number, r: number, off: number, turns: number) =>
    pipe(Array.from({ length: 19 }, (_, i) => {
      const a = off + (i / 18) * TAU * turns;
      return V(Math.sin(a) * R * (1 + 0.04 * Math.sin(a * 3)), y + 0.12 * Math.sin(a * 2), Math.cos(a) * R * 0.8 - 0.9);
    }), () => r, SCALE, 12, 60);
  b.mesh(b.body, [loop(2.5, 0.55, 0.72, 0.4, 1), loop(1.8, 1.35, 0.66, 2, 1), ball(1.6, 0, 0.9, -0.9, SCALE, 1, 0.9, 0.85), loop(1, 2.05, 0.52, 1, 1)], 0.04);
  b.mesh(b.body, Array.from({ length: 13 }, (_, i) => {
    const a = i * 1.9;
    const R = 1.5 + (i % 3) * 0.55;
    return lock([V(Math.sin(a) * R, 1.6 - (i % 3) * 0.5, Math.cos(a) * R * 0.8 - 0.9), V(Math.sin(a) * R * 1.12, 2.2 - (i % 3) * 0.5, Math.cos(a) * R * 0.85 - 1), V(Math.sin(a) * R * 1.2, 2.75 - (i % 3) * 0.5, Math.cos(a) * R * 0.85 - 1.2)], 0.17, 0.08, gradient('#c43c2c', '#f08a34'));
  }), 0.02, true);
  const skull = () => [
    hull([
      { z: -0.55, w: 0.3, t: 0.28, b: 0.28 }, { z: -0.1, y: 0.05, w: 0.5, t: 0.32, b: 0.24, e: 0.9 }, { z: 0.35, y: 0.02, w: 0.42, t: 0.25, b: 0.16, e: 0.8 },
      { z: 0.85, y: -0.04, w: 0.3, t: 0.17, b: 0.12, e: 0.75 }, { z: 1.2, y: -0.07, w: 0.2, t: 0.12, b: 0.09, e: 0.8 }, { z: 1.3, y: -0.08, w: 0.05, t: 0.03, b: 0.03 },
    ], where('#2f9a66', '#17604a', (x, y, z) => y > 0.2 || (z > 0.4 && y > 0.12 && Math.abs(x) < 0.1)), 20),
    ...both((s) => [
      horn([V(s * 0.25, 0.27, -0.05), V(s * 0.42, 0.55, -0.35), V(s * 0.4, 0.75, -0.85)], 0.09, gradient('#7a6233', '#f5e3ae')),
      lock([V(s * 0.12, 0.23, 0.5), V(s * 0.36, 0.34, 0.2), V(s * 0.62, 0.4, -0.2)], 0.12, 0.08, '#17604a'),
      lock([V(s * 0.4, -0.05, -0.1), V(s * 0.72, 0, -0.35), V(s * 0.95, 0.12, -0.75)], 0.16, 0.04, gradient('#c43c2c', '#f7a03c')),
      horn([V(s * 0.16, -0.1, 1.08), V(s * 0.17, -0.3, 1.1), V(s * 0.16, -0.46, 1.02)], 0.045, '#fff6e2'),
    ]),
  ];
  const jaw = () => [
    hull([{ z: 0, w: 0.36, t: 0.05, b: 0.15 }, { z: 0.5, w: 0.27, t: 0.04, b: 0.11 }, { z: 1, w: 0.16, t: 0.03, b: 0.07 }, { z: 1.1, w: 0.03, t: 0.02, b: 0.02 }], where('#e8dca2', '#a3324a', (_x, y) => y > 0.005), 16),
    ...both((s) => [horn([V(s * 0.12, 0.03, 0.92), V(s * 0.12, 0.2, 0.94)], 0.03, '#fff6e2')]),
  ];
  const heads = Array.from({ length: 8 }, (_, i) => {
    const o = b.part(b.root, V(), skull(), 0.024);
    const j = b.part(o, V(0, -0.14, 0.02), jaw(), 0.018);
    b.glow(o, both((s) => [ball(0.075, s * 0.33, 0.13, 0.38, '#fff', 0.6, 0.75, 1.2)]));
    const cord = b.cord(26, { c: ['#1f6b4d', '#2f9a66', '#e8dca2'], mix: [0.1, 0.6, 1, 0.16], bands: 26 }, true, 12);
    b.sphere(o, 0, 0, 0.3, 0.55);
    const a = (i - 3.5) * 0.42;
    return { o, j, cord, a, L: 3.4 + ((i * 5) % 4) * 0.42, h: 3.9 - Math.abs(i - 3.5) * 0.42 + ((i * 3) % 3) * 0.55, p: V(0, 3, 2), bite: 0 };
  });
  b.head = heads[4].o;
  heads[4].h = 5.1;
  heads[4].L = 3.0;
  heads.forEach((h, i) => { if (i === 4) h.o.scale.setScalar(1.45); });
  b.snout.set(0, -0.12, 1.2);
  b.jawNode = null;
  b.sphere(b.body, 0, 0.9, -0.9, 1.9);
  return (dt: number) => {
    const T = b.time;
    const L = b.limb;
    b.body.position.y = Math.sin(T * 1.2) * 0.04;
    const aim = b.root.worldToLocal(b.aim.clone());
    const mark = b.root.worldToLocal(L.p.clone());
    heads.forEach((h, i) => {
      // heads take turns: whichever is nearest the mark for this beat strikes
      const mine = L.i >= 0 && (L.i * 3 + 4) % 8 === i;
      const g = V(
        Math.sin(h.a) * h.L * 1.25 + Math.sin(T * 0.9 + i * 1.7) * 0.4,
        h.h * (1 - b.droop * 0.78) + Math.cos(T * 1.1 + i * 2.3) * 0.32 + b.rear * 0.9,
        0.3 + Math.cos(h.a) * 2.1 + Math.sin(T * 0.7 + i) * 0.3 + b.lunge * 0.8,
      );
      if (mine) {
        g.lerp(V(mark.x * 0.45, 5.6, mark.z * 0.35), L.wind);
        g.lerp(V(mark.x, 0.65, mark.z - 0.7), L.swing);
      }
      h.p.lerp(g, 1 - Math.exp(-(mine ? 20 : 4) * dt));
      h.o.position.copy(h.p);
      const to = mine && L.swing > 0.2 ? V(mark.x - h.p.x, -1.5, mark.z - h.p.z) : V().subVectors(aim, h.p);
      const flat = Math.hypot(to.x, to.z);
      h.o.rotation.set(-Math.atan2(to.y, Math.max(1, flat)) * 0.85 + b.droop * 0.3, clamp(Math.atan2(to.x, to.z), -1.3, 1.3), Math.sin(T + i) * 0.1, 'YXZ');
      h.j.rotation.x = 0.06 + (mine ? L.wind + L.swing * 0.2 : 0) * 0.8 + (i === 4 ? b.jaw * 0.7 : b.rear * 0.45);
      const back = V(0, 0, -1).applyEuler(h.o.rotation);
      const s = i === 4 ? 1.45 : 1;
      const p0 = V(Math.sin(h.a) * 1.1, 1.4, -0.9 + Math.cos(h.a) * 0.7);
      const p3 = h.p.clone().addScaledVector(back, 0.45 * s);
      const p1 = p0.clone().add(V(Math.sin(h.a) * 1.5, 2.6, -0.4));
      const p2 = p3.clone().addScaledVector(back, 1.6).add(V(0, 0.5, 0));
      lay(b, h.cord, (u, o) => {
        const k = 1 - u;
        o.set(0, 0, 0).addScaledVector(p0, k * k * k).addScaledVector(p1, 3 * k * k * u).addScaledVector(p2, 3 * k * u * u).addScaledVector(p3, u * u * u);
        const w = Math.sin(u * 7 - T * 1.8 + i) * 0.16 * Math.sin(u * Math.PI);
        o.x += w;
      }, (u) => (0.46 - 0.18 * u) * (i === 4 ? 1.2 : 1), 0.8);
    });
  };
}

/* 6 --------------------------------------------------------------- Suzaku */

function suzaku(b: Boss) {
  const PLUME = gradient('#ffcf5a', '#ff7a2c', '#c8242e');
  b.mesh(b.body, [
    hull([
      { z: -1.3, y: 0.05, w: 0.16, t: 0.14, b: 0.14 }, { z: -0.7, w: 0.42, t: 0.34, b: 0.36 }, { z: 0.1, y: 0, w: 0.56, t: 0.46, b: 0.55 },
      { z: 0.75, y: 0.16, w: 0.44, t: 0.4, b: 0.5 }, { z: 1.1, y: 0.36, w: 0.26, t: 0.26, b: 0.28 },
    ], where('#d8342c', '#ffb43c', (_x, y, z) => y < -0.12 - z * 0.05 || Math.sin(z * 14) * Math.sin(y * 14) > 0.7)),
    pipe([V(0, 0.36, 0.95), V(0, 0.95, 1.35), V(0, 1.55, 1.4), V(0, 1.95, 1.62)], (t) => 0.27 - t * 0.1, gradient('#d8342c', '#ff8a2c', '#ffc24a'), 12),
    ...both((s) => [pipe([V(s * 0.2, -0.4, -0.1), V(s * 0.22, -0.8, -0.25), V(s * 0.22, -1.15, -0.05)], (t) => 0.13 - t * 0.07, '#ffb43c'), ...[-1, 0, 1].map((k) => horn([V(s * 0.22, -1.12, -0.03), V(s * 0.22 + k * 0.12, -1.22, 0.16), V(s * 0.22 + k * 0.15, -1.36, 0.24)], 0.05, '#4a2430'))]),
  ]);
  const scarf = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * TAU;
    return lock([V(Math.cos(a) * 0.2, 0.75 + Math.sin(a) * 0.16, 1.2), V(Math.cos(a) * 0.45, 0.45 + Math.sin(a) * 0.3, 1.08), V(Math.cos(a) * 0.55, 0.05 + Math.sin(a) * 0.36, 0.75)], 0.14, 0.04, PLUME);
  });
  b.mesh(b.body, scarf, 0.016, true);
  b.head = b.part(b.body, V(0, 2.05, 1.68), [
    ball(0.25, 0, 0, 0, '#ff7a2c', 0.9, 0.95, 1.1),
    pipe([V(0, 0, 0.18), V(0, -0.02, 0.45), V(0, -0.16, 0.66)], (t) => 0.115 * (1 - t * 0.9), gradient('#ffd76a', '#8a5420'), 9),
    ...both((s) => [lock([V(s * 0.1, 0.1, 0.2), V(s * 0.24, 0.14, 0.02), V(s * 0.36, 0.2, -0.24)], 0.08, 0.05, '#7a1a2c')]),
  ], 0.018);
  b.mesh(b.head, Array.from({ length: 7 }, (_, i) => {
    const a = (i - 3) * 0.2;
    return lock([V(a * 0.3, 0.18, -0.05), V(a * 0.9, 0.62, -0.3), V(a * 1.7, 0.95 - Math.abs(a) * 0.4, -0.75)], 0.1, 0.03, gradient('#ffd76a', '#ff7a2c', '#3fc6c8'));
  }), 0.014, true);
  b.glow(b.head, both((s) => [ball(0.05, s * 0.19, 0.05, 0.13, '#fff')]));
  b.jawNode = b.part(b.head, V(0, -0.08, 0.18), [horn([V(0, 0, 0), V(0, -0.03, 0.22), V(0, -0.07, 0.36)], 0.075, '#ffc24a')], 0.014);
  b.snout.set(0, -0.08, 0.7);
  const wings = [-1, 1].map((s) => wing(b, s, { span: 6.4, chord: 2.7, c: ['#c8242e', '#ff6a28', '#ffd35a'], bone: '#c8242e', n: 8 }));
  const tails = Array.from({ length: 7 }, () => b.cord(20, { c: ['#d8342c', '#ffcf5a', '#ff7a2c'], mix: [0.45, 0.85, 0.4, 0.12], bands: 10, glow: 0.7 }));
  b.sphere(b.body, 0, 0, 0.1, 0.8); b.sphere(b.body, 0, 1.1, 1.3, 0.45); b.sphere(b.head, 0, 0, 0.1, 0.45); b.sphere(b.body, -1.6, 0.4, -0.5, 0.7); b.sphere(b.body, 1.6, 0.4, -0.5, 0.7);
  return () => {
    const T = b.time;
    const f = T * (3.6 + b.rear * 4);
    const beat = Math.sin(f) * (1 - b.lunge * 0.85);
    b.body.scale.setScalar(1.25);
    b.body.position.y = 1.4 - beat * 0.22 - b.droop * 0.6;
    b.body.rotation.x = -0.35 + b.lunge * 0.7 - b.rear * 0.35 + b.droop * 0.3;
    gaze(b, b.head, 1, 0.3 - b.lunge * 0.4);
    chew(b, 0.7);
    wings.forEach((w) => w(beat + b.lunge * 0.3, b.droop, b.lunge * 0.3));
    tails.forEach((t, i) => {
      const a = (i - 3) * 0.17;
      const y0 = b.body.position.y + 0.35;
      lay(b, t, (u, o) => {
        const w = T * 2.4 + i * 0.9 - u * 4.5;
        const L = 4.6 - Math.abs(i - 3) * 0.35;
        o.set(Math.sin(a) * L * u * 1.6 + Math.sin(w) * 0.3 * u, y0 - (1 - b.lunge * 0.8) * 2.3 * u * u + Math.cos(w) * 0.2 * u, -1.35 - L * u * (0.75 + b.lunge * 0.3));
      }, (u) => 0.07 + 0.2 * Math.pow(smooth(0.55, 0.88, u), 2) * (1 - smooth(0.9, 1, u)) - 0.06 * smooth(0.92, 1, u), 1);
    });
  };
}

/* 7 ---------------------------------------------------------- Gashadokuro */

function gashadokuro(b: Boss) {
  const BONE = gradient('#fff7e4', '#eadfc4', '#b9ab98');
  const rib: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const y = 1.15 + i * 0.52;
    const w = 1.25 + Math.sin((i / 5) * Math.PI * 0.8) * 0.45;
    rib.push(...both((s) => [
      pipe([V(s * 0.12, y + 0.18, -0.65), V(s * w * 0.8, y + 0.2, -0.5), V(s * w, y - 0.05, 0.25), V(s * w * 0.62, y - 0.28, 0.85), V(s * 0.14, y - 0.2, 0.98)], (t) => 0.13 - t * 0.04, BONE, 8, 20),
    ]));
    rib.push(ball(0.2, 0, y - 0.18, 0.96, BONE, 0.8, 1.15, 0.5));
  }
  const spine = Array.from({ length: 13 }, (_, i) => ball(0.27, 0, -0.6 + i * 0.4, -0.68 + Math.sin(i * 0.25) * 0.08, BONE, 1, 0.6, 1));
  b.mesh(b.body, [
    ...rib, ...spine,
    ...both((s) => [
      pipe([V(s * 0.15, 4.35, 0.62), V(s * 1, 4.6, 0.4), V(s * 1.95, 4.45, -0.05)], () => 0.14, BONE, 8),
      ball(0.8, s * 1.15, 3.75, -0.72, BONE, 0.85, 1, 0.16),
      ball(0.4, s * 2.0, 4.4, -0.05, BONE),
    ]),
    pipe([V(0, 4.2, -0.6), V(0, 4.75, -0.35), V(0, 5.15, -0.1)], () => 0.22, BONE, 9),
  ], 0.04);
  b.head = b.part(b.body, V(0, 5.75, 0.25), [
    ball(1.08, 0, 0.32, -0.12, BONE, 0.95, 0.95, 1.08),
    hull([{ z: 0.35, y: -0.2, w: 0.72, t: 0.4, b: 0.42, e: 0.8 }, { z: 0.95, y: -0.28, w: 0.62, t: 0.42, b: 0.32, e: 0.75 }, { z: 1.12, y: -0.32, w: 0.42, t: 0.3, b: 0.22, e: 0.75 }], '#f3e9d0', 18),
    ...both((s) => [
      ball(0.31, s * 0.4, 0.16, 0.83, '#1c1230', 1.05, 1, 0.55),
      pipe([V(s * 0.72, -0.02, 0.8), V(s * 0.93, -0.1, 0.45), V(s * 0.9, 0, 0)], () => 0.12, BONE, 8),
      lock([V(s * 0.1, 0.42, 1), V(s * 0.42, 0.56, 0.95), V(s * 0.82, 0.42, 0.6)], 0.16, 0.13, '#e2d6ba'),
    ]),
    ball(0.13, 0, -0.14, 1.12, '#1c1230', 0.9, 1.3, 0.5),
    ...Array.from({ length: 8 }, (_, i) => hull([{ z: 0, w: 0.068, t: 0.13, b: 0.13, e: 0.5 }, { z: 0.09, w: 0.06, t: 0.11, b: 0.12, e: 0.5 }], '#fff9ea', 10).rotateY((i - 3.5) * 0.17).translate(Math.sin((i - 3.5) * 0.2) * 0.62, -0.58, 0.55 + Math.cos((i - 3.5) * 0.2) * 0.55)),
    // a crack over the brow
    pipe([V(0.25, 1.32, 0.1), V(0.42, 1.02, 0.55), V(0.24, 0.82, 0.77), V(0.4, 0.62, 0.86)], () => 0.028, '#4a3a4c', 5),
  ], 0.036);
  b.glow(b.head, both((s) => [ball(0.13, s * 0.4, 0.15, 0.98, '#fff')]));
  const wisp = new THREE.MeshBasicMaterial({ color: col('#6ff5e6').multiplyScalar(1.7) });
  b.glow(b.head, both((s) => [0, 1, 2].map((k) => lock([V(s * (0.36 + k * 0.05), 0.25, 0.97), V(s * (0.5 + k * 0.12), 0.68 + k * 0.05, 0.86), V(s * (0.72 + k * 0.2), 1.15 + k * 0.2, 0.55)], 0.085, 0.05, '#fff'))), wisp);
  b.jawNode = b.part(b.head, V(0, -0.45, 0.1), [
    hull([{ z: 0, y: -0.1, w: 0.75, t: 0.22, b: 0.2, e: 0.8 }, { z: 0.6, y: -0.3, w: 0.66, t: 0.14, b: 0.2, e: 0.75 }, { z: 0.98, y: -0.34, w: 0.48, t: 0.12, b: 0.2, e: 0.75 }], '#eadfc4', 18),
    ...Array.from({ length: 7 }, (_, i) => ball(0.07, Math.sin((i - 3) * 0.24) * 0.56, -0.17, 0.42 + Math.cos((i - 3) * 0.24) * 0.5, '#fff9ea', 0.85, 1.35, 0.7)),
  ], 0.03);
  b.snout.set(0, -0.5, 1.2);
  const finger = (x: number, a: number) => [
    pipe([V(x, -0.1, 0.25), V(x + Math.sin(a) * 0.4, 0.06, 0.72), V(x + Math.sin(a) * 0.65, -0.12, 1.12), V(x + Math.sin(a) * 0.78, -0.42, 1.38)], (t) => 0.115 - t * 0.075, BONE, 7),
    ball(0.13, x + Math.sin(a) * 0.4, 0.05, 0.72, BONE),
  ];
  const hands = [-1, 1].map((s) => {
    const limb = b.limbOf(
      [pipe([V(0, 0, 0), V(0, -1.4, 0), V(0, -2.8, 0)], (t) => 0.17 + 0.09 * Math.abs(t - 0.5) * 2, BONE, 9), ball(0.29, 0, -2.8, 0, BONE)],
      [pipe([V(-0.13, 0, 0), V(-0.2, -1.4, 0), V(-0.1, -2.9, 0)], () => 0.12, BONE, 8), pipe([V(0.13, 0, 0), V(0.2, -1.4, 0), V(0.1, -2.9, 0)], () => 0.1, BONE, 8)],
      2.8, 2.9, 0.034,
    );
    const h = b.part(b.root, V(), [
      ball(0.42, 0, 0, 0.02, BONE, 1.1, 0.42, 0.95),
      ...[-0.34, -0.12, 0.12, 0.34].flatMap((x) => finger(x, x * 1.3)),
      ...finger(-s * 0.42, -s * 1.1),
    ], 0.03);
    b.sphere(h, 0, 0, 0.4, 0.75);
    return { s, limb, h, p: V(s * 3, 0.3, 3) };
  });
  b.sphere(b.body, 0, 2.6, 0, 1.4); b.sphere(b.head, 0, 0, 0.2, 1.15);
  return (dt: number) => {
    const T = b.time;
    const L = b.limb;
    b.body.position.set(0, -0.35 + Math.sin(T * 1.1) * 0.1 - b.droop * 2.3, -0.5);
    b.body.rotation.set(0.12 + b.lunge * 0.22 - b.rear * 0.22 + b.droop * 0.42, b.lookX * 0.25, Math.sin(T * 0.8) * 0.03);
    gaze(b, b.head, 0.8, 0.12);
    chew(b, 0.42);
    if (b.charge > 0.3) b.head.rotation.z += Math.sin(T * 38) * 0.02;
    const mark = b.root.worldToLocal(L.p.clone());
    hands.forEach((h, i) => {
      const mine = L.i >= 0 && (L.i % 2 === 0) === (i === 0);
      const g = V(h.s * 3.0 + Math.sin(T * 0.7 + i) * 0.12, 0.32, 2.5 + Math.cos(T * 0.6 + i * 2) * 0.2);
      g.lerp(V(h.s * 3.3, 8.2, 1.6), b.rear * 0.8 * (mine ? 0 : 1));
      if (mine) {
        g.lerp(V(mark.x * 0.8 + h.s * 0.4, 5.9, mark.z * 0.55), L.wind);
        g.lerp(V(mark.x, 0.3, mark.z - 0.4), L.swing);
      }
      const w = b.root.localToWorld(g.clone());
      if (g.y < 0.5) g.y += groundHeight(w.x, w.z) - b.base.y;
      h.p.lerp(g, 1 - Math.exp(-(mine ? 20 : 6) * dt));
      h.h.position.copy(h.p);
      h.h.rotation.set(L.wind * (mine ? -0.6 : 0) + b.rear * 0.4 * (mine ? 0 : -1), h.s * -0.18, 0);
      h.limb.solve(
        b.body.localToWorld(V(h.s * 2, 4.4, -0.05)), h.h.localToWorld(V(0, 0.05, -0.25)),
        V(h.s, 0.35, -0.7).transformDirection(b.root.matrixWorld), b.fwd,
      );
    });
  };
}

/* 8 ---------------------------------------------------------------- Genbu */

function genbu(b: Boss) {
  const r = rng(21);
  const HIDE = gradient('#7c9a86', '#567567', '#3b5650');
  const shell = where('#4c6f5b', '#2f4a45', (x, _y, z) => {
    // hexagonal scutes
    const q = x * 1.05;
    const w = z * 0.9 + (Math.floor(q) % 2) * 0.5;
    return Math.abs(((q % 1) + 1) % 1 - 0.5) > 0.42 || Math.abs(((w % 1) + 1) % 1 - 0.5) > 0.42;
  });
  const top = b.part(b.body, V(0, 0.1, 0), [
    paintDome(2.1, 1.55, 2.5, shell),
    pipe(Array.from({ length: 25 }, (_, i) => V(Math.cos((i / 24) * TAU) * 2.12, 0.02, Math.sin((i / 24) * TAU) * 2.52)), () => 0.24, gradient('#c9b26e', '#c9b26e'), 9, 56),
    ball(1.95, 0, -0.1, 0, '#d9c68a', 1, 0.24, 1.2),
    // moss, stones, and the pine that took root
    ball(1.2, 0.35, 1.02, -0.45, '#7ea04c', 1, 0.52, 1.15), ball(0.7, -0.85, 1.05, 0.55, '#6d9144', 1, 0.5, 1),
    ball(0.32, -0.55, 1.5, 0.35, '#8d8794', 1, 0.75, 1), ball(0.24, 0.95, 1.35, 0.6, '#8d8794', 1, 0.8, 1.1),
    pipe([V(0.45, 1.4, -0.55), V(0.25, 2.1, -0.6), V(0.7, 2.7, -0.5), V(0.45, 3.35, -0.6)], (t) => 0.17 - t * 0.09, '#6d4a3c', 8),
    pipe([V(0.55, 2.45, -0.52), V(1.1, 2.75, -0.4), V(1.45, 2.8, -0.35)], (t) => 0.08 - t * 0.04, '#6d4a3c', 7),
    ...[[0.45, 3.5, -0.6, 0.8], [1.5, 2.95, -0.35, 0.58], [-0.25, 2.8, -0.7, 0.55], [0.6, 3.0, -1.1, 0.5]].map(([x, y, z, s]) => ball(s, x, y, z, gradient('#a9c45a', '#4f7f48', '#2f5a45'), 1.15, 0.45, 1)),
    // a wayside gate, small as a toy
    ...both((s) => [pipe([V(-0.85 + s * 0.3, 1.4, 0.75), V(-0.85 + s * 0.28, 2.15, 0.75)], () => 0.055, '#d64a2e', 7)]),
    pipe([V(-1.35, 2.22, 0.75), V(-0.85, 2.16, 0.75), V(-0.35, 2.22, 0.75)], () => 0.07, '#d64a2e', 7),
    pipe([V(-1.2, 1.95, 0.75), V(-0.5, 1.95, 0.75)], () => 0.045, '#d64a2e', 7),
  ], 0.036);
  b.mesh(b.body, [ball(1.5, 0, -0.18, 0, HIDE, 1, 0.45, 1.35)]);
  const neck = b.part(b.body, V(0, 0, 2.0), [pipe([V(0, -0.1, -0.5), V(0, 0.12, 0.5), V(0, 0.65, 1.15)], (t) => 0.55 - t * 0.14, HIDE, 14)]);
  b.head = b.part(neck, V(0, 0.82, 1.3), [
    hull([
      { z: -0.4, w: 0.4, t: 0.36, b: 0.36 }, { z: 0.05, y: 0.05, w: 0.54, t: 0.42, b: 0.32, e: 0.9 }, { z: 0.5, w: 0.42, t: 0.32, b: 0.18, e: 0.85 },
      { z: 0.9, y: -0.08, w: 0.2, t: 0.2, b: 0.14, e: 0.9 }, { z: 1.02, y: -0.2, w: 0.05, t: 0.06, b: 0.12 },
    ], where('#6f9180', '#d8b45c', (_x, y, z) => z > 0.7 || (y > 0.33 && z < 0.3))),
    ...both((s) => [
      horn([V(s * 0.28, 0.36, -0.1), V(s * 0.5, 0.62, -0.42), V(s * 0.52, 0.7, -0.95)], 0.12, gradient('#8a6a3a', '#f3dfa4')),
      lock([V(s * 0.1, 0.33, 0.5), V(s * 0.36, 0.42, 0.25), V(s * 0.62, 0.5, -0.15)], 0.14, 0.1, '#3b5650'),
    ]),
  ]);
  b.mesh(b.head, [
    ...Array.from({ length: 9 }, (_, i) => lock([V((i - 4) * 0.075, -0.3, 0.42 - Math.abs(i - 4) * 0.05), V((i - 4) * 0.1, -0.75, 0.45), V((i - 4) * 0.13, -1.25 + Math.abs(i - 4) * 0.1, 0.25)], 0.1, 0.05, gradient('#e8f1ea', '#b9d6cf'))),
    ...Array.from({ length: 8 }, (_, i) => lock([V((r() - 0.5) * 0.5, 0.36, -0.1 - i * 0.05), V((r() - 0.5) * 0.7, 0.62, -0.5), V((r() - 0.5) * 0.9, 0.45, -1.1 - r() * 0.3)], 0.12, 0.05, gradient('#e8f1ea', '#b9d6cf'))),
  ], 0.016, true);
  b.glow(b.head, both((s) => [ball(0.085, s * 0.4, 0.13, 0.42, '#fff', 0.55, 0.8, 1.1)]));
  b.jawNode = b.part(b.head, V(0, -0.2, 0.02), [hull([{ z: 0, w: 0.4, t: 0.06, b: 0.15 }, { z: 0.55, w: 0.28, t: 0.05, b: 0.1 }, { z: 0.85, w: 0.1, t: 0.04, b: 0.05 }], '#d9c68a', 16)]);
  b.snout.set(0, -0.15, 1);
  const legs = quad(b, () => b.limbOf(
    [pipe([V(0, 0.1, 0), V(0, -0.4, 0), V(0, -0.8, 0)], (t) => 0.5 - t * 0.08, HIDE, 12)],
    [ball(0.43, 0, 0, 0, '#567567'), pipe([V(0, 0, 0), V(0, -0.45, 0), V(0, -0.9, 0)], (t) => 0.4 - t * 0.02, HIDE, 12), ball(0.45, 0, -0.86, 0.08, '#4a665c', 1, 0.42, 1.15), ...[-1, 0, 1].map((k) => horn([V(k * 0.22, -0.85, 0.42), V(k * 0.25, -0.86, 0.6), V(k * 0.26, -0.96, 0.72)], 0.1, '#f3dfa4'))],
    0.8, 0.95,
  ), { x: 1.45, zf: 1.4, zr: -1.5, y: -0.15, stride: 0.7, out: 0.4, lift: 0.4 });
  // the serpent that is also its tail
  const snake = b.cord(26, { c: ['#3f6f8f', '#4f8fb0', '#e6dca8'], mix: [0.1, 0.7, 1, 0.2], bands: 22 }, true);
  const sn = b.part(b.root, V(), [
    hull([{ z: -0.3, w: 0.17, t: 0.15, b: 0.15 }, { z: 0.05, w: 0.27, t: 0.17, b: 0.14 }, { z: 0.45, w: 0.16, t: 0.1, b: 0.08 }, { z: 0.62, w: 0.04, t: 0.03, b: 0.03 }], '#4f8fb0', 14),
    ...both((s) => [horn([V(s * 0.08, -0.05, 0.5), V(s * 0.08, -0.22, 0.5)], 0.028, '#fff6e2')]),
  ], 0.016);
  b.glow(sn, both((s) => [ball(0.045, s * 0.19, 0.08, 0.2, '#fff')]));
  b.sphere(top, 0, 0.5, 0, 2.0); b.sphere(b.head, 0, 0, 0.2, 0.65); b.sphere(sn, 0, 0, 0.1, 0.3);
  return (dt: number) => {
    frame(b, 1.45 - b.tuck * 0.75, 0.6);
    neck.position.z = 2.0 - b.tuck * 2 + b.lunge * 0.35;
    neck.scale.setScalar(Math.max(0.05, 1 - b.tuck));
    neck.rotation.set(-b.rear * 0.3 + b.droop * 0.35, b.lookX * 0.45, 0);
    gaze(b, b.head, 0.55);
    chew(b, 0.5);
    top.rotation.z = b.spin * Math.sin(b.time * 13) * 0.05;
    legs(dt);
    const T = b.time;
    const h = V(Math.sin(T * 0.8) * 1.2, 3.5 + Math.sin(T * 1.1) * 0.3 - b.droop * 2.6 - b.tuck * 2, -2.3 + b.rear * 1.4 + Math.cos(T * 0.7) * 0.3);
    lay(b, snake, (u, o) => {
      const s = u * u * (3 - 2 * u);
      o.set(h.x * s + Math.sin(u * 8 - T * 2) * 0.3 * Math.sin(u * Math.PI), lerp(b.body.position.y - 0.2, h.y, Math.pow(u, 1.6)), lerp(-2.1, h.z, s) - Math.sin(u * Math.PI) * 1.5);
    }, (u) => 0.3 - 0.14 * u, 0.9);
    sn.position.copy(h);
    const aim = b.root.worldToLocal(b.aim.clone()).sub(h);
    sn.rotation.set(-Math.atan2(aim.y, Math.hypot(aim.x, aim.z)), Math.atan2(aim.x, aim.z), 0, 'YXZ');
  };
}
const paintDome = (w: number, h: number, l: number, hue: Hue) =>
  tower([
    { z: 0, w, t: l, b: l }, { z: h * 0.35, w: w * 0.95, t: l * 0.95, b: l * 0.95 }, { z: h * 0.7, w: w * 0.74, t: l * 0.74, b: l * 0.74 },
    { z: h * 0.93, w: w * 0.4, t: l * 0.4, b: l * 0.4 }, { z: h, w: 0.02, t: 0.02, b: 0.02 },
  ], hue, 44);

/* 9 ---------------------------------------------------------------- Kirin */

function kirin(b: Boss) {
  const HIDE = where('#2a9aa3', '#176a80', (x, y, z) => Math.sin(z * 15 + Math.floor((y + x) * 7) * 1.6) * Math.sin(y * 17) > 0.3);
  const PLAIN = '#2a9aa3';
  b.mesh(b.body, [
    hull([
      { z: -1.45, y: 0.12, w: 0.24, t: 0.26, b: 0.26 }, { z: -1.0, y: 0.1, w: 0.47, t: 0.46, b: 0.42 }, { z: -0.2, y: 0, w: 0.42, t: 0.4, b: 0.38 },
      { z: 0.6, y: 0.05, w: 0.47, t: 0.46, b: 0.52 }, { z: 1.05, y: 0.22, w: 0.37, t: 0.44, b: 0.48 }, { z: 1.3, y: 0.4, w: 0.2, t: 0.25, b: 0.28 },
    ], HIDE),
    hull([{ z: -1.0, y: -0.24, w: 0.26, t: 0.1, b: 0.12 }, { z: 0, y: -0.33, w: 0.25, t: 0.1, b: 0.1 }, { z: 0.8, y: -0.36, w: 0.3, t: 0.12, b: 0.14 }, { z: 1.15, y: -0.1, w: 0.2, t: 0.1, b: 0.12 }], '#f7e6b4', 14),
    pipe([V(0, 0.35, 0.95), V(0, 0.95, 1.4), V(0, 1.65, 1.62)], (t) => 0.4 - t * 0.17, HIDE, 14),
    ...both((s) => [ball(0.35, s * 0.32, -0.02, -1.0, PLAIN, 0.62, 1.2, 1)]),
  ]);
  const flame = gradient('#fff0a8', '#ffc53d', '#ff9330');
  const mane: THREE.BufferGeometry[] = [];
  const r = rng(33);
  for (let i = 0; i < 30; i++) {
    const u = (i % 15) / 14;
    const s = i < 15 ? -1 : 1;
    const y = lerp(0.5, 1.8, u);
    const z = lerp(0.72, 1.42, u);
    const l = 0.55 + r() * 0.4;
    mane.push(lock([V(s * 0.06, y, z), V(s * (0.2 + r() * 0.12), y + l * 0.55, z - l * 0.5), V(s * (0.12 + r() * 0.25), y + l * 0.72, z - l * 1.35)], 0.16, 0.06, flame));
  }
  for (let i = 0; i < 9; i++) mane.push(lock([V(0, 0.42, 0.45 - i * 0.2), V(0, 0.72, 0.2 - i * 0.2), V(0, 0.8, -0.2 - i * 0.2)], 0.12, 0.05, flame));
  b.mesh(b.body, mane, 0.02, true);
  b.head = b.part(b.body, V(0, 1.85, 1.75), [
    hull([
      { z: -0.35, w: 0.22, t: 0.24, b: 0.25 }, { z: 0, y: 0.03, w: 0.31, t: 0.25, b: 0.26 }, { z: 0.4, y: -0.06, w: 0.22, t: 0.18, b: 0.17, e: 0.85 },
      { z: 0.78, y: -0.13, w: 0.18, t: 0.15, b: 0.12, e: 0.8 }, { z: 0.95, y: -0.15, w: 0.12, t: 0.1, b: 0.08 }, { z: 1.0, y: -0.15, w: 0.02, t: 0.02, b: 0.02 },
    ], where(PLAIN, '#f7e6b4', (_x, y, z) => y < -0.14 && z > 0)),
    ...both((s) => {
      const G = gradient('#b8802c', '#f5cd5c', '#fff4cc');
      return [
        horn([V(s * 0.13, 0.22, -0.08), V(s * 0.36, 0.72, -0.28), V(s * 0.52, 1.2, -0.3), V(s * 0.42, 1.65, -0.55)], 0.085, G),
        horn([V(s * 0.34, 0.68, -0.26), V(s * 0.52, 0.85, 0.02), V(s * 0.56, 1.1, 0.16)], 0.055, G),
        horn([V(s * 0.5, 1.12, -0.3), V(s * 0.74, 1.35, -0.22), V(s * 0.85, 1.62, -0.28)], 0.05, G),
        lock([V(s * 0.24, 0.1, -0.12), V(s * 0.48, 0.16, -0.22), V(s * 0.7, 0.12, -0.42)], 0.09, 0.04, PLAIN),
        // whiskers
        horn([V(s * 0.14, -0.12, 0.85), V(s * 0.36, -0.12, 0.85), V(s * 0.55, -0.42, 0.6), V(s * 0.6, -0.5, 0.15)], 0.026, '#ffd76a'),
      ];
    }),
  ], 0.02);
  b.mesh(b.head, Array.from({ length: 7 }, (_, i) => lock([V((i - 3) * 0.05, -0.22, 0.45), V((i - 3) * 0.08, -0.52, 0.42), V((i - 3) * 0.1, -0.82, 0.22)], 0.08, 0.04, flame)), 0.014, true);
  b.glow(b.head, both((s) => [ball(0.06, s * 0.235, 0.07, 0.25, '#fff', 0.6, 0.7, 1.2)]));
  b.jawNode = b.part(b.head, V(0, -0.2, 0.1), [hull([{ z: 0, w: 0.17, t: 0.04, b: 0.1 }, { z: 0.5, w: 0.13, t: 0.03, b: 0.07 }, { z: 0.8, w: 0.07, t: 0.02, b: 0.04 }], '#f7e6b4', 14)], 0.016);
  b.snout.set(0, -0.15, 1);
  const legs = quad(b, () => b.limbOf(
    [pipe([V(0, 0.1, 0), V(0, -0.55, 0.04), V(0, -1.25, 0)], (t) => 0.23 - t * 0.12, PLAIN)],
    [
      ball(0.13, 0, 0, 0, PLAIN), pipe([V(0, 0, 0), V(0, -0.65, 0), V(0, -1.2, 0)], (t) => 0.115 - t * 0.03, PLAIN),
      ...Array.from({ length: 5 }, (_, i) => { const a = (i / 5) * TAU; return lock([V(Math.cos(a) * 0.07, -0.85, Math.sin(a) * 0.07), V(Math.cos(a) * 0.2, -0.9, Math.sin(a) * 0.2 - 0.08), V(Math.cos(a) * 0.24, -0.72, Math.sin(a) * 0.24 - 0.3)], 0.09, 0.04, flame); }),
      tower([{ z: -1.34, w: 0.15, t: 0.15, b: 0.17 }, { z: -1.14, w: 0.1, t: 0.1, b: 0.11 }], '#f5cd5c', 12),
    ], 1.25, 1.3,
  ), { x: 0.3, zf: 0.8, zr: -1.0, y: -0.08, stride: 0.8, lift: 0.65 });
  const tail = Array.from({ length: 4 }, () => b.cord(18, { c: ['#ffc53d', '#ff9330', '#fff0a8'], mix: [0.4, 1, 0.5, 0], glow: 0.7, line: 0.02 }));
  b.sphere(b.body, 0, 0.1, -0.8, 0.6); b.sphere(b.body, 0, 0.1, 0.5, 0.65); b.sphere(b.head, 0, 0, 0.2, 0.5);
  return (dt: number) => {
    frame(b, 2.35);
    gaze(b, b.head, 1, 0.12);
    chew(b);
    legs(dt);
    const T = b.time;
    tail.forEach((t, i) => lay(b, t, (u, o) => {
      const w = T * 2.6 + i * 1.4 - u * 4;
      o.set((i - 1.5) * 0.3 * u + Math.sin(w) * 0.28 * u, b.body.position.y + 0.15 + Math.sin(u * 2.4) * 0.75 - u * u * 1.1 + Math.cos(w) * 0.14 * u, -1.4 - u * (1.8 + 0.2 * (i % 2)));
    }, (u) => 0.05 + 0.2 * Math.sin(Math.PI * Math.pow(u, 0.7)) * (1 - 0.3 * u) - 0.045 * smooth(0.9, 1, u)));
  };
}

/* 10 -------------------------------------------------------------- Akkoro */

function akkoro(b: Boss) {
  const SKIN = where('#e2574c', '#b32f45', (x, y, z) => Math.sin(x * 5.1 + 1) * Math.sin(y * 5.7) * Math.sin(z * 4.9 + 2) > 0.2);
  const mantle = b.part(b.body, V(0, 1.5, -0.4), [
    hull([
      { z: -3.4, y: 2.1, w: 0.1, t: 0.1, b: 0.1 }, { z: -3.0, y: 1.95, w: 0.85, t: 0.75, b: 0.75 }, { z: -1.9, y: 1.4, w: 1.55, t: 1.35, b: 1.3 }, { z: -0.7, y: 0.75, w: 1.45, t: 1.25, b: 1.25 },
      { z: 0.3, y: 0.3, w: 1.05, t: 0.9, b: 1.0 }, { z: 0.95, y: 0, w: 0.75, t: 0.6, b: 0.75 }, { z: 1.25, y: -0.1, w: 0.2, t: 0.2, b: 0.25 },
    ], SKIN, 28),
    ...both((s) => [
      ball(0.46, s * 0.82, 0.72, 0.42, SKIN), ball(0.2, s * 0.98, 1.12, 0.2, '#ffc0a8', 0.7, 1.4, 0.7),
      // golden brow rings, as on an old mask
      paintRing(0.38, V(0, 0, 0), '#f2c14e').rotateY(s * 0.75).translate(s * 1.02, 0.74, 0.66),
    ]),
    ...Array.from({ length: 11 }, (_, i) => ball(0.13 + (i % 3) * 0.05, Math.sin(i * 2.4) * 1.05, 1.9 + (i % 4) * 0.18, -0.7 - (i % 5) * 0.45, '#ffb59c', 1, 0.6, 1)),
  ], 0.04);
  b.head = mantle;
  b.glow(mantle, both((s) => [ball(0.27, s * 0.98, 0.74, 0.6, '#fff', 0.85, 1, 0.85)]));
  const pupil = new THREE.MeshBasicMaterial({ color: '#1a0c22' });
  b.glow(mantle, both((s) => [ball(0.16, s * 1.1, 0.74, 0.75, '#fff', 0.95, 0.4, 0.95)]), pupil);
  b.jawNode = b.part(mantle, V(0, -0.35, 1.1), [pipe([V(0, 0, -0.1), V(0, -0.05, 0.3), V(0, 0, 0.55)], (t) => 0.2 - t * 0.04, '#ffc0a8', 10)], 0.02);
  b.snout.set(0, -0.35, 1.7);
  const arms = Array.from({ length: 8 }, (_, i) => ({
    cord: b.cord(34, { c: ['#c93f4a', '#e8685a', '#ffd9c4'], mix: [0.2, 0.8, 1, 0], line: 0.032 }, true, 12),
    a: ((i + 0.5) / 8) * TAU, tip: V(0, 0.4, 4),
  }));
  // suckers ride the underside; drawn as beads on the outer edge of each arm
  const cup = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), b.skin, 8 * 13);
  cup.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cup.geometry.getAttribute('position').count * 3).fill(0.86), 3));
  cup.frustumCulled = false;
  b.group.add(cup);
  b.sphere(mantle, 0, 0.4, -0.2, 1.4); b.sphere(mantle, 0, 1.4, -1.9, 1.4);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  return (dt: number) => {
    const T = b.time;
    const L = b.limb;
    const puff = 1 + Math.sin(T * 1.6) * 0.025 + b.charge * 0.08;
    b.body.position.y = Math.sin(T * 1.2) * 0.08 - b.droop * 0.75 + b.rear * 0.35;
    mantle.scale.set(puff, puff, puff);
    mantle.rotation.set(-b.rear * 0.22 + b.lunge * 0.14 + b.droop * 0.3, b.lookX * 0.6, Math.sin(T * 0.7) * 0.05, 'YXZ');
    if (b.jawNode) b.jawNode.scale.setScalar(0.8 + b.jaw * 0.6);
    const mark = b.root.worldToLocal(L.p.clone());
    let n = 0;
    arms.forEach((A, i) => {
      const mine = L.i >= 0 && (L.i * 5 + 1) % 8 === i;
      const sway = T * 0.9 + i * 1.9;
      const R = 4.3 + 0.35 * Math.sin(sway);
      const g = V(Math.sin(A.a + Math.sin(sway) * 0.12) * R, 0.08 + b.rear * 1.6 + b.charge * 0.5, Math.cos(A.a + Math.sin(sway) * 0.12) * R * 0.9);
      let hump = 0.55 + 0.22 * Math.sin(sway * 1.3) + b.rear * 1.1 - b.droop * 0.9;
      if (mine) {
        g.lerp(V(mark.x * 0.45, 5.4, mark.z * 0.45), L.wind);
        g.lerp(V(mark.x, 0.25, mark.z), L.swing);
        hump = lerp(hump, 2.6, L.wind);
        hump = lerp(hump, 1.5, L.swing);
      }
      A.tip.lerp(g, 1 - Math.exp(-(mine ? 20 : 5) * dt));
      const p0 = V(Math.sin(A.a) * 0.7, 1.0 + b.body.position.y, Math.cos(A.a) * 0.55 - 0.1);
      const mid = p0.clone().lerp(A.tip, 0.5);
      mid.y = Math.max(p0.y, A.tip.y * 0.5) + hump;
      const curl = mine ? 1 - Math.max(L.wind, L.swing) : 1;
      const out = V(A.tip.x, 0, A.tip.z).normalize();
      lay(b, A.cord, (u, o) => {
        const k = 1 - u;
        o.set(0, 0, 0).addScaledVector(p0, k * k).addScaledVector(mid, 2 * k * u).addScaledVector(A.tip, u * u);
        o.y += Math.sin(u * 9 - T * 2.2 + i) * 0.12 * u;
        // the tip rolls up on itself
        const c = smooth(0.72, 1, u) * curl;
        const w = c * 4.4;
        o.addScaledVector(out, Math.sin(w) * 0.42 * c);
        o.y += (1 - Math.cos(w)) * 0.45 * c;
      }, (u) => 0.52 * Math.pow(1 - u, 0.8) + 0.05, 0.9);
      const C = A.cord;
      C.frames();
      for (let k = 0; k < 13; k++) {
        const ring = 5 + k * 2;
        const rad = C.R[ring];
        const p = C.C[ring].clone().addScaledVector(C.N[ring], -rad * 0.55).addScaledVector(C.B[ring], rad * 0.75 * (i % 2 ? 1 : -1));
        const s = rad * 0.32 * (b.gone > 0.1 ? 0 : 1);
        cup.setMatrixAt(n++, m.compose(p, q, V(s, s, s)));
      }
    });
    cup.instanceMatrix.needsUpdate = true;
  };
}

/* ------------------------------------------------------------------ */

const base = { alt: 0, tough: 1.5, radius: 1.3, range: 4.6, walk: 3 };

export const GUARDIANS: BossSpec[] = [
  {
    ...base, name: 'Kyubi', kanji: '九尾', line: 'The nine-tailed fox', color: '#ff6fae', eyes: '#ffc93a', puff: 8, bar: ['#c42f6e', '#ffb3d1'], walk: 4.2, tough: 1.25, rig: kyubi,
    moves: [
      volley(9, 0.13, { speed: 12, homing: 0.8, dmg: 0.08, size: 0.75 }, (b, i) => b.root.localToWorld(V((i - 4) * 0.75, 4.6 - Math.abs(i - 4) * 0.28, -1.8))),
      blink(2, 0.13), pounce(2, 1.7, 0.13, 6),
    ],
  },
  {
    ...base, name: 'Tengu', kanji: '天狗', line: 'Lord of the mountain wind', color: '#b8f0d2', eyes: '#ffe06a', puff: 7, bar: ['#2f7d6a', '#c9f5dd'], alt: 1.5, range: 6, walk: 5, radius: 0.8, tough: 1.15, rig: tengu,
    moves: [volley(5, 0.05, { speed: 17, homing: 0, dmg: 0.1, spread: 0.24, size: 0.95 }), swoop(2, 0.14), rain(5, 0.55, 3, { delay: 0.85, r: 1.7, dmg: 0.1, style: 'geyser' })],
  },
  {
    ...base, name: 'Shuten', kanji: '酒呑', line: 'King of the oni', color: '#ffa23c', puff: 0, bar: ['#28509a', '#8fc1ff'], range: 3.8, walk: 3.4, tough: 1.7, rig: shuten,
    moves: [slam(3, 1.15, { delay: 0.72, r: 2.2, dmg: 0.16, reach: 3.6, wave: 8 }), pounce(1, 2.3, 0.18, 11), rush(2, 12, 0.14)],
  },
  {
    ...base, name: 'Jorogumo', kanji: '絡新婦', line: 'The weaver who eats her guests', color: '#ff5a86', eyes: '#ff2f4e', puff: 5, bar: ['#6a2670', '#f29ac0'], range: 5.2, walk: 4.4, radius: 1.7, tough: 1.5, rig: jorogumo,
    moves: [volley(7, 0.17, { speed: 13, homing: 1, dmg: 0.09, size: 0.8 }), rain(4, 0.62, 5, { delay: 0.8, r: 1.35, dmg: 0.12, style: 'spike' }), pounce(3, 1.5, 0.12, 5.5)],
  },
  {
    ...base, name: 'Orochi', kanji: '大蛇', line: 'Eight heads, one hunger', color: '#a6f04a', puff: 4, bar: ['#1f7a4a', '#c8f07a'], range: 0, walk: 0, radius: 3, tough: 2, rig: orochi,
    moves: [slam(6, 0.62, { delay: 0.55, r: 1.6, dmg: 0.13, reach: 11 }), breath(3.2, 0.12), spiral(6, 6, { speed: 8.5, dmg: 0.1 })],
  },
  {
    ...base, name: 'Suzaku', kanji: '朱雀', line: 'The vermilion phoenix', color: '#ffb03a', puff: 0, bar: ['#d8342c', '#ffd76a'], alt: 2, range: 6.2, walk: 4.6, radius: 1, tough: 1.15, rig: suzaku,
    moves: [swoop(2, 0.14), rain(6, 0.42, 3, { delay: 0.9, r: 1.6, dmg: 0.12, style: 'meteor' }), breath(2.8, 0.12)],
  },
  {
    ...base, name: 'Gashadokuro', kanji: '餓者髑髏', line: 'The starving dead, standing as one', color: '#6ff5e6', puff: 9, bar: ['#4a4a6a', '#f3e9d0'], range: 0, walk: 0, radius: 2, tough: 1.9, rig: gashadokuro,
    moves: [slam(3, 1.05, { delay: 0.75, r: 2.5, dmg: 0.17, reach: 9, wave: 6 }), rain(5, 0.5, 5, { delay: 0.75, r: 1.3, dmg: 0.13, style: 'spike' }), volley(6, 0.24, { speed: 10, homing: 1.4, dmg: 0.1, size: 1.1 })],
  },
  {
    ...base, name: 'Genbu', kanji: '玄武', line: 'The island that walks', color: '#6fd8ff', puff: 9, bar: ['#2f5f55', '#a9d8b0'], range: 5, walk: 1.9, radius: 2.4, tough: 2.1, rig: genbu,
    moves: [whirl(3.6, 8, 0.15), rain(5, 0.55, 4, { delay: 0.9, r: 1.7, dmg: 0.12, style: 'geyser' }), pounce(2, 1.4, 0.16, 12)],
  },
  {
    ...base, name: 'Kirin', kanji: '麒麟', line: 'Thunder on four hooves', color: '#ffe15a', puff: 6, bar: ['#176a80', '#ffe28a'], walk: 5, tough: 1.35, rig: kirin,
    moves: [rain(7, 0.36, 3, { delay: 0.65, r: 1.4, dmg: 0.13, style: 'bolt' }), rush(3, 17, 0.14), spiral(5, 7, { speed: 10, dmg: 0.1 })],
  },
  {
    ...base, name: 'Akkoro', kanji: '大蛸', line: 'The crimson lord of the deep', color: '#ff8a7a', eyes: '#ffd447', puff: 3, bar: ['#a82a44', '#ffc0a8'], range: 0, walk: 0, radius: 2, tough: 1.9, rig: akkoro,
    moves: [slam(5, 0.72, { delay: 0.6, r: 1.8, dmg: 0.13, reach: 10, wave: 4.5 }), breath(3, 0.12), spiral(5, 8, { speed: 7.5, dmg: 0.1 })],
  },
];
