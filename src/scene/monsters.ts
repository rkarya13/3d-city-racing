import * as THREE from 'three';
import { TAU, V, WATER, biomeAt, groundHeight, hash, pathDist, waterDepth, type BiomeId } from './shared';
import { SPECIES, buildModel, type Model, type SpeciesId } from './species';

/** A den is one warden's territory: the grid square it lands in. */
export const DEN = 240;
/** A cleared den stays empty for this many seconds. */
const CLEAR_TIME = 150;
/** Hard cap on living beasts. */
export const MAX_BEASTS = 26;

const wrap = (a: number) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
const turn = (a: number, b: number, k: number) => a + wrap(b - a) * k;

export interface Contact { dmg: number; from: THREE.Vector3 }
export interface BeastEvents {
  kill(p: THREE.Vector3, id: SpeciesId, warden: boolean): void;
  hit(p: THREE.Vector3): void;
}
export interface DenInfo { name: string; biome: BiomeId; dist: number; cleared: boolean; x: number; z: number }
export interface Den { x: number; z: number; id: SpeciesId; pal: number; biome: BiomeId }

const denCache = new Map<string, Den | null>();

/** Is there standing water within `R` metres of a point? */
function waterWithin(x: number, z: number, R: number) {
  for (let r = 8; r <= R; r += 6) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU;
      if (waterDepth(x + Math.cos(a) * r, z + Math.sin(a) * r) > 0.6) return true;
    }
  }
  return false;
}

/** A spot in water near a den, for swimmers to start in. */
function waterSpot(x: number, z: number): [number, number] | null {
  for (let r = 6; r <= 46; r += 8) {
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * TAU + r;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (waterDepth(px, pz) > 0.7) return [px, pz];
    }
  }
  return null;
}

type State = 'roam' | 'chase' | 'charge' | 'cool' | 'dive' | 'climb';

interface Beast {
  id: SpeciesId;
  den: string;
  warden: boolean;
  m: Model;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  hx: number;
  hz: number;
  state: State;
  t: number;
  cd: number;
  stun: number;
  push: THREE.Vector3;
  bite: number;
  stride: number;
  speed: number;
  ph: number;
  wait: number;
  walking: boolean;
  gx: number;
  gz: number;
  alt: number;
  ang: number;
}

export class Beasts {
  readonly group = new THREE.Group();
  /** pushes a body out of trunks and stones; the engine connects it to the world */
  solid: (p: THREE.Vector3, r: number) => void = () => {};
  private list: Beast[] = [];
  private dens = new Set<string>();
  private cleared = new Map<string, number>();
  private clock = 0;
  private poll = 0;

  constructor(scene: THREE.Scene, private ev: BeastEvents) {
    scene.add(this.group);
  }

  get population() {
    return this.list.length;
  }

  /** The den of grid square (i, j), or null. Deterministic, so every visit finds the same one. */
  static denAt(i: number, j: number): Den | null {
    const key = `${i},${j}`;
    const cached = denCache.get(key);
    if (cached !== undefined) return cached;
    let den: Den | null = null;
    if (hash(i, j, 80) >= 0.42) {
      const x = (i + 0.28 + 0.44 * hash(i, j, 81)) * DEN;
      const z = (j + 0.28 + 0.44 * hash(i, j, 82)) * DEN;
      const b = biomeAt(x, z);
      if (b.roster.length && groundHeight(x, z) > WATER + 0.6 && pathDist(x, z) > 9) {
        let id = b.roster[Math.floor(hash(i, j, 83) * b.roster.length)] as SpeciesId;
        if (SPECIES[id].arch === 'swim' && !waterWithin(x, z, 46)) {
          id = (b.roster.find((k) => SPECIES[k as SpeciesId].arch !== 'swim') ?? id) as SpeciesId;
        }
        den = { x, z, id, pal: Math.floor(hash(i, j, 84) * SPECIES[id].palettes.length), biome: b.id };
      }
    }
    denCache.set(key, den);
    return den;
  }

  /** Wake the dens near the player before the first frame. */
  prime(hero: THREE.Vector3) {
    this.sweep(hero);
  }

  /** Advance every beast; returns the bites that landed on Ren this frame. */
  tick(dt: number, hero: THREE.Vector3): Contact[] {
    this.clock += dt;
    this.poll -= dt;
    if (this.poll <= 0) {
      this.poll = 0.7;
      this.sweep(hero);
    }
    const out: Contact[] = [];
    for (const b of [...this.list]) {
      b.cd = Math.max(0, b.cd - dt);
      this.brain(b, dt, hero, out);
      this.animate(b, dt);
    }
    return out;
  }

