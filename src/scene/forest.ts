import * as THREE from 'three';
import {
  GROUND_GLSL, KEY_DIR, SUN_DIR, TAU, U, V, addOutline, clamp, curveSweep, facet, fogUniforms, glsl, gradient,
  WATER, groundHeight, lerp, loft, loftY, merge, noiseAt, outlineMat, paint, pathDist, place, rng, smooth, sweep, toon, v3,
} from './shared';

const at = (x: number, z: number, lift = 0) => V(x, groundHeight(x, z) + lift, z);

/** Painted light patches filtering through the canopy, outside the open arena. */
const DAPPLE = /* glsl */ `
vec3 dapple(vec2 p, float open, float wild) {
  float d = texture2D(uNoise, p * .042 + vec2(uTime * .0016, .2)).r + (texture2D(uNoise, p * .16).a - .5) * .22;
  float lit = smoothstep(.475, .5, d);
  float outer = smoothstep(7.5, 13., open); // distance from the middle of a clearing
  vec3 shade = mix(${glsl('#6f8fc0')}, ${glsl('#3d6f9a')}, wild * .75);
  return mix(vec3(1.), mix(shade, vec3(1.12, 1.04, .9), lit), outer);
}
`;

/* ------------------------------------------------------------------ */
/* Ground, lake, grass                                                  */
/* ------------------------------------------------------------------ */

/** aGround = (metres to the nearest path, metres to the nearest shrine) */
export function groundMaterial() {
  return toon({
    key: 'ground',
    rim: 0,
    vertPars: 'attribute vec2 aGround; attribute vec4 aMod; attribute vec2 aWet; varying vec3 vW; varying vec2 vG; varying vec4 vM; varying vec2 vWet;',
    vert: 'vW = transformed; vG = aGround; vM = aMod; vWet = aWet;',
    fragPars: `varying vec3 vW; varying vec2 vG; varying vec4 vM; varying vec2 vWet;
${GROUND_GLSL}${DAPPLE}`,
    frag: `diffuseColor.rgb = groundTint(vW.xz, vG.x, vM) * dapple(vW.xz, vG.y, vM.w);
      // pebbles and sand where the land meets water
      diffuseColor.rgb = mix(diffuseColor.rgb, ${glsl('#d9c093')} * (.9 + .2 * texture2D(uNoise, vW.xz * .7).r), vWet.y * .92);`,
  });
}

export function buildLake() {
  const m = new THREE.Mesh(
    new THREE.CircleGeometry(175, 48).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      fog: true,
      uniforms: { ...fogUniforms(), uTime: U.uTime, uNoise: U.uNoise },
      vertexShader: /* glsl */ `
        varying vec3 vW;
        #include <fog_pars_vertex>
        void main() {
          vW = (modelMatrix * vec4(position, 1.)).xyz;
          vec4 mvPosition = viewMatrix * vec4(vW, 1.);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform sampler2D uNoise;
        varying vec3 vW;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          float n = texture2D(uNoise, vec2(vW.x * .012, vW.z * .05 + uTime * .012)).r;
          vec3 c = mix(${glsl('#1d4f86')}, ${glsl('#3c8fc9')}, n);
          gl_FragColor = vec4(c, 1.);
          vec4 f = duskFog();
          gl_FragColor.rgb = mix(c, f.rgb, f.a * .5);
        }`,
    }),
  );
  // the far sea, under the water sheets that cover the rivers and ponds
  m.position.y = WATER - 0.3;
  m.renderOrder = 3;
  return m;
}

const BLADE_VERT = /* glsl */ `
{
  float t = position.y;
  float ca = cos(aOff.w), sa = sin(aOff.w);
  float gust = texture2D(uNoise, aOff.xz * .021 - uTime * vec2(.055, .03)).r;
  float lean = aShape.z + (gust - .34) * 1.5 * uWind + sin(uTime * 2.4 + aShape.w * 6.28 + aOff.x * .8) * .07;
  // the meadow follows the player: blades grow in at the rim and thicken with distance
  float away = distance(aOff.xz, uHero.xz);
  float far = smoothstep(9., 26., away);
  float h = aShape.x * mix(1., 1.7, far) * smoothstep(34.5, 28., away);
  transformed = aOff.xyz + vec3(ca, 0., sa) * position.x * aShape.y * mix(1., 2.4, far);
  transformed.y += t * h * (1. - .22 * lean * lean);
  transformed.xz += (vec2(-sa, ca) * .3 + vec2(.86, .3)) * lean * t * t * h * .7;
  vec2 dh = transformed.xz - uHero.xz;
  float push = smoothstep(1.15, .2, length(dh)) * smoothstep(1.4, .0, uHero.y - aOff.y);
  transformed.xz += normalize(dh + 1e-4) * push * t * .3;
  transformed.y -= push * t * h * .5;
  // colour is constant along a blade, so look it up here rather than per pixel
  vShade = dapple(aOff.xz, aGround.y, aMod.w);
  vRoot = groundTint(aOff.xz, aGround.x, aMod);
  vT = t; vGust = gust; vRnd = aShape.w;
}
`;

export const BLADE = {
  position: [-0.5, 0, 0, 0.5, 0, 0, -0.36, 0.5, 0, 0.36, 0.5, 0, 0, 1, 0],
  normal: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
  index: [0, 1, 2, 1, 3, 2, 2, 3, 4],
};
export function grassMaterial() {
  return toon({
      key: 'grass',
      rim: 0,
      side: THREE.DoubleSide,
      vertPars: `attribute vec4 aOff, aShape; attribute vec2 aGround; attribute vec4 aMod; varying float vT, vGust, vRnd; varying vec3 vRoot, vShade;\n${GROUND_GLSL}${DAPPLE}`,
      vertNormal: 'objectNormal = vec3(0., 1., 0.);',
      vert: BLADE_VERT,
      fragPars: 'varying float vT, vGust, vRnd; varying vec3 vRoot, vShade;',
      fragNormal: 'normal = normalize(vNormal);',
      frag: /* glsl */ `
        vec3 g = vRoot;
        vec3 tip = mix(g * 1.3 + vec3(.03, .05, .01), ${glsl('#d3ae52')}, .22 + .4 * vRnd);
        diffuseColor.rgb = mix(g * .8, tip, smoothstep(.05, 1., vT));
        diffuseColor.rgb += ${glsl('#ffd27d')} * smoothstep(.55, .72, vGust) * vT * vT * .3;
        diffuseColor.rgb *= vShade;`,
  });
}

