import { json, pictures } from '../core/net';
import { Vector4, Vector3,
  Color, DataTexture, Mesh, NoColorSpace, ShaderChunk, LinearFilter, LinearMipmapLinearFilter,
  type Material, type MeshStandardMaterial, type Object3D, type Texture, type WebGLRenderer,
} from 'three';
import { LAMP_WB, roomUniforms } from './rooms';
import type { Assets } from '../core/assets';

/**
 * Baked lighting (strategy A, see docs/DECISIONS.md):
 *  - sky   lightmap: irradiance/π under a uniform white sky (ambient + AO + bounce), time independent,
 *                    multiplied at runtime by the sky radiance of the current hour.
 *  - lamps lightmap: irradiance/π from every lamp (black world), faded in after sunset.
 * The sun stays real-time (DirectionalLight + shadow map). Texels are encoded v = scale · t² (8-bit, linear).
 * Only meshes exported with a second UV set (`uv1`, TEXCOORD_1) receive them; their IBL diffuse is replaced.
 * Loading: sky 1K up front (the hero); `upgrade()` brings the sun bounce, the lamps and, on desktop, the 4K sky. They travel as AVIF and are
 * block-compressed here (core/gpuTex.ts).
 */
export interface LightmapRig {
  /** Linear RGB sky radiance (≈ W/sr) feeding the sky lightmap. */
  skyRadiance: Color;
  /** Lamps intensity multiplier (0 = off). */
  lamps: { value: number };
  /** sun-bounce map loaded (tools/bake_sun.sh; deferred) */
  sunReady: boolean;
  /** sun bounce at light-space hour `t`; `color` = sun colour × intensity, `k` = 0…1 fade */
  setSun(t: number, color: Color, k: number): void;
  meshes: number;
  /** Deferred loads (call after the first frame): lamps map (4K desktop / 2K mobile) + 4K sky on desktop. */
  upgrade(gl: WebGLRenderer): Promise<boolean>;
}

interface MapMeta { scale: number }
interface SunMeta { scale: number[]; t: number[]; tint: number[] }
interface Meta { sky: MapMeta; lamps?: MapMeta; sun?: SunMeta }

const PARS = /* glsl */ `
${LAMP_WB}uniform sampler2D uLmLamps;
uniform float uLmSkyScale;
uniform float uLmLampScale;
uniform float uLampK;
uniform vec3 uSkyRad;
uniform sampler2D uLmSun; uniform vec4 uSunW; uniform vec3 uSunRad;
`;

const LM_IRRADIANCE = /* glsl */ `
	vec3 lmSky = uLmSkyScale * lightMapTexel.rgb * lightMapTexel.rgb;
	vec3 lmLampT = texture2D( uLmLamps, vLightMapUv ).rgb;
	// light bounced by the sun: luminance at four hours (one per channel), blended for the current one (setSun)
	vec4 lmSunT = texture2D( uLmSun, vLightMapUv );
	vec3 lightMapIrradiance = PI * ( lmSky * uSkyRad + uSunRad * dot( lmSunT * lmSunT, uSunW ) + uLmLampScale * lampWB( lmLampT * lmLampT ) * uLampK ) * lightMapIntensity;
`;

const SPEC_OCCLUSION = /* glsl */ `
#ifdef USE_LIGHTMAP
	{
		// the sky lightmap is sky visibility: occlude environment reflections in corners / under the porch
		float lmAO = saturate( dot( lmSky, vec3( 0.2126, 0.7152, 0.0722 ) ) * 1.4 );
		float lmNV = saturate( dot( geometryNormal, geometryViewDir ) );
		reflectedLight.indirectSpecular *= computeSpecularOcclusion( lmNV, lmAO, material.roughness );
	}
#endif
`;

/** Debug: `?lm=view` sky lightmap (x0.18, goes through AgX: open sky = mid grey) · `?lm=lamps` · `?lm=uv` · `?lm=raw` (texel)
 *  · `?lmflip` flip V · `?nolm` (villa.ts) disables lightmaps. */
const DEBUG_VIEW = new URLSearchParams(location.search).get('lm');
const FLIP = new URLSearchParams(location.search).has('lmflip');
const DEBUG_CHUNK = ({
  lamps: 'gl_FragColor = vec4( uLmLampScale * lmLampT * lmLampT * 0.18, 1.0 );',
  uv: 'gl_FragColor = vec4( fract( vLightMapUv * 8.0 ), 0.0, 1.0 );',
  raw: 'gl_FragColor = vec4( lightMapTexel.rgb, 1.0 );',
} as Record<string, string>)[DEBUG_VIEW ?? ''] ?? 'gl_FragColor = vec4( lmSky * 0.18, 1.0 ); // AgX: open sky -> mid grey';

