import * as THREE from 'three';
import {
  TAU, UP, V, addOutline, clamp, curveSweep, damp, dampV, glsl, groundHeight, loft, loftY, merge, outlineMat, paint, smooth, toon, type Sec,
} from './shared';
import { Tube } from './soft';
import { around, type Style } from './hazards';

/** What the duel needs from whoever holds the gate, Homura included. */
export interface Guardian {
  readonly group: THREE.Group;
  base: THREE.Vector3;
  headPos: THREE.Vector3;
  headVel: THREE.Vector3;
  forward: THREE.Vector3;
  aim: THREE.Vector3;
  speed: number;
  rear: number; lunge: number; droop: number; jaw: number; charge: number; hit: number; gone: number; focus: number;
  route: unknown[];
  step(dt: number): void;
  present(cam: THREE.Vector3): void;
  mouth(out: THREE.Vector3): THREE.Vector3;
  nearest(p: THREE.Vector3, out: THREE.Vector3): number;
  somewhere(out: THREE.Vector3, r: number): THREE.Vector3;
}

/** The stage a boss fights on, provided by the duel. */
export interface Arena {
  centre: THREE.Vector3;
  hero: THREE.Vector3;
  heart: THREE.Vector3;
  hurt(dmg: number, from: THREE.Vector3, knock?: number): void;
  orb(from: THREE.Vector3, dir: THREE.Vector3, o: { speed: number; homing: number; dmg: number; size?: number }): void;
  strike(x: number, z: number, o: { delay: number; r: number; dmg: number; style: Style }): void;
  shock(x: number, z: number, o: { max: number; speed: number; dmg: number }): void;
  breathe(from: THREE.Vector3, to: THREE.Vector3, dt: number): void;
  burst(p: THREE.Vector3, n: number, speed: number, size: number): void;
  dust(p: THREE.Vector3, n: number): void;
  shake(k: number): void;
}

export interface Move { span: number; run(b: Boss, t: number, dt: number, A: Arena): void }

export interface BossSpec {
  name: string;
  kanji: string;
  /** one line for the title card */
  line: string;
  /** element colour, and which puff palette its attacks use */
  color: string;
  puff: number;
  bar: [string, string];
  /** eyes, when they differ from the element */
  eyes?: string;
  /** divides the damage it takes */
  tough: number;
  /** hovering height, 0 for ground dwellers */
  alt: number;
  /** ground it occupies */
  radius: number;
  /** preferred distance to the hero; 0 means it never leaves its spot */
  range: number;
  walk: number;
  moves: Move[];
  rig(b: Boss): (dt: number) => void;
}

/* ------------------------------------------------------------------ */
/* Modelling helpers                                                    */
/* ------------------------------------------------------------------ */

export type Hue = Parameters<typeof paint>[1];
export const lance = (t: number) => Math.pow(Math.max(0, 1 - t), 0.9) * (0.62 + 1.55 * t);

export const ball = (r: number, x: number, y: number, z: number, hue: Hue, sx = 1, sy = 1, sz = 1) =>
  paint(new THREE.SphereGeometry(r, 18, 13).scale(sx, sy, sz).translate(x, y, z), hue);
export const pipe = (pts: THREE.Vector3[], r: (t: number) => number, hue: Hue, seg = 9, n = 14, flat?: (t: number) => number) =>
  paint(curveSweep(pts, n, r, flat ?? r, seg), hue);
export const horn = (pts: THREE.Vector3[], r: number, hue: Hue) => pipe(pts, (t) => r * (1 - t * 0.95), hue, 8, 12);
/** A lock of fur, a feather or a flame: wide in the middle, sharp at the tip. */
export const lock = (pts: THREE.Vector3[], w: number, d: number, hue: Hue) =>
  pipe(pts, (t) => w * lance(t), hue, 6, 9, (t) => d * (1 - t) + 0.006);
export const hull = (s: Sec[], hue: Hue, seg = 22) => paint(loft(s, seg, 3), hue);
export const tower = (s: Sec[], hue: Hue, seg = 22) => paint(loftY(s, seg, 3), hue);
/** Mirror a part-builder over x. */
export const both = (f: (s: number) => THREE.BufferGeometry[]) => [...f(-1), ...f(1)];

const DISSOLVE = /* glsl */ `
  outgoingLight = mix(outgoingLight, vec3(1.15, 1.05, .95), uHit);
  if (uGone > .001) {
    float dn = texture2D(uNoise, vD.xy * .23 + vD.z * .17).r;
    float edge = uGone * 1.15 - .08;
    if (dn < edge) discard;
    outgoingLight += uEl * smoothstep(edge + .09, edge, dn) * 4.;
  }`;