/* ------------------------------------------------------------------ */
/* Trees                                                                */
/* ------------------------------------------------------------------ */

export interface Tree { x: number; z: number; R: number; H: number; pal: number }

/** Hand-placed trunks that frame every sun gate. */
export const GIANTS: Tree[] = [
    { x: -10.4, z: -14.5, R: 1.15, H: 17, pal: 0 },
    { x: 11.2, z: -15.5, R: 1.25, H: 18, pal: 0 },
    { x: -16.2, z: -7, R: 1.6, H: 20, pal: 1 },
    { x: 17.4, z: -6.5, R: 1.55, H: 19, pal: 0 },
    { x: -19, z: 5, R: 1.4, H: 18, pal: 0 },
    { x: 19.5, z: 7, R: 1.5, H: 20, pal: 1 },
    { x: -15.5, z: 16, R: 1.3, H: 17, pal: 0 },
    { x: 14.5, z: 18, R: 1.3, H: 18, pal: 0 },
    { x: -5.5, z: 23.5, R: 1.4, H: 19, pal: 2 },
    { x: -9.5, z: -27, R: 0.9, H: 13, pal: 1 },
    { x: 10.5, z: -29, R: 0.95, H: 14, pal: 0 },
];

export function plantTrees(): Tree[] {
  const list = [...GIANTS];
  const r = rng(404);
  let guard = 0;
  while (list.length < 46 && guard++ < 3000) {
    const rad = 21 + r() * 34;
    const a = r() * TAU;
    const x = Math.cos(a) * rad;
    const z = Math.sin(a) * rad;
    if (z < 0 && Math.abs(x) < 8.5 - z * 0.16) continue;
    if (pathDist(x, z) < 3.6 || list.some((t) => Math.hypot(t.x - x, t.z - z) < 5.4)) continue;
    const pick = r();
    list.push({ x, z, R: 0.5 + r() * 0.55, H: 10 + r() * 7, pal: pick < 0.66 ? 0 : pick < 0.86 ? 1 : 2 });
  }
  return list;
}

/** One leaf card: position, normal, size, random, palette. */
export type Leaf = number[];

/** Grow a trunk, roots and branches into `wood`, and its crown into `leaf`. */
/** `leafChance` thins crowns to a few dry tufts in the ash lands. */
export function growTree(t: Tree, r: () => number, wood: THREE.BufferGeometry[], leaf: Leaf[], leafChance = 1) {
    const first = wood.length;
    const big = t.R > 1.1;
    const y0 = groundHeight(t.x, t.z) - 0.4;
    const lx = (r() - 0.5) * t.H * 0.16;
    const lz = (r() - 0.5) * t.H * 0.16;
    const ph = r() * 9;
    const axis = (k: number) =>
      V(
        t.x + lx * k * k + Math.sin(k * 5 + ph) * t.R * 0.4 * k,
        y0 + t.H * k,
        t.z + lz * k * k + Math.cos(k * 4.3 + ph) * t.R * 0.4 * k,
      );
    const pts = Array.from({ length: big ? 15 : 9 }, (_, i) => axis(i / (big ? 14 : 8)));
    const trunk = sweep(
      pts,
      (k) => t.R * (0.34 + 0.62 * Math.pow(1 - k, 1.3) + 0.7 * Math.exp((-k * t.H) / 1.3)),
      undefined,
      big ? 18 : 9,
    );
    if (big) {
      // buttressed base
      const p = trunk.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const h = p.getY(i) - y0;
        const c = axis(clamp(h / t.H));
        const dx = p.getX(i) - c.x;
        const dz = p.getZ(i) - c.z;
        const a = Math.atan2(dz, dx);
        const k = 1 + (Math.pow(Math.abs(Math.sin(a * 2.5 + ph)), 2) - 0.35) * 0.6 * Math.exp(-h / 2.4) + Math.sin(a * 5 + h * 0.6) * 0.045;
        p.setX(i, c.x + dx * k);
        p.setZ(i, c.z + dz * k);
      }
      trunk.computeVertexNormals();
    }
    wood.push(trunk);

    const roots = big ? 7 : 3;
    for (let i = 0; i < roots; i++) {
      const a = (i / roots) * TAU + r() * 0.6;
      const len = t.R * (2.6 + r() * 2.2);
      const bend = (r() - 0.5) * 0.9;
      const pt = (k: number, lift: number) => {
        const aa = a + bend * k;
        return at(t.x + Math.cos(aa) * len * k, t.z + Math.sin(aa) * len * k, lift);
      };
      const rr = t.R * (0.3 + r() * 0.12);
      wood.push(
        curveSweep([pt(0.2, t.R * 1.15), pt(0.42, t.R * 0.42), pt(0.72, rr * 0.35), pt(1.08, -rr * 0.6)], 7, (k) => rr * (1 - k * 0.72), undefined, 7),
      );
    }

    const clumps: [THREE.Vector3, number][] = [[axis(1).add(V(0, 0.6, 0)), 2.1 + t.R * 0.75]];
    const arms = big ? 7 : 5;
    for (let i = 0; i < arms; i++) {
      const k = lerp(0.56, 0.93, i / arms) + r() * 0.05;
      const a = i * 2.4 + ph;
      const len = (big ? 3.6 : 2.3) * (1.25 - k * 0.55) * (0.8 + r() * 0.5);
      const s = axis(k);
      const e = s.clone().add(V(Math.cos(a) * len, len * 0.42, Math.sin(a) * len));
      const mid = s.clone().lerp(e, 0.5).add(V(0, -len * 0.08, 0));
      const br = t.R * 0.26;
      wood.push(curveSweep([s, mid, e], 5, (q) => br * (1 - q * 0.75), undefined, 6));
      clumps.push([e.add(V(0, 0.5, 0)), (big ? 2.35 : 1.75) * (0.85 + r() * 0.4)]);
    }

    for (const [c, rad] of clumps) {
      if (r() > leafChance) continue;
      const n = Math.round(rad * rad * (big ? 9.5 : 7.5) * (leafChance < 1 ? 0.6 : 1));
      const squash = 0.74;
      for (let i = 0; i < n; i++) {
        const core = i % 6 === 0;
        const y = 1 - (2 * (i + 0.5)) / n;
        const q = Math.sqrt(1 - y * y);
        const a = i * 2.39996 + ph;
        const nx = Math.cos(a) * q;
        const nz = Math.sin(a) * q;
        const d = rad * (core ? 0.45 : 0.78 + r() * 0.3);
        leaf.push([
          c.x + nx * d, c.y + y * d * squash, c.z + nz * d,
          core ? nx * 0.3 : nx, core ? -0.8 : y, core ? nz * 0.3 : nz,
          (core ? 1.25 : 0.8) * (1.15 + r() * 0.55) * (0.62 + rad * 0.2), r(), t.pal,
        ]);
      }
    }
    // height above the roots, so moss climbs the same way on any hill
    for (const g of wood.slice(first)) {
      const p = g.getAttribute('position');
      const h = new Float32Array(p.count);
      for (let i = 0; i < p.count; i++) h[i] = p.getY(i) - y0 - 0.4;
      g.setAttribute('aH', new THREE.BufferAttribute(h, 1));
    }
}

