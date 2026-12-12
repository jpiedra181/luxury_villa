import { isWeakDevice } from '../core/device';
import { json, take } from '../core/net';
import { TINTED } from './glass';
import { ROOM_PARS, roomUniforms } from './rooms';
import {
  Data3DTexture, LinearFilter, Mesh, RedFormat, RGBAFormat, UnsignedByteType, Vector3, type Material, type Object3D,
} from 'three';

/**
 * Lighting of the meshes WITHOUT a lightmap (furniture, vegetation, props):
 *  - sky visibility (blender/scripts/skyvis_bake.py): a coarse 3D grid (0.5 m) of "how much sky is visible here".
 *    Their IBL diffuse/specular is multiplied by it, so a sofa under the porch or a bush under a tree darkens like the
 *    baked architecture around it. Sampled ~0.25 m off the surface along the normal.
 *  - lamps irradiance volume (blender/scripts/lampvol_bake.py, deferred): per probe an "ambient cube" (irradiance of
 *    the six axis directions, same units as the lamps lightmap) added to the indirect diffuse, scaled by the same
 *    lamps gain as the lightmap (night ramp + low daytime level indoors). Without it the furniture was black at night.
 *    (the file also carries an inside mask, unused since scene/inside.ts)
 * One shared set of uniforms: meshes patched later (deferred interior) use the same textures, and loading the lamps
 * volume swaps a texture (no shader recompile).
 */
interface Meta { dims: [number, number, number]; min: [number, number, number]; size: [number, number, number] }
interface LampMeta extends Meta { scale: number }

export interface PropLight {
  /** Patch the materials of every non-lightmapped mesh under `root` (idempotent per material). */
  patch(root: Object3D, indoor?: boolean): number;
  /** Deferred: lamps volume. */
  loadLamps(): Promise<boolean>;
}

/** Floor of the occlusion: light bounced from the sunlit ground/walls still reaches fully covered spots. */
const FLOOR = 0.18;
/** Same for the furniture, and the level of what it gets from the sky: measured against Cycles by day with the same sun and
 *  sky (day_ref_render.py); with the outdoor values sofas and paintings were 3–5 × brighter than the walls behind them. */
const FLOOR_IN = 0.06;
const LEVEL_IN = 0.8;
const OFFSET = 0.25;

