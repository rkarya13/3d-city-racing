import * as THREE from 'three';
import { ARENA_R, TAU, U, UP, V, VILLAGE, WATER, cellOf, waterDepth, clamp, damp, dampV, groundHeight, lerp, roadDist, roadFrom, roadParam, roadPoint, siteAt, siteNear, smooth, THRONES, type Road, type Site } from './shared';
import { makeLens } from './post';
import { Dragon, type Waypoint } from './dragon';
import { Boss, type Arena, type Guardian } from './boss';
import { GUARDIANS } from './guardians';
import { Hazards } from './hazards';
import { Hero, type ClipName } from './hero';
import { Beasts } from './monsters';
import { AZURE, Crescents, DUST, FIRE, Ghosts, Marks, Puffs, SOOT, Seal, Sparks, Streak, Wyrm, buildAmbient, type Crescent } from './fx';

export type Action = 'slash' | 'dash' | 'leap' | 'art';
export interface DuelHud {
  hero: number;
  dragon: number;
  spirit: number;
  auto: boolean;
  /** true while a dragon is fighting */
  engaged: boolean;
  name: string;
  kanji: string;
  /** which guardians have fallen, by number; ten is Homura */
  beaten: number[];
  /** health bar colours */
  bar: [string, string];
  swimming: boolean;
  /** nearest shrine still guarded */
  way: { name: string; dist: number; x: number; z: number } | null;
}
export interface DuelEvent { type: 'art' | 'slain' | 'fallen' | 'deflect' | 'meet' | 'leave'; name: string; kanji: string; note: string }

type HeroState = 'free' | 'swim' | 'slash' | 'dash' | 'crouch' | 'rise' | 'cut' | 'fall' | 'land' | 'charge' | 'release' | 'hurt' | 'down' | 'cheer';
type DragonState = 'hover' | 'act' | 'roar' | 'breath' | 'volley' | 'dive' | 'stagger' | 'dying' | 'gone' | 'arrive';

const AZ = '#4fc8ff';
/** The last fight. He takes the next gate once the ten have fallen. */
export const HOMURA = 10;
const LAST = { name: 'Homura', kanji: '焔龍', line: 'The flame dragon, last of the guardians', bar: ['#c4202f', '#ffb648'] as [string, string] };
const face = (k: number) => (k === HOMURA ? LAST : GUARDIANS[k]);
const SAVE = 'azure-hunt';
/** shrine spacing, metres (shared.CELL) */
const CELL_ = 160;
const EM = '#ff7a2a';
const rnd = Math.random;
/** How close the player must come to wake a dragon, and how far to walk before it lets go. */
const WAKE = 19;
const RELEASE = 36;
/* Ren starts in the village clearing, on the north rim, facing the demon forest. */
const HOME = V(VILLAGE.x + 5.5, 0, VILLAGE.z + 42);

/** Perches sit around the gate; each has an approach that points the dragon at the arena. */
const PERCH = [
  { p: V(3.5, 5.5, -4.6), via: V(8.4, 8.8, -11.5) },
  { p: V(-4.4, 5.9, -5.4), via: V(-8.8, 9.4, -12) },
  { p: V(0.8, 6.5, -7), via: V(3.4, 10.6, -15) },
];

/** A dragon at rest, wound around its gate. */
const COIL = [
  V(3.5, 5.5, -4.6), V(5.8, 6.6, -7.4), V(5.0, 9.4, -10.8), V(0.4, 10.6, -12), V(-4.4, 8.8, -11), V(-6.4, 5.6, -8.8),
  V(-4.6, 3.4, -7.2), V(-1.6, 3.2, -8), V(1.2, 4.2, -10.4), V(4, 4, -12.6),
];

interface Ball {
  p: THREE.Vector3; v: THREE.Vector3; t: number; mine: boolean; on: boolean; mesh: THREE.Mesh;
  speed: number; homing: number; dmg: number; size: number; kind: number; color: string;
}

const turn = (a: number, b: number, k: number, dt: number) => {
  const d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
  return a + d * (1 - Math.exp(-k * dt));
};

export class Duel {
  auto = false;
  sprint = false;
  /** where the player is looking; `fp` means attacks follow the crosshair */
  readonly look = { fp: false, dir: V(0, 0, -1) };
  collide: (p: THREE.Vector3) => void = () => {};
  engaged = true;
  /** the shrine whose dragon is on stage, and its position */
  private site: Site = siteAt(0, 0)!;
  private S = V();
  /** guardians beaten in this hunt, kept between visits */
  private beaten = new Set<number>();
  /** hunts finished; each one makes the guardians tougher */
  private cycle = 0;
  /** who is on stage: 0..9, or HOMURA */
  private who = 0;
  private boss: Boss | null = null;
  private next: Site | null = null;
  private scan = 0;
  private wake = 0;
  flashes = true;
  /** 0..1 fright for forest spirits and wind */
  alarm = 0;
  shake = 0;
  readonly wish = V();
  readonly lens = makeLens();
  readonly hero: Hero;
  private readonly homura: Dragon;
  private readonly hazards: Hazards;
  private readonly arena: Arena;
  /** whoever holds the gate right now */
  dragon: Guardian;

  private H = { s: 'free' as HeroState, t: 0, hp: 1, spirit: 0.3, inv: 0, combo: 0, done: false, from: V(), to: V(), v: V() };
  private D = { s: 'hover' as DragonState, t: 0, hp: 1, wait: 14, last: '' as string, mark: 0, perch: 0, mad: 0 };
  private jumped = false;
  private swimEntries = 0;
  /** the road autopilot is walking, and which way */
  private trip: { road: Road; way: 1 | -1 } | null = null;
  private buf = { a: null as Action | null, t: 0 };
  private ai = { t: 0.6, go: V(), side: 1, acted: false, chain: 0 };
  private stop = 0;
  private slow = 0;
  private slowK = 1;
  private frames: [number, number][] = [];
  private wall = 0;
  private lastInk = -9;
  private dimTo = 0;
  private fireAim = V();
  private fireDebt = 0;
  private clock = 0;

  private puffs = new Puffs();
  private sparks = new Sparks();
  private marks = new Marks();
  private arcs = new Crescents();
  private streak = new Streak();
  private ghosts: Ghosts;
  private wyrm: Wyrm;
  private seal = new Seal();
  private ambient = buildAmbient();
  private balls: Ball[] = [];
  readonly beasts: Beasts;
  private fireLight = new THREE.PointLight('#ff7a2a', 0, 26, 1.5);
  private azureLight = new THREE.PointLight('#4fc4ff', 0, 22, 1.5);

  constructor(private scene: THREE.Scene, private cam: THREE.Camera, private cb: { onEvent: (e: DuelEvent) => void }) {
    this.hero = new Hero(scene);
    this.homura = new Dragon(scene);
    this.homura.group.visible = false;
    this.dragon = this.homura;
    this.recall();
    this.hazards = new Hazards({
      hurt: (dmg, from) => this.hurtHero(dmg, from, 7),
      burst: (p, s) => this.erupt(p, s),
    });
    this.arena = this.makeArena();
    this.beasts = new Beasts(scene, {
      kill: (p) => {
        this.puffs.burst(p, 10, 4, { life: 0.5, from: 0.3, to: 1.3, kind: DUST, drag: 3 }, true);
        this.sparks.burst(p, 10, 6, 0);
        this.marks.star(p, 0.9, EM, 0.14);
      },
      hit: (p) => {
        this.sparks.burst(p, 5, 4, 0);
        this.marks.star(p, 0.6, EM, 0.1);
      },
    });
    this.ghosts = new Ghosts(this.hero.parts);
    this.wyrm = new Wyrm(this.homura.headGeo);
    const core = new THREE.SphereGeometry(0.42, 18, 12);
    for (let i = 0; i < 40; i++) {
      const mesh = new THREE.Mesh(core, new THREE.MeshBasicMaterial());
      mesh.visible = false;
      this.balls.push({ p: V(), v: V(), t: 0, mine: false, on: false, mesh, speed: 13.5, homing: 0.9, dmg: 0.12, size: 1, kind: FIRE, color: '#ffc25a' });
      scene.add(mesh);
    }
    scene.add(
      this.puffs.mesh, this.sparks.mesh, this.marks.mesh, this.arcs.group, this.streak.mesh, this.ghosts.group,
      this.hazards.group, this.wyrm.group, this.seal.mesh, this.ambient.petals, this.ambient.flies, this.fireLight, this.azureLight,
    );
  }

  reset() {
    const h = this.hero;
    h.pos.set(HOME.x, groundHeight(HOME.x, HOME.z), HOME.z);
    h.yaw = 0;
    this.site = siteAt(cellOf(VILLAGE.x), cellOf(VILLAGE.z)) ?? this.site;
    this.S.set(this.site.x, this.site.y, this.site.z);
    this.cast(this.holder(this.site), true);
    this.beasts.prime(this.hero.pos);
    this.dragon.aim.copy(h.heart(V()));
    for (let i = 0; i < 50; i++) {
      U.uTime.value += 1 / 60;
      h.step(1 / 60);
      if (this.dragon.group.visible) this.dragon.step(1 / 60);
    }
    this.present();
  }

  /** Effect lights touch every cel-shaded pixel, so the lowest tier goes without. */
  setGlow(on: boolean) {
    this.fireLight.visible = this.azureLight.visible = on;
  }

  showGhosts(on: boolean) {
    this.ghosts.group.visible = on;
    this.streak.mesh.layers.set(on ? 0 : 5); // the blade trail is drawn for onlookers only
  }

  private tell(type: DuelEvent['type']) {
    const f = face(this.who);
    const n = this.beaten.size;
    const note =
      type === 'meet' ? f.line
        : type !== 'slain' ? ''
          : this.who === HOMURA ? 'The forest is at peace. The guardians will return.'
            : n >= GUARDIANS.length ? 'All ten have fallen. Homura waits at the Ember Crown, in the middle of the hex.'
              : `${n} of ${GUARDIANS.length} guardians have fallen.`;
    this.cb.onEvent({ type, name: f.name, kanji: f.kanji, note });
  }