export function barkMaterial() {
  return toon({
      key: 'bark',
      rim: 0.8,
      vertPars: 'attribute float aH; varying vec3 vW; varying vec2 vB; varying float vH;',
      vert: 'vW = transformed; vB = uv; vH = aH;',
      fragPars: 'varying vec3 vW; varying vec2 vB; varying float vH;',
      frag: /* glsl */ `
        float st = texture2D(uNoise, vec2(vB.x * 2., vB.y * 1.15 + vW.x * .013)).r;
        float fi = texture2D(uNoise, vec2(vB.x * 4., vB.y * 2.1)).a;
        vec3 bark = mix(${glsl('#6d4a5c')}, ${glsl('#9a6a5e')}, smoothstep(.5, .54, st));
        bark = mix(bark, ${glsl('#38203a')}, smoothstep(.43, .4, st + (fi - .5) * .2));
        diffuseColor.rgb = bark;`,
      fragNormal: /* glsl */ `
        {
          vec3 wn = inverseTransformDirection(normal, viewMatrix);
          float m = wn.y * .55 + (texture2D(uNoise, vW.xz * .21 + vW.y * .09).g - .5) * 1.5 + smoothstep(5., 0., vH) * .32;
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(${glsl('#3d6a55')}, ${glsl('#7f9a4c')}, smoothstep(.62, .7, m)), smoothstep(.36, .42, m));
        }`,
  });
}

function leafTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d')!;
  const r = rng(8);
  x.translate(128, 128);
  for (let i = 0; i < 58; i++) {
    const a = r() * TAU;
    const d = Math.sqrt(r()) * 88;
    const l = 17 + r() * 17;
    const v = Math.round(110 + (i / 58) * 90 + r() * 55);
    x.save();
    x.translate(Math.cos(a) * d, Math.sin(a) * d);
    x.rotate(a + (r() - 0.5) * 1.7);
    x.fillStyle = `rgb(${v},${v},${v})`;
    x.beginPath();
    x.moveTo(-l, 0);
    x.quadraticCurveTo(-l * 0.1, -l * 0.62, l, 0);
    x.quadraticCurveTo(-l * 0.1, l * 0.62, -l, 0);
    x.fill();
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

/** Leaf cards for one patch of forest. Rank runs 0..1 in shuffled order and drives distance thinning. */
export function foliageGeometry(leaf: Leaf[], r: () => number, centre: THREE.Vector3, radius: number) {
  for (let i = leaf.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [leaf[i], leaf[j]] = [leaf[j], leaf[i]];
  }
  const n = leaf.length;
  const c = new Float32Array(n * 3);
  const nn = new Float32Array(n * 3);
  const s = new Float32Array(n * 4);
  leaf.forEach((l, i) => {
    c[i * 3] = l[0]; c[i * 3 + 1] = l[1]; c[i * 3 + 2] = l[2];
    nn[i * 3] = l[3]; nn[i * 3 + 1] = l[4]; nn[i * 3 + 2] = l[5];
    s[i * 4] = l[6]; s[i * 4 + 1] = l[7]; s[i * 4 + 2] = l[8]; s[i * 4 + 3] = i / n;
  });
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aC', new THREE.InstancedBufferAttribute(c, 3));
  g.setAttribute('aN', new THREE.InstancedBufferAttribute(nn, 3));
  g.setAttribute('aS', new THREE.InstancedBufferAttribute(s, 4));
  g.instanceCount = n;
  g.boundingSphere = new THREE.Sphere(centre, radius);
  return g;
}

/** Share of leaves kept at `dist` metres; the shader and the CPU agree on this. */
export const leafKeep = (dist: number) => lerp(1, 0.2, smooth(32, 95, dist));

export function foliageMaterial() {
  const uKeep = { value: 1 };
  const mat = new THREE.ShaderMaterial({
      fog: true,
      side: THREE.DoubleSide,
      alphaToCoverage: true,
      uniforms: { ...fogUniforms(), uTime: U.uTime, uWind: U.uWind, uNoise: U.uNoise, uLeaf: { value: leafTexture() }, uKeep },
      vertexShader: /* glsl */ `
        attribute vec3 aC, aN; attribute vec4 aS;
        uniform float uTime, uWind, uKeep; uniform sampler2D uNoise;
        varying vec2 vUv; varying vec3 vN, vW; varying float vR, vP;
        #include <fog_pars_vertex>
        void main() {
          // the far side of a crown is always hidden by the near side
          if (dot(aN, normalize(cameraPosition - aC)) < -.34) { gl_Position = vec4(2., 2., 2., 1.); return; }
          // thin out distant crowns and let the leaves that stay grow to cover the gap
          float keep = uKeep * mix(1., .2, smoothstep(32., 95., distance(cameraPosition, aC)));
          float size = aS.x / sqrt(keep) * smoothstep(keep, keep * .82, aS.w);
          if (size <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
          vec3 c = aC;
          float g = texture2D(uNoise, c.xz * .013 - uTime * .02).r - .45;
          c += vec3(.85, .12, .35) * (g * uWind * 1.1 + .07 * sin(uTime * 1.9 + aS.y * 6.28 + c.x));
          vec4 mvPosition = viewMatrix * vec4(c, 1.);
          float a = aS.y * 6.28 + sin(uTime * 1.5 + aS.y * 20.) * .07 * uWind;
          vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy;
          mvPosition.xy += q * size;
          gl_Position = projectionMatrix * mvPosition;
          vec3 rt = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vN = aN + (rt * q.x + up * q.y) * .38;
          vUv = position.xy * .5 + .5; vW = c; vR = aS.y; vP = aS.z;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uLeaf;
        vec3 pk(float k, vec3 a, vec3 b, float e) { return mix(a, b, step(e, k)); }
        varying vec2 vUv; varying vec3 vN, vW; varying float vR, vP;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          vec4 tx = texture2D(uLeaf, vUv);
          float a = (tx.a - .42) / max(fwidth(tx.a), 1e-3) + .5;
          if (a < .05) discard;
          float nl = dot(normalize(vN), ${v3(KEY_DIR)}) + (tx.r - .72) * .62 + (vR - .5) * .16;
          vec3 sh = pk(vP, ${glsl('#1c4552')}, ${glsl('#64203f')}, .5);
          sh = pk(vP, sh, ${glsl('#3f2c70')}, 1.5);
          sh = pk(vP, sh, ${glsl('#123c38')}, 2.5);
          sh = pk(vP, sh, ${glsl('#6b6157')}, 3.5);
          sh = pk(vP, sh, ${glsl('#2b1418')}, 4.5);
          vec3 mi = pk(vP, ${glsl('#356a59')}, ${glsl('#a8383a')}, .5);
          mi = pk(vP, mi, ${glsl('#6d4f96')}, 1.5);
          mi = pk(vP, mi, ${glsl('#1f7d6c')}, 2.5);
          mi = pk(vP, mi, ${glsl('#cfc2ae')}, 3.5);
          mi = pk(vP, mi, ${glsl('#7d2a20')}, 4.5);
          vec3 li = pk(vP, ${glsl('#8f9c48')}, ${glsl('#e8713a')}, .5);
          li = pk(vP, li, ${glsl('#c88aa8')}, 1.5);
          li = pk(vP, li, ${glsl('#63d6b0')}, 2.5);
          li = pk(vP, li, ${glsl('#efe6d6')}, 3.5);
          li = pk(vP, li, ${glsl('#e0632a')}, 4.5);
          vec3 hi = pk(vP, ${glsl('#f3bd5a')}, ${glsl('#ffb354')}, .5);
          hi = pk(vP, hi, ${glsl('#ffc3a0')}, 1.5);
          hi = pk(vP, hi, ${glsl('#b8fff0')}, 2.5);
          hi = pk(vP, hi, ${glsl('#fffaf0')}, 3.5);
          hi = pk(vP, hi, ${glsl('#ffb45e')}, 4.5);
          // pick out single leaves inside the shade so crowns never go flat
          sh = mix(sh, mi, step(.66, tx.r + (vR - .5) * .3) * .55);
          vec3 c = mix(sh, mi, smoothstep(-.16, -.1, nl));
          c = mix(c, li, smoothstep(.3, .36, nl));
          c = mix(c, hi, smoothstep(.72, .78, nl));
          float back = pow(max(dot(normalize(vW - cameraPosition), ${v3(SUN_DIR)}), 0.), 6.);
          c += ${glsl('#ff8a35')} * back * (.12 + .3 * smoothstep(-.1, .4, nl));
          gl_FragColor = vec4(c, min(a, 1.));
          // haze them less than the ground, so foliage keeps its hue against the sky
          vec4 f = duskFog();
          gl_FragColor.rgb = mix(c, f.rgb, f.a * .6);
        }`,
  });
  return { mat, uKeep };
}

/* ------------------------------------------------------------------ */
/* Shrine: torii, rope, lanterns, stones                                */
/* ------------------------------------------------------------------ */

export function buildTorii() {
  const g = new THREE.Group();
  const red = '#d64a2e';
  const dark = '#43243f';
  const beam = (half: number, y: number, h: number, d: number, lift: number, tint: string, e = 0.32) =>
    paint(
      loft(
        [-1, -0.72, -0.4, 0, 0.4, 0.72, 1].map((k) => ({
          z: k * half, y: y + lift * Math.pow(Math.abs(k), 2.6), w: d, t: h, b: h, e,
        })),
        16, 2,
      ).rotateY(Math.PI / 2),
      tint,
    );
  const parts: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    parts.push(paint(sweep([V(s * 4.15, -0.6, 0), V(s * 4.0, 4, 0), V(s * 3.86, 8.7, 0)], (t) => 0.46 - t * 0.07, undefined, 16), red));
    parts.push(paint(sweep([V(s * 4.15, -0.5, 0), V(s * 4.12, 0.5, 0), V(s * 4.1, 1.25, 0)], (t) => 0.56 - t * 0.02, undefined, 16), dark));
  }
  parts.push(beam(5.5, 6.95, 0.27, 0.2, 0, red));
  parts.push(beam(5.7, 8.72, 0.24, 0.34, 0.42, red));
  parts.push(beam(6.35, 9.14, 0.22, 0.5, 0.62, dark));
  parts.push(paint(loftY([{ z: 7.1, w: 0.34, t: 0.16, b: 0.16, e: 0.3 }, { z: 8.6, w: 0.34, t: 0.16, b: 0.16, e: 0.3 }], 12), '#caa04a'));
  const m = new THREE.Mesh(merge(parts), toon({ key: 'props', vertexColors: true, rim: 1.1 }));
  m.castShadow = true;
  m.receiveShadow = true;
  addOutline(m, 0.026);
  g.add(m);

  // twisted straw rope
  const sag = (k: number) => V(lerp(-3.9, 3.9, k), 6.45 - Math.sin(k * Math.PI) * 1.05, 0.28);
  const rope = sweep(Array.from({ length: 41 }, (_, i) => sag(i / 40)), (t) => 0.1 + Math.sin(t * Math.PI) * 0.17, undefined, 12);
  const rp = rope.getAttribute('position') as THREE.BufferAttribute;
  const ru = rope.getAttribute('uv');
  for (let i = 0; i < rp.count; i++) {
    const c = sag(ru.getY(i));
    const k = 1 + 0.2 * Math.sin(ru.getX(i) * TAU * 3 + ru.getY(i) * 62);
    rp.setXYZ(i, c.x + (rp.getX(i) - c.x) * k, c.y + (rp.getY(i) - c.y) * k, c.z + (rp.getZ(i) - c.z) * k);
  }
  rope.computeVertexNormals();
  const ropeMesh = new THREE.Mesh(paint(rope, '#d9b878'), m.material);
  addOutline(ropeMesh, 0.02);
  g.add(ropeMesh);

  const zig: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) zig.push(new THREE.PlaneGeometry(0.34, 0.36).translate(i % 2 ? 0.13 : -0.05, -0.2 - i * 0.31, i * 0.02));
  const paper = paint(merge(zig), '#fff6e6');
  const paperMat = toon({ key: 'props', vertexColors: true, side: THREE.DoubleSide, rim: 0, emissive: '#8a7a80', emissiveIntensity: 0.7 });
  const papers = [0.2, 0.4, 0.6, 0.8].map((k) => {
    const p = new THREE.Mesh(paper, paperMat);
    p.position.copy(sag(k)).add(V(0, -0.16, 0.06));
    g.add(p);
    return p;
  });
  g.position.copy(at(0, -15));
  return { group: g, papers };
}