const VERT_PARS = /* glsl */ `
varying vec3 vSvPos;
varying vec3 vRpPos;
`;
const VERT = /* glsl */ `
	{
		vec4 svP = vec4( transformed, 1.0 );
		vec3 svN = objectNormal;
		#ifdef USE_INSTANCING
		svP = instanceMatrix * svP;
		svN = mat3( instanceMatrix ) * svN;
		#endif
		vRpPos = ( modelMatrix * svP ).xyz;
		vSvPos = ( modelMatrix * svP ).xyz + normalize( mat3( modelMatrix ) * svN ) * ${OFFSET.toFixed(2)};
	}
`;
const FRAG_PARS = /* glsl */ `
uniform highp sampler3D uSkyVis;
uniform vec3 uSvMin;
uniform vec3 uSvInvSize;
uniform highp sampler3D uLampVol;
uniform vec3 uLvMin;
uniform vec3 uLvInvSize;
uniform float uLvNz;
uniform float uLvScale;
uniform float uLvK;
varying vec3 vSvPos;
varying vec3 vRpPos;
${ROOM_PARS}
float svDebugV = 1.0;
vec3 lvDebug = vec3( 0.0 );
// one face block of the ambient cube (6 blocks stacked along z; clamp z inside the block: no bleeding between faces)
vec3 lvFace( vec3 c, float f ) {
	float z = clamp( c.z, 0.5 / uLvNz, 1.0 - 0.5 / uLvNz );
	vec3 t = texture( uLampVol, vec3( c.xy, ( z + f ) / 6.0 ) ).rgb;
	return t * t;
}
vec3 lvCube( vec3 c, vec3 d ) {
	vec3 d2 = d * d;
	return lampWB( d2.x * lvFace( c, d.x > 0.0 ? 0.0 : 1.0 ) + d2.y * lvFace( c, d.y > 0.0 ? 2.0 : 3.0 ) + d2.z * lvFace( c, d.z > 0.0 ? 4.0 : 5.0 ) );
}
`;
const FRAG = /* glsl */ `
	{
		float sv = texture( uSkyVis, ( vSvPos - uSvMin ) * uSvInvSize ).r;
		#ifdef INDOOR_PROP
		float svOcc = ${LEVEL_IN.toFixed(2)} * mix( ${FLOOR_IN.toFixed(2)}, 1.0, sv );
		#else
		float svOcc = mix( ${FLOOR.toFixed(2)}, 1.0, sv );
		#endif
		reflectedLight.indirectDiffuse *= svOcc;
		#if defined( USE_SHEEN )
		sheenSpecularIndirect *= svOcc;
		#endif
		#if defined( USE_ENVMAP ) && defined( STANDARD )
		float svNV = saturate( dot( geometryNormal, geometryViewDir ) );
		reflectedLight.indirectSpecular *= computeSpecularOcclusion( svNV, svOcc, material.roughness );
		#endif
		svDebugV = sv;
		// lamps: ambient cube (HL2-style squared weights) along the world-space normal -> diffuse; along the reflection
		// vector -> a rough stand-in for the lamp-lit room in reflections (metals / lacquer were black at night)
		if ( uLvK > 0.0 || uRdScale > 0.0 ) {
			vec3 c = ( vSvPos - uLvMin ) * uLvInvSize;
			vec3 b = smoothstep( vec3( 0.0 ), vec3( 0.04 ), c ) * smoothstep( vec3( 1.0 ), vec3( 0.96 ), c );
			float k = uLvScale * uLvK * b.x * b.z;
			vec3 lvIrr = PI * k * lvCube( c, inverseTransformDirection( normal, viewMatrix ) );
			// r18x: material.diffuseColor = base colour, diffuseContribution = base colour × (1 − metalness)
			reflectedLight.indirectDiffuse += lvIrr * BRDF_Lambert( material.diffuseContribution );
			#ifdef STANDARD
			vec3 rd = inverseTransformDirection( reflect( - geometryViewDir, normal ), viewMatrix );
			#ifdef LOW_TIER
			vec3 rpRad = 0.1 * lvIrr;
			#else
			vec4 rp = roomRadiance( vRpPos, rd, material.roughness );
			vec3 rpRad = rp.a > 0.0 ? rp.rgb : 0.35 * k * lvCube( c, rd );
			#endif
			reflectedLight.indirectSpecular += rpRad
				* EnvironmentBRDF( normal, geometryViewDir, material.specularColorBlended, material.specularF90, material.roughness );
			#endif
			lvDebug = lvIrr;
		}
	}
`;
/** `?lm=sv`: visibility bands on props: red < 0.25 < yellow < 0.5 < green < 0.75 < blue (architecture: lightmap grey).
 *  `?lm=lamps`: lamps irradiance on props (×0.18, like the lightmap view). */
const DEBUG_MODE = new URLSearchParams(location.search).get('lm');
const DEBUG = DEBUG_MODE === 'sv' ? `gl_FragColor = vec4( svDebugV < 0.25 ? vec3( 0.5, 0.0, 0.0 ) : svDebugV < 0.5 ? vec3( 0.5, 0.4, 0.0 ) : svDebugV < 0.75 ? vec3( 0.0, 0.4, 0.0 ) : vec3( 0.0, 0.1, 0.6 ), 1.0 );`
  : DEBUG_MODE === 'lamps' ? 'gl_FragColor = vec4( lvDebug * 0.18, 1.0 );' : '';