const SWAY = /* glsl */ `{
  float k = uv.y * uv.y;
  float w = sin(uTime * 4.6 + position.x * 2.2 + position.y * 1.7 - uv.y * 2.4);
  transformed += vec3(w * .13, cos(uTime * 3.7 + position.x * 2.4 - uv.y * 2.) * .1, w * .06) * k;
}`;

/** Ink for fur and feathers: it moves with the hair and thins to nothing at the tips. */
const furInk = new Map<string, THREE.Material>();
const inkFor = (width: number, sway: boolean) => {
  const id = `${width}|${sway}`;
  let m = furInk.get(id);
  if (!m) furInk.set(id, (m = outlineMat({ key: 'fur', width, vert: `${sway ? SWAY : ''} inkW = 1. - uv.y * .92;` })));
  return m;
};

const DOWN = V(0, -1, 0);
/** Aim a limb segment (modelled along -Y, front +Z) down `dir`, keeping its front near `fwd`. */
function orient(o: THREE.Object3D, dir: THREE.Vector3, fwd: THREE.Vector3) {
  const y = dir.clone().negate();
  const x = V().crossVectors(y, fwd);
  if (x.lengthSq() < 1e-4) x.set(1, 0, 0);
  x.normalize();
  o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, V().crossVectors(x, y)));
}

/** Two-bone limb in world space. */
export class Limb {
  readonly end = V();
  constructor(public up: THREE.Object3D, public low: THREE.Object3D, private a: number, private b: number) {}
  solve(S: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3, fwd: THREE.Vector3) {
    const d = V().subVectors(target, S);
    const L = clamp(d.length(), Math.abs(this.a - this.b) + 0.05, this.a + this.b - 0.01);
    if (d.lengthSq() < 1e-6) d.copy(DOWN);
    d.normalize();
    const x = (this.a * this.a - this.b * this.b + L * L) / (2 * L);
    const h = Math.sqrt(Math.max(0, this.a * this.a - x * x));
    const q = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    const E = S.clone().addScaledVector(d, x).addScaledVector(q, h);
    this.end.copy(S).addScaledVector(d, L);
    this.up.position.copy(S);
    orient(this.up, V().subVectors(E, S).normalize(), fwd);
    this.low.position.copy(E);
    orient(this.low, V().subVectors(this.end, E).normalize(), fwd);
  }
}

interface LegOpts { hip: THREE.Vector3; rest: THREE.Vector3; pole: THREE.Vector3; group: 0 | 1; stride: number; lift: number }

/** A leg that plants its foot on the ground and steps when the body leaves it behind. */
export class Leg {
  readonly foot = V();
  private from = V();
  private to = V();
  private k = 1;
  private fresh = true;
  constructor(private b: Boss, private hipNode: THREE.Object3D, private limb: Limb, private o: LegOpts) {}
  step(dt: number) {
    const b = this.b;
    const o = this.o;
    const want = b.root.localToWorld(o.rest.clone()).addScaledVector(b.vel, 0.22);
    const air = b.lift > 0.15 || b.tuck > 0.1;
    if (!air) want.y = groundHeight(want.x, want.z);
    if (this.fresh || this.foot.distanceTo(want) > 9) {
      this.fresh = false;
      this.foot.copy(want);
      this.k = 1;
    }
    if (air) {
      const tucked = b.root.localToWorld(o.rest.clone().multiplyScalar(0.75).setY(o.rest.y + 0.7));
      this.foot.lerp(tucked, 1 - Math.exp(-14 * dt));
      this.k = 1;
    } else if (this.k < 1) {
      this.k = Math.min(1, this.k + dt / 0.2);
      this.to.copy(want);
      this.foot.lerpVectors(this.from, this.to, smooth(0, 1, this.k));
      this.foot.y += Math.sin(this.k * Math.PI) * o.lift;
      if (this.k >= 1) b.moving[o.group]--;
    } else if (this.foot.distanceTo(want) > o.stride && b.moving[1 - o.group] <= 0) {
      this.k = 0;
      this.from.copy(this.foot);
      b.moving[o.group]++;
    }
    this.limb.solve(
      this.hipNode.localToWorld(o.hip.clone()), this.foot,
      o.pole.clone().transformDirection(b.root.matrixWorld), b.fwd,
    );
  }
}