/** A unit boulder with a mossy crown. */
export function rockGeometry(r: () => number) {
  const s = new THREE.SphereGeometry(1, 13, 9);
  const p = s.getAttribute('position') as THREE.BufferAttribute;
  const o = r() * 5;
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i);
    const py = p.getY(i);
    const pz = p.getZ(i);
    const k = 0.82 + 0.42 * noiseAt(o + (px + py * 0.6) * 0.16, o + (pz - py * 0.5) * 0.16, 0);
    p.setXYZ(i, px * k, Math.sign(py) * Math.pow(Math.abs(py), 0.7) * k, pz * k);
  }
  s.computeVertexNormals();
  return paint(s, (_x, y, _z) => (y > 0.42 ? new THREE.Color('#6f9058') : new THREE.Color('#7d6f88')));
}

function lanternParts() {
  const hex = (h0: number, r0: number, h1: number, r1: number, tint: string) =>
    paint(facet(sweep([V(0, h0, 0), V(0, (h0 + h1) / 2, 0), V(0, h1, 0)], (t) => lerp(r0, r1, t), undefined, 6)), tint);
  const stone = '#8d7f92';
  const moss = '#6f8a62';
  const body: THREE.BufferGeometry[] = [
    hex(-0.2, 0.52, 0.16, 0.46, stone), hex(0.16, 0.36, 0.3, 0.26, stone), hex(0.3, 0.17, 1.2, 0.15, stone),
    hex(1.2, 0.2, 1.34, 0.4, stone), hex(1.34, 0.4, 1.42, 0.38, moss), hex(1.8, 0.3, 1.86, 0.62, stone),
    hex(1.86, 0.62, 2.12, 0.18, moss), hex(2.12, 0.1, 2.34, 0.02, stone),
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    body.push(paint(facet(sweep([V(Math.cos(a) * 0.28, 1.4, Math.sin(a) * 0.28), V(Math.cos(a) * 0.28, 1.82, Math.sin(a) * 0.28)], () => 0.045, undefined, 4)), stone));
  }
  const glow = new THREE.CylinderGeometry(0.23, 0.23, 0.42, 6).translate(0, 1.6, 0);
  return { body: merge(body), glow };
}

export function buildShrineProps() {
  const g = new THREE.Group();
  const { body, glow } = lanternParts();
  const spots: [number, number, number][] = [[-2.9, -9.2, 0.2], [3.0, -9.6, 1.1], [-3.2, -19, 2], [3.2, -19.5, 0.6], [-12.6, 7.4, 0.4], [13, 5.2, 1.7]];
  const mats = spots.map(([x, z, a]) => new THREE.Matrix4().makeRotationY(a).setPosition(at(x, z)));
  const mesh = new THREE.InstancedMesh(body, toon({ key: 'props', vertexColors: true, rim: 0.9 }), spots.length);
  const line = new THREE.InstancedMesh(facetWeld(body), outlineMat({ key: 'inst', width: 0.018 }), spots.length);
  const fireMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb04a').multiplyScalar(2.1) });
  const fire = new THREE.InstancedMesh(glow, fireMat, spots.length);
  mats.forEach((m, i) => [mesh, line, fire].forEach((o) => o.setMatrixAt(i, m)));
  mesh.castShadow = true;
  g.add(mesh, line, fire);

  // stepping stones and mossy boulders
  const r = rng(63);
  const rock = (x: number, z: number, sx: number, sy: number, sz: number, sink: number) => {
    const s = rockGeometry(r);
    return place(s, at(x, z, -sink), new THREE.Euler(0, r() * 6, 0), V(sx, sy, sz));
  };
  const rocks: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 11; i++) {
    const z = -6.4 - i * 1.75;
    rocks.push(rock(Math.sin(z * 0.22) * 1.1 + (r() - 0.5) * 0.7, z, 0.62 + r() * 0.2, 0.12, 0.5 + r() * 0.15, 0.02));
  }
  const boulders: [number, number, number][] = [
    [-7.6, -7.6, 1.05], [-8.9, -6.7, 0.6], [8.3, -8.2, 1.2], [9.8, -7.4, 0.7], [-11.8, 5.2, 1.1], [-12.9, 6.5, 0.65], [12.6, -4.8, 1.15],
    [11.4, 9, 0.95], [-9.4, 11.2, 0.9], [7.8, 17.2, 1.1], [9.3, 16.6, 0.6], [-5.8, -16.6, 0.7], [6, -16.4, 0.8],
  ];
  boulders.forEach(([x, z, s]) => rocks.push(rock(x, z, s * (1 + r() * 0.3), s * 0.72, s, s * 0.22)));
  const rm = new THREE.Mesh(merge(rocks), toon({ key: 'props', vertexColors: true, rim: 0.9 }));
  rm.castShadow = true;
  rm.receiveShadow = true;
  addOutline(rm, 0.02, undefined, true);
  g.add(rm);
  return { group: g, fireMat, boulders, spots, lantern: { mesh, line, fire } };
}

