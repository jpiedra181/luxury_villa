import { isWeakDevice } from '../core/device';
import { avif } from '../core/net';
import {
  ClampToEdgeWrapping, DataTexture, LinearFilter, Mesh, NoColorSpace, Texture, Vector3, type Material, type Object3D,
} from 'three';

/**
 * Reflection probes per room (blender/scripts/room_probes_bake.py, deferred with the interior): what metal, lacquer,
 * varnished floors and window panes reflect at night. One prefiltered equirect atlas (a column per room, roughness levels
 * stacked), two versions: lamps (raw units of the lamps lightmap) and daylight (white sky + sun). Lookup = parallax-corrected
 * by the room box. Positions outside every box get nothing here (props keep the ambient-cube fallback in skyvis.ts).
 * One branch until the atlas arrives (uRpN = 0).
 */
interface Meta { width: number; levels: number; scale: number; rooms: { name: string; pos: number[]; box: number[] }[] }
const MAX = 6;
const u = {
  uRpTex: { value: new DataTexture(new Uint8Array(4), 1, 1) as Texture },
  uRpN: { value: 0 }, uRpScale: { value: 0 }, uRpK: { value: 0 }, uLampN: { value: 0 }, uRdTex: { value: new DataTexture(new Uint8Array(4), 1, 1) as Texture }, uRdScale: { value: 0 }, uRdK: { value: new Vector3() }, uRpW: { value: 256 },
  uRpMin: { value: Array.from({ length: MAX }, () => new Vector3()) },
  uRpMax: { value: Array.from({ length: MAX }, () => new Vector3()) },
  uRpPos: { value: Array.from({ length: MAX }, () => new Vector3()) },
};
u.uRpTex.value.needsUpdate = true;
u.uRdTex.value.needsUpdate = true;
export const roomUniforms = u;
/** 0 = lamps as baked (2700 K) … 1 = neutral: by day the picture is balanced for daylight and the lamps only stand in for
 *  the bounced light (the walls went brown, Cycles has them white). Used by the lightmap, the volume and the probes. */
export const LAMP_WB = /* glsl */ `
#ifndef LAMP_WB
#define LAMP_WB
uniform float uLampN;
vec3 lampWB( vec3 c ) { return mix( c, vec3( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ), uLampN ); }
#endif
`;

export const ROOM_PARS = /* glsl */ `
${LAMP_WB}uniform sampler2D uRdTex; uniform float uRdScale; uniform vec3 uRdK;
uniform sampler2D uRpTex; uniform int uRpN; uniform float uRpScale; uniform float uRpK; uniform float uRpW;
uniform vec3 uRpMin[ ${MAX} ]; uniform vec3 uRpMax[ ${MAX} ]; uniform vec3 uRpPos[ ${MAX} ];
float rpPane( float nv ) { return 0.07 + 0.93 * pow( 1.0 - nv, 5.0 ); }
vec3 rpLevel( vec2 e, float room, float L ) {
	float w = uRpW * exp2( -L ), h = w * 0.5;
	// stacked levels start at W (1 - 2^-L); 1 px of wrap padding left / right
	vec2 px = vec2( room * uRpW + 1.0 + e.x * ( w - 2.0 ), uRpW * ( 1.0 - exp2( -L ) ) + clamp( e.y * h, 0.5, h - 0.5 ) );
	vec2 uv = px / vec2( uRpW * float( uRpN ), uRpW );
	vec3 t = texture2D( uRpTex, uv ).rgb, d = texture2D( uRdTex, uv ).rgb;
	t *= t; d *= d;
	// lamps (× lamps gain) + daylight through the windows (× sky radiance of the hour)
	return lampWB( t * t ) * uRpScale * uRpK + d * d * uRdScale * uRdK;
}
// rgb = reflected radiance (raw lamp units), a = 1 inside a room
vec4 roomRadiance( vec3 p, vec3 d, float rough ) {
	if ( uRpN == 0 ) return vec4( 0.0 );
	vec3 q = p + d * 0.06;   // panes lie on the box face: the side the ray leaves to decides
	for ( int i = 0; i < ${MAX}; i ++ ) {
		if ( i >= uRpN ) break;
		vec3 mn = uRpMin[ i ], mx = uRpMax[ i ];
		if ( any( lessThan( q, mn - 0.03 ) ) || any( greaterThan( q, mx + 0.03 ) ) ) continue;
		vec3 s = clamp( q, mn, mx );
		vec3 t = max( ( mn - s ) / d, ( mx - s ) / d );   // distance to the box faces ahead
		vec3 r = normalize( s + d * min( t.x, min( t.y, t.z ) ) - uRpPos[ i ] );
		vec2 e = vec2( atan( r.x, -r.z ) / 6.2831853 + 0.5, acos( clamp( r.y, -1.0, 1.0 ) ) / 3.14159265 );
		float L = clamp( rough, 0.0, 1.0 ) * 5.0, L0 = floor( L );
		vec3 c = mix( rpLevel( e, float( i ), L0 ), rpLevel( e, float( i ), min( L0 + 1.0, 5.0 ) ), L - L0 );
		return vec4( c, 1.0 );
	}
	return vec4( 0.0 );
}
`;