export interface CordOpts {
  /** colours: root, tip, belly */
  c: [string, string, string];
  /** where the tip colour begins and ends, belly share, stripe strength */
  mix?: [number, number, number, number];
  bands?: number;
  glow?: number;
  line?: number;
}

/* ------------------------------------------------------------------ */

const wrap = (a: number) => (((a + Math.PI) % TAU) + TAU) % TAU - Math.PI;

export class Boss implements Guardian {
  readonly group = new THREE.Group();
  /** feet of the creature, facing +Z */
  readonly root = new THREE.Group();
  /** everything above the hips */
  readonly body = new THREE.Group();
  head: THREE.Object3D = this.body;
  jawNode: THREE.Object3D | null = null;
  /** muzzle, in head space */
  readonly snout = V(0, 0, 1);

  base = V();
  headPos = V();
  headVel = V();
  forward = V(0, 0, 1);
  aim = V();
  speed = 0;
  rear = 0; lunge = 0; droop = 0; jaw = 0; charge = 0; hit = 0; gone = 0; focus = 1;
  route: unknown[] = [];

  readonly vel = V();
  readonly fwd = V(0, 0, 1);
  yaw = 0;
  lift = 0;
  /** legs pulled in: leaping or spinning */
  tuck = 0;
  spin = 0;
  crouch = 0;
  /** damage dealt by touching it right now */
  hot = 0;
  time = 0;
  /** head turn toward the hero */
  lookX = 0;
  lookY = 0;
  /** pose the current move asks for */
  readonly want = { rear: 0, jaw: 0.05, charge: 0, lunge: 0 };
  /** the limb an attack is using: wind-up, then blow */
  readonly limb = { i: -1, p: V(), wind: 0, swing: 0 };
  readonly moving = [0, 0];
  mark = 0;
  move = 0;
  moveT = 0;
  readonly memo = { a: V(), b: V(), c: V() };

  private flinch = V();
  private lines: THREE.Object3D[] = [];
  private glows: THREE.Object3D[] = [];
  private spheres: { o: THREE.Object3D; p: THREE.Vector3; r: number }[] = [];
  private cords: { tube: Tube; solid: boolean }[] = [];
  private mats: THREE.Material[] = [];
  readonly eye = new THREE.MeshBasicMaterial();
  readonly skin: THREE.Material;
  readonly fur: THREE.Material;
  private uni;
  private tick: (dt: number) => void;
  private strafe = 1;

  constructor(scene: THREE.Scene, readonly spec: BossSpec) {
    this.uni = { uHit: { value: 0 }, uGone: { value: 0 }, uEl: { value: new THREE.Color(spec.color) } };
    const shared = {
      vertexColors: true, uniforms: this.uni,
      vertPars: 'varying vec3 vD;', fragPars: 'uniform float uHit, uGone; uniform vec3 uEl; varying vec3 vD;', fragEnd: DISSOLVE,
    };
    this.skin = toon({ key: 'bossSkin', rim: 0.75, ...shared, vert: 'vD = position;' });
    this.fur = toon({ key: 'bossFur', rim: 0.4, side: THREE.DoubleSide, ...shared, vert: `${SWAY} vD = position;` });
    this.mats.push(this.skin, this.fur, this.eye);
    this.root.add(this.body);
    this.group.add(this.root);
    this.lift = spec.alt;
    this.tick = spec.rig(this);
    scene.add(this.group);
  }

  /* building -------------------------------------------------------- */