const facetWeld = (g: THREE.BufferGeometry) => {
  const m = new THREE.Mesh(g);
  const line = addOutline(m, 0.018, undefined, true);
  return line.geometry;
};

/* ------------------------------------------------------------------ */
/* Undergrowth: spider lilies, glowcaps, spirits                        */
/* ------------------------------------------------------------------ */

export function buildLilies() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paint(sweep([V(0, 0, 0), V(0.02, 0.35, 0), V(0, 0.7, 0)], () => 0.011, undefined, 4), '#4d6b3a'));
  const strip = (pts: THREE.Vector3[], w: number, a: number, tint: ReturnType<typeof gradient>) => {
    const g = sweep(pts, (t) => w * Math.sin(Math.PI * clamp(t * 0.85 + 0.14)), () => 0.004, 4, V(0, 1, 0.01));
    return paint(g, tint).rotateY(a).translate(0, 0.7, 0);
  };
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    parts.push(strip([V(0.01, 0, 0), V(0.1, 0.1, 0), V(0.2, 0.1, 0), V(0.25, 0.01, 0), V(0.21, -0.07, 0)], 0.026, a, gradient('#a5122f', '#f0384a', '#ff6a5c')));
    parts.push(strip([V(0.01, 0.01, 0), V(0.14, 0.05, 0), V(0.27, 0.14, 0), V(0.34, 0.3, 0)], 0.006, a + 0.4, gradient('#c21d3a', '#ff7a6a', '#ffd9a0')));
  }
  const geo = merge(parts);
  const r = rng(220);
  const mats: THREE.Matrix4[] = [];
  const beds: [number, number, number][] = [[-7.4, 5.6, 26], [-6.9, -4.6, 18], [7.4, -4.4, 24], [8.6, 6.4, 22], [-4.6, -11.6, 16], [4.7, -12, 18], [-1.5, 11.6, 20], [6.2, 10.4, 16], [-11.4, -4.6, 18]];
  for (const [bx, bz, n] of beds) {
    for (let i = 0; i < n; i++) {
      const a = r() * TAU;
      const d = Math.sqrt(r()) * 2.1;
      const x = bx + Math.cos(a) * d * 1.3;
      const z = bz + Math.sin(a) * d;
      const s = 0.8 + r() * 0.55;
      mats.push(new THREE.Matrix4().compose(at(x, z, -0.02), new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.2, r() * 6, (r() - 0.5) * 0.2)), V(s, s, s)));
    }
  }
  const m = new THREE.InstancedMesh(
    geo,
    toon({
      key: 'lily', vertexColors: true, side: THREE.DoubleSide, rim: 0.25, emissive: '#5a0a18', emissiveIntensity: 0.6,
      vert: /* glsl */ `{
        vec3 o = instanceMatrix[3].xyz;
        float g = texture2D(uNoise, o.xz * .021 - uTime * vec2(.055, .03)).r - .34;
        transformed.x += transformed.y * transformed.y * (g * .7 * uWind + sin(uTime * 1.8 + o.x * 2.) * .05);
      }`,
    }),
    mats.length,
  );
  mats.forEach((x, i) => m.setMatrixAt(i, x));
  m.computeBoundingSphere();
  return m;
}

export const LEAF_TINTS = ['#d8472a', '#f08a34', '#f7bb4c', '#b52f37', '#e2653a'].map((h) => new THREE.Color(h));

/** Maple leaves that have already landed, thickest around the edge of the clearing. */
export function buildLitter() {
  const r = rng(71);
  const n = 520;
  const g = new THREE.BufferGeometry();
  // five-lobed leaf, slightly cupped
  const pos: number[] = [0, 0.012, 0];
  const idx: number[] = [];
  const pts = 10;
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * TAU;
    const k = i % 2 ? 0.045 : 0.115 - (i === 0 || i === pts ? 0.03 : 0);
    pos.push(Math.sin(a) * k, i % 2 ? 0.014 : 0.03, Math.cos(a) * k);
    if (i < pts) idx.push(0, i + 1, i + 2);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.InstancedMesh(g, toon({ key: 'litter', color: '#ffffff', rim: 0, side: THREE.DoubleSide }), n);
  const tint = LEAF_TINTS;
  const mat = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const a = r() * TAU;
    const d = 1.5 + 13 * Math.pow(r(), 0.62);
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const s = 0.8 + r() * 0.9;
    mat.compose(at(x, z, 0.015), new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.5, r() * 6.3, (r() - 0.5) * 0.5)), V(s, s, s));
    m.setMatrixAt(i, mat);
    m.setColorAt(i, tint[Math.floor(r() * tint.length)]);
  }
  m.receiveShadow = true;
  m.frustumCulled = false;
  return m;
}

