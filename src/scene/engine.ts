import * as THREE from 'three';
import { BIOMES, KEY_DIR, TAU, U, V, WATER, biomeAt, biomePaint, clamp, damp, disposeTree, groundHeight, lerp, placeName, throneNear, VILLAGE } from './shared';
import { buildSky } from './sky';
import { buildModel, SPECIES } from './species';
import { buildWorld } from './world';
import { ViewModel } from './viewmodel';
import { Post } from './post';
import { Duel, type Action, type DuelEvent, type DuelHud } from './duel';
import { Beasts } from './monsters';

export type { Action, DuelEvent };
export { HOMURA } from './duel';
export { GUARDIANS } from './guardians';
export type View = 'third' | 'first' | 'cinema';
export interface HudState extends Omit<DuelHud, 'way'> {
  view: View;
  frozen: boolean;
  /** the mouse is captured and steering the view */
  locked: boolean;
  region: string;
  /** rolling frame rate */
  fps: number;
  /** nearest guarded shrine: metres away, and bearing on screen (0 = straight ahead) */
  way: { name: string; dist: number; turn: number } | null;
}

export interface EngineCallbacks {
  onHud: (s: HudState) => void;
  onEvent: (e: DuelEvent) => void;
  onReady: () => void;
}

/**
 * `mp`: megapixel budget (so phones stay sharp and big monitors stay fast), MSAA, foliage density, shadow size, light shafts,
 * `full`: scenery casts shadows and effects light the scene, `reach`: chunks of world kept around the player
 */
/**
 * Player-chosen graphics. Nothing changes these behind your back; the engine
 * only picks a starting preset for the device.
 */
export interface Graphics {
  /** render scale on top of the display's own pixel ratio */
  scale: number;
  msaa: 0 | 2 | 4;
  shadows: boolean;
  shadowSize: number;
  /** light shafts from the sun */
  rays: boolean;
  /** glow strength on fire, embers and blades */
  bloom: number;
  /** grass and crown density */
  density: number;
  /** world chunks kept around you */
  reach: number;
}

export const PRESETS: Record<string, Graphics> = {
  Low: { scale: 0.7, msaa: 0, shadows: false, shadowSize: 1024, rays: false, bloom: 0.4, density: 0.2, reach: 2 },
  Medium: { scale: 0.85, msaa: 2, shadows: true, shadowSize: 1024, rays: true, bloom: 0.45, density: 0.4, reach: 3 },
  High: { scale: 1, msaa: 4, shadows: true, shadowSize: 2048, rays: true, bloom: 0.5, density: 0.7, reach: 3 },
  Ultra: { scale: 1.35, msaa: 4, shadows: true, shadowSize: 2048, rays: true, bloom: 0.5, density: 1, reach: 4 },
};
export type PresetName = keyof typeof PRESETS;

const clampG = (g: Graphics): Graphics => ({
  ...g,
  scale: clamp(g.scale, 0.5, 2),
  msaa: (g.msaa === 4 ? 4 : g.msaa === 2 ? 2 : 0) as 0 | 2 | 4,
  shadowSize: g.shadowSize >= 2048 ? 2048 : 1024,
  bloom: clamp(g.bloom, 0, 1.4),
  density: clamp(g.density, 0.15, 1),
  reach: Math.round(clamp(g.reach, 2, 4)),
});