  /** A joint with some geometry on it. */
  part(parent: THREE.Object3D, at: THREE.Vector3, geo: THREE.BufferGeometry[], line = 0.03, fur = false) {
    const g = new THREE.Group();
    g.position.copy(at);
    parent.add(g);
    if (geo.length) this.mesh(g, geo, line, fur);
    return g;
  }
  mesh(parent: THREE.Object3D, geo: THREE.BufferGeometry[], line = 0.03, fur: boolean | 'still' = false) {
    const m = new THREE.Mesh(merge(geo), fur === true ? this.fur : this.skin);
    m.castShadow = true;
    m.frustumCulled = false;
    if (line && fur) {
      const ink = new THREE.Mesh(m.geometry, inkFor(line, fur === true));
      ink.frustumCulled = false;
      m.add(ink);
      this.lines.push(ink);
    } else if (line) this.lines.push(addOutline(m, line));
    parent.add(m);
    return m;
  }
  /** Unlit glowing pieces: eyes, embers, runes. */
  glow(parent: THREE.Object3D, geo: THREE.BufferGeometry[], mat: THREE.Material = this.eye) {
    const m = new THREE.Mesh(merge(geo), mat);
    this.glows.push(m);
    parent.add(m);
    return m;
  }
  limbOf(up: THREE.BufferGeometry[], low: THREE.BufferGeometry[], a: number, b: number, line = 0.028) {
    const mk = (g: THREE.BufferGeometry[]) => {
      const o = new THREE.Group();
      this.mesh(o, g, line);
      this.group.add(o);
      return o;
    };
    return new Limb(mk(up), mk(low), a, b);
  }
  sphere(o: THREE.Object3D, x: number, y: number, z: number, r: number) {
    this.spheres.push({ o, p: V(x, y, z), r });
  }
  /** A living rope: tail, neck or tentacle. Fill `C` and `R` every frame. */
  cord(rings: number, o: CordOpts, solid = false, radial = 10) {
    const tube = new Tube(rings, radial);
    const m = o.mix ?? [0.55, 0.95, 0, 0];
    const mat = toon({
      key: 'bossCord', rim: 0.8,
      uniforms: {
        ...this.uni,
        uC0: { value: new THREE.Color(o.c[0]) }, uC1: { value: new THREE.Color(o.c[1]) }, uC2: { value: new THREE.Color(o.c[2]) },
        uMix: { value: new THREE.Vector4(...m) }, uBand: { value: o.bands ?? 0 }, uGlow: { value: o.glow ?? 0 },
      },
      vertPars: 'attribute vec2 aB; varying vec2 vB; varying vec3 vD;',
      vert: 'vB = aB; vD = vec3(aB.x * 9., aB.y * 3., 0.);',
      fragPars: 'uniform float uHit, uGone, uBand, uGlow; uniform vec3 uEl, uC0, uC1, uC2; uniform vec4 uMix; varying vec2 vB; varying vec3 vD;',
      frag: /* glsl */ `
        vec3 cc = mix(uC0, uC1, smoothstep(uMix.x, uMix.y, vB.x + .05 * sin(vB.y * 25.)));
        cc = mix(cc, uC2, smoothstep(-.32, -.42, sin(vB.y * 6.28318)) * uMix.z);
        cc *= 1. - uMix.w * step(.5, fract(vB.x * uBand));
        diffuseColor.rgb = cc;`,
      fragEnd: `outgoingLight += uC1 * uGlow * smoothstep(uMix.x, uMix.y, vB.x);${DISSOLVE}`,
    });
    this.mats.push(mat);
    const mesh = new THREE.Mesh(tube.geo, mat);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    this.lines.push(addOutline(mesh, o.line ?? 0.028));
    this.group.add(mesh);
    this.cords.push({ tube, solid });
    return tube;
  }

  /* motion ----------------------------------------------------------- */

  /** Stand it on its post, facing the arena. */
  station(centre: THREE.Vector3) {
    const p = this.post(centre);
    this.base.copy(p);
    this.vel.set(0, 0, 0);
    this.yaw = 0;
    this.lift = this.spec.alt;
    this.tuck = this.spin = this.crouch = this.hot = 0;
    this.limb.i = -1;
    this.gone = this.droop = this.charge = this.jaw = this.rear = this.lunge = 0;
    this.aim.copy(centre).add(V(0, 1.4, 6));
    this.step(0.016);
  }
  private post(centre: THREE.Vector3) {
    return centre.clone().add(V(0, 0, this.spec.range ? -4.2 : -5.6));
  }

  /** Between attacks: circle the hero at a comfortable distance, or go home. */
  prowl(dt: number, A: Arena, engaged: boolean) {
    this.calm(dt);
    const s = this.spec;
    if (!s.range) return;
    const goal = this.post(A.centre);
    if (engaged) {
      const v = V(this.base.x - A.hero.x, 0, this.base.z - A.hero.z);
      if (v.lengthSq() < 0.01) v.set(0, 0, -1);
      v.normalize().applyAxisAngle(UP, this.strafe * 0.28);
      goal.copy(A.hero).addScaledVector(v, s.range);
      const c = V(goal.x - A.centre.x, 0, goal.z - A.centre.z);
      if (c.length() > 9.5) {
        c.setLength(9.5);
        this.strafe *= Math.random() < dt * 2 ? -1 : 1;
      }
      goal.set(A.centre.x + c.x, 0, A.centre.z + c.z);
    }
    this.walkTo(goal, engaged ? s.walk : s.walk * 0.8, dt);
  }