  /** A blade swept in front of `p`: everything it reaches is hurt, and the fallen are removed. */
  strike(p: THREE.Vector3, fwd: THREE.Vector3, reach: number, dmg: number) {
    for (const b of [...this.list]) {
      const size = SPECIES[b.id].size * (b.warden ? 1.2 : 1);
      const dx = b.x - p.x;
      const dz = b.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > reach + size * 0.5) continue;
      if (d > 1.1 && (dx * fwd.x + dz * fwd.z) / d < 0.15) continue;
      const cy = b.y + size * 0.6;
      if (Math.abs(cy - p.y) > size * 1.2 + 1.2) continue;
      b.hp -= dmg;
      const q = V(b.x, cy, b.z);
      if (b.hp <= 0) {
        this.drop(b);
        this.ev.kill(q, b.id, b.warden);
      } else {
        this.ev.hit(q);
        this.provoke(b, dx, dz);
      }
    }
  }

  /** The den nearest the player, for the HUD. */
  near(hero: THREE.Vector3): DenInfo | null {
    let best: DenInfo | null = null;
    const ci = Math.floor(hero.x / DEN);
    const cj = Math.floor(hero.z / DEN);
    for (let j = -2; j <= 2; j++) {
      for (let i = -2; i <= 2; i++) {
        const den = Beasts.denAt(ci + i, cj + j);
        if (!den) continue;
        const dist = Math.hypot(den.x - hero.x, den.z - hero.z);
        if (dist > 220) continue;
        const info: DenInfo = { name: SPECIES[den.id].warden, biome: den.biome, dist, cleared: this.cleared.has(`${ci + i},${cj + j}`), x: den.x, z: den.z };
        if (!best || (best.cleared && !info.cleared) || (info.cleared === best.cleared && dist < best.dist)) best = info;
      }
    }
    return best;
  }

  private spawn(key: string, id: SpeciesId, pal: number, x: number, z: number, warden: boolean) {
    const s = SPECIES[id];
    let px = x;
    let pz = z;
    if (s.arch === 'swim') {
      const w = waterSpot(x, z);
      if (!w) return;
      px = w[0];
      pz = w[1];
    }
    const m = buildModel(id, pal, warden ? 1.2 : 0.8 + Math.random() * 0.15);
    this.group.add(m.root);
    const alt = s.arch === 'fly' ? 11 + Math.random() * 3 : 0;
    this.list.push({
      id, den: key, warden, m,
      x: px,
      y: s.arch === 'swim' ? WATER + 0.02 : groundHeight(px, pz) + alt,
      z: pz,
      yaw: Math.random() * TAU,
      hp: warden ? s.hp * 2.2 : s.hp,
      hx: px,
      hz: pz,
      state: 'roam', t: 0, cd: 0, stun: 0, push: V(), bite: 0,
      stride: Math.random() * 9, speed: 0, ph: Math.random() * 9,
      wait: Math.random() * 3, walking: false, gx: px, gz: pz,
      alt, ang: Math.random() * TAU,
    });
  }

  /** A warden in the middle of its den, with a small pack around it. */
  private raise(key: string, den: Den) {
    this.spawn(key, den.id, den.pal, den.x, den.z, true);
    const pack = SPECIES[den.id].arch === 'fly' ? 2 : 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < pack; i++) {
      const a = Math.random() * TAU;
      const r = 5 + Math.random() * 7;
      this.spawn(key, den.id, den.pal, den.x + Math.cos(a) * r, den.z + Math.sin(a) * r, false);
    }
    this.dens.add(key);
  }

  /** Wake dens near the player, and fold away the ones they have left behind. */
  private sweep(hero: THREE.Vector3) {
    const ci = Math.floor(hero.x / DEN);
    const cj = Math.floor(hero.z / DEN);
    for (let j = -2; j <= 2; j++) {
      for (let i = -2; i <= 2; i++) {
        const key = `${ci + i},${cj + j}`;
        if (this.dens.has(key)) continue;
        const back = this.cleared.get(key);
        if (back !== undefined) {
          if (this.clock - back < CLEAR_TIME) continue;
          this.cleared.delete(key);
        }
        const den = Beasts.denAt(ci + i, cj + j);
        if (!den || Math.hypot(den.x - hero.x, den.z - hero.z) > 165) continue;
        if (this.list.length + 5 > MAX_BEASTS) continue;
        this.raise(key, den);
      }
    }
    for (const key of [...this.dens]) {
      const [i, j] = key.split(',').map(Number);
      const den = Beasts.denAt(i, j);
      if (!this.list.some((b) => b.den === key)) {
        this.dens.delete(key);
        if (den) this.cleared.set(key, this.clock);
      } else if (den && Math.hypot(den.x - hero.x, den.z - hero.z) > 300) {
        for (const b of this.list.filter((q) => q.den === key)) this.drop(b);
        this.dens.delete(key);
      }
    }
  }

  private drop(b: Beast) {
    this.group.remove(b.m.root);
    const i = this.list.indexOf(b);
    if (i >= 0) this.list.splice(i, 1);
  }

  private set(b: Beast, state: State) {
    b.state = state;
    b.t = 0;
  }

  /** A hit wakes the beast: grazers charge, hunters give chase, swimmers and fliers turn on the attacker. */
  private provoke(b: Beast, dx: number, dz: number) {
    const a = SPECIES[b.id].arch;
    this.set(b, a === 'graze' ? 'charge' : a === 'fly' ? 'dive' : 'chase');
    b.yaw = Math.atan2(-dx, -dz);
    if (!b.warden) {
      b.stun = 0.35;
      b.push.set(dx, 0, dz).normalize().multiplyScalar(2);
    }
  }

  private brain(b: Beast, dt: number, hero: THREE.Vector3, out: Contact[]) {
    const s = SPECIES[b.id];
    const size = s.size * (b.warden ? 1.2 : 1);
    const dx = hero.x - b.x;
    const dz = hero.z - b.z;
    const d = Math.hypot(dx, dz);
    const reach = size * 0.55 + 0.9;
    b.t += dt;
    if (b.stun > 0) {
      b.stun -= dt;
      this.go(b, b.push.x, b.push.z, 3, dt, 'land');
      b.push.multiplyScalar(Math.exp(-6 * dt));
      this.settle(b, size);
      return;
    }
    const bite = () => {
      if (b.cd > 0 || d > reach) return;
      b.cd = 1.4;
      b.bite = 0.5;
      out.push({ dmg: s.bite * (b.warden ? 1.4 : 1), from: V(b.x, b.y + size * 0.5, b.z) });
    };
    const home = Math.hypot(b.x - b.hx, b.z - b.hz);
    switch (s.arch) {
      case 'hunt':
        if (b.state === 'chase' && home > s.sight * 3 + 18) this.set(b, 'roam');
        if (b.state === 'chase' || (b.state === 'roam' && d < s.sight)) {
          if (b.state !== 'chase') this.set(b, 'chase');
          this.go(b, dx, dz, s.run * (b.warden ? 1.1 : 1), dt, 'land');
          bite();
          if (d > s.sight * 1.8) this.set(b, 'roam');
        } else this.roam(b, dt, s.speed, b.warden ? 14 : 22, 'land');
        break;
      case 'graze':
        if (b.state === 'charge') {
          this.go(b, dx, dz, s.run * 1.2, dt, 'land');
          bite();
          if (b.t > 2.6) this.set(b, 'cool');
        } else if (b.state === 'cool') {
          this.go(b, b.hx - b.x, b.hz - b.z, s.speed, dt, 'land');
          if (b.t > 3.2) this.set(b, 'roam');
        } else if (d < 6 && d > 0.01 && b.cd <= 0) this.set(b, 'charge');
        else this.roam(b, dt, s.speed, 16, 'land');
        break;
      case 'swim': {
        const ashore = waterDepth(hero.x, hero.z) < 0.4;
        if (b.state === 'chase') {
          this.go(b, dx, dz, s.run, dt, 'water');
          bite();
          if (b.t > 3 || d > s.sight * 1.6) this.set(b, 'roam');
        } else {
          if (ashore && d < s.sight && b.cd <= 0 && Math.random() < dt * 0.5) this.set(b, 'chase');
          this.roam(b, dt, s.speed, 14, 'water');
        }
        break;
      }
      case 'fly': {
        const base = groundHeight(b.hx, b.hz) + b.alt;
        if (b.state === 'dive') {
          const ty = groundHeight(hero.x, hero.z) + 1.8;
          const vx = hero.x - b.x;
          const vy = ty - b.y;
          const vz = hero.z - b.z;
          const l = Math.hypot(vx, vy, vz) || 1;
          const step = Math.min(l, 14 * dt);
          b.yaw = turn(b.yaw, Math.atan2(vx, vz), Math.min(1, dt * 4));
          b.x += (vx / l) * step;
          b.y += (vy / l) * step;
          b.z += (vz / l) * step;
          b.speed = 14;
          bite();
          if (d < reach * 1.3 || b.t > 4) this.set(b, 'climb');
        } else {
          b.ang += dt * 0.35;
          this.go(b, b.hx + Math.cos(b.ang) * 18 - b.x, b.hz + Math.sin(b.ang) * 18 - b.z, 9, dt, 'air');
          b.y += (base + Math.sin(b.ph * 1.3) * 0.7 - b.y) * Math.min(1, dt * 1.5);
          if (b.state === 'climb' && b.t > 2) this.set(b, 'roam');
          if (b.state === 'roam' && d < s.sight && b.cd <= 0 && Math.random() < dt * 0.35) this.set(b, 'dive');
        }
        break;
      }
    }
    if (s.arch === 'hunt' || s.arch === 'graze') b.y = groundHeight(b.x, b.z);
    if (s.arch === 'swim') b.y = WATER + 0.02;
    if (s.arch !== 'fly') this.settle(b, size);
    b.ph += dt;
  }

  /** Keep bodies out of trunks and stones. */
  private settle(b: Beast, size: number) {
    const q = V(b.x, 0, b.z);
    this.solid(q, size * 0.35);
    b.x = q.x;
    b.z = q.z;
  }

  private roam(b: Beast, dt: number, speed: number, radius: number, mode: 'land' | 'water') {
    if (!b.walking) {
      b.speed = 0;
      b.wait -= dt;
      if (b.wait > 0) return;
      const a = Math.random() * TAU;
      const r = Math.sqrt(Math.random()) * radius;
      b.gx = b.hx + Math.cos(a) * r;
      b.gz = b.hz + Math.sin(a) * r;
      b.walking = true;
    }
    const vx = b.gx - b.x;
    const vz = b.gz - b.z;
    if (Math.hypot(vx, vz) < 0.6) {
      b.walking = false;
      b.wait = 1.5 + Math.random() * 3.5;
      b.speed = 0;
      return;
    }
    if (!this.go(b, vx, vz, speed, dt, mode)) {
      b.walking = false;
      b.wait = 0.6;
    }
  }

  /** Turn toward a direction and step, unless the ground refuses. */
  private go(b: Beast, vx: number, vz: number, speed: number, dt: number, mode: 'land' | 'water' | 'air') {
    const l = Math.hypot(vx, vz);
    b.speed = 0;
    if (l < 1e-4) return false;
    b.yaw = turn(b.yaw, Math.atan2(vx, vz), Math.min(1, dt * 7));
    const step = Math.min(l, speed * dt);
    const nx = b.x + (vx / l) * step;
    const nz = b.z + (vz / l) * step;
    if (mode === 'land' && waterDepth(nx, nz) > 0.3) return false;
    if (mode === 'water' && waterDepth(nx, nz) < 0.5) return false;
    b.x = nx;
    b.z = nz;
    b.speed = step / Math.max(dt, 1e-4);
    b.stride += step * 2.4;
    return true;
  }

  private animate(b: Beast, dt: number) {
    const s = SPECIES[b.id];
    const m = b.m;
    const k = Math.min(1, b.speed / Math.max(0.5, s.speed));
    const bob = Math.abs(Math.sin(b.stride * 1.6)) * 0.05 * k;
    m.root.position.set(b.x, b.y + bob, b.z);
    m.root.rotation.set(0, b.yaw, s.arch === 'swim' ? Math.sin(b.ph * 3) * 0.05 : 0, 'YXZ');
    for (const L of m.legs) L.g.rotation.x = Math.sin(b.stride * 1.6 + L.ph) * L.amp * k;
    if (m.head) m.head.rotation.x = Math.sin(b.stride * 0.8) * 0.05 * k - (b.bite > 0 ? 0.3 : 0);
    if (m.jaw) m.jaw.rotation.x = b.bite > 0 ? 0.55 : 0.05 + 0.04 * Math.sin(b.ph * 2.2);
    if (m.tail) m.tail.rotation.y = Math.sin(b.ph * 1.6 + b.hx) * 0.3;
    for (const w of m.wings) w.g.rotation.z = w.side * (0.25 + 0.7 * Math.sin(b.ph * 6));
    b.bite = Math.max(0, b.bite - dt);
  }
}