/** Shared parts for scattering glowcaps through the wild. */
export function glowcapParts() {
  const stem = paint(sweep([V(0, 0, 0), V(0.02, 0.14, 0), V(0, 0.28, 0)], (t) => 0.036 - t * 0.012, undefined, 5), '#cfe6dc');
  const cap = loftY(CAP_SHAPE, 9);
  const rim = new THREE.Color('#58f0dc').multiplyScalar(1.7);
  const top = new THREE.Color('#1b9fb0').multiplyScalar(1.15);
  const o = new THREE.Color();
  return { stem, cap: paint(cap, (_x, y) => o.copy(rim).lerp(top, clamp((y - 0.26) / 0.1))) };
}

const CAP_SHAPE = [
  { z: 0.25, w: 0.135, t: 0.135, b: 0.135 }, { z: 0.27, w: 0.15, t: 0.15, b: 0.15 }, { z: 0.33, w: 0.11, t: 0.11, b: 0.11 },
  { z: 0.385, w: 0.045, t: 0.045, b: 0.045 }, { z: 0.395, w: 0.002, t: 0.002, b: 0.002 },
];

export function buildGlowcaps(trees: Tree[], boulders: [number, number, number][]) {
  const r = rng(909);
  const stems: THREE.BufferGeometry[] = [];
  const caps: THREE.BufferGeometry[] = [];
  const add = (x: number, z: number, s: number, hue: number) => {
    const p = at(x, z, -0.03);
    const e = new THREE.Euler((r() - 0.5) * 0.4, r() * 6, (r() - 0.5) * 0.4);
    stems.push(place(paint(sweep([V(0, 0, 0), V(0.02, 0.14, 0), V(0, 0.28, 0)], (t) => 0.036 - t * 0.012, undefined, 5), '#cfe6dc'), p, e, s));
    const cap = loftY(CAP_SHAPE, 9);
    const rimC = new THREE.Color(hue < 0.7 ? '#58f0dc' : '#a98bff').multiplyScalar(1.7);
    const topC = new THREE.Color(hue < 0.7 ? '#1b9fb0' : '#6a4be0').multiplyScalar(1.15);
    const o = new THREE.Color();
    caps.push(place(paint(cap, (_x, y) => o.copy(rimC).lerp(topC, clamp((y - 0.26) / 0.1))), p, e, s));
  };
  for (const t of trees) {
    if (Math.hypot(t.x, t.z) > 30) continue;
    const n = 3 + Math.floor(r() * 4);
    const a0 = r() * TAU;
    for (let i = 0; i < n; i++) {
      const a = a0 + i * 0.32;
      const d = t.R * 1.9 + 0.3 + r() * 1.1;
      add(t.x + Math.cos(a) * d, t.z + Math.sin(a) * d, 0.9 + r() * 1.5, r());
    }
  }
  for (const [x, z, s] of boulders) {
    for (let i = 0; i < 3; i++) {
      const a = r() * TAU;
      add(x + Math.cos(a) * (s * 1.3 + 0.2), z + Math.sin(a) * (s * 1.2 + 0.2), 0.6 + r() * 0.9, r());
    }
  }
  const capMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const g = new THREE.Group();
  const stemMat = toon({ key: 'props', vertexColors: true, emissive: '#1f6f74', emissiveIntensity: 0.5, rim: 0.4 });
  g.add(new THREE.Mesh(merge(stems), stemMat), new THREE.Mesh(merge(caps), capMat));
  return { group: g, capMat, stemMat };
}

export interface Spirit { o: THREE.Group; h: THREE.Mesh; b: THREE.Mesh; ph: number; y: number }

/** Small pale forest spirits that watch from the rocks and tilt their heads. */
export function spiritMaker() {
  const body = paint(loftY([{ z: 0, w: 0.09, t: 0.08, b: 0.08 }, { z: 0.08, w: 0.1, t: 0.09, b: 0.09 }, { z: 0.2, w: 0.06, t: 0.055, b: 0.055 }, { z: 0.27, w: 0.03, t: 0.03, b: 0.03 }], 10, 2), '#eaf7ee');
  const eye = (x: number, y: number, s: number) => paint(new THREE.SphereGeometry(s, 8, 6).scale(1, 1.25, 0.45).translate(x, y, 0.125), '#2a2038');
  const head = merge([
    paint(loftY([{ z: -0.08, w: 0.05, t: 0.05, b: 0.05 }, { z: -0.02, w: 0.13, t: 0.11, b: 0.115 }, { z: 0.08, w: 0.14, t: 0.12, b: 0.12 }, { z: 0.17, w: 0.08, t: 0.075, b: 0.07, x: 0.015 }, { z: 0.2, w: 0.01, t: 0.01, b: 0.01, x: 0.02 }], 12, 2), '#f6fff6'),
    eye(-0.055, 0.075, 0.024), eye(0.05, 0.06, 0.02), eye(0.0, -0.005, 0.013),
  ]);
  const mat = toon({ key: 'props', vertexColors: true, emissive: '#8fe6d8', emissiveIntensity: 0.32, rim: 0.7 });
  return (p: THREE.Vector3, ph: number, face: number): Spirit => {
    const o = new THREE.Group();
    const b = new THREE.Mesh(body, mat);
    const h = new THREE.Mesh(head, mat);
    h.position.y = 0.33;
    b.add(h);
    addOutline(b, 0.012);
    addOutline(h, 0.012);
    o.add(b);
    o.position.copy(p);
    o.rotation.y = face;
    o.scale.setScalar(1.05 + (Math.floor(ph) % 3) * 0.2);
    return { o, h, b, ph, y: p.y };
  };
}

/* ------------------------------------------------------------------ */
/* Distance: ridgelines, low mist                                       */
/* ------------------------------------------------------------------ */