  walkTo(goal: THREE.Vector3, speed: number, dt: number) {
    const v = V(goal.x - this.base.x, 0, goal.z - this.base.z);
    const d = v.length();
    if (d > 0.01) v.setLength(Math.min(speed, d * 1.8));
    dampV(this.vel, v, 5, dt);
  }

  /** Let every pose drift back to rest. */
  calm(dt: number) {
    const w = this.want;
    w.rear = w.charge = w.lunge = 0;
    w.jaw = 0.05;
    this.hot = 0;
    this.crouch = damp(this.crouch, 0, 8, dt);
    this.tuck = damp(this.tuck, 0, 8, dt);
    this.lift = damp(this.lift, this.spec.alt, 3, dt);
    this.limb.wind = damp(this.limb.wind, 0, 6, dt);
    this.limb.swing = damp(this.limb.swing, 0, 5, dt);
  }

  begin(i: number) {
    this.move = i;
    this.moveT = 0;
    this.mark = 0;
    this.strafe = Math.random() < 0.5 ? -1 : 1;
  }
  /** Runs the current move; true once it is over. */
  run(dt: number, A: Arena) {
    const m = this.spec.moves[this.move];
    this.moveT += dt;
    this.vel.multiplyScalar(Math.exp(-6 * dt));
    m.run(this, this.moveT, dt, A);
    if (this.hot > 0 && this.nearest(A.heart, V()) < 0.75) A.hurt(this.hot, this.base, 9);
    if (this.moveT < m.span) return false;
    this.hot = 0;
    this.limb.i = -1;
    this.gone = 0;
    return true;
  }

  step(dt: number) {
    this.time += dt;
    this.base.addScaledVector(this.vel, dt);
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    const to = V().subVectors(this.aim, this.base);
    const want = Math.atan2(to.x, to.z);
    if (this.spin < 0.05) this.yaw += wrap(want - this.yaw) * (1 - Math.exp(-(this.spec.range ? 5 : 2) * this.focus * dt));
    if (!this.spec.range) this.yaw = clamp(wrap(this.yaw), -0.7, 0.7);
    this.lookX = damp(this.lookX, clamp(wrap(want - this.yaw), -0.8, 0.8), 6, dt);
    const flat = Math.max(1, Math.hypot(to.x, to.z));
    this.lookY = damp(this.lookY, clamp(Math.atan2(this.aim.y - this.headPos.y, flat), -0.9, 0.6), 6, dt);
    this.flinch.addScaledVector(this.headVel, dt * 0.5);
    this.headVel.multiplyScalar(Math.exp(-9 * dt));
    this.flinch.multiplyScalar(Math.exp(-8 * dt));
    this.hit = Math.max(0, this.hit - dt * 7);

    const high = this.lift * (1 - this.droop);
    this.base.y = groundHeight(this.base.x, this.base.z) + high;
    this.root.position.copy(this.base).add(this.flinch);
    this.root.rotation.set(0, this.yaw, 0);
    this.fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.root.updateMatrixWorld(true);
    this.tick(dt);
    this.root.updateMatrixWorld(true);
    this.head.getWorldPosition(this.headPos);
    this.forward.set(0, 0, 1).transformDirection(this.head.matrixWorld);
  }

  present() {
    this.uni.uHit.value = this.hit * 0.3;
    this.uni.uGone.value = this.gone;
    const solid = this.gone < 0.02;
    for (const l of this.lines) l.visible = solid;
    for (const g of this.glows) g.visible = this.gone < 0.45;
    this.eye.color.set(this.spec.eyes ?? this.spec.color).multiplyScalar(1.7 + this.charge * 1.8 - this.droop * 1.1);
    for (const c of this.cords) {
      c.tube.frames();
      c.tube.write();
    }
  }

  mouth(out: THREE.Vector3) {
    return this.head.localToWorld(out.copy(this.snout));
  }

  nearest(p: THREE.Vector3, out: THREE.Vector3) {
    let best = 1e9;
    const q = V();
    for (const s of this.spheres) {
      s.o.localToWorld(q.copy(s.p));
      const d = q.distanceTo(p) - s.r;
      if (d < best) { best = d; out.copy(q); }
    }
    for (const c of this.cords) {
      if (!c.solid) continue;
      for (let i = 0; i < c.tube.rings; i += 2) {
        const d = c.tube.C[i].distanceTo(p) - c.tube.R[i];
        if (d < best) { best = d; out.copy(c.tube.C[i]); }
      }
    }
    return best;
  }