/** Standard materials that are not props (architecture with lightmap, window glass): room reflections at night. */
export function patchRooms(root: Object3D, skip: RegExp): void {
  if (isWeakDevice()) return; // low tier: windows and floors reflect the sky only
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as Material[]) {
      const ud = m.userData as { rooms?: boolean; propLight?: boolean };
      if (ud.rooms || ud.propLight || !('isMeshStandardMaterial' in m) || skip.test(m.name)) continue;
      ud.rooms = true;
      // window glass is exported as a 5 %-opaque mirror (metallic 1): two dielectric surfaces here, or it hides the garden
      const glass = m.transparent;
      const rail = /frosted/i.test(m.name);
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        prev.call(m, sh, r);
        Object.assign(sh.uniforms, u);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vRpPos;')
          .replace('#include <project_vertex>', `#include <project_vertex>
	{ vec4 rpP = vec4( transformed, 1.0 );
	#ifdef USE_INSTANCING
	rpP = instanceMatrix * rpP;
	#endif
	vRpPos = ( modelMatrix * rpP ).xyz; }`);
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vRpPos;\n' + ROOM_PARS)
          // after every occlusion term (the sky visibility of the lightmap is ~0 indoors and must not hide the room)
          .replace('vec3 totalDiffuse =', `{
		vec4 rp = roomRadiance( vRpPos, inverseTransformDirection( reflect( - geometryViewDir, normal ), viewMatrix ), material.roughness );
		${rail
    // indoors a railing mirrors the room, not the sky; kept faint: seen along the stair, six panes × two faces add up
    ? 'if ( rp.a > 0.0 ) reflectedLight.indirectSpecular = rp.rgb * ( 0.01 + 0.03 * pow( 1.0 - saturate( dot( normal, geometryViewDir ) ), 5.0 ) );'
    : `if ( rp.a > 0.0 ) reflectedLight.indirectSpecular += rp.rgb * ${glass ? 'rpPane( saturate( dot( normal, geometryViewDir ) ) )'
    : 'EnvironmentBRDF( normal, geometryViewDir, material.specularColorBlended, material.specularF90, material.roughness )'};`}
	}
	vec3 totalDiffuse =`);
      };
      const key = m.customProgramCacheKey.bind(m);
      m.customProgramCacheKey = () => key() + (rail ? '|rooms2-r' : glass ? '|rooms2-g' : '|rooms2');
      m.needsUpdate = true;
    }
  });
}

const file = async (png: string): Promise<string> => ((await avif) ? png.replace('.png', '.avif') : png);

async function loadDay(base: string): Promise<{ tex: Texture; scale: number } | null> {
  const r = await fetch(base + 'roomprobes_day.json');
  if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return null;
  const m = (await r.json()) as Meta & { file: string };
  const t = new Texture(await createImageBitmap(await (await fetch(base + (await file(m.file)))).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }));
  t.colorSpace = NoColorSpace; t.flipY = false; t.generateMipmaps = false;
  t.minFilter = t.magFilter = LinearFilter; t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.needsUpdate = true;
  return { tex: t, scale: m.scale };
}

export async function loadRooms(base = '/textures/'): Promise<boolean> {
  try {
    const rj = await fetch(base + 'roomprobes.json');
    if (!rj.ok || !(rj.headers.get('content-type') ?? '').includes('json')) return false;
    const meta = (await rj.json()) as Meta;
    const rb = await fetch(base + (await file((meta as Meta & { file: string }).file)));
    if (!rb.ok || !(rb.headers.get('content-type') ?? '').includes('image')) return false;
    const day = await loadDay(base);
    if (day) { u.uRdTex.value = day.tex; u.uRdScale.value = day.scale; }
    const bmp = await createImageBitmap(await rb.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const t = new Texture(bmp);
    t.colorSpace = NoColorSpace; t.flipY = false; t.generateMipmaps = false;
    t.minFilter = t.magFilter = LinearFilter; t.wrapS = t.wrapT = ClampToEdgeWrapping;
    t.needsUpdate = true;
    u.uRpTex.value = t;
    u.uRpW.value = meta.width; u.uRpScale.value = meta.scale;
    meta.rooms.slice(0, MAX).forEach((r, i) => {
      u.uRpMin.value[i].set(r.box[0], r.box[2], r.box[4]);
      u.uRpMax.value[i].set(r.box[1], r.box[3], r.box[5]);
      u.uRpPos.value[i].fromArray(r.pos);
    });
    u.uRpN.value = Math.min(MAX, meta.rooms.length);
    return true;
  } catch {
    return false;
  }
}
