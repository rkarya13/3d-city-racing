import * as THREE from 'three';
import { SUN_DIR, U, glsl, v3 } from './shared';

/**
 * A cel-shaded daytime sky: a deep blue crown, a pale horizon, a bright sun
 * and flat painted clouds. It is drawn first and pushed to the far plane, so
 * every tree and ridge stands in front of it.
 */
export function buildSky() {
  const group = new THREE.Group();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(900, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { uTime: U.uTime, uNoise: U.uNoise },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
          gl_Position.z = gl_Position.w * .99999;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform float uTime;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 sun = ${v3(SUN_DIR)};
          float el = d.y;
          vec3 c = mix(${glsl('#cdeafc')}, ${glsl('#7cbcf2')}, smoothstep(-.02, .22, el));
          c = mix(c, ${glsl('#2f78dc')}, smoothstep(.2, .7, el));
          c = mix(c, ${glsl('#1c5bb8')}, smoothstep(.7, 1., el) * .6);
          // clouds: a flat layer projected onto the sky, lit from the sun's side
          if (el > 0.) {
            vec2 uv = d.xz / (el + .2) * .9 + vec2(uTime * .003, 0.);
            float n = texture2D(uNoise, uv * .45).r * .65 + texture2D(uNoise, uv * 1.3 + .37).a * .35;
            float cover = smoothstep(.55, .61, n) * smoothstep(0., .1, el);
            float lit = dot(normalize(d.xz + 1e-4), normalize(sun.xz));
            vec3 cloud = mix(${glsl('#a7cfee')}, ${glsl('#ffffff')}, smoothstep(.62, .7, n + lit * .05));
            c = mix(c, cloud, cover * .95);
          }
          // the sun: a hot disc with a soft halo
          float a = acos(clamp(dot(d, sun), -1., 1.));
          c += ${glsl('#fff3c8')} * exp(-a * 4.) * .5;
          c = mix(c, ${glsl('#fffbe9')} * 1.5, 1. - smoothstep(.075, .085, a));
          gl_FragColor = vec4(c, 1.);
        }`,
    }),
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  group.add(dome);
  return { group, ready: Promise.resolve(), dispose: () => {} };
}