  somewhere(out: THREE.Vector3, r: number) {
    const s = this.spheres[Math.min(this.spheres.length - 1, Math.floor(clamp(r) * this.spheres.length))];
    s.o.localToWorld(out.copy(s.p));
    const a = Math.random() * TAU;
    return out.add(V(Math.cos(a) * s.r, (Math.random() - 0.3) * s.r, Math.sin(a) * s.r));
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.mats.forEach((m) => m.dispose());
  }
}

/* ------------------------------------------------------------------ */
/* Moves. Every boss is assembled from three of these, tuned apart.     */
/* ------------------------------------------------------------------ */

/** Keep a point inside the shrine clearing. */
function hold(p: THREE.Vector3, c: THREE.Vector3, r = 11) {
  const x = p.x - c.x;
  const z = p.z - c.z;
  const k = Math.min(1, r / Math.max(0.01, Math.hypot(x, z)));
  p.x = c.x + x * k;
  p.z = c.z + z * k;
}

/** Projectiles one after another. They can be cut back at the thrower. */
export const volley = (n: number, gap: number, o: { speed: number; homing: number; dmg: number; spread?: number; size?: number }, from?: (b: Boss, i: number) => THREE.Vector3): Move => ({
  span: 0.7 + n * gap + 0.6,
  run(b, t, _dt, A) {
    const u = (t - 0.7) / gap;
    const live = u >= 0 && u < n;
    b.want.rear = t < 0.7 ? smooth(0, 0.5, t) * 0.6 : 0.15;
    b.want.charge = t < 0.7 ? smooth(0.1, 0.65, t) : live ? 0.7 : 0;
    b.want.jaw = live ? 0.9 : 0.1;
    while (live && b.mark <= u && b.mark < n) {
      const p = from ? from(b, b.mark) : b.mouth(V());
      const d = V().subVectors(A.heart, p).normalize();
      const s = o.spread ?? 0;
      if (s) d.applyAxisAngle(UP, (b.mark - (n - 1) / 2) * s);
      A.orb(p, d, o);
      b.mark++;
    }
  },
});

/** Leap onto the hero; every landing sends out a wave to jump. */
export const pounce = (times: number, height: number, dmg: number, wave = 7): Move => ({
  span: times * 1.35 + 0.35,
  run(b, t, _dt, A) {
    const i = Math.min(times - 1, Math.floor(t / 1.35));
    const u = t - i * 1.35;
    b.crouch = u < 0.45 ? smooth(0, 0.35, u) : u > 1.05 ? 1 - smooth(1.05, 1.3, u) : 0;
    b.want.charge = u < 0.45 ? smooth(0, 0.45, u) : 0;
    if (u >= 0.45 && u < 1.05) {
      if (b.mark === i * 2) {
        b.mark++;
        b.memo.a.copy(b.base);
        b.memo.b.copy(A.hero);
        hold(b.memo.b, A.centre, 9.5);
      }
      const k = (u - 0.45) / 0.6;
      b.vel.set(0, 0, 0);
      b.base.x = b.memo.a.x + (b.memo.b.x - b.memo.a.x) * k;
      b.base.z = b.memo.a.z + (b.memo.b.z - b.memo.a.z) * k;
      b.lift = b.spec.alt * (1 - k) + 4 * height * k * (1 - k);
      b.tuck = 1;
      b.want.jaw = 1;
      b.hot = k > 0.55 ? dmg : 0;
    } else if (u >= 1.05) {
      b.tuck = 0;
      b.hot = 0;
      if (b.mark === i * 2 + 1) {
        b.mark++;
        b.lift = 0;
        A.shock(b.base.x, b.base.z, { max: wave, speed: 11, dmg: dmg * 0.7 });
        A.dust(b.base, 16);
        A.shake(0.16);
      }
    }
  },
});

/** Lower the head, mark a line, and run it. */
export const rush = (times: number, speed: number, dmg: number): Move => ({
  span: times * 1.45 + 0.3,
  run(b, t, dt, A) {
    const i = Math.min(times - 1, Math.floor(t / 1.45));
    const u = t - i * 1.45;
    if (u < 0.6) {
      b.crouch = smooth(0, 0.4, u);
      b.want.charge = smooth(0, 0.6, u);
      b.want.lunge = 0.3;
      b.memo.a.subVectors(A.hero, b.base).setY(0).normalize();
      b.hot = 0;
      if (u < dt * 2) A.dust(b.base, 5);
    } else if (u < 1.2) {
      b.crouch = 0.4;
      b.want.lunge = 1;
      b.want.jaw = 0.8;
      b.focus = 0;
      b.vel.copy(b.memo.a).multiplyScalar(speed);
      b.hot = dmg;
      if (Math.random() < dt * 40) A.dust(b.base, 1);
      const r = V().subVectors(b.base, A.centre).setY(0);
      if (r.length() > 11.5 && r.dot(b.memo.a) > 0) b.vel.set(0, 0, 0);
    } else b.hot = 0;
  },
});

