import * as THREE from 'three';
import {
  TAU, UP, V, addOutline, clamp, curveSweep, damp, dampV, glsl, gradient, groundHeight, lerp, loft, merge, outlineMat,
  paint, rng, smooth, sweep, toon, type Sec,
} from './shared';
import { Ribbon, Tube } from './soft';

const NECK = 20;
const BODY = 88;
const RINGS = NECK + BODY + 1;
const LEN = 29;
const STEP = LEN / BODY;
const HS = 1.42; // head scale
const PATH_DS = 0.2;
const CAP = 220;

const CRIMSON = '#c92b32';
const DORSAL = '#5b1335';
const BELLY = '#f0b860';

export interface Waypoint { p: THREE.Vector3; v: number; r?: number }

const widthAt = (secs: Sec[], z: number) => {
  for (let i = 0; i < secs.length - 1; i++) {
    if (z >= secs[i].z && z <= secs[i + 1].z) return lerp(secs[i].w, secs[i + 1].w, (z - secs[i].z) / (secs[i + 1].z - secs[i].z));
  }
  return 0.1;
};

/* ------------------------------------------------------------------ */
/* Head                                                                 */
/* ------------------------------------------------------------------ */

export function buildHeadGeometry() {
  const skull: Sec[] = [
    { z: -0.74, y: 0.0, w: 0.4, t: 0.36, b: 0.38 }, { z: -0.36, y: 0.1, w: 0.5, t: 0.34, b: 0.38 },
    { z: 0.0, y: 0.15, w: 0.56, t: 0.31, b: 0.27, e: 0.9 }, { z: 0.28, y: 0.13, w: 0.46, t: 0.25, b: 0.21, e: 0.8 },
    { z: 0.55, y: 0.07, w: 0.31, t: 0.18, b: 0.15, e: 0.75 }, { z: 0.92, y: 0.04, w: 0.255, t: 0.14, b: 0.13, e: 0.72 },
    { z: 1.2, y: 0.04, w: 0.25, t: 0.15, b: 0.13, e: 0.7 }, { z: 1.46, y: 0.0, w: 0.215, t: 0.115, b: 0.1, e: 0.72 },
    { z: 1.68, y: -0.05, w: 0.14, t: 0.06, b: 0.06, e: 0.85 }, { z: 1.74, y: -0.07, w: 0.02, t: 0.015, b: 0.015 },
  ];
  const jaw: Sec[] = [
    { z: -0.14, y: -0.06, w: 0.4, t: 0.1, b: 0.25 }, { z: 0.25, y: -0.06, w: 0.37, t: 0.09, b: 0.22 },
    { z: 0.65, y: -0.03, w: 0.28, t: 0.07, b: 0.16 }, { z: 1.05, y: -0.01, w: 0.235, t: 0.06, b: 0.13 },
    { z: 1.32, y: 0.0, w: 0.2, t: 0.055, b: 0.11 }, { z: 1.47, y: 0.02, w: 0.12, t: 0.04, b: 0.07 },
    { z: 1.5, y: 0.01, w: 0.01, t: 0.01, b: 0.01 },
  ];
  const cr = new THREE.Color(CRIMSON);
  const dk = new THREE.Color(DORSAL);
  const be = new THREE.Color(BELLY);
  const mw = new THREE.Color('#6e1230');
  const o = new THREE.Color();
  const upper: THREE.BufferGeometry[] = [];
  const lower: THREE.BufferGeometry[] = [];
  upper.push(
    paint(loft(skull, 26, 3), (x, y, z) => {
      if (y < -0.045 && z > 0.1 && Math.abs(x) < widthAt(skull, z) * 0.84) return mw;
      // dark blaze down the nose, gold lip line
      const pad = smooth(1.08, 1.34, z);
      const nose = z > 0.2 ? smooth(0.15 + pad * 0.12, 0.1 + pad * 0.1, Math.abs(x)) * smooth(0.12 - pad * 0.13, 0.17 - pad * 0.12, y) : smooth(0.3, 0.42, y);
      o.copy(cr).lerp(dk, nose);
      return y < -0.02 && z > 0.12 ? o.copy(be) : o;
    }),
  );
  lower.push(
    paint(loft(jaw, 22, 3), (_x, y) => (y > 0.012 ? mw : o.copy(be).lerp(cr, smooth(-0.17, -0.03, y)))),
    paint(loft([{ z: 0.1, w: 0.17, t: 0.05, b: 0.04 }, { z: 0.7, w: 0.15, t: 0.06, b: 0.04 }, { z: 1.12, y: 0.03, w: 0.1, t: 0.04, b: 0.03 }, { z: 1.24, y: 0.05, w: 0.02, t: 0.02, b: 0.02 }], 10, 2).translate(0, 0.06, 0), '#e8627c'),
  );

  const horn = gradient('#5b3440', '#e6c188', '#fff0cc');
  const flame = gradient('#8e1c2c', '#e8482a', '#ffa23a', '#ffe08a');
  for (const s of [-1, 1]) {
    // nostrils, brow blades, cheek fins, antlers
    upper.push(paint(new THREE.SphereGeometry(0.115, 12, 9).scale(0.7, 0.5, 1.5).rotateY(s * 0.3).translate(s * 0.14, 0.15, 1.3), '#7a1a3a'));
    upper.push(paint(new THREE.SphereGeometry(0.036, 10, 8).scale(0.8, 0.7, 1.9).rotateY(s * 0.55).translate(s * 0.172, 0.15, 1.45), '#3a0c20'));
    // cheek ridge running back from the lip
    upper.push(paint(curveSweep([V(s * 0.24, 0.0, 1.05), V(s * 0.36, 0.02, 0.55), V(s * 0.53, 0.0, 0.1), V(s * 0.74, 0.1, -0.35)], 9, (t) => 0.05 + 0.05 * t * (1 - t) * 4 * (1 - t), (t) => 0.05 * (1 - t) + 0.004, 7), gradient('#f0b860', '#e2503a', '#ffb648')));
    upper.push(paint(curveSweep([V(s * 0.17, 0.33, 0.76), V(s * 0.38, 0.5, 0.36), V(s * 0.6, 0.66, -0.1), V(s * 0.8, 0.94, -0.62)], 12, (t) => 0.095 * lance(t), (t) => 0.06 * (1 - t) + 0.003, 7), gradient('#5b1335', '#c92b32', '#ffb648')));
    upper.push(paint(curveSweep([V(s * 0.25, 0.46, -0.12), V(s * 0.44, 0.92, -0.42), V(s * 0.62, 1.3, -1.05), V(s * 0.56, 1.62, -1.85)], 18, (t) => 0.125 * (1 - t * 0.88), undefined, 9), horn));
    upper.push(paint(curveSweep([V(s * 0.46, 0.96, -0.48), V(s * 0.78, 1.32, -0.56), V(s * 1.0, 1.72, -0.86)], 9, (t) => 0.075 * (1 - t * 0.92), undefined, 7), horn));
    upper.push(paint(curveSweep([V(s * 0.61, 1.28, -1.0), V(s * 0.86, 1.56, -1.24), V(s * 0.98, 1.84, -1.6)], 8, (t) => 0.058 * (1 - t * 0.92), undefined, 6), horn));
    for (let i = 0; i < 4; i++) {
      const y = 0.3 - i * 0.18;
      upper.push(paint(curveSweep([V(s * 0.44, y, -0.24), V(s * (0.84 - i * 0.04), y + 0.12 - i * 0.05, -0.56), V(s * (1.22 - i * 0.1), y + 0.3 - i * 0.16, -1.1 + i * 0.12)], 7, (t) => 0.13 * lance(t), (t) => 0.035 * (1 - t) + 0.003, 6), flame));
    }
    // fangs
    for (let i = 0; i < 9; i++) {
      const z = 0.36 + i * 0.125;
      const big = i === 8 ? 2.4 : i === 5 ? 1.6 : 1;
      const len = 0.085 * big;
      const cone = (dir: number, zz: number, w: number, l: number, y: number) =>
        paint(sweep([V(s * w, y, zz), V(s * w * 1.02, y + dir * l * 0.6, zz + 0.01), V(s * w * 0.98, y + dir * l, zz - 0.03)], (t) => 0.034 * (1 - t) * Math.sqrt(big) + 0.002, undefined, 5), '#fff4dc');
      upper.push(cone(-1, z, widthAt(skull, z) * 0.87, len, -0.04));
      if (i < 8) lower.push(cone(1, z + 0.02, widthAt(jaw, z + 0.02) * 0.86, len * 0.85, 0.03));
    }
  }
  for (let i = 0; i < 5; i++) {
    const z = 0.38 + i * 0.17;
    const h = 0.17 - i * 0.022;
    upper.push(paint(curveSweep([V(0, 0.2 - i * 0.008, z + 0.05), V(0, 0.26 + h * 0.4, z - 0.02), V(0, 0.27 + h, z - 0.16)], 5, (t) => 0.05 * (1 - t) + 0.003, (t) => 0.07 * (1 - t) + 0.003, 6), gradient('#5b1335', '#ffb648')));
  }
  const beard: THREE.BufferGeometry[] = [];
  const r = rng(3);
  for (let i = 0; i < 9; i++) {
    const x = (i / 8 - 0.5) * 0.42;
    const l = 0.55 + r() * 0.45;
    beard.push(paint(curveSweep([V(x, -0.15, 0.95 - Math.abs(x)), V(x * 1.3, -0.15 - l * 0.45, 0.72), V(x * 1.7, -0.15 - l * 0.75, 0.28 - r() * 0.3)], 6, (t) => 0.075 * (1 - t) + 0.004, (t) => 0.035 * (1 - t) + 0.003, 5), flame));
  }
  const mane: THREE.BufferGeometry[] = [];
  for (let ring = 0; ring < 4; ring++) {
    const n = 21 - ring;
    for (let i = 0; i < n; i++) {
      const a = lerp(-0.62, Math.PI + 0.62, (i + ring * 0.33) / (n - 0.4));
      const c = Math.cos(a);
      const s = Math.sin(a);
      const l = (1.0 + 0.6 * Math.max(0, s) + r() * 0.75) * (1 - ring * 0.05);
      const z0 = -0.26 - ring * 0.17;
      const rr = 0.42;
      mane.push(
        paint(
          curveSweep(
            [V(c * rr, s * rr * 0.86 + 0.06, z0), V(c * (rr + l * 0.3), s * (rr + l * 0.3) + 0.1, z0 - l * 0.3), V(c * (rr + l * 0.42), s * (rr + l * 0.42) + 0.18, z0 - l * 0.8), V(c * (rr + l * 0.36), s * (rr + l * 0.4) + 0.34 + r() * 0.14, z0 - l * 1.45)],
            10, (t) => 0.13 * lance(t), (t) => 0.05 * (1 - t) + 0.003, 6,
          ),
          flame,
        ),
      );
    }
  }
  return { upper: merge(upper), lower: merge(lower), beard: merge(beard), mane: merge(mane) };
}