function buildMapsChunk(): string {
  const src = ShaderChunk.lights_fragment_maps;
  const a = 'vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;';
  const b = 'iblIrradiance += getIBLIrradiance( geometryNormal );';
  if (!src.includes(a) || !src.includes(b)) throw new Error('three.js lights_fragment_maps changed: update lightmaps.ts');
  return src.replace(a, LM_IRRADIANCE).replace(b, '/* IBL diffuse replaced by the sky lightmap */');
}

/** a frame in between: a big upload at a time */
const rest = (): Promise<void> => new Promise((r) => setTimeout(r, 30));

function prep(t: Texture): Texture {
  t.channel = 1;
  t.colorSpace = NoColorSpace;
  t.flipY = false;
  t.magFilter = LinearFilter;
  t.minFilter = t.generateMipmaps || (t.mipmaps && t.mipmaps.length > 1) ? LinearMipmapLinearFilter : LinearFilter;
  t.needsUpdate = true;
  return t;
}

export async function applyLightmaps(root: Object3D, assets: Assets, base = '/textures/'): Promise<LightmapRig | null> {
  const files = await pictures;
  // the hero (seen from afar) starts with 1K; upgrade() brings the rest
  const [meta, sky] = await Promise.all([json<Meta>(base + 'lightmaps.json'), assets.loadMap(files.sky1k, false, true)]);
  if (!meta || !sky) return null;
  prep(sky);
  const black = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  black.needsUpdate = true;

  const patched: MeshStandardMaterial[] = [];
  const rig: LightmapRig = {
    skyRadiance: new Color(0.3, 0.3, 0.3), lamps: { value: 0 }, meshes: 0, sunReady: false,
    setSun(t, color, k) {
      const s = meta.sun;
      if (!s) return;
      uniforms.uSunRad.value.set(color.r * s.tint[0] * k, color.g * s.tint[1] * k, color.b * s.tint[2] * k);
      const w = [0, 0, 0, 0];
      let i = 0;
      while (i < 2 && t > s.t[i + 1]) i++;
      const f = Math.min(1, Math.max(0, (t - s.t[i]) / (s.t[i + 1] - s.t[i])));
      w[i] = 1 - f;
      w[i + 1] = f;
      uniforms.uSunW.value.set(w[0] * s.scale[0], w[1] * s.scale[1], w[2] * s.scale[2], w[3] * s.scale[3]);
    },
    async upgrade(gl) {
      const sun = meta.sun ? await assets.loadMap(files.sun, true) : null;
      const lamps = meta.lamps ? await assets.loadMap(files.lamps) : null;
      const s4 = files.sky ? await assets.loadMap(files.sky) : null;
      for (const t of [sun, lamps, s4]) if (t) { prep(t); gl.initTexture(t); await rest(); }
      if (lamps) {
        uniforms.uLmLamps.value = lamps;
        uniforms.uLmLampScale.value = meta.lamps!.scale;
      }
      if (sun) {
        uniforms.uLmSun.value = sun;
        rig.sunReady = true;
      }
      if (s4) {
        for (const m of patched) m.lightMap = s4;
        sky.dispose();
      }
      return !!(s4 || lamps);
    },
  };
  const uniforms = {
    uLmLamps: { value: black as Texture },
    uLmSun: { value: black as Texture },
    uSunW: { value: new Vector4() },
    uSunRad: { value: new Vector3() },
    uLmSkyScale: { value: meta.sky.scale },
    uLmLampScale: { value: 0 },
    uLampK: rig.lamps,
    uLampN: roomUniforms.uLampN,
    uSkyRad: { value: rig.skyRadiance },
  };
  const chunk = buildMapsChunk();

  const patch = (src: Material): Material => {
    const m = src.clone() as MeshStandardMaterial;
    m.lightMap = sky;
    m.lightMapIntensity = 1;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      if (FLIP) {
        sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>',
          '#include <uv_vertex>\n#ifdef USE_LIGHTMAP\nvLightMapUv.y = 1.0 - vLightMapUv.y;\n#endif');
      }
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <lightmap_pars_fragment>', '#include <lightmap_pars_fragment>\n' + PARS)
        .replace('#include <lights_fragment_maps>', chunk)
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + SPEC_OCCLUSION)
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' + (DEBUG_VIEW ? DEBUG_CHUNK : ''));
    };
    m.customProgramCacheKey = () => 'villa-lightmap-v3' + (DEBUG_VIEW ?? '') + (FLIP ? 'f' : '');
    patched.push(m);
    return m;
  };

  const cache = new Map<Material, Material>();
  root.traverse((o) => {
    if (!(o instanceof Mesh) || !o.geometry.getAttribute('uv1')) return;
    const one = (m: Material): Material => {
      let c = cache.get(m);
      if (!c) { c = patch(m); cache.set(m, c); }
      return c;
    };
    o.material = Array.isArray(o.material) ? o.material.map(one) : one(o.material);
    rig.meshes++;
  });
  return rig;
}