/** A big limb comes down on a marked spot, then the ground answers. */
export const slam = (n: number, gap: number, o: { delay: number; r: number; dmg: number; reach: number; wave?: number; style?: Style }): Move => ({
  span: n * gap + 0.6,
  run(b, t, _dt, A) {
    const i = Math.min(n - 1, Math.floor(t / gap));
    const u = t - i * gap;
    const L = b.limb;
    if (b.mark === i * 2) {
      b.mark++;
      L.i = i;
      const v = V().subVectors(A.hero, b.base).setY(0);
      if (v.length() > o.reach) v.setLength(o.reach);
      if (v.length() < 1.6) v.setLength(1.6);
      L.p.copy(b.base).add(v);
      L.p.y = groundHeight(L.p.x, L.p.z);
      A.strike(L.p.x, L.p.z, { delay: o.delay, r: o.r, dmg: o.dmg, style: o.style ?? 'slam' });
    }
    L.wind = smooth(0, o.delay * 0.7, u) * (1 - smooth(o.delay - 0.1, o.delay, u));
    L.swing = smooth(o.delay - 0.12, o.delay, u) * (1 - smooth(gap * 0.8, gap, u));
    b.want.rear = L.wind * 0.5;
    b.want.lunge = L.swing * 0.6;
    b.want.jaw = L.wind;
    if (u >= o.delay && b.mark === i * 2 + 1) {
      b.mark++;
      A.shake(0.2);
      A.dust(L.p, 14);
      if (o.wave) A.shock(L.p.x, L.p.z, { max: o.wave, speed: 10, dmg: o.dmg * 0.6 });
    }
  },
});

/** Marked circles across the clearing; the first of each beat is always on the hero. */
export const rain = (beats: number, gap: number, per: number, o: { delay: number; r: number; dmg: number; style: Style }): Move => ({
  span: 0.6 + beats * gap + o.delay * 0.6,
  run(b, t, _dt, A) {
    const u = (t - 0.5) / gap;
    b.want.rear = smooth(0, 0.5, t) * 0.8;
    b.want.charge = 0.5 + 0.5 * Math.sin(t * 9);
    b.want.jaw = 0.7;
    if (u < 0 || b.mark > u || b.mark >= beats) return;
    b.mark++;
    A.strike(A.hero.x, A.hero.z, o);
    for (let k = 1; k < per; k++) {
      const [x, z] = around(7.5);
      const p = V(A.hero.x + x, 0, A.hero.z + z);
      hold(p, A.centre, 12);
      A.strike(p.x, p.z, o);
    }
  },
});

/** A stream from the mouth that follows the hero, slower than he can run. */
export const breath = (span = 2.9, dmg = 0.12): Move => ({
  span,
  run(b, t, dt, A) {
    const p = b.memo.c;
    if (t < 0.75) {
      b.want.rear = smooth(0, 0.5, t);
      b.want.charge = smooth(0.1, 0.7, t);
      p.copy(A.heart);
      return;
    }
    if (t > span - 0.4) { b.want.jaw = 0.1; b.want.charge = 0; return; }
    b.want.rear = 0;
    b.want.lunge = 0.3;
    b.want.jaw = b.want.charge = 1;
    const to = V().subVectors(A.heart, p);
    const far = to.length();
    if (far > 0.01) p.addScaledVector(to, Math.min(1, (5.2 * dt) / far));
    p.y = damp(p.y, groundHeight(p.x, p.z) + 0.5, 6, dt);
    A.breathe(b.mouth(V()), p, dt);
    if (t > 1.05 && far < 1.7 && A.hero.y < groundHeight(A.hero.x, A.hero.z) + 1.4) A.hurt(dmg, p);
  },
});

/** Orbs thrown outward in turning arms. */
export const spiral = (waves: number, per: number, o: { speed: number; dmg: number }): Move => ({
  span: 0.8 + waves * 0.42 + 0.5,
  run(b, t, _dt, A) {
    b.want.charge = 1;
    b.want.rear = 0.4;
    const u = (t - 0.8) / 0.42;
    if (u < 0 || b.mark > u || b.mark >= waves) return;
    const c = V(b.base.x, groundHeight(b.base.x, b.base.z) + 1.5, b.base.z);
    for (let k = 0; k < per; k++) {
      const a = (k / per) * TAU + b.mark * 0.45;
      const d = V(Math.sin(a), 0, Math.cos(a));
      A.orb(c.clone().addScaledVector(d, b.spec.radius + 0.6), d, { ...o, homing: 0 });
    }
    A.burst(c, 8, 5, 1.2);
    b.mark++;
  },
});