/** spear-tip profile for mane locks and blades */
function lance(t: number) {
  return Math.pow(Math.max(0, 1 - t), 0.9) * (0.62 + 1.55 * t);
}

const SWAY = /* glsl */ `{
  float k = uv.y * uv.y;
  float w = sin(uTime * 5.2 + position.x * 2.6 + position.y * 2.1 - uv.y * 2.4);
  transformed += vec3(w * .16, cos(uTime * 4.1 + position.x * 3. - uv.y * 2.) * .12, w * .05) * k;
}`;

/* ------------------------------------------------------------------ */

function softDot() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class Dragon {
  readonly group = new THREE.Group();
  readonly tube = new Tube(RINGS, 16, 0.86);
  readonly head = new THREE.Group();
  readonly headGeo = buildHeadGeometry();
  private jawNode = new THREE.Group();
  private tufts: THREE.InstancedMesh;
  private tuftRow: { ring: number; roll: number; s: number; lay?: number }[] = [];
  private legs: { m: THREE.Mesh; ring: number; ph: number }[] = [];
  private whiskers: Ribbon[] = [];
  private outlines: THREE.Object3D[] = [];
  private mouthGlow: THREE.Mesh;
  private eyeMat = new THREE.MeshBasicMaterial();
  private uni = { uHit: { value: 0 }, uGone: { value: 0 }, uCharge: { value: 0 } };

  /** neck base: this is the point that flies; the body follows its trail */
  base = V();
  heading = V(0, -0.2, 1).normalize();
  speed = 0;
  headPos = V();
  headVel = V();
  forward = V(0, 0, 1);
  aim = V();
  /** poses, all 0..1 */
  rear = 0; lunge = 0; droop = 0; jaw = 0; charge = 0; hit = 0; gone = 0; focus = 1;
  route: Waypoint[] = [];
  private hist: THREE.Vector3[] = Array.from({ length: CAP }, () => V());
  private top = 0;
  private time = 0;
  private idleAmp = 1;

  constructor(scene: THREE.Scene) {
    const dis = {
      uniforms: this.uni,
      fragPars: 'uniform float uHit, uGone, uCharge; varying vec3 vD;',
      vertPars: 'varying vec3 vD;',
      fragEnd: /* glsl */ `
        outgoingLight = mix(outgoingLight, vec3(1.15, 1.05, .95), uHit);
        if (uGone > .001) {
          float dn = texture2D(uNoise, vD.xy * .35 + vD.z * .21).r;
          float edge = uGone * 1.15 - .08;
          if (dn < edge) discard;
          outgoingLight += ${glsl('#ff7a2a')} * smoothstep(edge + .09, edge, dn) * 5.;
        }`,
    };
    const headMat = toon({ key: 'dragonHead', vertexColors: true, rim: 0.75, ...dis, vert: 'vD = position;' });
    const furMat = toon({
      key: 'dragonFur', vertexColors: true, rim: 0.4, side: THREE.DoubleSide, ...dis, vert: `${SWAY} vD = position;`,
      fragEnd: `outgoingLight += diffuseColor.rgb * (.14 + uCharge * .5);${dis.fragEnd}`,
    });

    /* body */
    const body = new THREE.Mesh(
      this.tube.geo,
      toon({
        key: 'dragonBody', rim: 0.8, uniforms: this.uni,
        vertPars: 'attribute vec2 aB; varying vec2 vB;',
        vert: 'vB = aB;',
        fragPars: 'uniform float uHit, uGone, uCharge; varying vec2 vB;',
        frag: /* glsl */ `
          float len = vB.x * 34.;
          float sp = sin(vB.y * 6.28318);
          vec3 dc = mix(${glsl(CRIMSON)}, ${glsl('#e2503a')}, smoothstep(-.1, -.4, sp));
          dc = mix(dc, ${glsl(DORSAL)}, smoothstep(.42, .66, sp + sin(len * 2.4) * .07));
          vec2 q = vec2(len * 2.5, vB.y * 20.);
          q.x += .5 * mod(floor(q.y), 2.);
          vec2 f = fract(q) - .5;
          float sc = length(vec2(f.x - .2, f.y * .95));
          float keep = 1. - smoothstep(.22, .6, fwidth(q.x));
          dc *= 1. - .42 * smoothstep(.47, .55, sc) * keep * step(-.36, sp);
          float bel = smoothstep(-.44, -.5, sp);
          vec3 bc = mix(${glsl(BELLY)}, ${glsl('#b8643c')}, smoothstep(.8, .9, fract(len * 1.7)));
          dc = mix(dc, bc, bel);
          float lat = smoothstep(.085, .05, abs(sp - .16 - .07 * sin(len * 2.6)));
          diffuseColor.rgb = mix(dc, ${glsl('#ffb04a')}, lat * .85);`,
        fragEnd: /* glsl */ `
          float pulse = smoothstep(.55, 1., sin(len * .7 + uTime * 15.));
          outgoingLight += ${glsl('#ff8a30')} * lat * (.35 + uCharge * (1.2 + 3.5 * pulse));
          outgoingLight = mix(outgoingLight, vec3(1.15, 1.05, .95), uHit);
          if (uGone > .001) {
            float dn = texture2D(uNoise, vec2(len * .09, vB.y)).r;
            float edge = uGone * 2.2 - .15 - (1. - vB.x) * 1.0;
            if (dn < edge) discard;
            outgoingLight += ${glsl('#ff7a2a')} * smoothstep(edge + .1, edge, dn) * 5.;
          }`,
      }),
    );
    body.frustumCulled = false;
    body.castShadow = true;
    this.group.add(body);
    this.outlines.push(addOutline(body, 0.03));

    /* dorsal mane */
    const flame = gradient('#7c1730', '#dd3f2a', '#ff9a36', '#ffdf86');
    const tuft = paint(
      curveSweep([V(0, -0.1, 0), V(0, 0.42, -0.12), V(0, 0.78, -0.46), V(0, 0.95, -1.0)], 7, (t) => 0.12 * lance(t), (t) => 0.2 * (1 - t) + 0.004, 6, V(0, 0, 1)),
      flame,
    );
    for (let i = 1; i < RINGS - 1; i++) {
      const u = i / RINGS;
      const front = 1 - smooth(0.02, 0.34, u);
      const tail = smooth(0.8, 1, u);
      const s = 0.62 + front * 0.62 + tail * 0.35;
      if (i % 2 === 0 || front > 0.2 || tail > 0.3) this.tuftRow.push({ ring: i, roll: 0, s });
      if (front > 0.05 && i % 2 === 1) for (const k of [-1, 1]) this.tuftRow.push({ ring: i, roll: k * 0.62, s: s * 0.82 });
      if (tail > 0.25) for (const k of [-1, 1]) this.tuftRow.push({ ring: i, roll: k * 1.15, s: s * 0.9 });
    }
    for (let i = 0; i < 12; i++) this.tuftRow.push({ ring: RINGS - 2 - (i % 4), roll: (i / 12) * TAU, s: 1.35 + (i % 3) * 0.35, lay: -1.05 });
    this.tufts = new THREE.InstancedMesh(tuft, furMat, this.tuftRow.length);
    this.tufts.frustumCulled = false;
    this.tufts.castShadow = true;
    const tuftLine = new THREE.InstancedMesh(tuft, outlineMat({ key: 'fur', width: 0.024, vert: `${SWAY} inkW = 1. - uv.y * .9;` }), this.tuftRow.length);
    tuftLine.instanceMatrix = this.tufts.instanceMatrix;
    tuftLine.frustumCulled = false;
    this.group.add(this.tufts, tuftLine);
    this.outlines.push(tuftLine);

    /* legs */
    for (const [ring, k] of [[NECK + 13, 1], [NECK + 50, 0.88]] as const) {
      for (const s of [-1, 1]) {
        const cr = gradient(CRIMSON, '#a81f30', '#7c1730');
        const parts = [
          paint(curveSweep([V(s * 0.3, -0.2, 0.05), V(s * 0.82, -0.42, -0.16), V(s * 1.12, -0.86, -0.62)], 8, (t) => 0.36 - t * 0.17, undefined, 9), cr),
          paint(curveSweep([V(s * 1.12, -0.8, -0.62), V(s * 1.14, -1.2, -0.3), V(s * 1.08, -1.56, 0.1)], 7, (t) => 0.2 - t * 0.075, undefined, 8), gradient('#b32434', '#7c1730')),
          paint(new THREE.SphereGeometry(0.2, 10, 8).scale(1, 0.72, 1.25).translate(s * 1.08, -1.62, 0.2), '#7c1730'),
        ];
        for (let c = -1; c <= 1; c++) parts.push(paint(curveSweep([V(s * 1.08 + c * 0.13, -1.6, 0.34), V(s * 1.08 + c * 0.27, -1.68, 0.66), V(s * 1.08 + c * 0.3, -1.98, 0.86)], 6, (t) => 0.08 * (1 - t) + 0.004, undefined, 6), gradient('#7c1730', '#ffe9c2', '#fff6de')));
        parts.push(paint(curveSweep([V(s * 1.08, -1.62, 0.02), V(s * 1.08, -1.76, -0.2), V(s * 1.08, -2.0, -0.26)], 5, (t) => 0.07 * (1 - t) + 0.004, undefined, 6), '#ffe9c2'));
        for (let c = 0; c < 4; c++) parts.push(paint(curveSweep([V(s * 1.12, -0.8 + c * 0.1, -0.68), V(s * (1.3 + c * 0.04), -0.7 + c * 0.17, -1.05), V(s * (1.4 + c * 0.04), -0.5 + c * 0.24, -1.5 - c * 0.08)], 5, (t) => 0.1 * (1 - t) + 0.003, (t) => 0.035 * (1 - t) + 0.003, 5), flame));
        const m = new THREE.Mesh(merge(parts).scale(k, k, k), headMat);
        m.matrixAutoUpdate = false;
        m.castShadow = true;
        m.frustumCulled = false;
        this.outlines.push(addOutline(m, 0.026));
        this.legs.push({ m, ring, ph: ring * 0.4 + s });
        this.group.add(m);
      }
    }

    /* head */
    const haloTex = softDot();
    const up = new THREE.Mesh(this.headGeo.upper, headMat);
    const lo = new THREE.Mesh(this.headGeo.lower, headMat);
    const beard = new THREE.Mesh(this.headGeo.beard, furMat);
    const mane = new THREE.Mesh(this.headGeo.mane, furMat);
    const furLine = outlineMat({ key: 'fur', width: 0.024, vert: `${SWAY} inkW = 1. - uv.y * .9;` });
    for (const m of [beard, mane]) {
      const l = new THREE.Mesh(m.geometry, furLine);
      m.add(l);
      this.outlines.push(l);
    }
    for (const m of [up, lo]) this.outlines.push(addOutline(m, 0.026));
    for (const m of [up, lo, beard, mane]) m.castShadow = true;
    this.jawNode.position.set(0, -0.14, 0.02);
    this.jawNode.add(lo, beard);
    this.head.add(up, this.jawNode, mane);
    this.head.scale.setScalar(HS);
    for (const s of [-1, 1]) {
      const g = new THREE.Group();
      g.position.set(s * 0.375, 0.235, 0.4);
      g.rotation.set(0.12, s * 0.5, s * -0.3);
      const socket = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), new THREE.MeshBasicMaterial({ color: '#240a1c' }));
      socket.scale.set(0.5, 0.74, 1.05);
      socket.position.set(s * -0.03, 0, -0.03);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), this.eyeMat);
      eye.scale.set(0.8, 0.66, 1.2);
      eye.position.set(s * 0.01, 0, 0.02);
      const slit = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: '#2a0610' }));
      slit.scale.set(0.5, 1.35, 0.4);
      slit.position.set(s * 0.075, 0, 0.115);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: '#ff9a2a', opacity: 0.75 }));
      halo.position.set(s * 0.1, 0, 0.08);
      halo.scale.setScalar(0.62);
      g.add(socket, eye, slit, halo);
      this.head.add(g);
      this.whiskers.push(
        new Ribbon(30, 4.8, (t) => 0.115 * Math.pow(1 - t, 0.85) + 0.01, new THREE.MeshBasicMaterial({ color: '#ffd28a', side: THREE.DoubleSide }), {
          billboard: true, gravity: 1.5, wind: 0.5, drag: 4.2, flutter: 1.8, stiff: 0.07, bend: 0.45, ph: s * 2,
        }),
      );
    }
    this.mouthGlow = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb04a').multiplyScalar(3.2) }));
    this.mouthGlow.position.set(0, -0.2, 0.82);
    this.head.add(this.mouthGlow);
    this.group.add(this.head, ...this.whiskers.map((w) => w.mesh));
    scene.add(this.group);

    for (let i = 0; i < RINGS; i++) {
      const u = clamp((i - NECK) / BODY);
      this.tube.R[i] = i < NECK
        ? lerp(0.5, 0.62, i / NECK)
        : (lerp(0.62, 0.86, smooth(0, 0.22, u)) * (1 - smooth(0.3, 1, u) * 0.9) + 0.015);
    }
  }

  /** Lay the whole body out along a curve, head end first. */
  pose(ctrl: THREE.Vector3[]) {
    const c = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal');
    const L = c.getLength();
    const n = Math.min(CAP - 1, Math.floor(L / PATH_DS));
    this.top = 0;
    for (let i = 0; i < CAP; i++) this.hist[(CAP - i) % CAP].copy(c.getPointAt(clamp((i * PATH_DS) / Math.max(L, n * PATH_DS))));
    this.base.copy(ctrl[0]);
    this.heading.subVectors(ctrl[0], ctrl[1]).normalize();
    this.speed = 0;
    this.route = [];
    this.settle();
  }

  settle() {
    const { p, f } = this.headGoal(V());
    this.headPos.copy(p);
    this.headVel.set(0, 0, 0);
    this.forward.copy(f);
    this.skeleton();
    this.placeHead();
    this.whiskers.forEach((w, i) => w.reset(this.whiskerRoot(i), this.forward.clone().multiplyScalar(-1).add(V((i - 0.5) * 1.4, 0.1, 0)).normalize()));
  }

  private headGoal(out: THREE.Vector3) {
    const to = V().subVectors(this.aim, this.base).normalize();
    const d = this.heading.clone().lerp(to, this.focus * 0.92).normalize();
    const t = this.time;
    const p = out.copy(this.base).addScaledVector(d, 4.3 + this.lunge * 3.4 - this.rear * 2.3);
    p.y += 0.5 + this.rear * 2.3 - this.lunge * 0.5 + Math.sin(t * 1.35) * 0.16 * this.idleAmp;
    p.x += Math.sin(t * 0.83) * 0.26 * this.idleAmp;
    if (this.droop > 0) {
      const flat = V(d.x, 0, d.z).normalize();
      const low = V(this.base.x + flat.x * 3.7, 0, this.base.z + flat.z * 3.7);
      low.y = groundHeight(low.x, low.z) + 0.95;
      p.lerp(low, this.droop);
    }
    p.y = Math.max(p.y, groundHeight(p.x, p.z) + 0.85);
    const f = V().subVectors(this.aim, p).normalize().lerp(this.heading, 1 - this.focus).normalize();
    f.y -= this.droop * 0.12;
    f.y += this.rear * 0.25;
    return { p, f: f.normalize() };
  }

  private trail(s: number, out: THREE.Vector3) {
    const h0 = this.hist[this.top];
    const d0 = this.base.distanceTo(h0);
    if (s <= d0) return d0 > 1e-5 ? out.lerpVectors(this.base, h0, s / d0) : out.copy(this.base);
    const k = (s - d0) / PATH_DS;
    const i = Math.min(CAP - 2, Math.floor(k));
    return out.lerpVectors(this.hist[(this.top - i + CAP * 2) % CAP], this.hist[(this.top - i - 1 + CAP * 2) % CAP], clamp(k - i));
  }

  fly(route: Waypoint[]) {
    this.route = route;
  }

  step(dt: number) {
    this.time += dt;
    // steer the neck base like a vehicle with a minimum turning circle
    const w = this.route[0];
    let want = 0;
    if (w) {
      const to = V().subVectors(w.p, this.base);
      const d = to.length();
      const last = this.route.length === 1;
      want = last ? Math.min(w.v, d * 2.1 + 0.25) : w.v;
      if (d < (w.r ?? (last ? 0.35 : 2.2))) this.route.shift();
      else {
        const max = (Math.max(this.speed, 3.5) / 3.1) * dt;
        const ang = this.heading.angleTo(to);
        if (ang > 1e-4) this.heading.lerp(to.divideScalar(d), clamp(max / ang)).normalize();
      }
    }
    this.speed = damp(this.speed, want, want > this.speed ? 2.4 : 5, dt);
    this.base.addScaledVector(this.heading, this.speed * dt);
    let guard = 0;
    while (this.base.distanceTo(this.hist[this.top]) >= PATH_DS && guard++ < 40) {
      const h = this.hist[this.top];
      const n = (this.top + 1) % CAP;
      this.hist[n].copy(h).addScaledVector(V().subVectors(this.base, h).normalize(), PATH_DS);
      this.top = n;
    }
    this.idleAmp = damp(this.idleAmp, this.speed > 1.5 ? 0.25 : 1, 2, dt);

    const goal = this.headGoal(V());
    const stiff = 60 + this.lunge * 160 + this.speed * 9;
    const acc = V().subVectors(goal.p, this.headPos).multiplyScalar(stiff).addScaledVector(this.headVel, -2 * Math.sqrt(stiff));
    this.headVel.addScaledVector(acc, dt);
    this.headPos.addScaledVector(this.headVel, dt);
    dampV(this.forward, goal.f, 9, dt).normalize();
    this.hit = Math.max(0, this.hit - dt * 7);
    this.skeleton();
    this.placeHead();
    const back = this.forward.clone().multiplyScalar(-1);
    this.whiskers.forEach((r, i) => r.step(dt, this.whiskerRoot(i), back.clone().add(V((i ? 1 : -1) * 0.6, 0.25, 0)).normalize(), UP));
  }

  private whiskerRoot(i: number) {
    return this.head.localToWorld(V((i ? 1 : -1) * 0.29, 0.06, 1.36));
  }

  private placeHead() {
    const z = this.forward;
    const x = V().crossVectors(UP, z).normalize();
    const y = V().crossVectors(z, x);
    this.head.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    this.head.position.copy(this.headPos);
    this.head.updateMatrixWorld();
  }

  /** Ring centres: a Bezier neck, then the flown trail plus a travelling wave. */
  private skeleton() {
    const C = this.tube.C;
    const f = this.forward;
    const q0 = this.headPos.clone().addScaledVector(f, -0.5 * HS);
    const reach = clamp(this.headPos.distanceTo(this.base) * 0.42, 1, 2.6);
    const q1 = q0.clone().addScaledVector(f, -reach).add(V(0, 0.35, 0));
    const q2 = this.base.clone().addScaledVector(this.heading, reach);
    for (let i = 0; i <= NECK; i++) {
      const t = i / NECK;
      const a = 1 - t;
      C[i].set(0, 0, 0).addScaledVector(q0, a * a * a).addScaledVector(q1, 3 * a * a * t).addScaledVector(q2, 3 * a * t * t).addScaledVector(this.base, t * t * t);
    }
    const p = V();
    const p2 = V();
    const side = V();
    const calm = 1 - clamp(this.speed / 14) * 0.45;
    for (let j = 1; j <= BODY; j++) {
      const s = j * STEP;
      this.trail(s, p);
      this.trail(s + 0.6, p2);
      side.subVectors(p, p2).cross(UP);
      const l = side.length();
      if (l > 1e-4) side.divideScalar(l);
      const env = smooth(0, 5, s) * calm;
      const w = s * 0.62 + this.time * 2.3;
      p.addScaledVector(side, Math.sin(w) * 0.42 * env);
      p.y += Math.cos(w * 0.83 + 1) * 0.34 * env;
      p.y = Math.max(p.y, groundHeight(p.x, p.z) + 0.75);
      C[NECK + j].copy(p);
    }
  }

  /** Push the current state into GPU buffers. Called once per drawn frame. */
  present(cam: THREE.Vector3) {
    const tb = this.tube;
    tb.frames();
    tb.write();
    this.uni.uHit.value = this.hit * 0.3;
    this.uni.uGone.value = this.gone;
    this.uni.uCharge.value = this.charge;
    const solid = this.gone < 0.02;
    for (const o of this.outlines) o.visible = solid;
    this.jawNode.rotation.x = 0.06 + this.jaw * 0.62 + Math.sin(this.time * 2) * 0.02;
    this.mouthGlow.visible = this.charge > 0.05 && solid;
    this.mouthGlow.scale.setScalar(0.3 + this.charge * (0.9 + 0.15 * Math.sin(this.time * 40)));
    this.eyeMat.color.set('#ffcf4a').multiplyScalar(lerp(2.6, 0.7, this.droop) + this.charge * 2);
    this.head.children.forEach((c) => { if (c.type === 'Group' && c !== this.jawNode) c.visible = this.gone < 0.6; });
    this.whiskers.forEach((w) => { w.mesh.visible = this.gone < 0.3; w.write(cam); });

    const m = new THREE.Matrix4();
    const r = new THREE.Matrix4();
    const e = new THREE.Euler();
    const s = V();
    this.tuftRow.forEach((t, i) => {
      const n = tb.N[t.ring];
      const rad = tb.R[t.ring];
      m.makeBasis(tb.B[t.ring], n, tb.T[t.ring]);
      const sway = Math.sin(this.time * 4.4 - t.ring * 0.22);
      e.set((t.lay ?? -0.18) + sway * 0.13 - this.speed * 0.014, 0, t.roll + sway * 0.1, 'ZXY');
      r.makeRotationFromEuler(e);
      m.multiply(r);
      r.makeTranslation(0, rad * 0.82, 0);
      m.multiply(r);
      const k = t.s * (this.gone > 0 ? clamp(1.4 - this.gone * 2.4 + (1 - t.ring / RINGS) * 0.9) : 1);
      m.scale(s.set(k, k, k));
      m.setPosition(
        tb.C[t.ring].x + m.elements[12], tb.C[t.ring].y + m.elements[13], tb.C[t.ring].z + m.elements[14],
      );
      this.tufts.setMatrixAt(i, m);
    });
    this.tufts.instanceMatrix.needsUpdate = true;
    for (const l of this.legs) {
      m.makeBasis(tb.B[l.ring], tb.N[l.ring], tb.T[l.ring]).setPosition(tb.C[l.ring]);
      e.set(Math.sin(this.time * 2.2 + l.ph) * 0.16 - this.speed * 0.022, 0, Math.sin(this.time * 1.7 + l.ph * 2) * 0.07);
      l.m.matrix.copy(m.multiply(r.makeRotationFromEuler(e)));
    }
  }

  mouth(out: THREE.Vector3) {
    return this.head.localToWorld(out.set(0, -0.16, 1.35));
  }

  /** Closest point on the creature to `p`; returns distance to its surface. */
  nearest(p: THREE.Vector3, out: THREE.Vector3) {
    let best = this.headPos.distanceTo(p) - 1.15;
    out.copy(this.headPos).addScaledVector(this.forward, 0.6);
    for (let i = 0; i < RINGS; i += 2) {
      const d = this.tube.C[i].distanceTo(p) - this.tube.R[i];
      if (d < best) {
        best = d;
        out.copy(this.tube.C[i]);
      }
    }
    return best;
  }

  /** A random point on the body, for shedding embers. */
  somewhere(out: THREE.Vector3, r: number) {
    const i = Math.floor(clamp(r, 0, 0.999) * RINGS);
    return out.copy(this.tube.C[i]).add(V(Math.sin(r * 91 * TAU), Math.cos(r * 57 * TAU), Math.sin(r * 33 * TAU)).multiplyScalar(this.tube.R[i]));
  }
}