function tex3d(data: Uint8Array, nx: number, ny: number, nz: number, rgba: boolean): Data3DTexture {
  const t = new Data3DTexture(data, nx, ny, nz);
  t.format = rgba ? RGBAFormat : RedFormat; t.type = UnsignedByteType;
  t.minFilter = t.magFilter = LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

async function fetchPair<M>(base: string, name: string): Promise<[M, ArrayBuffer] | null> {
  const [j, b] = await Promise.all([json<M>(`${base}${name}.json`), take(`${base}${name}.bin`)]);
  return j && b ? [j, b] : null;
}

/** `lampK`: the lamps gain shared with the lightmaps (LightmapRig.lamps). Null without the sky-visibility bake. */
export async function createPropLight(lampK: { value: number }, base = '/textures/'): Promise<PropLight | null> {
  const sv = await fetchPair<Meta>(base, 'skyvis');
  if (!sv) return null;
  const [meta, buf] = sv;
  const [nx, ny, nz] = meta.dims;
  if (buf.byteLength !== nx * ny * nz) return null;
  const uniforms = {
    uSkyVis: { value: tex3d(new Uint8Array(buf), nx, ny, nz, false) },
    uSvMin: { value: new Vector3(...meta.min) },
    uSvInvSize: { value: new Vector3(1 / meta.size[0], 1 / meta.size[1], 1 / meta.size[2]) },
    // lamps volume: black 1×1×6 placeholder until loadLamps() (uLvK stays 0 for the shader branch until then)
    uLampVol: { value: tex3d(new Uint8Array(24), 1, 1, 6, true) },
    uLvMin: { value: new Vector3() },
    uLvInvSize: { value: new Vector3(1, 1, 1) },
    uLvNz: { value: 1 },
    uLvScale: { value: 0 },
    uLvK: lampK,
  };
  const debug = DEBUG_MODE === 'sv' || DEBUG_MODE === 'lamps';
  const done = new Set<Material>();
  const weak = isWeakDevice();

  return {
    patch(root, indoor = false) {
      let n = 0;
      root.traverse((o) => {
        if (!(o instanceof Mesh) || o.geometry.getAttribute('uv1')) return; // lightmapped: own occlusion
        for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as Material[]) {
          if (done.has(m) || !('isMeshStandardMaterial' in m)) continue;
          // water/glass: their look is the sky reflection; the volume cannot tell what is actually reflected
          // (bottles are lit like any prop: scene/glass.ts does the rest)
          if (!TINTED.test(m.name) && (m.transparent || /glass|water|cristal/i.test(m.name))) continue;
          done.add(m); n++;
          if (indoor) (m as Material & { defines?: Record<string, string> }).defines = { ...(m as Material & { defines?: Record<string, string> }).defines, INDOOR_PROP: '' };
          m.userData.propLight = true;
          const prev = m.onBeforeCompile;
          m.onBeforeCompile = (sh, r) => {
            prev.call(m, sh, r);
            Object.assign(sh.uniforms, uniforms, roomUniforms);
            sh.vertexShader = sh.vertexShader
              .replace('#include <common>', '#include <common>\n' + VERT_PARS)
              .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT);
            sh.fragmentShader = sh.fragmentShader
              .replace('#include <common>', (weak ? '#define LOW_TIER\n' : '') + '#include <common>\n' + FRAG_PARS)
              .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + FRAG)
              .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' + DEBUG);
          };
          const key = m.customProgramCacheKey.bind(m);
          m.customProgramCacheKey = () => key() + '|props7' + (debug ? DEBUG_MODE : '');
          m.needsUpdate = true;
        }
      });
      return n;
    },

    async loadLamps() {
      const lv = await fetchPair<LampMeta>(base, 'lampvol');
      if (!lv) return false;
      const [m, b] = lv;
      const [lx, ly, lz] = m.dims;
      const cells = lx * ly * lz;
      const n = cells * 6;
      if (b.byteLength !== n * 3) return false;
      // planes g, r − g, b − g, each a difference along z (they compress far better): back to RGBA faces
      const v = new Uint8Array(b);
      const rgba = new Uint8Array(n * 4);
      const slice = lx * ly, face = cells;
      for (let c = 0; c < 3; c++) {
        const o = c * n;
        for (let i = 0; i < n; i++) if (i % face >= slice) v[o + i] = (v[o + i] + v[o + i - slice]) & 255;
      }
      for (let i = 0, j = 0; i < n; i++, j += 4) {
        const g = v[i];
        rgba[j] = (v[n + i] + g) & 255; rgba[j + 1] = g; rgba[j + 2] = (v[2 * n + i] + g) & 255; rgba[j + 3] = 255;
      }
      const old = uniforms.uLampVol.value;
      uniforms.uLampVol.value = tex3d(rgba, lx, ly, lz * 6, true);
      old.dispose();
      uniforms.uLvMin.value.set(...m.min);
      uniforms.uLvInvSize.value.set(1 / m.size[0], 1 / m.size[1], 1 / m.size[2]);
      uniforms.uLvNz.value = lz;
      uniforms.uLvScale.value = m.scale;
      return true;
    },

  };
}