/** Vanish into its own element and step out behind the hero. */
export const blink = (times: number, dmg: number): Move => ({
  span: times * 1.5 + 0.2,
  run(b, t, _dt, A) {
    const i = Math.min(times - 1, Math.floor(t / 1.5));
    const u = t - i * 1.5;
    b.gone = u < 0.4 ? smooth(0.05, 0.4, u) : 1 - smooth(0.45, 0.8, u);
    if (u < 0.4) return;
    if (b.mark === i * 2) {
      b.mark++;
      A.burst(b.base.clone().add(V(0, 1.8, 0)), 16, 6, 1.7);
      const v = V().subVectors(A.hero, b.base).setY(0).normalize();
      b.base.copy(A.hero).addScaledVector(v, b.spec.radius + 2);
      hold(b.base, A.centre, 10);
      b.yaw = Math.atan2(A.hero.x - b.base.x, A.hero.z - b.base.z);
      A.burst(b.base.clone().add(V(0, 1.8, 0)), 16, 6, 1.7);
      A.strike(A.hero.x, A.hero.z, { delay: 0.62, r: 2, dmg, style: 'slam' });
    }
    b.crouch = smooth(0.45, 0.8, u) * (1 - smooth(0.95, 1.05, u));
    b.want.lunge = smooth(0.95, 1.05, u) * (1 - smooth(1.25, 1.5, u));
    b.want.jaw = b.want.lunge;
  },
});

/** Fold the wings and pass low over the hero. */
export const swoop = (times: number, dmg: number): Move => ({
  span: times * 1.9 + 0.2,
  run(b, t, dt, A) {
    const i = Math.min(times - 1, Math.floor(t / 1.9));
    const u = t - i * 1.9;
    if (u < 0.55) {
      b.lift = damp(b.lift, b.spec.alt + 1.4, 5, dt);
      b.want.charge = smooth(0, 0.5, u);
      b.want.rear = 0.7;
      b.memo.a.copy(b.base);
      b.memo.b.copy(A.hero);
      return;
    }
    const k = clamp((u - 0.55) / 0.95);
    const far = V().subVectors(b.memo.b, b.memo.a).setY(0);
    const end = b.memo.b.clone().addScaledVector(far.normalize(), 8);
    hold(end, A.centre, 11);
    const a = 1 - k;
    b.focus = k < 0.7 ? 0.1 : 1;
    b.vel.set(0, 0, 0);
    // a quadratic through the hero at the halfway mark
    const cx = 2 * b.memo.b.x - (b.memo.a.x + end.x) / 2;
    const cz = 2 * b.memo.b.z - (b.memo.a.z + end.z) / 2;
    b.base.x = a * a * b.memo.a.x + 2 * a * k * cx + k * k * end.x;
    b.base.z = a * a * b.memo.a.z + 2 * a * k * cz + k * k * end.z;
    b.lift = 0.5 + (b.spec.alt + 0.9) * Math.pow(Math.abs(2 * k - 1), 1.7);
    b.want.lunge = 1;
    b.want.jaw = 0.8;
    b.hot = k > 0.2 && k < 0.85 ? dmg : 0;
    if (b.lift < 2 && Math.random() < dt * 50) A.dust(V(b.base.x, groundHeight(b.base.x, b.base.z), b.base.z), 1);
  },
});

/** Pull in and spin after the hero like a top. */
export const whirl = (span: number, speed: number, dmg: number): Move => ({
  span,
  run(b, t, dt, A) {
    const on = smooth(0.3, 0.8, t) * (1 - smooth(span - 0.6, span - 0.1, t));
    b.tuck = on;
    b.spin = on;
    b.yaw += on * 17 * dt;
    b.hot = on > 0.8 ? dmg : 0;
    const v = V().subVectors(A.hero, b.base).setY(0);
    if (v.lengthSq() > 0.01) v.setLength(speed * on);
    dampV(b.vel, v, 1.6, dt);
    if (on > 0.5 && Math.random() < dt * 45) A.dust(b.base, 1);
    if (on > 0.5) A.shake(0.03);
  },
});

export { glsl };
