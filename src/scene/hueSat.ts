import { Mesh, Vector4, type Material, type Object3D } from 'three';

/**
 * Blender "Hue/Saturation/Value" nodes between the colour texture and the BSDF: the glTF exporter drops them (pink wood,
 * terracotta pots; found comparing linear frames with Cycles, A2).
 * Values read from villa_v05.blend; applied to the albedo after the texture.
 */
const NODES: Record<string, [hue: number, sat: number, val: number, fac: number]> = {
  'Constructive wood': [0.52, 0.8, 0.8, 1],
  'Light brown wood': [0.52, 0.8, 0.8, 1],
  // not 'Light cover': gltf-transform dedups the sofa fabric into it (same textures, no node)
  'Old plaster': [0.5, 0.4, 0.4, 0.7],
  'SHC Old Book Material': [0.5, 0.2, 0.7, 1], // random hue per book in Blender (dark greys in these rooms)
  'SHC Art.001': [0.5, 0.61, 1.1, 1],
};
const PARS = /* glsl */ `
uniform vec4 uHsv;
vec3 hsvAdjust( vec3 c, vec4 k ) {
	float mx = max( c.r, max( c.g, c.b ) ), mn = min( c.r, min( c.g, c.b ) ), d = mx - mn;
	if ( d < 1e-6 ) return mix( c, c * k.z, k.w );
	float h = mx == c.r ? ( c.g - c.b ) / d : mx == c.g ? 2.0 + ( c.b - c.r ) / d : 4.0 + ( c.r - c.g ) / d;
	h = fract( h / 6.0 + k.x + 0.5 );
	float s = clamp( d / mx * k.y, 0.0, 1.0 ), v = mx * k.z;
	vec3 o = v * mix( vec3( 1.0 ), clamp( abs( fract( vec3( h ) + vec3( 1.0, 2.0 / 3.0, 1.0 / 3.0 ) ) * 6.0 - 3.0 ) - 1.0, 0.0, 1.0 ), s );
	return mix( c, o, k.w );
}
`;

export function patchHueSat(root: Object3D, only?: RegExp): void {
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as Material[]) {
      const k = NODES[m.name];
      const ud = m.userData as { hueSat?: boolean };
      if (!k || ud.hueSat || (only && !only.test(m.name))) continue;
      ud.hueSat = true;
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        prev.call(m, sh, r);
        sh.uniforms.uHsv = { value: new Vector4(...k) };
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PARS)
          .replace('#include <map_fragment>', `#include <map_fragment>\ndiffuseColor.rgb = hsvAdjust( diffuseColor.rgb, uHsv );`);
      };
      const key = m.customProgramCacheKey.bind(m);
      m.customProgramCacheKey = () => key() + '|hs'; // one program for every material (the values are a uniform)
      m.needsUpdate = true;
    }
  });
}
