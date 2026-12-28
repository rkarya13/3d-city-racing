import * as THREE from 'three';
import {
  BIOMES, TAU, U, V, WATER, addOutline, biomeAt, biomePaint, cellOf, shoreDist, clamp, curveSweep, disposeTree, gradient,
  groundHeight, hash, lerp, loftY, merge, noiseAt, outlineMat, paint, pathDist, pathMask, place, rng, roadPoint, roadsNear,
  siteAt, siteDist, siteNear, smooth, sweep, toon, waterNear, type Biome, type Road, type Site,
} from './shared';
import {
  BLADE, GIANTS, waterMaterial, LEAF_TINTS, barkMaterial, buildGlowcaps, buildLake, buildLilies, buildLitter, buildMist, buildRidges, buildShrineProps,
  buildTorii, foliageGeometry, foliageMaterial, glowcapParts, grassMaterial, groundMaterial, growTree, leafKeep, plantTrees, rockGeometry,
  spiritMaker, type Leaf, type Spirit, type Tree,
} from './forest';

/** Chunk size in metres and ground quads per side. */
const CH = 40;
const SEG = 36;
/** Grass lives in smaller cells that wrap around the player. */
const GC = 8;
const GN = 9;

export interface Collider { x: number; z: number; r: number; tall: boolean }

interface Patch {
  key: string;
  x: number;
  z: number;
  group: THREE.Group;
  solid: Collider[];
  spirits: Spirit[];
  /** geometry this patch alone owns */
  own: THREE.BufferGeometry[];
  leaves: { g: THREE.InstancedBufferGeometry; total: number }[];
  /** only worth drawing up close */
  near: THREE.Object3D[];
  job: Generator<void> | null;
}

/** A tree flattened to arrays, ready to be stamped into a chunk. */
interface Stamp { pos: Float32Array; nor: Float32Array; uv: Float32Array; h: Float32Array; idx: ArrayLike<number>; leaf: Leaf[]; R: number }