  /* progress ---------------------------------------------------------- */

  private recall() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE) ?? 'null') as { beaten: number[]; cycle: number } | null;
      if (!s) return;
      s.beaten.filter((k) => k >= 0 && k < GUARDIANS.length).forEach((k) => this.beaten.add(k));
      this.cycle = Math.max(0, s.cycle | 0);
    } catch {
      /* a blocked or damaged save just starts a new hunt */
    }
  }
  private record() {
    try {
      localStorage.setItem(SAVE, JSON.stringify({ beaten: [...this.beaten], cycle: this.cycle }));
    } catch {
      /* playing without storage is fine */
    }
  }
  /** Forget every victory and stand at the first gate again. */
  startOver() {
    this.beaten.clear();
    this.cycle = 0;
    this.record();
    this.balls.forEach((b) => this.douse(b));
    this.hazards.clear();
    this.H.hp = 1;
    this.H.spirit = 0.3;
    this.site = siteAt(cellOf(VILLAGE.x), cellOf(VILLAGE.z)) ?? siteAt(0, 0)!;
    this.S.set(this.site.x, this.site.y, this.site.z);
    this.D.wait = 6;
    this.setH('free');
    this.hero.vel.set(0, 0, 0);
    this.reset();
  }

  /* casting ------------------------------------------------------------ */

  /** Who holds this gate now, or -1 if it stands empty. */
  private holder(s: Site) {
    if (s.kind === HOMURA) return this.beaten.size >= GUARDIANS.length ? HOMURA : -1;
    return this.beaten.has(s.kind) ? -1 : s.kind;
  }

  /** Put a guardian on the current stage. Bodies are built when first needed and thrown away after. */
  private cast(k: number, seen: boolean) {
    if (this.boss && this.boss.spec !== GUARDIANS[k]) {
      this.boss.dispose();
      this.boss = null;
    }
    this.homura.group.visible = false;
    this.hazards.clear();
    this.D.hp = 1;
    this.D.last = '';
    this.D.perch = 0;
    this.D.mad = 0;
    if (k < 0) {
      this.dragon = this.homura;
      this.engaged = false;
      this.setD('gone');
      return;
    }
    this.who = k;
    if (k === HOMURA) {
      const d = this.homura;
      this.dragon = d;
      d.gone = d.droop = d.charge = d.jaw = 0;
      d.pose(COIL.map((p) => this.at(p)));
      d.group.visible = seen;
      this.fireLight.color.set(EM);
    } else {
      this.boss ??= new Boss(this.scene, GUARDIANS[k]);
      this.dragon = this.boss;
      this.boss.station(this.S);
      this.boss.group.visible = true;
      this.fireLight.color.set(GUARDIANS[k].color);
    }
    this.setD('hover');
  }

  /** Test hook: bring any guardian to the current gate. */
  summon(k: number) {
    this.cast(k, true);
    this.engaged = true;
  }

  private makeArena(): Arena {
    const kind = () => this.boss?.spec.puff ?? FIRE;
    const heart = V();
    return {
      centre: this.S,
      hero: this.hero.pos,
      get heart() { return heart; },
      hurt: (dmg, from, knock = 7) => this.hurtHero(dmg, from, knock),
      orb: (from, dir, o) => {
        const s = this.boss!.spec;
        this.throwBall(from, dir, { ...o, size: o.size ?? 0.85, kind: s.puff, color: s.color });
      },
      strike: (x, z, o) => this.hazards.strike(x, z, { ...o, color: this.boss!.spec.color }),
      shock: (x, z, o) => this.hazards.shock(x, z, { ...o, color: this.boss!.spec.color }),
      breathe: (from, to, dt) => this.breathe(dt, 2, from, to, kind()),
      burst: (p, n, speed, size) => this.puffs.burst(p, n, speed, { life: 0.55, from: 0.4, to: size, kind: kind(), drag: 2.6, lift: 1 }),
      dust: (p, n) => this.puffs.burst(V(p.x, groundHeight(p.x, p.z) + 0.25, p.z), n, 5, { life: 0.65, from: 0.4, to: 1.8, kind: DUST, drag: 3 }, true),
      shake: (k) => { this.shake = Math.max(this.shake, k * (this.flashes ? 1 : 0.3)); },
    };
  }

  /** A marked circle goes off. */
  private erupt(p: THREE.Vector3, s: { r: number; style: string; color: string }) {
    const kind = this.boss?.spec.puff ?? FIRE;
    const up = V(p.x, p.y + 0.3, p.z);
    if (s.style === 'slam' || s.style === 'spike') this.puffs.burst(up, 9, 5, { life: 0.6, from: 0.35, to: 1.6, kind: DUST, drag: 3 }, true);
    if (s.style === 'meteor') this.puffs.burst(up, 13, 6, { life: 0.6, from: 0.5, to: 2, kind, drag: 3, lift: 2 });
    if (s.style === 'geyser') for (let i = 0; i < 11; i++) this.puffs.emit(up, V((rnd() - 0.5) * 3, 5 + rnd() * 8, (rnd() - 0.5) * 3), { life: 0.6, from: 0.5, to: 1.7, kind, drag: 1.6, lift: -7 });
    if (s.style === 'bolt') {
      this.puffs.burst(up, 7, 5, { life: 0.35, from: 0.4, to: 1.4, kind, drag: 3 });
      this.sparks.burst(up, 10, 9, 2);
    }
    this.marks.ring(V(p.x, p.y + 0.12, p.z), s.r * 1.35, s.color, 0.4, UP);
    this.fireLight.position.copy(up).add(V(0, 1, 0));
    this.fireLight.intensity = Math.max(this.fireLight.intensity, 20);
    this.shake = Math.max(this.shake, 0.06);
  }

  private get alive() {
    return !['dying', 'gone'].includes(this.D.s);
  }

  /** Shrine-relative point in world space. */
  private at(p: THREE.Vector3) {
    return p.clone().add(this.S);
  }

  /* ---------------------------------------------------------------- */
  /* Shrines: who is on stage, and when the fight begins and ends        */
  /* ---------------------------------------------------------------- */

  private seek() {
    const p = this.hero.pos;
    const ci = cellOf(p.x);
    const cj = cellOf(p.z);
    let best: Site | null = null;
    let near = 1e9;
    for (let j = -2; j <= 2; j++) {
      for (let i = -2; i <= 2; i++) {
        const s = siteAt(ci + i, cj + j);
        if (!s || this.holder(s) < 0) continue;
        // a gate stays quiet for as long as you stand by the one you just freed
        if (s.id === this.site.id && this.D.s === 'gone') continue;
        const d = Math.hypot(s.x - p.x, s.z - p.z);
        if (d < near) {
          near = d;
          best = s;
        }
      }
    }
    if (!best) {
      // the forest is a hexagon of eleven gates, not a lattice: aim at the nearest one still held
      let far = 1e9;
      for (const t of THRONES) {
        if (t.kind === HOMURA && this.beaten.size < GUARDIANS.length) continue;
        if (t.kind !== HOMURA && this.beaten.has(t.kind)) continue;
        const s = siteAt(Math.round((Math.cos(t.angle) * t.r) / CELL_), Math.round((Math.sin(t.angle) * t.r) / CELL_));
        if (!s || this.holder(s) < 0) continue;
        const d = Math.hypot(s.x - p.x, s.z - p.z);
        if (d < far) {
          far = d;
          best = s;
        }
      }
    }
    this.next = best;
    if (!best || this.engaged || this.D.s === 'dying') return;
    const dist = Math.hypot(best.x - p.x, best.z - p.z);
    const k = this.holder(best);
    if (dist > 100 || (best.id === this.site.id && this.D.s !== 'gone' && this.who === k)) return;
    const here = Math.hypot(this.S.x - p.x, this.S.z - p.z);
    // let the outgoing one drop out of sight, and never pop a body in beside the player
    if (this.D.s !== 'gone' && here < 62) return;
    if (dist < 45) return;
    if (this.H.s === 'cheer') return;
    this.site = best;
    this.S.set(best.x, best.y, best.z);
    this.cast(k, dist > 45);
  }

  private stage(dt: number) {
    const p = this.hero.pos;
    this.scan -= dt;
    if (this.scan <= 0) {
      this.scan = 0.4;
      this.seek();
    }
    const d = Math.hypot(this.S.x - p.x, this.S.z - p.z);
    // once the embers settle the shrine is free and the road leads on
    if (this.D.s === 'gone') this.engaged = false;
    if (this.engaged) {
      if (d > RELEASE && this.alive && !this.auto && this.H.s !== 'release') this.disengage();
    } else if (d < WAKE && this.alive) this.engage();
  }

  private engage() {
    if (this.engaged) return;
    this.trip = null;
    const d = this.homura;
    this.engaged = true;
    if (this.dragon.group.visible) this.setD('roar');
    else {
      // flies out of the sun, threads the gate and coils around it
      d.group.visible = true;
      d.pose([V(7, 9.5, -74), V(9.5, 11, -90), V(8, 13.5, -104), V(12, 14.5, -120)].map((p) => this.at(p)));
      d.speed = 27;
      d.fly([
        { p: V(2.6, 5.6, -36), v: 27, r: 3 }, { p: V(0.1, 3.3, -17), v: 22, r: 1.4 }, { p: V(-0.6, 3.5, -10.5), v: 17, r: 2 },
        { p: V(-5.6, 5.6, -5.6), v: 14, r: 2.4 }, { p: V(-7.4, 9.6, -10), v: 13, r: 2.4 }, { p: V(0, 11.6, -13), v: 13, r: 2.6 },
        { p: V(6.2, 9.6, -11), v: 12, r: 2.4 }, { p: V(6, 6.9, -7.6), v: 10, r: 1.8 }, { p: PERCH[0].p, v: 8 },
      ].map((w) => ({ ...w, p: this.at(w.p) })));
      this.setD('arrive');
    }
    this.wake = 0;
    this.D.wait = 1.2;
    this.tell('meet');
  }

  private disengage() {
    this.engaged = false;
    this.balls.forEach((b) => this.douse(b));
    this.D.perch = 0;
    this.setD('hover');
    this.hazards.clear();
    if (!this.boss) this.homura.fly([{ p: this.at(PERCH[0].via), v: 13, r: 3.2 }, { p: this.at(PERCH[0].p), v: 9 }]);
    this.tell('leave');
  }

  press(a: Action) {
    this.buf = { a, t: 0.26 };
  }

  hud(): DuelHud {
    const n = this.next;
    const p = this.hero.pos;
    const f = face(this.who);
    return {
      hero: this.H.hp, dragon: this.D.hp, spirit: clamp(this.H.spirit), auto: this.auto,
      engaged: this.engaged, name: f.name, kanji: f.kanji, beaten: [...this.beaten], bar: f.bar,
      swimming: this.H.s === 'swim',
      way: n ? { name: face(Math.max(0, this.holder(n))).name, dist: Math.hypot(n.x - p.x, n.z - p.z), x: n.x, z: n.z } : null,
    };
  }

  /* ---------------------------------------------------------------- */
  /* Wall-clock effects: hit-stop, impact frames, slow motion           */
  /* ---------------------------------------------------------------- */

  timeScale(real: number) {
    const l = this.lens;
    this.wall += real;
    this.shake = damp(this.shake, 0, 7, real);
    this.alarm = damp(this.alarm, 0, 1.4, real);
    l.lines = damp(l.lines, 0, 6.5, real);
    l.flash = damp(l.flash, 0, 10, real);
    l.hurt = damp(l.hurt, 0, 3, real);
    l.dim = damp(l.dim, this.dimTo, 9, real);
    if (this.frames.length) {
      l.impact = this.frames[0][0];
      this.frames[0][1] -= real;
      if (this.frames[0][1] <= 0) this.frames.shift();
    } else l.impact = 0;
    if (this.stop > 0) {
      this.stop -= real;
      return 0.03;
    }
    if (this.slow > 0) {
      this.slow -= real;
      return this.slowK;
    }
    return 1;
  }

  /** power 0 graze, 1 hit, 2 heavy, 3 cataclysm */
  private blow(p: THREE.Vector3, power: number, azure: boolean, dir?: THREE.Vector3) {
    const kind = azure ? 1 : 0;
    const tint = azure ? AZ : EM;
    this.sparks.burst(p, [6, 16, 34, 80][power], [6, 10, 15, 22][power], kind, dir);
    if (power) this.sparks.burst(p, power * 7, 8 + power * 3, 2, dir);
    this.marks.star(p, [0.55, 1.15, 2.3, 4.6][power], tint, 0.12 + power * 0.045);
    this.lens.focus.copy(p);
    if (power >= 2) {
      this.puffs.burst(p, power === 3 ? 46 : 14, power === 3 ? 11 : 6, { life: power === 3 ? 0.85 : 0.5, from: 0.4, to: power === 3 ? 3.2 : 1.5, kind: azure ? AZURE : FIRE, drag: 3.2, lift: 1 });
      this.marks.ring(p, power === 3 ? 8 : 3.2, tint, 0.5, V().subVectors(this.cam.position, p).normalize());
    }
    this.stop = Math.max(this.stop, [0, 0.03, 0.085, 0.17][power]);
    const calm = this.flashes ? 1 : 0.3;
    this.shake = Math.max(this.shake, [0.015, 0.05, 0.16, 0.42][power] * calm);
    if (this.flashes && power >= 2) {
      this.lens.lines = Math.max(this.lens.lines, power === 3 ? 1 : 0.42);
      // full-screen ink frames are spaced out so quick combos never strobe
      if (this.wall - this.lastInk > (power === 3 ? 0.35 : 0.7)) {
        this.lastInk = this.wall;
        this.frames = power === 3 ? [[1, 0.06], [2, 0.05]] : [[1, 0.045]];
        if (power === 3) this.lens.flash = 0.5;
      }
    }
    const L = azure ? this.azureLight : this.fireLight;
    L.position.copy(p);
    L.intensity = Math.max(L.intensity, [6, 16, 40, 110][power]);
  }

  /* ---------------------------------------------------------------- */
  /* Damage                                                             */
  /* ---------------------------------------------------------------- */

  private hitDragon(amount: number, p: THREE.Vector3, power: number, spirit: number, dir?: THREE.Vector3) {
    const D = this.D;
    if (D.s === 'dying' || D.s === 'gone' || D.s === 'arrive' || !this.dragon.group.visible || this.dragon.gone > 0.5) return;
    if (!this.engaged) this.engage();
    const before = D.hp;
    const tough = (this.boss?.spec.tough ?? 1.6) * (1 + this.cycle * 0.35);
    D.hp = Math.max(0, D.hp - (amount * (D.s === 'stagger' ? 1.35 : 1)) / tough);
    this.dragon.hit = 1;
    this.dragon.headVel.addScaledVector(dir ?? V(0, 1, 0), 3 + power * 5);
    this.H.spirit = Math.min(1, this.H.spirit + spirit);
    this.blow(p, power, true, dir?.clone().multiplyScalar(-1));
    if (D.hp <= 0) this.slay();
    else if ((before > 0.66 && D.hp <= 0.66) || (before > 0.33 && D.hp <= 0.33)) D.mad = 1;
  }

  private slay() {
    this.setD('dying');
    this.homura.route = [];
    this.slow = 1.5;
    this.slowK = 0.28;
    this.alarm = 1;
    this.balls.forEach((b) => this.douse(b));
    this.hazards.clear();
    this.beaten.add(this.who);
    this.tell('slain');
    if (this.who === HOMURA) {
      // the hunt is complete; the ten come back harder
      this.beaten.clear();
      this.cycle++;
    }
    this.record();
  }

  private hurtHero(amount: number, from: THREE.Vector3, knock = 7) {
    const H = this.H;
    if (H.inv > 0 || H.s === 'down' || H.s === 'charge' || H.s === 'release' || H.s === 'cheer') return;
    H.hp = Math.max(0, H.hp - amount * (this.auto ? 0.6 : 1));
    H.inv = 1;
    this.lens.hurt = 1;
    H.v.subVectors(this.hero.pos, from).setY(0).normalize().multiplyScalar(knock);
    this.blow(this.hero.heart(V()), 1, false);
    this.shake = Math.max(this.shake, 0.2);
    if (H.hp <= 0) {
      this.setH('down', 'kneel');
      this.tell('fallen');
    } else this.setH('hurt', 'hurt');
  }

  /* ---------------------------------------------------------------- */
  /* Hero                                                               */
  /* ---------------------------------------------------------------- */

  private setH(s: HeroState, clip: ClipName | null = null) {
    this.H.s = s;
    this.H.t = 0;
    this.H.done = false;
    this.hero.play(clip);
  }

  /** The way a blow should go: the crosshair, else the dragon, else wherever the hero faces. */
  private get face() {
    const h = this.hero;
    if (this.look.fp) return Math.atan2(this.look.dir.x, this.look.dir.z);
    const d = this.dragon.headPos;
    if (this.engaged && this.alive && Math.hypot(d.x - h.pos.x, d.z - h.pos.z) < 30) return Math.atan2(d.x - h.pos.x, d.z - h.pos.z);
    return this.wish.lengthSq() > 0.05 ? Math.atan2(this.wish.x, this.wish.z) : h.yaw;
  }

  /** Autopilot between shrines: keep to the roads, which never have trees on them. */
  private travel(out: THREE.Vector3) {
    const p = this.hero.pos;
    const goal = this.next;
    if (!goal) return;
    const go = (x: number, z: number) => out.set(x - p.x, 0, z - p.z).normalize();
    if (Math.hypot(goal.x - p.x, goal.z - p.z) < 30) {
      this.trip = null;
      go(goal.x, goal.z);
      return;
    }
    const i = cellOf(p.x);
    const j = cellOf(p.z);
    const exits = [
      { road: roadFrom(i, j, true), way: 1 as const, to: siteAt(i + 1, j) }, { road: roadFrom(i - 1, j, true), way: -1 as const, to: siteAt(i - 1, j) },
      { road: roadFrom(i, j, false), way: 1 as const, to: siteAt(i, j + 1) }, { road: roadFrom(i, j - 1, false), way: -1 as const, to: siteAt(i, j - 1) },
    ];
    if (!this.trip) {
      const here = siteNear(p.x, p.z);
      let best = 1e9;
      for (const e of exits) {
        if (!e.road || !e.to) continue;
        // from a clearing, leave toward the goal; from the woods, join the closest road inward
        const out = here && here.id !== goal.id;
        const cost = out ? Math.hypot(e.to.x - goal.x, e.to.z - goal.z) : roadDist(e.road, p.x, p.z);
        if (cost < best) {
          best = cost;
          this.trip = { road: e.road, way: out ? e.way : (-e.way as 1 | -1) };
        }
      }
      if (!this.trip) return;
    }
    const { road, way } = this.trip;
    const t = roadParam(road, p.x, p.z);
    if (way > 0 ? t > 0.97 : t < 0.03) {
      this.trip = null;
      return;
    }
    const ahead = roadPoint(road, clamp(t + (way * 5) / road.len));
    go(ahead.x, ahead.z);
  }

  /** Rings spreading from the hero's legs while he crosses shallow water. */
  private wade(dt: number) {
    const h = this.hero;
    if (h.pos.y > WATER - 0.1) return;
    this.wake -= dt * (0.4 + Math.hypot(h.vel.x, h.vel.z) * 0.32);
    if (this.wake > 0) return;
    this.wake = 0.7;
    this.marks.ring(V(h.pos.x, WATER + 0.05, h.pos.z), 1.7, '#ffcf8a', 0.9, UP);
  }

  /** True while Ren is floating and paddling. */
  get swimming() {
    return this.H.s === 'swim';
  }

  /** Where a flying cut is sent, with a little help toward the dragon. */
  private aimFrom(heart: THREE.Vector3) {
    const h = this.hero;
    const to = V().subVectors(this.dragon.headPos, heart);
    const seen = this.alive && this.dragon.group.visible && to.length() < 34;
    to.normalize();
    if (this.look.fp) return seen && to.dot(this.look.dir) > 0.965 ? to : this.look.dir.clone();
    return seen && this.engaged ? to : V(Math.sin(h.yaw), 0.04, Math.cos(h.yaw)).normalize();
  }

  private begin(a: Action) {
    const H = this.H;
    const h = this.hero;
    this.buf.t = 0;
    if (a === 'slash') {
      H.combo = H.s === 'slash' ? (H.combo + 1) % 3 : 0;
      this.setH('slash', (['slash1', 'slash2', 'slash3'] as const)[H.combo]);
    } else if (a === 'dash') {
      const d = this.wish.lengthSq() > 0.05 ? this.wish.clone().normalize() : V(Math.sin(h.yaw), 0, Math.cos(h.yaw)).negate();
      H.v.copy(d);
      h.yaw = Math.atan2(d.x, d.z);
      H.inv = Math.max(H.inv, 0.34);
      this.setH('dash', 'dash');
      this.puffs.burst(h.pos.clone().add(V(0, 0.15, 0)), 7, 3.2, { life: 0.5, from: 0.25, to: 1.0, kind: DUST, drag: 3 }, true);
    } else if (a === 'leap') {
      const reach = V().subVectors(this.dragon.headPos, h.pos).setY(0).length();
      const ahead = !this.look.fp || V().subVectors(this.dragon.headPos, h.pos).normalize().dot(this.look.dir) > 0.5;
      if (this.engaged && this.alive && this.D.s !== 'arrive' && reach < 15 && ahead) this.setH('crouch', 'crouch');
      else {
        const v = this.wish.clone().multiplyScalar(this.pace * 1.05);
        h.vel.set(v.x, 9, v.z);
        this.jumped = true;
        this.setH('fall', 'fall');
        this.puffs.burst(h.pos.clone().add(V(0, 0.15, 0)), 5, 2.6, { life: 0.45, from: 0.2, to: 0.8, kind: DUST, drag: 3 }, true);
      }
    } else if (a === 'art') {
      if (H.spirit < 1 || !this.engaged || !['hover', 'breath', 'volley', 'stagger', 'roar', 'dive', 'act'].includes(this.D.s)) return;
      H.spirit = 0;
      this.setH('charge', 'charge');
      this.dimTo = 1;
      this.tell('art');
    }
  }

  private cutAt(i: number) {
    const h = this.hero;
    const heart = h.heart(V());
    const fwd = V(Math.sin(h.yaw), 0, Math.cos(h.yaw));
    const roll = [-0.8, Math.PI + 0.5, -Math.PI / 2][i];
    // tipped up toward the lens so a flat cut still reads as a crescent
    this.arcs.spawn(heart.clone().addScaledVector(fwd, 0.25), fwd, roll, i === 2 ? 2.7 : 2.4, 0.32, 0, 1, i === 2 ? 0 : -0.42, i === 2 ? 0.7 : 0);

    let parried = false;
    for (const b of this.balls) {
      if (!b.on || b.mine || b.p.distanceTo(heart) > 3.4) continue;
      b.mine = true;
      b.t = 0;
      b.v.subVectors(this.dragon.headPos, b.p).normalize().multiplyScalar(27);
      this.H.spirit = Math.min(1, this.H.spirit + 0.1);
      this.H.inv = Math.max(this.H.inv, 0.3);
      this.blow(b.p, 1, true);
      this.lens.lines = this.flashes ? 0.4 : 0;
      parried = true;
    }
    if (parried) this.tell('deflect');
    this.beasts.strike(heart, fwd, 2.6, i === 2 ? 2 : 1);

    const q = V();
    const d = this.alive && this.dragon.group.visible ? this.dragon.nearest(heart, q) : 99;
    if (d < 3) {
      const dir = q.clone().sub(heart).normalize();
      this.hitDragon(i === 2 ? 0.034 : 0.021, q.addScaledVector(dir, -0.5), i === 2 || this.D.s === 'dive' ? 2 : 1, 0.075, dir);
    } else if (!parried) {
      const aim = this.aimFrom(heart);
      this.arcs.spawn(heart.clone().addScaledVector(aim, 1.7), aim, roll, i === 2 ? 1.9 : 1.4, 0.8, 34, i === 2 ? 2 : 1, i === 2 ? 0 : -0.75, i === 2 ? 0.65 : 0);
      this.azureLight.position.copy(heart).addScaledVector(aim, 2.4).add(V(0, 0.8, 0));
      this.azureLight.intensity = 7;
    }
  }

  /** Where the body floats when the river bed drops away below it. */
  private static readonly FLOAT = WATER - 0.99;

  /** Running speed: quicker on the open road, slower in water. */
  private get pace() {
    const p = this.hero.pos;
    const wet = waterDepth(p.x, p.z);
    return (this.sprint ? 11.5 : this.engaged ? 6.8 : 8) * (wet > 0.9 ? 0.42 : wet > 0.2 ? 0.75 : 1);
  }

  private heroStep(dt: number) {
    const H = this.H;
    const h = this.hero;
    H.t += dt;
    H.inv = Math.max(0, H.inv - dt);
    this.buf.t -= dt;
    H.spirit = Math.min(1, H.spirit + dt * 0.014);
    H.hp = Math.min(1, H.hp + dt * (this.engaged ? (this.auto ? 0.006 : 0) : 0.05));
    const want = this.buf.t > 0 ? this.buf.a : null;
    const face = this.face;
    const floor = groundHeight(h.pos.x, h.pos.z);
    let slide = 0;
    const g = 24;

    switch (H.s) {
      case 'free': {
        if (want) {
          this.begin(want);
          break;
        }
        const pace = this.pace;
        if (waterDepth(h.pos.x, h.pos.z) > 0.95) {
          this.setH('swim', 'swim');
          this.puffs.burst(V(h.pos.x, WATER, h.pos.z), 12, 3.4, { life: 0.5, from: 0.25, to: 1.1, kind: DUST, drag: 4 }, true);
          this.marks.ring(V(h.pos.x, WATER + 0.04, h.pos.z), 2.2, '#ffd9a0', 0.6, UP);
          break;
        }
        dampV(h.vel, V(this.wish.x * pace, 0, this.wish.z * pace), 11, dt);
        const sp = Math.hypot(h.vel.x, h.vel.z);
        h.yaw = turn(h.yaw, !this.look.fp && sp > 1 ? Math.atan2(h.vel.x, h.vel.z) : face, sp > 1 ? 13 : 9, dt);
        break;
      }
      case 'swim': {
        // the body floats: hips at the surface, head clear of it
        h.pos.addScaledVector(h.vel, dt);
        this.bound(h.pos);
        h.pos.y = Duel.FLOAT + Math.sin(this.clock * 2.2) * 0.05;
        if (want === 'leap') {
          // heave out of the river and land as usual
          const v = this.wish.lengthSq() > 0.1 ? this.wish.clone().normalize() : V(Math.sin(h.yaw), 0, Math.cos(h.yaw));
          h.vel.set(v.x * 5.4, 7.4, v.z * 5.4);
          this.jumped = true;
          this.setH('fall', 'fall');
          this.puffs.burst(V(h.pos.x, WATER, h.pos.z), 12, 4, { life: 0.55, from: 0.3, to: 1.2, kind: DUST, drag: 4 }, true);
          break;
        }
        if (want === 'dash') {
          const v = this.wish.lengthSq() > 0.1 ? this.wish.clone().normalize() : V(Math.sin(h.yaw), 0, Math.cos(h.yaw));
          h.vel.set(v.x * 11, 0, v.z * 11);
          this.setH('swim', 'swim');
          this.marks.ring(V(h.pos.x, WATER + 0.05, h.pos.z), 3.2, '#8ce8ff', 0.5, UP);
          this.puffs.burst(V(h.pos.x, WATER, h.pos.z), 10, 3.6, { life: 0.5, from: 0.3, to: 1.2, kind: DUST, drag: 4 }, true);
          break;
        }
        if (want === 'slash') {
          this.begin('slash');
          break;
        }
        if (waterDepth(h.pos.x, h.pos.z) < 0.62) {
          this.setH('free');
          break;
        }
        // paddle: forward stroke, and the clip loops
        if (h.entries !== this.swimEntries) {
          this.swimEntries = h.entries;
          const hp = h.handWorld(V());
          this.puffs.burst(V(hp.x, WATER + 0.1, hp.z), 7, 2.6, { life: 0.5, from: 0.25, to: 1, kind: DUST, drag: 3 }, true);
          this.marks.ring(V(hp.x, WATER + 0.05, hp.z), 0.9, '#e6fbff', 0.35, UP);
        }
        const w = this.wish;
        const sp = 3.6 + (this.sprint ? 1.6 : 0);
        dampV(h.vel, V(w.x * sp, 0, w.z * sp), 6, dt);
        if (w.lengthSq() > 0.05) h.yaw = turn(h.yaw, Math.atan2(w.x, w.z), this.look.fp ? 6 : 9, dt);
        else h.yaw = turn(h.yaw, face, 4, dt);
        if (Math.random() < dt * (2 + Math.hypot(h.vel.x, h.vel.z))) {
          this.puffs.emit(V(h.pos.x, WATER, h.pos.z), V((rnd() - 0.5) * 1.4, 0.8, (rnd() - 0.5) * 1.4), { life: 0.5, from: 0.2, to: 0.7, kind: DUST, drag: 3 });
        }
        return;
      }
      case 'slash': {
        const at = [0.12, 0.11, 0.16][H.combo];
        if (H.t < at) h.yaw = turn(h.yaw, face, 26, dt);
        if (H.t >= at && !H.done) {
          H.done = true;
          this.cutAt(H.combo);
        }
        slide = Math.max(0, 1 - H.t / 0.24) * 5.5;
        h.vel.set(Math.sin(h.yaw) * slide, 0, Math.cos(h.yaw) * slide);
        if (want === 'dash' || (want && H.t > at + 0.13)) this.begin(want);
        else if (h.done) this.setH('free');
        break;
      }
      case 'dash': {
        if (waterDepth(h.pos.x, h.pos.z) > 0.95) {
          this.setH('swim', 'swim');
          break;
        }
        const k = H.t < 0.2 ? 17 : 7;
        h.vel.copy(H.v).multiplyScalar(k);
        if (H.t > H.combo * 0.045 && H.t < 0.24) {
          H.combo++;
          this.ghosts.snap();
        }
        if (H.t > 0.27) {
          H.combo = 0;
          if (want) this.begin(want);
          else this.setH('free');
        }
        break;
      }
      case 'crouch':
        h.vel.set(0, 0, 0);
        h.yaw = turn(h.yaw, face, 26, dt);
        if (H.t > 0.1) {
          const goal = this.dragon.headPos.clone();
          const near = V();
          // if the body is much closer than the head, strike there instead
          if (this.dragon.nearest(h.heart(V()), near) < 5 && near.distanceTo(goal) > 5) goal.copy(near);
          const back = V().subVectors(h.pos, goal).setY(0).normalize();
          H.from.copy(h.pos);
          H.to.copy(goal).addScaledVector(back, 2.0).add(V(0, -0.35, 0));
          const reach = V().subVectors(H.to, H.from);
          if (reach.length() > 13) H.to.copy(H.from).addScaledVector(reach.normalize(), 13);
          H.to.y = Math.max(H.to.y, floor + 1.4);
          this.setH('rise', 'rise');
          H.inv = 0.5;
          this.puffs.burst(h.pos.clone().add(V(0, 0.2, 0)), 14, 5, { life: 0.6, from: 0.35, to: 1.5, kind: DUST, drag: 3 }, true);
        }
        break;
      case 'rise': {
        const u = clamp(H.t / 0.36);
        const e = 1 - (1 - u) ** 1.8;
        const p = V().lerpVectors(H.from, H.to, e);
        p.y += Math.sin(u * Math.PI) * 0.7;
        h.vel.subVectors(p, h.pos).divideScalar(Math.max(dt, 1e-4));
        h.pos.copy(p);
        h.yaw = turn(h.yaw, face, 20, dt);
        if (H.t > H.combo * 0.07) {
          H.combo++;
          this.ghosts.snap();
        }
        if (u >= 1) {
          H.combo = 0;
          this.setH('cut', 'airslash');
        }
        return;
      }
      case 'cut': {
        h.vel.multiplyScalar(Math.exp(-9 * dt));
        h.pos.addScaledVector(h.vel, dt);
        if (H.t > 0.05 && !H.done) {
          H.done = true;
          const heart = h.heart(V());
          const fwd = V(Math.sin(h.yaw), 0, Math.cos(h.yaw));
          this.arcs.spawn(heart.clone().addScaledVector(fwd, 0.3), fwd, -Math.PI / 2, 3.4, 0.36, 0, 1, 0, 0.75);
          const q = V();
          if (this.dragon.nearest(heart, q) < 3.6) {
            const dir = q.clone().sub(heart).normalize();
            this.hitDragon(0.05, q.addScaledVector(dir, -0.4), 2, 0.13, dir);
          }
          this.beasts.strike(heart, fwd, 3, 2);
          const away = V().subVectors(h.pos, this.dragon.headPos).setY(0).normalize();
          H.v.set(away.x * 5, 6, away.z * 5);
        }
        if (H.t > 0.2) {
          h.vel.copy(H.v);
          this.jumped = false;
          this.setH('fall', 'fall');
        }
        return;
      }
      case 'fall': {
        h.vel.y -= g * dt;
        if (this.jumped) {
          const v = this.wish.clone().multiplyScalar(this.pace);
          h.vel.x = damp(h.vel.x, v.x, 3.5, dt);
          h.vel.z = damp(h.vel.z, v.z, 3.5, dt);
          h.yaw = turn(h.yaw, this.look.fp || this.wish.lengthSq() > 0.05 ? (this.look.fp ? face : Math.atan2(this.wish.x, this.wish.z)) : h.yaw, 8, dt);
        }
        h.pos.addScaledVector(h.vel, dt);
        h.flip = this.jumped ? 0 : -smooth(0, 0.52, H.t) * TAU; // backflip off the hit
        this.bound(h.pos);
        const land = groundHeight(h.pos.x, h.pos.z);
        if (h.pos.y <= land && h.vel.y < 0) {
          h.pos.y = land;
          h.flip = 0;
          this.puffs.burst(h.pos.clone().add(V(0, 0.15, 0)), 9, 3.6, { life: 0.5, from: 0.25, to: 1.1, kind: DUST, drag: 3 }, true);
// a running jump lands on its feet and keeps going
          if (this.jumped && this.wish.lengthSq() > 0.1) this.setH('free');
          else this.setH('land', 'land');
        }
        return;
      }
      case 'land':
        h.vel.multiplyScalar(Math.exp(-10 * dt)).setY(0);
        h.yaw = turn(h.yaw, face, 12, dt);
        if (H.t > 0.1 && want) this.begin(want);
        else if (h.done) this.setH('free');
        break;
      case 'charge': {
        h.vel.set(0, 0, 0);
        h.yaw = turn(h.yaw, face, 12, dt);
        h.power = smooth(0, 1, H.t);
        this.seal.k = smooth(0, 0.4, H.t);
        this.azureLight.position.copy(h.heart(V())).add(V(Math.sin(h.yaw) * 1.6, 1.5, Math.cos(h.yaw) * 1.6));
        this.azureLight.intensity = 6 + H.t * 12;
        // motes spiral inward to the scabbard
        const a = this.clock * 9;
        for (let i = 0; i < 2; i++) {
          const b = a + i * Math.PI + rnd() * 0.5;
          const r = 2.6 + rnd() * 1.8;
          const p = h.pos.clone().add(V(Math.cos(b) * r, 0.2 + rnd() * 2.2, Math.sin(b) * r));
          this.sparks.emit(p, V(-Math.cos(b) * r - Math.sin(b) * 3, (1.1 - p.y + h.pos.y) * 2, -Math.sin(b) * r + Math.cos(b) * 3).multiplyScalar(1.7), 0.5, 0.08, 1, 0);
        }
        if (H.t > 1.15) {
          this.setH('release', 'release');
          const heart = h.heart(V());
          const fwd = V().subVectors(this.dragon.headPos, heart).normalize();
          this.arcs.spawn(heart, V(Math.sin(h.yaw), 0, Math.cos(h.yaw)), Math.PI + 0.36, 4.2, 0.5, 0, 1, -0.3);
          this.wyrm.launch(heart.addScaledVector(fwd, 0.6), this.dragon.headPos.clone());
          this.marks.ring(h.pos.clone().add(V(0, 0.15, 0)), 6, AZ, 0.6, UP);
          this.puffs.burst(h.pos.clone().add(V(0, 0.3, 0)), 18, 8, { life: 0.6, from: 0.3, to: 1.6, kind: AZURE, drag: 4 }, true);
          this.lens.focus.copy(heart);
          this.lens.flash = this.flashes ? 0.35 : 0;
          this.lens.lines = this.flashes ? 0.8 : 0;
          this.shake = 0.12;
          H.inv = 2;
        }
        break;
      }
      case 'release':
        h.vel.set(0, 0, 0);
        this.seal.k = 1 - smooth(0.1, 0.7, H.t);
        h.power = 1 - smooth(0.4, 1.1, H.t);
        if (H.t > 0.6) this.dimTo = 0;
        if (this.wyrm.hit && !H.done) {
          H.done = true;
          const p = this.dragon.headPos.clone();
          this.hitDragon(0.17, p, 3, 0, V().subVectors(p, h.pos).normalize());
          if (this.D.s !== 'dying') this.setD('stagger');
        }
        if (h.done) {
          h.power = 0;
          this.seal.k = 0;
          this.setH(this.D.s === 'dying' ? 'cheer' : 'free', this.D.s === 'dying' ? 'victory' : null);
        }
        break;
      case 'hurt':
        h.vel.copy(H.v).multiplyScalar(Math.exp(-H.t * 7));
        if (H.t > 0.42) this.setH('free');
        break;
      case 'down':
        h.vel.set(0, 0, 0);
        H.inv = 1;
        if (H.t > 2.4) {
          // second wind
          H.hp = 0.6;
          H.spirit = Math.min(1, H.spirit + 0.35);
          H.inv = 1.6;
          this.blow(h.heart(V()), 2, true);
          this.setH('free');
        }
        break;
      case 'cheer':
        h.vel.set(0, 0, 0);
        h.yaw = turn(h.yaw, Math.PI + 0.35, 3, dt); // turn to the sun
        if (H.t > 5 || (!this.auto && H.t > 0.8 && (want || this.wish.lengthSq() > 0.1))) this.setH('free');
        break;
    }
    h.pos.addScaledVector(h.vel, dt);
    this.bound(h.pos);
    h.pos.y = groundHeight(h.pos.x, h.pos.z);
  }

  private bound(p: THREE.Vector3) {
    if (this.auto && this.engaged) {
      // the choreographed hero stays in the clearing
      const x = p.x - this.S.x;
      const z = p.z - this.S.z;
      const k = Math.min(1, (ARENA_R - 0.6) / Math.max(0.01, Math.hypot(x, z)));
      p.x = this.S.x + x * k;
      p.z = this.S.z + clamp(z * k, -6.2, 6.4);
    }
    this.collide(p);
    // nobody walks through a guardian's feet
    const b = this.boss;
    if (b && this.alive && b.hot <= 0 && b.gone < 0.3 && b.lift < 1) {
      const dx = p.x - b.base.x;
      const dz = p.z - b.base.z;
      const d = Math.hypot(dx, dz);
      if (d < b.spec.radius && d > 0.01) {
        p.x = b.base.x + (dx / d) * b.spec.radius;
        p.z = b.base.z + (dz / d) * b.spec.radius;
      }
    }
  }

  /* ---------------------------------------------------------------- */
  /* Dragon                                                             */
  /* ---------------------------------------------------------------- */

  private setD(s: DragonState) {
    if (this.D.s === 'act' && this.boss) {
      this.boss.hot = this.boss.gone = this.boss.spin = 0;
      this.boss.limb.i = -1;
    }
    this.D.s = s;
    this.D.t = 0;
    this.D.mark = 0;
    this.ai.acted = false;
    this.ai.side = rnd() < 0.5 ? -1 : 1;
  }

  private choose() {
    const D = this.D;
    if (D.mad) {
      D.mad = 0;
      this.setD('roar');
      return;
    }
    if (this.boss) {
      const moves = this.boss.spec.moves.map((_, i) => i).filter((i) => `${i}` !== D.last);
      const i = moves[Math.floor(rnd() * moves.length)];
      D.last = `${i}`;
      this.setD('act');
      this.boss.begin(i);
      return;
    }
    const pool = (['breath', 'volley', 'dive'] as const).filter((m) => m !== D.last);
    const s = pool[Math.floor(rnd() * pool.length)];
    D.last = s;
    this.setD(s);
    if (s === 'dive') this.plotDive();
  }

  private plotDive() {
    const h = this.hero.pos.clone().sub(this.S);
    const b = this.dragon.base.clone().sub(this.S);
    const dir = V().subVectors(h, b).setY(0).normalize();
    const side = dir.clone().cross(UP).multiplyScalar(h.x >= 0 ? -1 : 1);
    const out = h.clone().addScaledVector(dir, 5.5).addScaledVector(side, 5);
    this.D.perch = (this.D.perch + 1 + Math.floor(rnd() * 2)) % 3;
    const n = PERCH[this.D.perch];
    const sx = Math.sign(out.x || 1);
    const low = groundHeight(this.hero.pos.x, this.hero.pos.z) - this.S.y;
    const route: Waypoint[] = [
      { p: b.clone().lerp(h, 0.5).setY(low + 3.4), v: 14, r: 2.6 },
      { p: V(h.x, low + 1.9, h.z), v: 17, r: 2 },
      { p: V(clamp(out.x, -26, 26), Math.max(6.4, low + 5.5), clamp(out.z, -20, 26)), v: 16, r: 3 },
      { p: V(sx * 13.5, 10.5, 1), v: 15, r: 3.4 },
      { p: V(sx * 11.5, 11.5, -10), v: 14, r: 3.4 },
      { p: n.via.clone(), v: 12, r: 3.2 },
      { p: n.p.clone(), v: 9 },
    ];
    route.forEach((w) => w.p.add(this.S));
    this.homura.fly(route);
  }

  private dragonStep(dt: number) {
    const D = this.D;
    const d = this.dragon;
    D.t += dt;
    const t = D.t;
    if (!d.group.visible) return;
    if (!this.engaged && this.alive) D.hp = Math.min(1, D.hp + dt * 0.03);
    const heart = this.hero.heart(V());
    let rear = 0;
    let lunge = 0;
    let jaw = 0.06;
    let charge = 0;
    let droop = 0;
    let focus = 1;
    let aim = heart;
    const boss = this.boss;
    if (boss) {
      this.arena.heart.copy(heart);
      if (D.s === 'hover') boss.prowl(dt, this.arena, this.engaged);
      else if (D.s !== 'act') {
        boss.calm(dt);
        boss.vel.multiplyScalar(Math.exp(-6 * dt));
      }
      if (!this.engaged && this.hero.pos.distanceTo(this.S) > 34) aim = this.at(V(0, 1.5, 8));
    }

    switch (D.s) {
      case 'hover':
        // it holds, wary, while the technique gathers
        if (this.engaged && (boss || d.speed < 1.5) && this.H.s !== 'charge' && this.H.s !== 'release') D.wait -= dt;
        if (D.wait <= 0) {
          D.wait = lerp(0.75, 1.5, D.hp) * (0.7 + rnd() * 0.6);
          this.choose();
        }
        break;
      case 'act': {
        const over = boss!.run(dt, this.arena);
        ({ rear, jaw, charge, lunge } = boss!.want);
        focus = d.focus < 0.5 ? 0.2 : 1;
        if (over) this.toHover(lerp(0.45, 1.1, D.hp) / (1 + this.cycle * 0.15));
        break;
      }
      case 'roar':
        rear = smooth(0, 0.35, t) * (1 - smooth(1.2, 1.5, t));
        jaw = smooth(0.25, 0.4, t) * (1 - smooth(1.25, 1.5, t));
        charge = jaw * 0.35;
        if (t > 0.35 && t < 1.25) {
          this.alarm = 1;
          this.shake = Math.max(this.shake, 0.055);
          this.lens.focus.copy(d.headPos);
          if (this.flashes) this.lens.lines = Math.max(this.lens.lines, 0.2);
          if (t > 0.35 + D.mark * 0.22) {
            D.mark++;
            this.marks.ring(d.mouth(V()), 4.6, boss?.spec.color ?? '#ffb45e', 0.5, d.forward);
          }
        }
        if (t > 1.6) this.toHover(0.35);
        break;
      case 'breath': {
        aim = this.fireAim;
        if (t < 0.85) {
          rear = smooth(0, 0.55, t);
          charge = smooth(0.1, 0.8, t);
          jaw = 0.2 + 0.3 * charge;
          if (t < 0.65) this.fireAim.copy(heart);
          this.fireLight.position.copy(d.mouth(V()));
          this.fireLight.intensity = charge * 26;
        } else if (t < 2.65) {
          lunge = 0.3;
          jaw = 1;
          charge = 1;
          const to = V().subVectors(heart, this.fireAim);
          const far = to.length();
          if (far > 0.01) this.fireAim.addScaledVector(to, Math.min(1, (5.4 * dt) / far));
          this.fireAim.y = lerp(this.fireAim.y, groundHeight(this.fireAim.x, this.fireAim.z) + 0.5, 1 - Math.exp(-6 * dt));
          this.breathe(dt, t, d.mouth(V()), this.fireAim, FIRE);
          if (t > 1.15 && far < 1.7 && this.hero.pos.y < groundHeight(this.hero.pos.x, this.hero.pos.z) + 1.4) this.hurtHero(0.13, this.fireAim);
        }
        if (t > 3.05) this.toHover();
        break;
      }
      case 'volley': {
        const beat = (t - 0.6) / 0.52;
        const i = Math.floor(beat);
        const u = beat - i;
        rear = t < 0.6 ? smooth(0, 0.5, t) * 0.8 : smooth(0.35, 0.9, u) * 0.6;
        charge = t < 0.6 ? smooth(0.1, 0.55, t) : smooth(0.3, 0.95, u);
        if (beat >= 0 && i < 3) {
          lunge = (1 - smooth(0, 0.4, u)) * 0.55;
          jaw = 1 - smooth(0.25, 0.6, u) * 0.5;
          if (D.mark <= i) {
            D.mark = i + 1;
            this.shoot();
          }
        }
        if (i >= 3) {
          rear = charge = 0;
          if (t > 2.6) this.toHover();
        }
        break;
      }
      case 'dive': {
        const close = d.headPos.distanceTo(heart);
        const passing = d.route.length >= 5;
        focus = passing ? 0.45 : d.route.length > 1 ? 0.08 : 1;
        jaw = passing ? smooth(11, 5, close) : 0.05;
        charge = passing ? 0.4 : 0;
        if (passing && close < 1.9 && this.hero.pos.y < groundHeight(this.hero.pos.x, this.hero.pos.z) + 1) {
          this.hurtHero(0.17, d.base, 9);
        }
        if (d.speed > 8) this.sparks.emit(d.somewhere(V(), rnd() * 0.8), V(0, 0.5, 0), 0.8, 0.07, 0, -1);
        const g = groundHeight(d.headPos.x, d.headPos.z);
        if (d.headPos.y - g < 3 && rnd() < dt * 60) {
          this.puffs.emit(V(d.headPos.x, g + 0.2, d.headPos.z).add(V((rnd() - 0.5) * 2, 0, (rnd() - 0.5) * 2)), V((rnd() - 0.5) * 5, 1.2, (rnd() - 0.5) * 5), { life: 0.7, from: 0.4, to: 1.8, kind: DUST, drag: 2 });
        }
        if (!d.route.length) this.toHover(0.4);
        break;
      }
      case 'stagger':
        droop = smooth(0, 0.4, t) * (1 - smooth(3, 3.5, t));
        jaw = 0.35 * droop;
        focus = 0.7;
        if (rnd() < dt * 22) this.puffs.emit(d.somewhere(V(), rnd() * 0.5), V(0, 1.4, 0), { life: 0.9, from: 0.2, to: 0.9, kind: SOOT, lift: 1.5 });
        if (t > 3.5) {
          D.mad = 1;
          this.toHover(0.2);
        }
        break;
      case 'dying': {
        droop = smooth(0.2, 1.4, t) * 0.75;
        rear = smooth(0, 0.3, t) * (1 - smooth(0.6, 1.2, t));
        jaw = 1 - smooth(1.2, 2, t);
        d.gone = smooth(0.5, 3.1, t);
        this.fireLight.position.copy(d.base);
        this.fireLight.intensity = 60 * (1 - smooth(2, 3.2, t));
        for (let i = 0; i < 3; i++) {
          if (rnd() < 0.7) this.sparks.emit(d.somewhere(V(), rnd()), V((rnd() - 0.2) * 2, 1.5 + rnd() * 2, (rnd() - 0.5) * 2), 1.7, 0.09, rnd() < 0.7 ? 0 : 2, -2.2);
        }
        if (rnd() < dt * 26) this.puffs.emit(d.somewhere(V(), rnd()), V(1, 1.4, 0), { life: 0.9, from: 0.3, to: 1.4, kind: rnd() < 0.5 ? (boss?.spec.puff ?? FIRE) : SOOT, lift: 1.6 });
        if (['free', 'land'].includes(this.H.s) && t > 0.6) this.setH('cheer', 'victory');
        if (t > 3.3) {
          this.setD('gone');
          d.group.visible = false;
        }
        break;
      }
      case 'gone':
        return;
      case 'arrive':
        focus = d.route.length > 1 ? 0.1 : 1;
        if (!d.route.length) this.setD('roar');
        break;
    }

    const snap = D.s === 'breath' || D.s === 'volley' ? 13 : 8;
    d.rear = damp(d.rear, rear, snap, dt);
    d.lunge = damp(d.lunge, lunge, 16, dt);
    d.jaw = damp(d.jaw, jaw, 18, dt);
    d.charge = damp(d.charge, charge, 14, dt);
    d.droop = damp(d.droop, droop, 7, dt);
    d.focus = damp(d.focus, focus, 5, dt);
    dampV(d.aim, aim, 9, dt);
    d.step(dt);
  }

  private toHover(wait?: number) {
    if (wait !== undefined) this.D.wait = wait;
    this.setD('hover');
  }

  private breathe(dt: number, t: number, m: THREE.Vector3, to: THREE.Vector3, kind: number) {
    const dir = V().subVectors(to, m);
    const dist = dir.length();
    dir.divideScalar(dist);
    this.fireDebt += dt * 165;
    while (this.fireDebt > 1) {
      this.fireDebt--;
      const v = dir.clone().multiplyScalar(18 + rnd() * 5).add(V((rnd() - 0.5) * 2.6, (rnd() - 0.5) * 2.6, (rnd() - 0.5) * 2.6));
      this.puffs.emit(m.clone().addScaledVector(dir, rnd() * 0.5), v, { life: dist / 19 + 0.16, from: 0.35, to: 2.1, kind, drag: 0.35, lift: 1 });
      if (rnd() < 0.22 && t > 1.15) {
        const a = rnd() * TAU;
        this.puffs.emit(to, V(Math.cos(a) * 5, 1 + rnd() * 2, Math.sin(a) * 5), { life: 0.6, from: 0.7, to: 2.1, kind: rnd() < 0.75 ? kind : SOOT, drag: 2.4, lift: 3 });
      }
      if (rnd() < 0.25) this.sparks.emit(to, V((rnd() - 0.5) * 9, 3 + rnd() * 5, (rnd() - 0.5) * 9), 0.9, 0.07, 0, 3);
    }
    this.fireLight.position.lerpVectors(m, to, 0.62).add(V(0, 1.6, 0));
    this.fireLight.intensity = 52 + Math.sin(this.clock * 47) * 10;
    this.shake = Math.max(this.shake, 0.035);
  }

  private shoot() {
    const m = this.dragon.mouth(V());
    this.throwBall(m, V().subVectors(this.hero.heart(V()), m).normalize(), { speed: 13.5, homing: 0.9, dmg: 0.12, size: 1, kind: FIRE, color: '#ffc25a' });
  }

  private throwBall(from: THREE.Vector3, dir: THREE.Vector3, o: Pick<Ball, 'speed' | 'homing' | 'dmg' | 'size' | 'kind' | 'color'>) {
    const b = this.balls.find((q) => !q.on);
    if (!b) return;
    Object.assign(b, o, { on: true, mine: false, t: 0 });
    b.p.copy(from);
    b.v.copy(dir).multiplyScalar(o.speed);
    b.mesh.position.copy(from);
    b.mesh.visible = true;
    this.marks.star(from, 1.4 * o.size, o.color, 0.18);
    this.puffs.burst(from, 4, 3, { life: 0.4, from: 0.3, to: 1.1 * o.size, kind: o.kind, drag: 3 });
  }

  private douse(b: Ball) {
    b.on = false;
    b.mesh.visible = false;
  }

  private ballStep(dt: number) {
    const heart = this.hero.heart(V());
    const busy = this.balls.reduce((n, b) => n + (b.on ? 1 : 0), 0);
    for (const b of this.balls) {
      if (!b.on) continue;
      b.t += dt;
      const goal = b.mine ? this.dragon.headPos : heart;
      const sp = b.mine ? 27 : b.speed;
      // gentle homing: fireballs can be outrun, returned ones cannot
      b.v.addScaledVector(V().subVectors(goal, b.p).normalize().multiplyScalar(sp).sub(b.v), 1 - Math.exp(-(b.mine ? 9 : b.homing) * dt));
      b.p.addScaledVector(b.v, dt);
      b.mesh.position.copy(b.p);
      b.mesh.scale.setScalar((b.mine ? 1 : b.size) * (1 + Math.sin(b.t * 40) * 0.08));
      (b.mesh.material as THREE.MeshBasicMaterial).color.set(b.mine ? '#9ff0ff' : b.color).multiplyScalar(b.mine ? 2.6 : 2.1);
      if (busy < 8 || rnd() < 8 / busy) this.puffs.emit(b.p, b.v.clone().multiplyScalar(0.12), { life: 0.36, from: 1.15 * b.size, to: 0.5, kind: b.mine ? AZURE : b.kind, drag: 2 });
      const L = b.mine ? this.azureLight : this.fireLight;
      L.position.copy(b.p);
      L.intensity = Math.max(L.intensity, 18);
      const g = groundHeight(b.p.x, b.p.z);
      if (b.mine) {
        if (b.p.distanceTo(goal) < 1.4) {
          this.douse(b);
          this.hitDragon(0.032, b.p.clone(), 2, 0.06, b.v.clone().normalize());
        }
      } else if (b.p.distanceTo(heart) < 0.85 && this.H.inv <= 0) {
        this.douse(b);
        this.puffs.burst(b.p, 18, 6, { life: 0.6, from: 0.5, to: 2, kind: b.kind, drag: 3, lift: 2 });
        this.hurtHero(b.dmg, b.p.clone().sub(b.v));
      } else if (!b.homing && b.t > 1.9) {
        this.douse(b);
        this.puffs.burst(b.p, 3, 2, { life: 0.35, from: 0.4, to: 0.9, kind: b.kind, drag: 3 });
      } else if (b.p.y < g + 0.35 || b.t > 3) {
        this.douse(b);
        this.puffs.burst(b.p, 18, 6, { life: 0.6, from: 0.5, to: 2 * b.size, kind: b.kind, drag: 3, lift: 2 }, true);
        this.sparks.burst(b.p, 10, 9, 0);
        this.marks.ring(V(b.p.x, g + 0.12, b.p.z), 3 * b.size, b.color, 0.45, UP);
        this.shake = Math.max(this.shake, 0.07);
      }
    }
  }

  private waves() {
    const q = V();
    for (const c of this.arcs.pool as Crescent[]) {
      if (!c.on || !c.flying) continue;
      if (this.dragon.nearest(c.mesh.position, q) < 0.9) {
        const dir = c.v.clone().normalize();
        this.hitDragon(c.power > 1 ? 0.02 : 0.012, c.mesh.position.clone().addScaledVector(dir, 0.3), c.power > 1 ? 1 : 0, 0.04, dir);
        this.arcs.kill(c);
      }
    }
  }

  /* ---------------------------------------------------------------- */
  /* Autopilot: plays the hero like a choreographer                      */
  /* ---------------------------------------------------------------- */

  private think(dt: number) {
    const A = this.ai;
    const D = this.D;
    const H = this.H;
    const h = this.hero;
    const w = this.wish.set(0, 0, 0);
    A.t -= dt;
    const heart = h.heart(V());
    const home = this.at(HOME);
    const toDragon = V().subVectors(this.dragon.headPos, h.pos).setY(0);
    const run = (p: THREE.Vector3, stopAt = 0.5) => {
      const v = V().subVectors(p, h.pos).setY(0);
      if (v.length() > stopAt) w.copy(v.normalize());
    };
    if (H.s === 'down' || H.s === 'cheer' || H.s === 'charge' || H.s === 'release') return;

    if (!this.engaged) {
      this.travel(w);
      return;
    }

    const threat = this.hazards.threat(h.pos);
    if (threat && (H.s === 'free' || H.s === 'slash') && H.inv <= 0) {
      if (threat === 'shock') this.press('leap');
      else {
        const side = toDragon.lengthSq() > 0.01 ? toDragon.clone().normalize().cross(UP).multiplyScalar(A.side) : V(1, 0, 0);
        w.copy(side);
        this.press('dash');
      }
      return;
    }

    switch (D.s) {
      case 'act': {
        const b = this.boss!;
        if (this.balls.some((q) => q.on && !q.mine && q.p.distanceTo(heart) < 3.6) && (H.s === 'free' || H.t > 0.24)) {
          this.press('slash');
          break;
        }
        const d = b.nearest(heart, V());
        if (b.hot > 0 && d < 3.4 && H.s === 'free' && A.t <= 0) {
          w.copy(toDragon.normalize().cross(UP).multiplyScalar(A.side));
          this.press('dash');
          A.t = 0.7;
        } else if (b.want.jaw > 0.95 && b.memo.c.distanceTo(heart) < 3) {
          w.copy(toDragon.normalize().cross(UP).multiplyScalar(A.side));
        } else if (d > 2.6) run(this.dragon.headPos, 2.4);
        else if (A.t <= 0) {
          this.press('slash');
          A.t = 0.25;
        }
        break;
      }
      case 'breath': {
        if (D.t < 0.55) break;
        if (D.t < 2.65) {
          // circle away from the stream, dashing when it gets close
          const t = toDragon.normalize().cross(UP).multiplyScalar(A.side);
          if (h.pos.clone().sub(this.S).addScaledVector(t, 3).length() > ARENA_R - 1.5) A.side *= -1;
          w.copy(t).addScaledVector(V().subVectors(home, h.pos).setY(0), 0.05).normalize();
          if (D.t > 1 && this.fireAim.distanceTo(heart) < 2.7 && H.s === 'free' && A.t <= 0) {
            this.press('dash');
            A.t = 0.55;
          }
        } else if (!A.acted && H.s === 'free') {
          A.acted = true;
          this.press('leap');
        }
        break;
      }
      case 'volley':
        for (const b of this.balls) {
          if (b.on && !b.mine && b.p.distanceTo(heart) < 4.1 && (H.s === 'free' || (H.s === 'slash' && H.t > 0.24))) this.press('slash');
        }
        if (D.mark >= 3 && D.t > 2.2 && !A.acted && !this.balls.some((b) => b.on)) {
          A.acted = true;
          this.press('leap');
        }
        break;
      case 'dive': {
        const close = this.dragon.headPos.distanceTo(heart);
        if (!A.acted && this.homura.route.length >= 5 && close < 6.4) {
          A.acted = true;
          A.chain = 2;
          A.t = 0.42;
          this.wish.copy(toDragon.normalize().cross(UP).multiplyScalar(A.side));
          this.press(rnd() < 0.55 ? 'dash' : 'leap');
        } else if (A.acted && A.chain > 0 && A.t <= 0 && this.dragon.nearest(heart, V()) < 4.6) {
          A.chain--;
          A.t = 0.26;
          this.press('slash');
        } else if (this.homura.route.length < 5) run(home, 1.2);
        break;
      }
      case 'stagger':
        if (toDragon.length() > 2.9 && H.s === 'free') run(this.dragon.headPos, 2.6);
        else if (A.t <= 0) {
          this.press(D.t > 2.7 && !A.acted ? 'leap' : 'slash');
          if (D.t > 2.7) A.acted = true;
          A.t = 0.24;
        }
        break;
      case 'roar':
      case 'arrive':
        run(home, 1);
        break;
      case 'hover':
        if (H.spirit >= 1 && (this.boss || this.dragon.speed < 1.5) && H.s === 'free') {
          this.press('art');
          break;
        }
        if (A.chain > 0 && A.t <= 0) {
          A.chain--;
          A.t = 0.25;
          this.press('slash');
        } else if (A.t <= 0 && H.s === 'free') {
          const r = rnd();
          if (r < 0.5) {
            A.chain = 3;
            A.t = 0;
          } else if (r < 0.74) {
            this.press('leap');
            A.t = 1.2;
          } else {
            A.go.set((rnd() - 0.5) * 8, 0, 2 + rnd() * 4.5);
            A.t = 0.9;
          }
        }
        if (A.chain === 0 && H.s === 'free') run(A.go.lengthSq() ? this.at(A.go) : home, 0.7);
        break;
    }
  }

  /* ---------------------------------------------------------------- */

  step(dt: number) {
    this.clock += dt;
    // the first dragon gives a newcomer time to find the controls
    if (this.D.wait > 2.5 && this.clock < 20 && (this.auto || this.buf.t > 0 || this.wish.lengthSq() > 0.1)) this.D.wait = 2.5;
    this.stage(dt);
    if (this.auto) this.think(dt);
    this.hero.swimming = this.H.s === 'swim';
    this.heroStep(dt);
    this.wade(dt);
    for (const c of this.beasts.tick(dt, this.hero.pos)) this.hurtHero(c.dmg, c.from, 4);
    const h = this.hero;
const eyes = this.engaged && this.alive ? Math.atan2(this.dragon.headPos.x - h.pos.x, this.dragon.headPos.z - h.pos.z) : h.yaw;
    const rel = eyes - h.yaw;
    h.gaze = damp(h.gaze, clamp(((rel + Math.PI) % TAU + TAU) % TAU - Math.PI, -0.9, 0.9) * (this.H.s === 'free' ? 0.8 : 0.2), 8, dt);
    h.step(dt);
    if (h.sword.visible) {
      const cutting = ['slash', 'cut', 'release'].includes(this.H.s) ? 1 : 0;
      this.streak.push(h.guard(V()), h.tip(V()), cutting);
    }
    this.dragonStep(dt);
    this.ballStep(dt);
    this.hazards.step(dt, this.hero.pos);
    this.waves();
    this.arcs.step(dt);
    this.ghosts.step(dt);
    this.wyrm.track(this.dragon.headPos);
    this.wyrm.step(dt);
    if (this.wyrm.active) {
      const p = this.wyrm.tip(V());
      this.sparks.emit(p, V((rnd() - 0.5) * 8, (rnd() - 0.5) * 8, (rnd() - 0.5) * 8), 0.5, 0.1, 1, 2);
      this.puffs.emit(p, V((rnd() - 0.5) * 4, (rnd() - 0.5) * 4, (rnd() - 0.5) * 4), { life: 0.5, from: 0.5, to: 1.3, kind: AZURE, drag: 2 });
      this.azureLight.position.copy(p);
      this.azureLight.intensity = 60;
    }
    this.puffs.step(dt);
    this.sparks.step(dt);
    this.marks.step(dt);
    this.fireLight.intensity = damp(this.fireLight.intensity, 0, 7, dt);
    this.azureLight.intensity = damp(this.azureLight.intensity, 0, 7, dt);
    this.ambient.uDrift.value += dt * U.uWind.value;
    this.ambient.uCentre.value.set(h.pos.x, groundHeight(h.pos.x, h.pos.z), h.pos.z);
    U.uHero.value.copy(h.pos);
  }

  present() {
    this.hero.present();
    if (this.dragon.group.visible) this.dragon.present(this.cam.position);
    this.puffs.present();
    this.sparks.present();
    this.marks.present();
    this.streak.present();
    this.seal.present(this.hero.pos);
  }

  /* ---------------------------------------------------------------- */
  /* Camera cues                                                        */
  /* ---------------------------------------------------------------- */

  focusPoint() {
    const heart = this.hero.heart(V());
    const s = this.H.s;
    if (this.closeUp) {
      // face in the left third, leaving the right side for the technique card
      const a = this.hero.yaw + 0.2;
      return this.hero.pos.clone().add(V(Math.cos(a) * 0.5, 1.66, -Math.sin(a) * 0.5)).addScaledVector(V(Math.sin(this.hero.yaw), 0, Math.cos(this.hero.yaw)), 0.3);
    }
    if (s === 'charge') return heart.add(V(0, 0.25, 0));
    if (s === 'cheer' || this.D.s === 'gone' || !this.engaged) return heart.add(V(0, 1.1, -1));
    const d = this.dragon;
    const p = d.headPos.clone().lerp(d.base, 0.35);
    // long flights leave frame rather than dragging the camera around
    p.sub(this.S);
    p.set(clamp(p.x, -7, 7), clamp(p.y, 1, 6.8), clamp(p.z, -9, 5)).add(this.S);
    const f = heart.lerp(p, s === 'release' ? 0.55 : 0.42);
    f.y -= 0.55;
    return f;
  }

  /** The cut-in: a hard cut to the swordsman's eyes as the technique gathers. */
  get closeUp() {
    return this.H.s === 'charge' && this.H.t > 0.12 && this.H.t < 0.82;
  }

  /** `cut` changes when the shot should jump rather than glide. */
  shot(): { az: number; el: number; r: number; fov: number; k?: number; cut?: number } {
    const h = this.hero.pos;
    const b = this.dragon.base;
    const t = this.clock;
    const s = this.H.s;
    const side = clamp(Math.atan2(h.x - b.x, Math.max(0.5, h.z - b.z)), -0.8, 0.8);
    const az = side * 0.5 + Math.sin(t * 0.13) * 0.2 - 0.06;
    if (this.closeUp) return { az: this.hero.yaw + 0.2, el: -0.06, r: 2.2 - this.H.t * 0.3, fov: 0.82, k: 30, cut: 1 };
    if (s === 'charge') return { az: az + 0.4, el: -0.01, r: 7.2, fov: 0.9, k: 4.5 };
    if (s === 'release') return { az, el: 0.05, r: 13.5, fov: 1, k: 7 };
    if (!this.engaged && s !== 'cheer') return { az: -0.12 + Math.sin(t * 0.13) * 0.25, el: 0.09, r: 10, fov: 1, k: 1.2 };
    if (s === 'cheer' || this.D.s === 'gone') return { az: -0.42, el: 0.0, r: 8.4, fov: 0.95, k: 1.2 };
    const sep = Math.hypot(h.x - this.dragon.headPos.x, h.z - this.dragon.headPos.z);
    // never let the swordsman slip between the lens and the frame edge
    const f = this.focusPoint();
    const near = (h.x - f.x) * Math.sin(az) + (h.z - f.z) * Math.cos(az) + 8.4;
    const r = 11.9 + clamp(sep - 5, 0, 12) * 0.3;
    return { az, el: 0.05 + 0.035 * Math.sin(t * 0.09 + 1), r: Math.max(r, near), fov: 1, k: near > r || s === 'fall' ? 5 : 2 };
  }
}