const KEYS: Record<string, Action> = {
  KeyJ: 'slash', KeyK: 'dash', Space: 'leap', KeyL: 'art', KeyE: 'art', KeyQ: 'art',
};
const MOVES: Record<string, [number, number]> = {
  KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

export function createEngine(host: HTMLElement, cb: EngineCallbacks) {
  const gl = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
  gl.outputColorSpace = THREE.SRGBColorSpace;
  gl.toneMapping = THREE.NoToneMapping;
  gl.shadowMap.enabled = true;
  gl.setClearColor(0x9fd3f7, 1);
  const el = gl.domElement;
  el.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none';
  host.appendChild(el);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xb9dcf7, 0.0125);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.12, 2000);

  /* light rig: low sun, lavender fill, sky/ground bounce ------------- */
  const key = new THREE.DirectionalLight('#fff1dc', 2.75);
  key.position.copy(KEY_DIR).multiplyScalar(46);
  key.castShadow = true;
  const sc = key.shadow.camera;
  sc.left = sc.bottom = -17;
  sc.right = sc.top = 17;
  sc.near = 4;
  sc.far = 96;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.03;
  const fill = new THREE.DirectionalLight('#cfe3ff', 0.95);
  fill.position.set(7, 5, 12);
  const hemi = new THREE.HemisphereLight('#cfeaff', '#6d8f5b', 1.7);
  scene.add(key, key.target, fill, hemi);

  const sky = buildSky();
  const world = buildWorld();
  scene.add(sky.group, world.group, camera);

  const duel = new Duel(scene, camera, { onEvent: cb.onEvent });
  duel.beasts.solid = (p, r) => world.collide(p, r);
  duel.collide = (p) => world.collide(p, 0.42);
  const hands = new ViewModel(duel.hero);
  // dev hook: lets a test harness walk the world without a pad
  if (import.meta.env.DEV) {
    const w = window as unknown as Record<string, unknown>;
    w.duel = duel;
    // and the world functions, so a harness can ask the engine what it thinks a place is
    w.probe = (x: number, z: number) => {
      const pv = new THREE.Vector4();
      biomePaint(x, z, pv);
      const b = biomeAt(x, z);
      return { biome: b.id, name: b.name, paint: [pv.x, pv.y, pv.z, pv.w], h: groundHeight(x, z), where: placeName(x, z) };
    };
  }
  camera.add(hands.group);
  const post = new Post(gl);

  /* quality ---------------------------------------------------------- */
  const info = gl.getContext().getExtension('WEBGL_debug_renderer_info');
  const name = info ? String(gl.getContext().getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  const soft = /swiftshader|llvmpipe|software/i.test(name);
  const coarse = matchMedia('(pointer: coarse)').matches;
  const url = new URLSearchParams(location.search);
  const forced = url.get('graphics');
  let preset: PresetName | 'Custom' = forced && PRESETS[forced] ? (forced as PresetName) : soft || coarse ? 'Medium' : 'High';
  let gfx = clampG({ ...PRESETS[preset] });
  const saved = url.get('graphics') ? null : (() => {
    try {
      const raw = localStorage.getItem('dusk-graphics');
      return raw ? (JSON.parse(raw) as Graphics) : null;
    } catch {
      return null;
    }
  })();
  if (saved) gfx = clampG({ ...gfx, ...saved });
  let msaa = -1;

  function resize() {
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    // the display's own density times the player's scaler, kept under 8 megapixels
    const native = Math.min(window.devicePixelRatio || 1, 2);
    const dpr = Math.max(0.4, Math.min(native * gfx.scale, Math.sqrt(8e6 / (w * h)), 3));
    gl.setPixelRatio(dpr);
    gl.setSize(w, h, false);
    if (gfx.msaa !== msaa) {
      msaa = gfx.msaa;
    }
    post.setSize(w * dpr, h * dpr, msaa);
    camera.aspect = w / h;
    lens(true);
    camera.updateProjectionMatrix();
  }
  function applyGraphics() {
    world.setDensity(gfx.density, gfx.reach);
    world.setShadows(gfx.shadows);
    duel.setGlow(gfx.shadows);
    post.rays = gfx.rays;
    post.bloom = gfx.bloom;
    key.castShadow = gfx.shadows;
    key.shadow.autoUpdate = gfx.shadows;
    gl.shadowMap.type = gfx.scale < 0.75 ? THREE.BasicShadowMap : THREE.PCFShadowMap;
    if (key.shadow.mapSize.x !== gfx.shadowSize) {
      key.shadow.mapSize.set(gfx.shadowSize, gfx.shadowSize);
      key.shadow.map?.dispose();
      key.shadow.map = null;
    }
    resize();
    try {
      localStorage.setItem('dusk-graphics', JSON.stringify(gfx));
    } catch {
      /* a blocked storage is not worth an error */
    }
  }

  /** rolling frames per second, shown in the menu */
  let fps = 0;
  let fpsAcc = 0;
  let fpsN = 0;

  /* camera -------------------------------------------------------------- */
  let view: View = 'third';
  let frozen = false;
  let zoom = 1;
  /** player-steered direction; yaw matches the hero's */
  const look = { yaw: Math.PI - 0.12, pitch: -0.02, idle: 9, dx: 0, dy: 0 };
  const eye = V(0, 2, 0);
  const focus = V(0, 3, 0);
  const dir = V(0, 0, -1);
  const shake = V();
  const orbit = { az: -0.2, el: 0.1, r: 13 };
  const boom = { r: 7, base: 0 };
  let lastCut = 0;

  /** Portrait screens need a wider lens to keep both fighters framed. */
  function fovFor() {
    const a = camera.aspect;
    if (view === 'first') return a < 0.9 ? 82 : 64;
    if (view === 'third') return a < 0.9 ? 68 : a < 1.3 ? 58 : 50;
    return (a < 0.9 ? 58 : a < 1.3 ? 48 : 40) * duel.shot().fov;
  }
  function lens(snap: boolean, dt = 0) {
    const want = fovFor() * (view !== 'cinema' && duel.sprint && Math.hypot(duel.hero.vel.x, duel.hero.vel.z) > 9 ? 1.07 : 1);
    if (!snap && Math.abs(want - camera.fov) < 0.01) return;
    camera.fov = snap ? want : damp(camera.fov, want, 7, dt);
    camera.updateProjectionMatrix();
  }

  const wrap = (a: number) => (((a + Math.PI) % TAU) + TAU) % TAU - Math.PI;
  const facing = (out: THREE.Vector3) =>
    out.set(Math.sin(look.yaw) * Math.cos(look.pitch), Math.sin(look.pitch), Math.cos(look.yaw) * Math.cos(look.pitch));

  /**
   * When the player is not steering, the third-person view eases round to what
   * matters, so keyboard-only and touch players never have to fight the camera.
   */
  function assist(dt: number) {
    look.idle += dt;
    if (view !== 'third' || frozen || look.idle < (locked ? 4 : 1.4)) return;
    const h = duel.hero;
    if (duel.engaged && duel.dragon.group.visible) {
      const d = duel.dragon;
      const x = lerp(d.base.x, d.headPos.x, 0.5) - h.pos.x;
      const z = lerp(d.base.z, d.headPos.z, 0.5) - h.pos.z;
      const far = Math.hypot(x, z);
      if (far < 3) return;
      const k = 1 - Math.exp(-2.1 * dt);
      look.yaw += wrap(Math.atan2(x, z) - look.yaw) * k;
      look.pitch += (clamp(Math.atan2(d.headPos.y - h.pos.y - 2, far) * 0.42 - 0.04, -0.2, 0.32) - look.pitch) * k;
    } else {
      const v = Math.hypot(h.vel.x, h.vel.z);
      if (v < 2) return;
      const off = wrap(Math.atan2(h.vel.x, h.vel.z) - look.yaw);
      if (Math.abs(off) < 2.3) look.yaw += off * (1 - Math.exp(-0.9 * dt));
      look.pitch += (-0.1 - look.pitch) * (1 - Math.exp(-0.7 * dt));
    }
  }

  function aim(dt: number, snap = false) {
    const h = duel.hero;
    assist(dt);
    const ease = (k: number) => (snap ? 1 : 1 - Math.exp(-k * dt));
    if (view === 'cinema') {
      const s = duel.shot();
      const cut = s.cut ?? 0;
      if (cut !== lastCut) snap = true;
      lastCut = cut;
      focus.lerp(duel.focusPoint(), ease(cut ? 30 : duel.engaged ? 3.2 : 6));
      const e = ease(s.k ?? 1.5);
      orbit.az += (s.az - orbit.az) * e;
      orbit.el += (s.el - orbit.el) * e;
      orbit.r += (s.r * zoom * (camera.aspect < 0.9 ? 1.12 : 1) - orbit.r) * e;
      const c = Math.cos(orbit.el);
      camera.position.set(
        focus.x + Math.sin(orbit.az) * c * orbit.r,
        focus.y + Math.sin(orbit.el) * orbit.r,
        focus.z + Math.cos(orbit.az) * c * orbit.r,
      );
      camera.position.y = Math.max(camera.position.y, groundHeight(camera.position.x, camera.position.z) + 0.45);
      camera.lookAt(focus);
      camera.getWorldDirection(dir);
      look.yaw = Math.atan2(dir.x, dir.z);
      look.pitch = 0;
    } else {
      facing(dir);
      // vertical easing soaks up bumps in the ground; sideways the eye stays glued to the hero
      eye.x = h.pos.x;
      eye.z = h.pos.z;
      // in first person you can duck under: look down while swimming and the head goes under the surface
      const dip = view === 'first' && duel.swimming ? Math.max(0, -Math.sin(look.pitch)) * 2.3 : 0;
      eye.y += (h.pos.y + (view === 'first' ? 1.98 - dip : 2.05) - eye.y) * ease(view === 'first' ? 22 : 12);
      if (view === 'first') camera.position.copy(eye).addScaledVector(dir, 0.12);
      else {
        const rest = (duel.engaged ? 8 : 6) * (camera.aspect < 0.9 ? 1.12 : 1) * zoom;
        boom.base += (rest - boom.base) * ease(2);
        const flat = Math.hypot(dir.x, dir.z) || 1;
        focus.set(eye.x - (dir.z / flat) * 0.45, eye.y, eye.z + (dir.x / flat) * 0.45);
        const back = focus.clone().addScaledVector(dir, -boom.base);
        // never let a pillar or arch push the lens into Ren's head
        const room = Math.max(3.2, boom.base * world.clearView(focus, back));
        boom.r += (room - boom.r) * ease(room < boom.r ? 24 : 4);
        camera.position.copy(focus).addScaledVector(dir, -boom.r);
        // while swimming the lens rides above the surface rather than skimming it
        const floor = Math.max(
          groundHeight(camera.position.x, camera.position.z) + 0.4,
          WATER + (duel.swimming ? 0.7 : 0.18),
        );
        if (camera.position.y < floor) camera.position.y = floor;
      }
      camera.lookAt(V().copy(view === 'first' ? camera.position : focus).addScaledVector(dir, view === 'first' ? 10 : 7));
    }
    duel.look.fp = view === 'first' && !duel.auto;
    duel.look.dir.copy(dir);
    lens(snap, dt);
    if (view === 'first') hands.update(dt, Math.hypot(h.vel.x, h.vel.z), look.dx, look.dy);
    look.dx = look.dy = 0;
  }

  function setView(v: View) {
    if (v === view) return;
    if (v === 'cinema') {
      const d = camera.position.clone().sub(focus);
      orbit.r = Math.max(4, d.length());
      orbit.az = Math.atan2(d.x, d.z);
      orbit.el = 0.1;
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (view === 'cinema') boom.base = boom.r = 9;
    view = v;
    zoom = 1;
    look.idle = 0;
    duel.hero.setHidden(v === 'first');
    hands.group.visible = v === 'first';
    duel.showGhosts(v !== 'first');
    aim(0, true);
    pushHud();
  }

  /* input ------------------------------------------------------------- */
  const held = new Set<string>();
  const stick = { x: 0, y: 0 };
  let shift = false;
  let locked = false;
  /** false once the browser has refused to capture the mouse (sandboxed previews do) */
  let lockable = !coarse && 'requestPointerLock' in el;
  /** quarter turns the page has applied to the canvas, so drags still follow the finger */
  let turned = false;

  const take = () => { if (duel.auto) { duel.auto = false; pushHud(); } };
  function act(a: Action) {
    take();
    duel.press(a);
  }
  function wish(out: THREE.Vector3) {
    let x = stick.x;
    let y = stick.y;
    held.forEach((k) => {
      x += MOVES[k][0];
      y += MOVES[k][1];
    });
    const l = Math.hypot(x, y);
    if (l < 0.12) return out.set(0, 0, 0);
    if (l > 1) { x /= l; y /= l; }
    const f = V(dir.x, 0, dir.z).normalize();
    return out.set(f.x * y - f.z * x, 0, f.z * y + f.x * x);
  }
  function steer(dx: number, dy: number, gain: number) {
    if (view === 'cinema') setView('third');
    const k = gain * (camera.fov / 60);
    look.yaw = wrap(look.yaw - dx * k);
    look.pitch = clamp(look.pitch - dy * k, view === 'first' ? -1.35 : -0.95, view === 'first' ? 1.35 : 0.75);
    look.dx += dx * k;
    look.dy += dy * k;
    look.idle = 0;
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const onButton = (e.target as HTMLElement)?.closest?.('button, a, input');
    if (e.code in MOVES) {
      if (onButton && e.code.startsWith('Arrow') && (e.target as HTMLElement).tagName === 'INPUT') return;
      held.add(e.code);
      take();
      e.preventDefault();
    } else if (e.code.startsWith('Shift')) {
      // tap to dash, keep holding to sprint
      if (!e.repeat && !shift) act('dash');
      shift = true;
    } else if (e.code in KEYS && !(onButton && e.code === 'Space')) {
      if (!e.repeat) act(KEYS[e.code]);
      e.preventDefault();
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    held.delete(e.code);
    if (e.code.startsWith('Shift')) shift = false;
  };
  const release = () => {
    held.clear();
    shift = false;
  };
  const onVisible = () => {
    // time spent in a background tab is not a slow frame
    last = performance.now();
    fpsAcc = 0;
    fpsN = 0;
    release();
  };

  const down = { id: -1, x: 0, y: 0, lx: 0, ly: 0, t: 0, far: false };
  function capture() {
    const refuse = () => {
      lockable = false;
      pushHud();
    };
    try {
      const p = el.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(refuse);
    } catch {
      refuse();
    }
  }
  const onDown = (e: PointerEvent) => {
    if (locked) {
      if (e.button === 0) act('slash');
      if (e.button === 2) act('dash');
      return;
    }
    if (down.id >= 0) return;
    Object.assign(down, { id: e.pointerId, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, t: performance.now(), far: false });
  };
  const onMove = (e: PointerEvent) => {
    if (locked) {
      // browsers occasionally report one absurd jump while capturing
      if (Math.abs(e.movementX) < 400 && Math.abs(e.movementY) < 400) steer(e.movementX, e.movementY, 0.0021);
      return;
    }
    if (e.pointerId !== down.id) return;
    let dx = e.clientX - down.lx;
    let dy = e.clientY - down.ly;
    if (!down.far && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) return;
    down.far = true;
    down.lx = e.clientX;
    down.ly = e.clientY;
    if (turned) [dx, dy] = [dy, -dx];
    steer(dx, dy, e.pointerType === 'mouse' ? 0.0042 : 0.0062);
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerId !== down.id) return;
    down.id = -1;
    if (down.far || performance.now() - down.t > 320 || e.type === 'pointercancel') return;
    if (e.button === 2) act('dash');
    else if (e.pointerType === 'mouse' && lockable && view !== 'cinema') capture();
    else act('slash');
  };
  const onLock = () => {
    locked = document.pointerLockElement === el;
    down.id = -1;
    look.idle = 0;
    if (!locked) release();
    pushHud();
  };
  const onLockError = () => {
    lockable = false;
    pushHud();
  };
  const onWheel = (e: WheelEvent) => {
    zoom = clamp(zoom * Math.exp(e.deltaY * 0.0009), 0.5, 1.9);
  };
  const noMenu = (e: Event) => e.preventDefault();
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', onVisible);
  document.addEventListener('pointerlockchange', onLock);
  document.addEventListener('pointerlockerror', onLockError);
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('contextmenu', noMenu);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  el.addEventListener('wheel', onWheel, { passive: true });

  /* loop --------------------------------------------------------------- */
  let raf = 0;
  let last = performance.now();
  let hudClock = 0;
  let tick = 0;
  let lastHud = '';
  let region = '';
  function pushHud() {
    const { way, ...d } = duel.hud();
    const p = duel.hero.pos;
    if (tick % 6 === 0 || !region) {
      const den = duel.beasts.near(p);
      // where am I: which of the six lands, and which belt of the hex
      region = placeName(p.x, p.z);
      if (Math.hypot(p.x - VILLAGE.x, p.z - VILLAGE.z) < 60) region = '竈野 Kazemura · the village';
      const t = throneNear(p.x, p.z, 150);
      if (t) region += ` · ${t.kanji} ${t.name}`;
      else if (den && den.dist < 190 && !den.cleared) region += ` · ${BIOMES[den.biome].kanji} ${den.name}`;
    }
    const w = way && {
      name: way.name,
      dist: Math.round(way.dist),
      turn: Math.round((wrap(look.yaw - Math.atan2(way.x - p.x, way.z - p.z)) * 180) / Math.PI),
    };
    const s: HudState = { ...d, way: w, view, frozen, locked, region, fps: Math.round(fps) };
    const id = [s.hero.toFixed(3), s.dragon.toFixed(3), s.spirit.toFixed(2), s.auto, s.engaged, s.name, s.beaten.join(), view, frozen, locked, region, s.fps, w?.name, w?.dist, w?.turn].join('|');
    if (id === lastHud) return;
    lastHud = id;
    cb.onHud(s);
  }

  function simulate(real: number) {
    if (frozen) return;
    const n = Math.max(1, Math.ceil(real / (1 / 60)));
    wish(duel.wish);
    duel.sprint = (shift || (coarse && !duel.engaged && Math.hypot(stick.x, stick.y) > 0.92)) && duel.wish.lengthSq() > 0.1;
    for (let i = 0; i < n; i++) {
      const h = (real / n) * duel.timeScale(real / n);
      U.uTime.value += h;
      duel.step(h);
    }
    // two or three milliseconds a frame is enough to stay ahead of a sprint
    world.update(real, duel.hero.pos, duel.alarm, soft ? 14 : 3.5);
    duel.present();
    U.uWind.value = damp(U.uWind.value, 1 + duel.alarm * 1.6, 2.5, real);
  }

  const lx = V().crossVectors(V(0, 1, 0), KEY_DIR).normalize();
  const ly = V().crossVectors(KEY_DIR, lx);
  function light() {
    // the shadow frustum follows the fight in whole texels, so edges never crawl
    const h = duel.hero.pos;
    const c = V(h.x + dir.x * 6, groundHeight(h.x, h.z), h.z + dir.z * 6);
    if (view === 'cinema') c.set(lerp(h.x, focus.x, 0.6), c.y, lerp(h.z, focus.z, 0.6));
    const px = 34 / key.shadow.mapSize.x;
    const a = c.dot(lx);
    const b = c.dot(ly);
    c.addScaledVector(lx, Math.round(a / px) * px - a).addScaledVector(ly, Math.round(b / px) * px - b);
    key.target.position.copy(c);
    key.position.copy(KEY_DIR).multiplyScalar(46).add(c);
  }

  function draw(real: number) {
    aim(real);
    const s = frozen ? 0 : duel.shake * (view === 'first' ? 0.55 : 1);
    const t = performance.now() * 0.001;
    shake.set(Math.sin(t * 61) + Math.sin(t * 37.7), Math.sin(t * 53 + 1) + Math.sin(t * 41.3), 0).multiplyScalar(s * 0.5);
    camera.position.add(shake.applyQuaternion(camera.quaternion));
    camera.updateMatrixWorld();
    light();
    duel.lens.under = clamp((WATER - camera.position.y) * 2.2);
    // slower machines refresh shadows on alternate frames
    if (gfx.scale < 0.8 && tick % 2) key.shadow.needsUpdate = false;
    tick++;
    post.render(scene, camera, duel.lens);
    camera.position.sub(shake);
  }

  let firstFrame = true;
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const ms = now - last;
    last = now;
    // software renderers catch up in bigger steps so the duel stays in real time
    const real = clamp(ms / 1000, 0.0001, soft ? 0.6 : 0.12);
    simulate(real);
    draw(real);
    fpsAcc += ms; fpsN++;
    if (fpsN >= 20) {
      fps = 1000 / (fpsAcc / fpsN);
      fpsAcc = 0;
      fpsN = 0;
      lastHud = ''; // push the new number out
    }
    hudClock += real;
    if (hudClock > 0.08) {
      hudClock = 0;
      pushHud();
    }
    if (firstFrame) {
      firstFrame = false;
      cb.onReady();
    }
  }

  const ro = new ResizeObserver(resize);
  ro.observe(host);
  applyGraphics();
  duel.reset();
  world.prime(duel.hero.pos);
  world.update(0, duel.hero.pos, 0, 0);
  aim(0, true);
  pushHud();
  let dead = false;
  const warm = Promise.race([post.warm(scene, camera).catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
  Promise.all([sky.ready, warm]).then(() => {
    if (dead) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  });


  function setGraphics(next: Partial<Graphics> & { preset?: PresetName }) {
      if (next.preset && PRESETS[next.preset]) {
        preset = next.preset;
        const { preset: drop, ...rest } = next;
        void drop;
        gfx = clampG({ ...PRESETS[preset], ...rest });
      } else {
        gfx = clampG({ ...gfx, ...next });
        // a preset name is only kept while every control still matches it
        preset = (Object.keys(PRESETS) as PresetName[]).find((k) => JSON.stringify(PRESETS[k]) === JSON.stringify(gfx)) ?? 'Custom';
      }
      applyGraphics();
      lastHud = '';
      pushHud();
  }

  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__duel = {
      THREE, scene, camera, duel, world, U, look, gl, setView, setGraphics, makeModel: buildModel, species: SPECIES, Beasts: duel.beasts.constructor as typeof Beasts, get graphics() { return { ...gfx, preset }; }, biome: (x: number, z: number) => world.biome(new THREE.Vector3(x, 0, z)), ground: groundHeight,
      stop: () => cancelAnimationFrame(raf),
      run: (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) { simulate(1 / 60); aim(1 / 60); } },
      draw: () => { draw(1 / 600); pushHud(); },
      hold: (...k: string[]) => { release(); k.forEach((c) => (c === 'Shift' ? (shift = true) : held.add(c))); },
      /** drop the player anywhere */
      warp: (x: number, z: number) => {
        duel.hero.pos.set(x, groundHeight(x, z), z);
        duel.hero.vel.set(0, 0, 0);
        eye.set(x, groundHeight(x, z) + 2, z);
        world.prime(duel.hero.pos);
        for (let i = 0; i < 400 && world.pending; i++) world.update(1 / 60, duel.hero.pos, 0, 50);
        duel.hero.resetCloth();
      },
      at: (p: number[], t: number[], fov = 40) => {
        camera.position.set(p[0], p[1], p[2]);
        camera.lookAt(t[0], t[1], t[2]);
        camera.fov = fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        post.render(scene, camera, duel.lens);
      },
    };
  }

  return {
    act,
    setStick(x: number, y: number) { stick.x = x; stick.y = y; if (x || y) take(); },
    setAuto(on: boolean) { duel.auto = on; pushHud(); },
    setView,
    get canCapture() { return lockable; },
    setTurned(on: boolean) { turned = on; },
    setFrozen(on: boolean) { frozen = on; pushHud(); },
    setFlashes(on: boolean) { duel.flashes = on; },
    startOver() {
      duel.startOver();
      world.prime(duel.hero.pos);
      look.yaw = Math.PI - 0.12;
      aim(0, true);
      pushHud();
    },
    freeMouse() { if (document.pointerLockElement) document.exitPointerLock(); },
    get graphics(): Graphics & { preset: PresetName | 'Custom' } { return { ...gfx, preset }; },
    setGraphics,
    dispose() {
      dead = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      if (document.pointerLockElement === el) document.exitPointerLock();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', onVisible);
      document.removeEventListener('pointerlockchange', onLock);
      document.removeEventListener('pointerlockerror', onLockError);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      post.dispose();
      sky.dispose();
      world.dispose();
      disposeTree(scene);
      gl.dispose();
      el.remove();
    },
  };
}

export type Engine = ReturnType<typeof createEngine>;