export function buildWorld() {
  const group = new THREE.Group();

  /* ---------------------------------------------------------------- */
  /* Shared assets: everything the wild is made from is defined once     */
  /* ---------------------------------------------------------------- */

  const bark = barkMaterial();
  const { mat: leafMat, uKeep } = foliageMaterial();
  const ground = groundMaterial();
  const water = waterMaterial();
  const torii = buildTorii();
  const props = buildShrineProps();
  const lilies = buildLilies();
  const litter = buildLitter();
  const homeTrees = plantTrees();
  const caps = buildGlowcaps(homeTrees, props.boulders);
  const capParts = glowcapParts();
  const makeSpirit = spiritMaker();
  const mist = buildMist();
  const ridges = buildRidges();
  const lake = buildLake();
  const gate = torii.group.children[0] as THREE.Mesh;
  const instLine = props.lantern.line.material as THREE.Material;
  const gateLine = outlineMat({ key: 'inst', width: 0.022 });
  const rockMat = (props.group.children[3] as THREE.Mesh).material as THREE.Material;
  const VIOLET = new THREE.Color(3.4, 0.36, 1.5);
  const WHITE = new THREE.Color(1, 1, 1);

  /* One landmark per biome: the thing that tells you which land you have walked into. */
  const landmarks = (() => {
    const lr = rng(1717);
    const boneMat = toon({ key: 'landBone', vertexColors: true, rim: 0.9 });
    const ribs: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      const h = 3.1 * Math.sin(Math.PI * (0.2 + 0.7 * t)) + 0.4;
      const z = (t - 0.5) * 6.4;
      ribs.push(paint(curveSweep(
        [V(-1.7, 0, z), V(-1.3, h * 0.72, z), V(0, h, z), V(1.3, h * 0.72, z), V(1.7, 0, z)],
        11, (k) => 0.17 * (1 - Math.abs(k - 0.5) * 0.9) + 0.01, (k) => 0.12 * (1 - Math.abs(k - 0.5) * 0.8) + 0.01, 7,
      ), gradient('#f2e9d6', '#b8a88f')));
    }
    ribs.push(paint(sweep([V(0, 3.4, -3.9), V(0, 3.6, 0), V(0, 3.3, 3.9)], () => 0.24, undefined, 9), gradient('#e9dcc2', '#a2917a')));
    for (const s of [-1, 1]) {
      ribs.push(paint(new THREE.SphereGeometry(0.34, 10, 8).scale(1, 0.8, 1.5).translate(s * 1.75, 0.3, 3.9), '#ddd0b8'));
    }
    const skull = merge([
      paint(new THREE.SphereGeometry(0.5, 12, 10).scale(1, 0.85, 1.4), '#efe6d4'),
      paint(new THREE.SphereGeometry(0.34, 10, 8).scale(1.05, 0.6, 1.3).translate(0, -0.18, 0.6), '#d8cbb2'),
      paint(curveSweep([V(-0.36, 0.28, 0.1), V(-0.52, 0.78, -0.1), V(-0.34, 1.1, -0.42)], 8, (t) => 0.1 * (1 - t) + 0.015, undefined, 6), '#c9b795'),
      paint(curveSweep([V(0.36, 0.28, 0.1), V(0.52, 0.78, -0.1), V(0.34, 1.1, -0.42)], 8, (t) => 0.1 * (1 - t) + 0.015, undefined, 6), '#c9b795'),
    ]);

    // fen: toadstool houses
    const shroom = merge([
      paint(sweep([V(0, 0, 0), V(0.06, 0.6, 0), V(0, 1.25, 0)], (t) => 0.3 - t * 0.12, (t) => 0.26 - t * 0.1, 10), '#e6ddc4'),
      paint(loftY([
        { z: 1.05, w: 0.3, t: 0.3, b: 0.3 }, { z: 1.15, w: 1.1, t: 1.1, b: 1.1 }, { z: 1.45, w: 1.05, t: 1.05, b: 1.05 },
        { z: 1.75, w: 0.6, t: 0.6, b: 0.6 }, { z: 1.85, w: 0.06, t: 0.06, b: 0.06 },
      ], 18, 2), gradient('#1d8f8a', '#3fd2b4', '#a8fff0')),
    ]);

    // glade: singing crystals
    const crystal = merge(Array.from({ length: 5 }, (_, i) => {
      const a = (i / 5) * TAU;
      const h = 1.4 + lr() * 1.8;
      return paint(new THREE.OctahedronGeometry(0.4 + lr() * 0.3, 0).scale(0.6, h, 0.6)
        .translate(Math.cos(a) * 0.6, h * 0.45, Math.sin(a) * 0.6), gradient('#3b1f7a', '#7ad7ff', '#e6fbff'));
    }));

    // ridge: split stone columns with ember in the crack
    const pillar = merge([
      paint(curveSweep([V(0, -0.4, 0), V(0.1, 1.6, 0.1), V(-0.1, 3.4, -0.1), V(0.15, 4.8, 0)], 9, (t) => 0.62 - t * 0.2, (t) => 0.55 - t * 0.18, 7), gradient('#241a20', '#3a2a2c', '#1c1418')),
      paint(new THREE.BoxGeometry(0.22, 4.9, 0.9).translate(0.42, 2.3, 0), '#4a1f18'),
    ]);
    const vent = paint(new THREE.ConeGeometry(0.55, 1.1, 9).translate(0, 0.42, 0), gradient('#2a1512', '#5e1f14', '#ff7a26'));

    // moor: a milestone lantern where the village fields end
    const lantern = merge([
      paint(new THREE.BoxGeometry(0.9, 0.32, 0.9).translate(0, 0.16, 0), gradient('#8f8874', '#6b6555')),
      paint(new THREE.CylinderGeometry(0.3, 0.38, 1.2, 6).translate(0, 0.9, 0), gradient('#a49a83', '#7d7563')),
      paint(new THREE.ConeGeometry(0.66, 0.52, 6).translate(0, 1.78, 0), gradient('#6f6a58', '#4d493c')),
      paint(new THREE.BoxGeometry(0.26, 0.32, 0.26).translate(0, 1.42, 0.36), '#ffd9a0'),
    ]);

    // desert: a sand-scoured monolith, leaning out of the dune
    const monolith = merge([
      paint(new THREE.CylinderGeometry(0.2, 0.58, 4.8, 5).rotateZ(0.12).translate(0, 2.3, 0), gradient('#d8b273', '#a07a44', '#6b5232')),
      paint(new THREE.BoxGeometry(1.5, 0.3, 1.5).translate(0, 0.14, 0), gradient('#c39a5f', '#7d5f38')),
    ]);

    const line = outlineMat({ key: 'inst', width: 0.02 });
    return {
      barrens: { geo: ribs.length ? merge(ribs) : skull, mat: boneMat, line, scale: 1, tall: true },
      fen: { geo: shroom, mat: boneMat, line, scale: 1, tall: true },
      glade: { geo: crystal, mat: new THREE.MeshBasicMaterial({ vertexColors: true }), line: null as THREE.Material | null, scale: 1, tall: false },
      ridge: { geo: pillar, mat: toon({ key: 'landStone', vertexColors: true, rim: 0.8 }), line, scale: 1, tall: true },
      moor: { geo: lantern, mat: toon({ key: 'landStone', vertexColors: true, rim: 0.8 }), line, scale: 1, tall: true },
      desert: { geo: monolith, mat: toon({ key: 'landStone', vertexColors: true, rim: 0.8 }), line, scale: 1, tall: true },
      vent: { geo: vent, mat: new THREE.MeshBasicMaterial({ vertexColors: true }), line: null as THREE.Material | null, scale: 1, tall: false },
    };
  })();
  const ventMat = landmarks.vent.mat as THREE.MeshBasicMaterial;

  const stamps: Stamp[] = [];
  {
    const r = rng(8080);
    for (let i = 0; i < 9; i++) {
      const big = i > 6;
      const wood: THREE.BufferGeometry[] = [];
      const leaf: Leaf[] = [];
      const R = big ? 1.15 + r() * 0.25 : 0.5 + r() * 0.5;
      growTree({ x: 0, z: 0, R, H: big ? 15 + r() * 3 : 10 + r() * 6, pal: 0 }, r, wood, leaf);
      const g = merge(wood);
      stamps.push({
        pos: g.getAttribute('position').array as Float32Array, nor: g.getAttribute('normal').array as Float32Array,
        uv: g.getAttribute('uv').array as Float32Array, h: g.getAttribute('aH').array as Float32Array, idx: g.index!.array, leaf, R,
      });
    }
  }
  const rocks = Array.from({ length: 6 }, (_, i) => rockGeometry(rng(300 + i)));

  /* ground index is the same for every chunk */
  const pv = new THREE.Vector4();
  const groundIdx = (() => {
    const idx: number[] = [];
    const w = SEG + 1;
    for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) {
      const a = j * w + i;
      idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
    return new THREE.BufferAttribute(new Uint16Array(idx), 1);
  })();

  let shadows = true;
  const casts = (m: THREE.Mesh) => {
    m.userData.casts = true;
    m.castShadow = shadows;
    return m;
  };
  const blank = (key: string, x: number, z: number): Patch => ({
    key, x, z, group: new THREE.Group(), solid: [], spirits: [], own: [], leaves: [], near: [], job: null,
  });

  /* ---------------------------------------------------------------- */
  /* Generators. Each yields between steps so a frame can stop midway    */
  /* ---------------------------------------------------------------- */

  function addLeaves(c: Patch, leaf: Leaf[], r: () => number, cx: number, cy: number, cz: number, rad: number) {
    if (!leaf.length) return;
    const g = foliageGeometry(leaf, r, V(cx, cy, cz), rad);
    c.leaves.push({ g, total: leaf.length });
    c.own.push(g);
    c.group.add(new THREE.Mesh(g, leafMat));
  }

  function scatter(
    c: Patch, geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], near = true, cast = false, colors?: THREE.Color[],
  ) {
    if (!mats.length) return null;
    const m = new THREE.InstancedMesh(geo, mat, mats.length);
    mats.forEach((x, i) => m.setMatrixAt(i, x));
    colors?.forEach((x, i) => m.setColorAt(i, x));
    m.computeBoundingSphere();
    if (cast) casts(m);
    if (near) c.near.push(m);
    c.group.add(m);
    return m;
  }

  const xf = (x: number, y: number, z: number, yaw: number, s: number | THREE.Vector3 = 1, tilt = 0) =>
    new THREE.Matrix4().compose(
      V(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw, tilt * 0.7, 'YXZ')),
      typeof s === 'number' ? V(s, s, s) : s,
    );

  function* growChunk(c: Patch): Generator<void> {
    const x0 = c.x - CH / 2;
    const z0 = c.z - CH / 2;
    const ci = Math.round(c.x / CH);
    const cj = Math.round(c.z / CH);
    const r = rng(Math.floor(hash(ci, cj, 40) * 2 ** 31));
    const inside = (x: number, z: number) => x >= x0 && x < x0 + CH && z >= z0 && z < z0 + CH;

    /* ground ------------------------------------------------------- */
    const n = SEG + 3;
    const st = CH / SEG;
    const H = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) H[j * n + i] = groundHeight(x0 + (i - 1) * st, z0 + (j - 1) * st);
      if (j % 10 === 9) yield;
    }
    const w = SEG + 1;
    const pos = new Float32Array(w * w * 3);
    const nor = new Float32Array(w * w * 3);
    const gnd = new Float32Array(w * w * 2);
    const mod = new Float32Array(w * w * 4);
    const wet = new Float32Array(w * w * 2);
    let lo = 1e9;
    let hi = -1e9;
    for (let j = 0; j < w; j++) {
      for (let i = 0; i < w; i++) {
        const k = j * w + i;
        const q = (j + 1) * n + i + 1;
        const x = x0 + i * st;
        const z = z0 + j * st;
        const h = H[q];
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
        pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
        const nx = (H[q - 1] - H[q + 1]) / (2 * st);
        const nz = (H[q - n] - H[q + n]) / (2 * st);
        const l = 1 / Math.sqrt(nx * nx + nz * nz + 1);
        nor[k * 3] = nx * l; nor[k * 3 + 1] = l; nor[k * 3 + 2] = nz * l;
        gnd[k * 2] = pathDist(x, z);
        gnd[k * 2 + 1] = siteDist(x, z);
        biomePaint(x, z, pv);
        mod[k * 4] = pv.x; mod[k * 4 + 1] = pv.y; mod[k * 4 + 2] = pv.z; mod[k * 4 + 3] = pv.w;
        wet[k * 2] = Math.max(0, WATER - h);
        wet[k * 2 + 1] = 1 - smooth(0, 3.2, Math.abs(shoreDist(x, z)));
      }
      if (j % 12 === 11) yield;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aGround', new THREE.BufferAttribute(gnd, 2));
    g.setAttribute('aMod', new THREE.BufferAttribute(mod, 4));
    g.setAttribute('aWet', new THREE.BufferAttribute(wet, 2));
    g.setIndex(groundIdx);
    const gm = new THREE.Mesh(g, ground);
    gm.receiveShadow = true;
    gm.renderOrder = 2; // after everything that stands on it
    c.own.push(g);
    c.group.add(gm);
    // water: one flat sheet at the surface, drawn only where the ground lies beneath it
    let deep = 0;
    for (let k = 0; k < w * w; k++) deep = Math.max(deep, wet[k * 2]);
    if (deep > 0) {
      const wp = new Float32Array(w * w * 3);
      for (let k = 0; k < w * w; k++) {
        wp[k * 3] = pos[k * 3];
        wp[k * 3 + 1] = WATER + 0.02;
        wp[k * 3 + 2] = pos[k * 3 + 2];
      }
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.BufferAttribute(wp, 3));
      wg.setAttribute('aWet', new THREE.BufferAttribute(wet, 2));
      wg.setIndex(groundIdx);
      const wm = new THREE.Mesh(wg, water);
      wm.renderOrder = 4;
      c.own.push(wg);
      c.group.add(wm);
    }
    yield;

    /* trees --------------------------------------------------------- */
    const s = siteNear(c.x, c.z);
    const biome = biomeAt(c.x, c.z);
    const dense = biome.dense;
    const put: { x: number; z: number; y: number; s: number; yaw: number; pal: number; st: Stamp }[] = [];
    for (let k = 0; k < 30 && put.length < 11; k++) {
      const x = x0 + 2.2 + r() * (CH - 4.4);
      const z = z0 + 2.2 + r() * (CH - 4.4);
      const roll = r();
      const pick = r();
      const which = r();
      const size = 0.82 + r() * 0.4;
      const yaw = r() * TAU;
      if (roll > dense) continue;
      const near = siteNear(x, z);
      if (near) {
        const lx = x - near.x;
        const lz = z - near.z;
        const d = Math.hypot(lx, lz);
        if (d < (near.id === '0,0' ? 57 : 33)) continue;
        if (lz < 0 && d < 78 && Math.abs(lx) < 8.5 - lz * 0.16) continue; // keep the view to the sun open
      }
      if (pathDist(x, z) < 3.8 || put.some((t) => Math.hypot(t.x - x, t.z - z) < 5)) continue;
      const y = groundHeight(x, z);
      if (y < WATER + 0.9) continue;
      const pal = biome.id === 'dusk' ? (pick < 0.7 ? 0 : pick < 0.87 ? 1 : 2) : pick < 0.8 ? biome.pal : 0;
      put.push({ x, z, y, s: size, yaw, pal, st: stamps[which < 0.09 ? 7 + Math.floor(pick * 2) : Math.floor(which * 6.99)] });
    }
    if (put.length) {
      let nv = 0;
      let ni = 0;
      for (const t of put) { nv += t.st.pos.length / 3; ni += t.st.idx.length; }
      const P = new Float32Array(nv * 3);
      const N = new Float32Array(nv * 3);
      const T = new Float32Array(nv * 2);
      const A = new Float32Array(nv);
      const I = new Uint32Array(ni);
      const leaf: Leaf[] = [];
      let v = 0;
      let q = 0;
      for (const t of put) {
        const cs = Math.cos(t.yaw);
        const sn = Math.sin(t.yaw);
        const S = t.st;
        const m = S.pos.length / 3;
        T.set(S.uv, v * 2);
        A.set(S.h, v);
        for (let i = 0; i < S.idx.length; i++) I[q++] = S.idx[i] + v;
        for (let i = 0; i < m; i++, v++) {
          const px = S.pos[i * 3] * t.s;
          const py = S.pos[i * 3 + 1] * t.s;
          const pz = S.pos[i * 3 + 2] * t.s;
          const wx = t.x + px * cs + pz * sn;
          const wz = t.z - px * sn + pz * cs;
          // roots settle onto whatever slope the tree landed on
          const sink = py < 3 ? (groundHeight(wx, wz) - t.y) * smooth(3, 0.2, py) : 0;
          P[v * 3] = wx; P[v * 3 + 1] = t.y + py + sink; P[v * 3 + 2] = wz;
          const ax = S.nor[i * 3];
          const az = S.nor[i * 3 + 2];
          N[v * 3] = ax * cs + az * sn; N[v * 3 + 1] = S.nor[i * 3 + 1]; N[v * 3 + 2] = -ax * sn + az * cs;
        }
        for (const l of S.leaf) {
          // the ash lands keep only a dry tuft of a crown
          if (biome.dead && r() > 0.3) continue;
          leaf.push([
            t.x + (l[0] * cs + l[2] * sn) * t.s, t.y + l[1] * t.s, t.z + (-l[0] * sn + l[2] * cs) * t.s,
            l[3] * cs + l[5] * sn, l[4], -l[3] * sn + l[5] * cs, l[6] * t.s, l[7], t.pal,
          ]);
        }
        c.solid.push({ x: t.x, z: t.z, r: S.R * t.s * 1.08 + 0.15, tall: true });
        yield;
      }
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.BufferAttribute(P, 3));
      tg.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      tg.setAttribute('uv', new THREE.BufferAttribute(T, 2));
      tg.setAttribute('aH', new THREE.BufferAttribute(A, 1));
      tg.setIndex(new THREE.BufferAttribute(I, 1));
      const tm = casts(new THREE.Mesh(tg, bark));
      tm.receiveShadow = true;
      c.near.push(addOutline(tm, 0.022));
      c.own.push(tg);
      c.group.add(tm);
      yield;
      addLeaves(c, leaf, r, c.x, (lo + hi) / 2 + 9, c.z, 36 + (hi - lo) / 2);
      yield;
    }

    /* roads: lanterns in the open, tunnels of gates, stepping stones --- */
    const lamps: THREE.Matrix4[] = [];
    const gates: THREE.Matrix4[] = [];
    const stones: THREE.BufferGeometry[] = [];
    const seen = new Set<Road>();
    for (const [qx, qz] of [[x0, z0], [x0 + CH, z0], [x0, z0 + CH], [x0 + CH, z0 + CH]]) for (const road of roadsNear(qx, qz)) if (road) seen.add(road);
    for (const road of seen) {
      const count = Math.floor(road.len / 3);
      for (let k = 9; k < count - 9; k++) {
        const t = (k * 3) / road.len;
        const p = roadPoint(road, t);
        const tunnel = road.gates > 0 && Math.abs(t - road.gates) < 0.1;
        const side = k % 10 === 0 ? 1 : -1;
        const spot = tunnel ? p : roadPoint(road, t, side * 2.9);
        if (!inside(spot.x, spot.z)) continue;
        const y = groundHeight(spot.x, spot.z);
        if (tunnel) {
          const b = roadPoint(road, t + 0.004);
          const yaw = Math.atan2(b.x - p.x, b.z - p.z);
          // on a slope the gate stands from its lower foot, so neither pillar hangs in the air
          const foot = [-1, 1].map((e) => groundHeight(p.x + Math.cos(yaw) * 2.05 * e, p.z - Math.sin(yaw) * 2.05 * e));
          gates.push(xf(p.x, Math.max(Math.min(foot[0], foot[1]), groundHeight(p.x, p.z) - 0.9) - 0.05, p.z, yaw, 0.5));
          for (const e of [-1, 1]) c.solid.push({ x: p.x + Math.cos(yaw) * 2.05 * e, z: p.z - Math.sin(yaw) * 2.05 * e, r: 0.34, tall: false });
          if (y > WATER) stones.push(place(rocks[k % 6].clone(), V(p.x, y - 0.02, p.z), new THREE.Euler(0, k, 0), V(0.62, 0.11, 0.55)));
        } else if (k % 5 === 0 && y > WATER + 0.2) {
          lamps.push(xf(spot.x, y, spot.z, k));
          c.solid.push({ x: spot.x, z: spot.z, r: 0.55, tall: false });
        }
      }
    }
    // the great gate standing in the lake, straight down the sun path
    const LONE = { x: 10, z: -100 };
    if (inside(LONE.x, LONE.z)) {
      gates.push(xf(LONE.x, WATER - 0.6, LONE.z, 0, 1.5));
      for (const e of [-1, 1]) c.solid.push({ x: LONE.x + 6.15 * e, z: LONE.z, r: 1, tall: true });
    }
    scatter(c, props.lantern.mesh.geometry, props.lantern.mesh.material as THREE.Material, lamps, false, true);
    scatter(c, props.lantern.fire.geometry, props.fireMat, lamps, false);
    scatter(c, props.lantern.line.geometry, instLine, lamps);
    scatter(c, gate.geometry, gate.material as THREE.Material, gates, false, true);
    scatter(c, gate.geometry, gateLine, gates);
    yield;

    /* rocks, and the spirits that sit on them ------------------------ */
    const rockN = Math.floor(r() * 3.6);
    for (let k = 0; k < rockN; k++) {
      const x = x0 + 2 + r() * (CH - 4);
      const z = z0 + 2 + r() * (CH - 4);
      const sz = 0.55 + r() * r() * 1.3;
      const yaw = r() * TAU;
      const lucky = r();
      if (siteDist(x, z) < 26 || pathDist(x, z) < 2.4 + sz || put.some((t) => Math.hypot(t.x - x, t.z - z) < 2.4 + sz)) continue;
      const y = groundHeight(x, z);
      stones.push(place(rocks[k % 6].clone(), V(x, y - sz * 0.2, z), new THREE.Euler(0, yaw, 0), V(sz * (1 + lucky * 0.3), sz * 0.74, sz)));
      c.solid.push({ x, z, r: sz * 1.12, tall: false });
      if (lucky < 0.45 && y > WATER) {
        const sp = makeSpirit(V(x, y + sz * 0.48, z), lucky * 60, yaw);
        c.spirits.push(sp);
        c.near.push(sp.o);
        c.group.add(sp.o);
      }
    }
    if (stones.length) {
      const rg = merge(stones);
      const m = casts(new THREE.Mesh(rg, rockMat));
      m.receiveShadow = true;
      c.near.push(addOutline(m, 0.02));
      c.own.push(rg);
      c.group.add(m);
    }
    yield;

    /* the landmark of whichever land this chunk sits in ---------------- */
    if (biome.id !== 'dusk') {
      const mark = landmarks[biome.id as 'barrens' | 'fen' | 'glade' | 'ridge' | 'moor' | 'desert'];
      const mats: THREE.Matrix4[] = [];
      const vents: THREE.Matrix4[] = [];
      for (let k = 0; k < 4; k++) {
        const x = x0 + 6 + r() * (CH - 12);
        const z = z0 + 6 + r() * (CH - 12);
        if (siteDist(x, z) < 34 || pathDist(x, z) < 6) continue;
        if (biome.id === 'fen' ? !waterNear(x, z, 10) : groundHeight(x, z) < WATER + 0.6) continue;
        if (biome.id !== 'fen' && waterNear(x, z, 5)) continue;
        const yaw = r() * TAU;
        const sc = (0.7 + r() * 0.7) * (biome.id === 'barrens' ? 0.9 : 1);
        mats.push(xf(x, groundHeight(x, z) - 0.15, z, yaw, sc, (r() - 0.5) * 0.1));
        if (mark.tall) c.solid.push({ x, z, r: 0.55 * sc, tall: true });
        if (biome.id === 'ridge') {
          const a = r() * TAU;
          const d = 3 + r() * 5;
          const vx = x + Math.cos(a) * d;
          const vz = z + Math.sin(a) * d;
          if (groundHeight(vx, vz) > WATER + 0.4) vents.push(xf(vx, groundHeight(vx, vz) - 0.1, vz, r() * TAU, 0.7 + r() * 1.1));
        }
      }
      scatter(c, mark.geo, mark.mat, mats, false, mark.tall);
      if (mark.line) scatter(c, mark.geo, mark.line, mats, true);
      if (vents.length) scatter(c, landmarks.vent.geo, ventMat, vents, true);
      yield;
    }

    /* undergrowth ---------------------------------------------------- */
    const flowers: THREE.Matrix4[] = [];
    const beds = biome.id === 'glade' ? 4 : biome.id === 'fen' ? 3 : biome.id === 'dusk' ? (r() < 0.5 ? 2 : 1) : 1;
    for (let k = 0; k < beds; k++) {
      const bx = x0 + 4 + r() * (CH - 8);
      const bz = z0 + 4 + r() * (CH - 8);
      const many = 12 + Math.floor(r() * 16);
      if (siteDist(bx, bz) < 30) continue;
      for (let i = 0; i < many; i++) {
        const a = r() * TAU;
        const d = Math.sqrt(r()) * 2.6;
        const x = bx + Math.cos(a) * d * 1.3;
        const z = bz + Math.sin(a) * d;
        const y = groundHeight(x, z);
        if (y < WATER + 0.25 || pathDist(x, z) < 1.7) continue;
        flowers.push(xf(x, y - 0.02, z, r() * TAU, 0.8 + r() * 0.55, (r() - 0.5) * 0.2));
      }
    }
    scatter(c, lilies.geometry, lilies.material as THREE.Material, flowers);
    const shrooms: THREE.Matrix4[] = [];
    const hues: THREE.Color[] = [];
    for (const t of put) {
      if (r() > 0.5) continue;
      const a0 = r() * TAU;
      const many = 3 + Math.floor(r() * 4);
      for (let i = 0; i < many; i++) {
        const a = a0 + i * 0.34;
        const d = t.st.R * t.s * 1.9 + 0.35 + r() * 1.1;
        const x = t.x + Math.cos(a) * d;
        const z = t.z + Math.sin(a) * d;
        shrooms.push(xf(x, groundHeight(x, z) - 0.03, z, r() * TAU, 0.9 + r() * 1.6, (r() - 0.5) * 0.3));
        hues.push(r() < 0.7 ? WHITE : VIOLET);
      }
    }
    scatter(c, capParts.stem, caps.stemMat, shrooms);
    scatter(c, capParts.cap, caps.capMat, shrooms, true, false, hues);
    const fallen: THREE.Matrix4[] = [];
    const tints: THREE.Color[] = [];
    const drop = biome.id === 'fen' ? 120 : biome.id === 'glade' ? 70 : biome.id === 'barrens' ? 0 : biome.id === 'ridge' ? 24 : 90;
    for (let i = 0; i < drop; i++) {
      const x = x0 + r() * CH;
      const z = z0 + r() * CH;
      const k = Math.floor(r() * LEAF_TINTS.length);
      const y = groundHeight(x, z);
      const size = 0.8 + r() * 0.9;
      const yaw = r() * TAU;
      const tilt = (r() - 0.5) * 0.5;
      if (y < WATER + 0.1 || (s && Math.hypot(x - s.x, z - s.z) < 14)) continue;
      fallen.push(xf(x, y + 0.015, z, yaw, size, tilt));
      tints.push(LEAF_TINTS[k]);
    }
    const lit = scatter(c, litter.geometry, litter.material as THREE.Material, fallen, true, false, tints);
    if (lit) lit.receiveShadow = true;
  }

  const spiritSpots = [0, 2, 4, 6, 7, 9].map((i) => props.boulders[i]);

  /** A shrine is the first clearing's stonework set down elsewhere, with a forest of its own. */
  function* growSite(c: Patch, s: Site): Generator<void> {
    const home = s.id === '0,0';
    const r = rng(home ? 12 : Math.floor(hash(s.i, s.j, 50) * 2 ** 31));
    const kit = new THREE.Group();
    kit.position.set(s.x, s.y, s.z);
    if (home) kit.add(torii.group, props.group, lilies, caps.group, litter);
    else kit.add(torii.group.clone(true), props.group.clone(true), lilies.clone(), caps.group.clone(true), litter.clone());
    kit.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && (m.castShadow || m.userData.casts)) casts(m);
    });
    c.group.add(kit);
    for (const e of [-1, 1]) c.solid.push({ x: s.x + 4.1 * e, z: s.z - 15, r: 0.72, tall: true });
    for (const [x, z] of props.spots) c.solid.push({ x: s.x + x, z: s.z + z, r: 0.55, tall: false });
    for (const [x, z, b] of props.boulders) c.solid.push({ x: s.x + x, z: s.z + z, r: b * 1.2, tall: false });
    const at = (x: number, z: number, up: number) => V(s.x + x, groundHeight(s.x + x, s.z + z) + up, s.z + z);
    [...spiritSpots.map(([x, z, b]) => at(x, z, b * 0.46)), at(-4.9, -14.2, 0), at(4.95, -14.4, 0)].forEach((p, i) => {
      const sp = makeSpirit(p, i * 2.7, Math.atan2(s.x - p.x, s.z - p.z));
      c.spirits.push(sp);
      c.near.push(sp.o);
      c.group.add(sp.o);
    });
    yield;

    const list: Tree[] = home
      ? homeTrees
      : GIANTS.map((t) => ({ x: s.x + t.x, z: s.z + t.z, R: t.R * (0.85 + r() * 0.3), H: t.H * (0.9 + r() * 0.2), pal: r() < 0.68 ? biomeAt(s.x, s.z).pal : 0 }))
          .filter((t) => pathDist(t.x, t.z) > t.R + 1.4);
    // a few trees at a time, so finishing a shrine never costs a frame
    const batch = home ? 12 : 2;
    for (let b = 0; b < list.length; b += batch) {
      const wood: THREE.BufferGeometry[] = [];
      const leaf: Leaf[] = [];
      const mid = V();
      const some = list.slice(b, b + batch);
      for (const t of some) {
        growTree(t, r, wood, leaf);
        mid.add(V(t.x, 0, t.z).divideScalar(some.length));
        c.solid.push({ x: t.x, z: t.z, r: t.R * 1.12 + 0.1, tall: true });
        yield;
      }
      const wg = merge(wood);
      const m = casts(new THREE.Mesh(wg, bark));
      m.receiveShadow = true;
      c.near.push(addOutline(m, 0.022));
      c.own.push(wg);
      c.group.add(m);
      yield;
      addLeaves(c, leaf, r, mid.x, s.y + 10, mid.z, 18 + Math.max(...some.map((t) => Math.hypot(t.x - mid.x, t.z - mid.z))));
      yield;
    }
  }

  /* ---------------------------------------------------------------- */
  /* Streaming                                                          */
  /* ---------------------------------------------------------------- */

  const patches = new Map<string, Patch>();
  let queue: Patch[] = [];
  let reach = 3;
  let keep = 1;
  let grown = 0;

  function want(px: number, pz: number) {
    const ci = Math.round(px / CH);
    const cj = Math.round(pz / CH);
    for (let j = -reach; j <= reach; j++) {
      for (let i = -reach; i <= reach; i++) {
        const key = `c${ci + i},${cj + j}`;
        if (patches.has(key)) continue;
        const c = blank(key, (ci + i) * CH, (cj + j) * CH);
        c.job = growChunk(c);
        patches.set(key, c);
        queue.push(c);
      }
    }
    const si = cellOf(px);
    const sj = cellOf(pz);
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const s = siteAt(si + i, sj + j);
        if (!s || patches.has(`s${s.id}`) || Math.hypot(s.x - px, s.z - pz) > reach * CH + 35) continue;
        const c = blank(`s${s.id}`, s.x, s.z);
        c.job = growSite(c, s);
        patches.set(c.key, c);
        queue.push(c);
      }
    }
    const far = (reach + 1.6) * CH;
    for (const [key, c] of patches) {
      const site = key[0] === 's';
      if (Math.max(Math.abs(c.x - px), Math.abs(c.z - pz)) < far + (site ? 60 : 0)) continue;
      if (key === 's0,0') { // the first shrine owns the shared originals, so it sleeps instead
        c.group.visible = false;
        continue;
      }
      patches.delete(key);
      queue = queue.filter((q) => q !== c);
      group.remove(c.group);
      c.own.forEach((g) => g.dispose());
      c.group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
    }
    const h = patches.get('s0,0');
    if (h) h.group.visible = Math.hypot(h.x - px, h.z - pz) < far + 60;
    const d = (c: Patch) => Math.hypot(c.x - px, c.z - pz) - (c.key[0] === 's' ? 30 : 0);
    queue.sort((a, b) => d(a) - d(b));
  }

  function grow(budget: number) {
    const t0 = performance.now();
    while (queue.length && performance.now() - t0 < budget) {
      const c = queue[0];
      if (c.job!.next().done) {
        c.job = null;
        queue.shift();
        grown++;
        group.add(c.group);
        dress(c);
      }
    }
  }

  const eye = V();
  /** Distance-dependent detail for one patch. */
  function dress(c: Patch) {
    const half = c.key[0] === 's' ? 24 : CH / 2;
    const d = Math.hypot(Math.max(0, Math.abs(c.x - eye.x) - half), Math.max(0, Math.abs(c.z - eye.z) - half));
    const close = d < 46;
    for (const o of c.near) o.visible = close;
    for (const l of c.leaves) l.g.instanceCount = Math.ceil(l.total * keep * leafKeep(Math.max(0, d - 8)));
  }

  /* ---------------------------------------------------------------- */
  /* Grass: a ring of cells that wraps around the player                 */
  /* ---------------------------------------------------------------- */

  let per = 0;
  let blades: {
    mesh: THREE.Mesh; off: THREE.InstancedBufferAttribute; shp: THREE.InstancedBufferAttribute;
    gnd: THREE.InstancedBufferAttribute; mod: THREE.InstancedBufferAttribute;
  } | null = null;
  const slots = new Array<string>(GN * GN).fill('');
  const grassMat = grassMaterial();

  function setGrass(count: number) {
    if (count === per && blades) return;
    per = count;
    if (blades) {
      group.remove(blades.mesh);
      blades.mesh.geometry.dispose();
    }
    const n = GN * GN * per;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(BLADE.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(BLADE.normal, 3));
    g.setIndex(BLADE.index);
    const mk = (k: number) => new THREE.InstancedBufferAttribute(new Float32Array(n * k), k).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    const off = mk(4);
    const shp = mk(4);
    const gnd = mk(2);
    const mod = mk(4);
    g.setAttribute('aOff', off);
    g.setAttribute('aShape', shp);
    g.setAttribute('aGround', gnd);
    g.setAttribute('aMod', mod);
    g.instanceCount = n;
    const mesh = new THREE.Mesh(g, grassMat);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    blades = { mesh, off, shp, gnd, mod };
    slots.fill('');
    group.add(mesh);
  }

  function sow(ci: number, cj: number, slot: number) {
    const b = blades!;
    const r = rng(Math.floor(hash(ci, cj, 60) * 2 ** 31));
    const O = b.off.array as Float32Array;
    const S = b.shp.array as Float32Array;
    const G = b.gnd.array as Float32Array;
    const M = b.mod.array as Float32Array;
    for (let k = 0; k < per; k++) {
      const i = slot * per + k;
      const x = (ci + r()) * GC;
      const z = (cj + r()) * GC;
      const yaw = r() * TAU;
      const a = r();
      const e = r();
      const d = pathDist(x, z);
      const p = d > 3 ? 0 : pathMask(x, z, d);
      const y = groundHeight(x, z);
      const bare = p > 0.35 + a * 0.5 || y < WATER + 0.12;
      O[i * 4] = x; O[i * 4 + 1] = y - 0.02; O[i * 4 + 2] = z; O[i * 4 + 3] = yaw;
      S[i * 4] = bare ? 0 : lerp(0.2, 0.5, noiseAt(x * 0.09, z * 0.09, 1)) * (1 - p * 0.6) * (0.7 + a * 0.6);
      S[i * 4 + 1] = bare ? 0 : 0.062 * (0.8 + e * 0.5);
      S[i * 4 + 2] = 0.1 + e * 0.35;
      S[i * 4 + 3] = r();
      G[i * 2] = d;
      G[i * 2 + 1] = siteDist(x, z);
      // blades take the colour of the land they grow from
      const bm = BIOMES[biomeAt(x, z).id];
      M[i * 4] = bm.ground.r * 1.25; M[i * 4 + 1] = bm.ground.g * 1.25; M[i * 4 + 2] = bm.ground.b * 1.25;
      M[i * 4 + 3] = bm.id === 'dusk' ? 0 : 0.8;
    }
    for (const [at, n] of [[b.off, 4], [b.shp, 4], [b.gnd, 2], [b.mod, 4]] as const) {
      at.addUpdateRange(slot * per * n, per * n);
      at.needsUpdate = true;
    }
  }

  function mow(px: number, pz: number, most: number) {
    if (!blades) return;
    const ci = Math.floor(px / GC);
    const cj = Math.floor(pz / GC);
    const half = (GN - 1) / 2;
    const todo: [number, number, number, number][] = [];
    for (let j = -half; j <= half; j++) {
      for (let i = -half; i <= half; i++) {
        const a = ci + i;
        const b = cj + j;
        const slot = (((b % GN) + GN) % GN) * GN + (((a % GN) + GN) % GN);
        if (slots[slot] !== `${a},${b}`) todo.push([i * i + j * j, a, b, slot]);
      }
    }
    if (!todo.length) return;
    todo.sort((a, b) => a[0] - b[0]);
    for (const [, a, b, slot] of todo.slice(0, most)) {
      slots[slot] = `${a},${b}`;
      sow(a, b, slot);
    }
  }

  /* ---------------------------------------------------------------- */

  group.add(ridges, lake, mist.mesh);
  let panic = 0;
  let tick = 0;
  let lastKey = '';

  return {
    group,
    get pending() { return queue.length; },
    get grown() { return grown; },

    /** Blocking: grow what surrounds a point before the first frame. */
    prime(p: THREE.Vector3) {
      eye.copy(p);
      want(p.x, p.z);
      const close = queue.filter((c) => Math.hypot(c.x - p.x, c.z - p.z) < CH * 1.9);
      const rest = queue.filter((c) => !close.includes(c));
      queue = close;
      grow(1e9);
      queue = rest;
      mow(p.x, p.z, 1e9);
    },

    /** `alarm` 0..1: how frightened the spirits are (roars, big impacts). */
    update(dt: number, p: THREE.Vector3, alarm: number, budget: number) {
      const t = U.uTime.value;
      const y = groundHeight(p.x, p.z);
      eye.copy(p);
      ridges.position.set(p.x, 0, p.z);
      lake.position.set(p.x, WATER, p.z);
      mist.uAt.value.set(p.x, lerp(mist.uAt.value.y, y, 1 - Math.exp(-2 * dt)), p.z);
      const key = `${Math.round(p.x / CH)},${Math.round(p.z / CH)},${reach}`;
      if (key !== lastKey) {
        lastKey = key;
        want(p.x, p.z);
      }
      grow(budget);
      mow(p.x, p.z, budget > 6 ? 6 : 3);
      if (tick++ % 12 === 0) patches.forEach((c) => !c.job && dress(c));

      panic = Math.max(panic - dt * 0.5, alarm);
      props.fireMat.color.set('#ffb04a').multiplyScalar(1.9 + Math.sin(t * 7.3) * 0.18 + Math.sin(t * 13.1) * 0.12);
      caps.capMat.color.setScalar(0.9 + 0.22 * Math.sin(t * 1.4));
      ventMat.color.setScalar(0.8 + 0.35 * Math.sin(t * 5.3) + 0.15 * Math.sin(t * 13.7));
      torii.papers.forEach((q, i) => {
        q.rotation.x = Math.sin(t * 1.7 + i) * 0.16 * U.uWind.value;
        q.rotation.z = Math.sin(t * 1.2 + i * 1.7) * 0.1 * U.uWind.value;
      });
      patches.forEach((c) => {
        if (!c.spirits.length || !c.spirits[0].o.visible) return;
        for (const s of c.spirits) {
          const beat = Math.sin(t * 0.7 + s.ph);
          const rattle = beat > 0.86 ? Math.sin(t * 34) * 0.12 : 0;
          s.h.rotation.z = Math.sin(t * 0.9 + s.ph) * 0.32 + rattle;
          s.o.position.y = s.y + Math.abs(Math.sin(t * 9 + s.ph)) * 0.16 * panic - panic * 0.05;
          s.b.scale.y = 1 + Math.sin(t * 2.1 + s.ph) * 0.03 - panic * 0.18;
        }
      });
    },

    /** Let scenery cast shadows, or only the fighters. */
    setShadows(on: boolean) {
      shadows = on;
      patches.forEach((c) => c.group.traverse((o) => { if (o.userData.casts) o.castShadow = on; }));
    },

    setDensity(k: number, radius: number) {
      reach = radius;
      keep = clamp(0.45 + k * 0.55);
      uKeep.value = keep;
      setGrass(Math.max(40, Math.round(430 * k)));
      mist.mesh.visible = k > 0.4;
      patches.forEach((c) => !c.job && dress(c));
    },

    /** Push a body of radius `br` out of trunks, stones and pillars. */
    collide(p: THREE.Vector3, br: number) {
      const ci = Math.round(p.x / CH);
      const cj = Math.round(p.z / CH);
      const test = (c: Patch | undefined) => {
        if (!c) return;
        for (const s of c.solid) {
          const dx = p.x - s.x;
          const dz = p.z - s.z;
          const m = s.r + br;
          const d2 = dx * dx + dz * dz;
          if (d2 >= m * m || d2 < 1e-6) continue;
          const d = Math.sqrt(d2);
          p.x = s.x + (dx / d) * m;
          p.z = s.z + (dz / d) * m;
        }
      };
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) test(patches.get(`c${ci + i},${cj + j}`));
      const s = siteNear(p.x, p.z);
      if (s) test(patches.get(`s${s.id}`));
    },

    /** Fraction of the way from `a` to `b` before a trunk blocks the view. */
    clearView(a: THREE.Vector3, b: THREE.Vector3) {
      let best = 1;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l2 = dx * dx + dz * dz;
      if (l2 < 0.01) return 1;
      const test = (c: Patch | undefined) => {
        if (!c) return;
        for (const s of c.solid) {
          const t = clamp(((s.x - a.x) * dx + (s.z - a.z) * dz) / l2);
          // lanterns and boulders only matter right beside the lens
          if (!s.tall && (t < 0.55 || b.y - groundHeight(b.x, b.z) > 2.9)) continue;
          const d = Math.hypot(a.x + dx * t - s.x, a.z + dz * t - s.z);
          if (d < s.r + 0.3 && t > 0.05) best = Math.min(best, Math.max(0.15, t - (s.r + 0.3) / Math.sqrt(l2)));
        }
      };
      const ci = Math.round(a.x / CH);
      const cj = Math.round(a.z / CH);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) test(patches.get(`c${ci + i},${cj + j}`));
      const s = siteNear(a.x, a.z);
      if (s) test(patches.get(`s${s.id}`));
      return best;
    },

    biome: (p: THREE.Vector3): Biome => biomeAt(p.x, p.z),

    dispose() {
      disposeTree(group);
      patches.clear();
    },
  };
}

export type World = ReturnType<typeof buildWorld>;