export function buildRidges() {
  const g = new THREE.Group();
  const layers = [
    { R: 560, base: 26, amp: 74, f: 3, col: '#a9d3f5', cool: '#6f9cc9', v: 0.13 },
    { R: 330, base: 6, amp: 42, f: 4, col: '#7fb0e0', cool: '#4f7fb5', v: 0.41 },
    { R: 185, base: -5, amp: 21, f: 7, col: '#5a8cc2', cool: '#34629a', v: 0.77 },
  ];
  layers.forEach((l, li) => {
    const n = li === 2 ? 1500 : 540;
    const pos: number[] = [];
    const h: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const a = u * TAU;
      const x = Math.sin(a) * l.R;
      const z = -Math.cos(a) * l.R;
      const gapA = Math.min(a, TAU - a);
      const low = 1 - 0.72 * Math.exp(-gapA * gapA * 9);
      let y = Math.pow(noiseAt(u * l.f, l.v, 0), 1.4) * l.amp * 1.5;
      if (li === 2) y += Math.pow(noiseAt(u * 33, 0.23, 3), 2) * 7 + (i % 2) * (0.5 + noiseAt(u * 171, 0.61, 3) * 2.8); // ragged conifers
      else y += (noiseAt(u * l.f * 6, l.v + 0.2, 1) - 0.5) * l.amp * 0.22;
      pos.push(x, l.base * low + y * low, z, x, -60, z);
      h.push(1, 0);
      if (i < n) {
        const k = i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aH', new THREE.Float32BufferAttribute(h, 1));
    geo.setIndex(idx);
    const m = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        vertexShader: 'varying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: /* glsl */ `
          varying vec3 vW;
          void main() {
            float s = dot(normalize(vW.xz), normalize(${v3(SUN_DIR)}.xz));
            vec3 c = mix(${glsl(l.cool)}, ${glsl(l.col)}, smoothstep(-.2, .9, s));
            c = mix(c, ${glsl('#fff3cf')}, pow(max(s, 0.), 26.) * ${(0.55 - li * 0.14).toFixed(2)});
            float haze = smoothstep(${(l.amp * 0.75 + l.base).toFixed(1)}, ${(l.base - 16).toFixed(1)}, vW.y);
            c = mix(c, mix(${glsl('#d3ebff')}, ${glsl('#fff0cf')}, smoothstep(.1, .95, s)), haze * .72);
            gl_FragColor = vec4(c, 1.);
          }`,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = 8 - li; // nearest ridge first, sky last
    g.add(m);
  });
  return g;
}

export function buildMist() {
  const spots: [number, number, number, number, number][] = [
    [-9, 1.3, -19, 20, 5], [8, 1.0, -21, 22, 5], [0, -0.6, -30, 34, 7], [-20, 2.6, -14, 20, 6], [21, 2.8, -13, 22, 6],
    [-24, 3, 6, 24, 6], [25, 3.4, 8, 24, 6], [-10, 2, 24, 26, 6], [14, 2.6, 25, 26, 6],
  ];
  const n = spots.length;
  const c = new Float32Array(n * 3);
  const s = new Float32Array(n * 3);
  spots.forEach(([x, y, z, w, h], i) => {
    c.set([x, y, z], i * 3);
    s.set([w, h, i * 0.37], i * 3);
  });
  const uAt = { value: V() };
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aC', new THREE.InstancedBufferAttribute(c, 3));
  g.setAttribute('aS', new THREE.InstancedBufferAttribute(s, 3));
  g.instanceCount = n;
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uTime: U.uTime, uNoise: U.uNoise, uAt },
      vertexShader: /* glsl */ `
        uniform vec3 uAt; attribute vec3 aC, aS; varying vec2 vUv; varying float vS, vD; varying vec3 vDir;
        void main() {
          vec3 c = aC + vec3(0., uAt.y, 0.);
          c.xz = mod(aC.xz - uAt.xz + 38., 76.) - 38. + uAt.xz;
          vec3 f = normalize(vec3(cameraPosition.x - c.x, 0., cameraPosition.z - c.z));
          vec3 w = c + vec3(f.z, 0., -f.x) * position.x * aS.x + vec3(0., position.y * aS.y, 0.);
          vUv = position.xy + .5; vS = aS.z; vD = distance(w, cameraPosition); vDir = w - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform sampler2D uNoise; varying vec2 vUv; varying float vS, vD; varying vec3 vDir;
        void main() {
          float n = texture2D(uNoise, vec2(vUv.x * .7 + vS + uTime * .006, vUv.y * .28 + vS * 2.)).r;
          float e = smoothstep(0., .3, vUv.x) * smoothstep(1., .7, vUv.x) * smoothstep(0., .35, vUv.y) * smoothstep(1., .4, vUv.y);
          float a = smoothstep(.36, .72, n) * e * .5 * smoothstep(9., 20., vD) * smoothstep(46., 34., vD);
          float s = pow(max(dot(normalize(vDir), ${v3(SUN_DIR)}), 0.), 4.);
          gl_FragColor = vec4(mix(${glsl('#dcefff')}, ${glsl('#fff3d6')}, s), a);
        }`,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = 4;
  return { mesh: m, uAt };
}

/** The surface of every river and pond: a sunlit blue that deepens, with a foam line at the shore. */
export function waterMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
    uniforms: { ...fogUniforms(), uTime: U.uTime, uNoise: U.uNoise },
    vertexShader: /* glsl */ `
      attribute vec2 aWet;
      varying vec3 vW;
      varying vec2 vWet;
      #include <fog_pars_vertex>
      void main() {
        vW = position;
        vWet = aWet;
        vec4 mvPosition = viewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uNoise;
      varying vec3 vW;
      varying vec2 vWet;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        float d = vWet.x;
        if (d < .004) discard;
        vec2 p = vW.xz;
        float a = texture2D(uNoise, p * .05 + vec2(uTime * .018, -uTime * .012)).r;
        float b = texture2D(uNoise, p * .17 - vec2(uTime * .03, uTime * .024)).g;
        vec3 c = mix(${glsl('#7ce3e8')}, ${glsl('#1d5fa6')}, smoothstep(0., 2.4, d));
        c = mix(c, ${glsl('#b6f2ff')}, step(.7, a * .55 + b * .6) * .3);
        float foam = (1. - smoothstep(0., .55, d)) * step(.4, b * .6 + a * .4);
        c = mix(c, ${glsl('#f4fdff')}, foam * .9);
        float alpha = max(mix(.5, .86, smoothstep(0., 1.6, d)), foam);
        vec4 f = duskFog();
        gl_FragColor = vec4(mix(c, f.rgb, f.a * .45), alpha);
      }`,
  });
}
