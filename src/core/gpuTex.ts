import {
  CompressedTexture, LinearFilter, LinearMipmapLinearFilter, RGBA_ASTC_4x4_Format, RGBA_BPTC_Format, RGBAFormat, RepeatWrapping, Texture, UnsignedByteType,
  type CompressedPixelFormat, type WebGLRenderer,
} from 'three';

/**
 * Block compression in the browser. Images travel as AVIF (a fifth of what GPU formats weigh, and with less error) and are turned into
 * BC7 (desktop) or ASTC 4×4 (phones) by a fragment shader: every fragment writes one 4×4 block into an integer target, which is read back
 * without stalling (pixel buffer + fence) and handed to three.js as an ordinary compressed texture. Same memory on the GPU as before, no
 * transcoder to download. Without either format the picture stays as RGBA8.
 *   BC7: mode 6 (one RGBA line per block, 4-bit weights). ASTC: one RGB line, 3-bit weights (opaque pictures only).
 */
const VERT = `#version 300 es
void main() { vec2 p = vec2( ( gl_VertexID << 1 ) & 2, gl_VertexID & 2 ); gl_Position = vec4( p * 2.0 - 1.0, 0.0, 1.0 ); }`;

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp usampler2D; precision highp sampler2D;
uniform sampler2D uSrc; uniform int uLod; uniform ivec2 uSize; uniform bool uQuad; uniform bool uSrgb;
out uvec4 o;
vec4 tex( ivec2 p ) { return texelFetch( uSrc, p, uLod ); }
vec4 px( ivec2 p ) {
	p = min( p, uSize - 1 );
	if ( uQuad ) return vec4( tex( p ).r, tex( p + ivec2( uSize.x, 0 ) ).r, tex( p + ivec2( 0, uSize.y ) ).r, tex( p + uSize ).r );
	vec4 c = tex( p );
	// the mips were filtered in linear light; the blocks hold sRGB
	if ( uSrgb ) c.rgb = mix( c.rgb * 12.92, 1.055 * pow( max( c.rgb, 1e-6 ), vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c.rgb ) );
	return c;
}
vec4 C[ 16 ];
void line( int n, out vec4 e0, out vec4 e1 ) {
	ivec2 b = ivec2( gl_FragCoord.xy ) * 4;
	vec4 m = vec4( 0.0 );
	for ( int i = 0; i < 16; i ++ ) { C[ i ] = px( b + ivec2( i & 3, i >> 2 ) ) * 255.0; if ( n == 3 ) C[ i ].a = 0.0; m += C[ i ]; }
	m /= 16.0;
	mat4 cv = mat4( 0.0 );
	for ( int i = 0; i < 16; i ++ ) { vec4 d = C[ i ] - m; cv += outerProduct( d, d ); }
	vec4 v = vec4( 1.0, 1.1, 0.9, n == 4 ? 0.7 : 0.0 );
	for ( int i = 0; i < 7; i ++ ) { v = cv * v; float l = length( v ); v = l > 1e-4 ? v / l : vec4( 0.577, 0.577, 0.577, 0.0 ); }
	float a = 1e9, z = -1e9;
	for ( int i = 0; i < 16; i ++ ) { float t = dot( C[ i ] - m, v ); a = min( a, t ); z = max( z, t ); }
	e0 = clamp( m + v * a, 0.0, 255.0 ); e1 = clamp( m + v * z, 0.0, 255.0 );
	// least squares with the weights the line gives
	float steps = n == 4 ? 15.0 : 7.0;
	for ( int r = 0; r < 2; r ++ ) {
		vec4 d = e1 - e0; float dd = dot( d, d );
		if ( dd < 1.0 ) break;
		float aa = 0.0, ab = 0.0, bb = 0.0; vec4 ax = vec4( 0.0 ), bx = vec4( 0.0 );
		for ( int i = 0; i < 16; i ++ ) {
			float w = clamp( floor( dot( C[ i ] - e0, d ) / dd * steps + 0.5 ), 0.0, steps ) / steps, u = 1.0 - w;
			aa += u * u; ab += u * w; bb += w * w; ax += u * C[ i ]; bx += w * C[ i ];
		}
		float det = aa * bb - ab * ab;
		if ( abs( det ) < 1e-3 ) break;
		e0 = clamp( ( bb * ax - ab * bx ) / det, 0.0, 255.0 ); e1 = clamp( ( aa * bx - ab * ax ) / det, 0.0, 255.0 );
	}
}
uint W[ 4 ];
void put( inout int at, uint v, int n ) {
	int w = at >> 5, s = at & 31;
	W[ w ] |= v << s;
	if ( s + n > 32 ) W[ w + 1 ] |= v >> ( 32 - s );
	at += n;
}
`;

const BC7 = HEAD + `
uvec4 quant( vec4 e, out uint p, out vec4 back ) {
	vec4 a = clamp( floor( e / 2.0 + 0.5 ), 0.0, 127.0 ), b = clamp( floor( ( e - 1.0 ) / 2.0 + 0.5 ), 0.0, 127.0 );
	vec4 da = a * 2.0 - e, db = b * 2.0 + 1.0 - e;
	bool one = dot( db, db ) < dot( da, da );
	p = one ? 1u : 0u; back = one ? b * 2.0 + 1.0 : a * 2.0;
	return uvec4( one ? b : a );
}
void main() {
	vec4 e0, e1, b0, b1; uint p0, p1;
	line( 4, e0, e1 );
	uvec4 q0 = quant( e0, p0, b0 ), q1 = quant( e1, p1, b1 );
	vec4 d = b1 - b0; float dd = max( dot( d, d ), 1e-3 );
	uint ix[ 16 ];
	for ( int i = 0; i < 16; i ++ ) ix[ i ] = uint( clamp( floor( dot( C[ i ] - b0, d ) / dd * 15.0 + 0.5 ), 0.0, 15.0 ) );
	if ( ix[ 0 ] > 7u ) { uvec4 q = q0; q0 = q1; q1 = q; uint p = p0; p0 = p1; p1 = p; for ( int i = 0; i < 16; i ++ ) ix[ i ] = 15u - ix[ i ]; }
	W[ 0 ] = W[ 1 ] = W[ 2 ] = W[ 3 ] = 0u;
	int k = 0;
	put( k, 64u, 7 );
	for ( int c = 0; c < 4; c ++ ) { put( k, q0[ c ], 7 ); put( k, q1[ c ], 7 ); }
	put( k, p0, 1 ); put( k, p1, 1 ); put( k, ix[ 0 ], 3 );
	for ( int i = 1; i < 16; i ++ ) put( k, ix[ i ], 4 );
	o = uvec4( W[ 0 ], W[ 1 ], W[ 2 ], W[ 3 ] );
}`;

const ASTC = HEAD + `
void main() {
	vec4 e0, e1;
	line( 3, e0, e1 );
	uvec3 q0 = uvec3( e0.rgb + 0.5 ), q1 = uvec3( e1.rgb + 0.5 );
	// the second end must not be the darker one (the decoder would read another encoding)
	if ( q1.r + q1.g + q1.b < q0.r + q0.g + q0.b ) { uvec3 q = q0; q0 = q1; q1 = q; }
	vec3 d = vec3( q1 ) - vec3( q0 ); float dd = max( dot( d, d ), 1e-3 );
	W[ 0 ] = W[ 1 ] = W[ 2 ] = W[ 3 ] = 0u;
	int k = 0;
	put( k, 0x53u, 11 ); put( k, 0u, 2 ); put( k, 8u, 4 );
	for ( int c = 0; c < 3; c ++ ) { put( k, q0[ c ], 8 ); put( k, q1[ c ], 8 ); }
	for ( int i = 0; i < 16; i ++ ) {
		uint w = uint( clamp( floor( dot( C[ i ].rgb - vec3( q0 ), d ) / dd * 7.0 + 0.5 ), 0.0, 7.0 ) );
		// weights are written backwards from the last bit
		for ( int b = 0; b < 3; b ++ ) { int at = 127 - ( i * 3 + b ); W[ at >> 5 ] |= ( ( w >> b ) & 1u ) << ( at & 31 ); }
	}
	o = uvec4( W[ 0 ], W[ 1 ], W[ 2 ], W[ 3 ] );
}`;

export type Kind = 'c' | 'n' | 'd' | 'l';
export interface GpuTex {
  /** one picture (colour, normal or data map) with its mips */
  image(bmp: ImageBitmap, kind: Kind, alpha: boolean): Promise<Texture>;
  /** a square map in n × n tiles, row by row; `quad`: grey, its four quadrants are the four channels; `whole`: as it is, now */
  map(tiles: ImageBitmap[], quad: boolean, whole?: boolean): Promise<Texture>;
  dispose(): void;
}

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function createGpuTex(renderer: WebGLRenderer): GpuTex {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const bc7 = !!gl.getExtension('EXT_texture_compression_bptc'), astc = !bc7 && !!gl.getExtension('WEBGL_compressed_texture_astc');
  const u: Record<string, WebGLUniformLocation | null> = {};
  const fbo = gl.createFramebuffer(), vao = gl.createVertexArray();

  // compiled in the background from the start: nobody waits for it on the main thread
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const build = (): WebGLProgram | null => {
    if (!(bc7 || astc)) return null;
    const p = gl.createProgram() as WebGLProgram;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, bc7 ? BC7 : ASTC]] as const) {
      const s = gl.createShader(type) as WebGLShader;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    return p;
  };
  const prog = build();
  let linked = false;
  const ready = async (p: WebGLProgram): Promise<void> => {
    while (parallel && !linked && !gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)) await pause(15);
    if (linked) return;
    linked = true;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('gpuTex: ' + gl.getProgramInfoLog(p));
    for (const n of ['uSrc', 'uLod', 'uSize', 'uQuad', 'uSrgb']) u[n] = gl.getUniformLocation(p, n);
  };

  /** blocks of every mip of a tile, largest first (the smallest level is 4 px) */
  async function blocks(bmp: ImageBitmap, srgb: boolean, quad: boolean): Promise<Uint8Array[]> {
    const p = prog as WebGLProgram;
    await ready(p);
    const W = quad ? bmp.width >> 1 : bmp.width, H = quad ? bmp.height >> 1 : bmp.height;
    const levels: { w: number; h: number; at: number; n: number }[] = [];
    let total = 0;
    for (let w = W, h = H; w >= 4 && h >= 4; w >>= 1, h >>= 1) {
      const n = Math.ceil(w / 4) * Math.ceil(h / 4) * 16;
      levels.push({ w, h, at: total, n });
      total += n;
    }
    const src = gl.createTexture(), dst = gl.createTexture(), pbo = gl.createBuffer();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.texStorage2D(gl.TEXTURE_2D, levels.length + (quad ? 1 : 0), srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, bmp.width, bmp.height);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, dst);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, Math.ceil(W / 4), Math.ceil(H / 4));
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, dst, 0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, total, gl.STREAM_READ);
    gl.useProgram(p);
    gl.bindVertexArray(vao);
    for (const c of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST]) gl.disable(c);
    gl.colorMask(true, true, true, true);
    gl.uniform1i(u.uSrc, 0);
    gl.uniform1i(u.uQuad, quad ? 1 : 0);
    gl.uniform1i(u.uSrgb, srgb ? 1 : 0);
    levels.forEach((l, i) => {
      gl.viewport(0, 0, Math.ceil(l.w / 4), Math.ceil(l.h / 4));
      gl.uniform1i(u.uLod, i);
      gl.uniform2i(u.uSize, l.w, l.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, Math.ceil(l.w / 4), Math.ceil(l.h / 4), gl.RGBA_INTEGER, gl.UNSIGNED_INT, l.at);
    });
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) as WebGLSync;
    gl.flush();
    renderer.resetState();
    bmp.close();
    for (let t = 0; t < 4000; t += 4) {
      const s = gl.clientWaitSync(sync, 0, 0);
      if (s === gl.ALREADY_SIGNALED || s === gl.CONDITION_SATISFIED || s === gl.WAIT_FAILED) break;
      await pause(4);
    }
    gl.deleteSync(sync);
    const out = new Uint8Array(total);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteBuffer(pbo);
    gl.deleteTexture(src);
    gl.deleteTexture(dst);
    return levels.map((l) => out.subarray(l.at, l.at + l.n));
  }

  const plain = (bmp: ImageBitmap): Texture => {
    const t = new Texture(bmp as unknown as HTMLImageElement);
    t.flipY = false;
    t.format = RGBAFormat;
    t.type = UnsignedByteType;
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.needsUpdate = true;
    return t;
  };
  const packed = (mips: { data: Uint8Array; width: number; height: number }[]): CompressedTexture => {
    const t = new CompressedTexture(mips as never, mips[0].width, mips[0].height, (bc7 ? RGBA_BPTC_Format : RGBA_ASTC_4x4_Format) as CompressedPixelFormat, UnsignedByteType);
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.needsUpdate = true;
    return t;
  };

  return {
    async image(bmp, kind, alpha) {
      // normals stay whole: a block line cannot hold two independent directions, and at their size they cost little
      const ok = kind !== 'n' && (bc7 || (astc && !alpha)) && bmp.width % 4 === 0 && bmp.height % 4 === 0;
      let t: Texture;
      if (ok) {
        let w = bmp.width, h = bmp.height;
        const b = await blocks(bmp, kind === 'c', false);
        t = packed(b.map((data) => { const m = { data, width: w, height: h }; w >>= 1; h >>= 1; return m; }));
      } else t = plain(bmp);
      t.wrapS = t.wrapT = RepeatWrapping;
      return t;
    },
    async map(tiles, quad, whole = false) {
      if (whole && tiles.length === 1 && !quad) return plain(tiles[0]);
      const n = Math.sqrt(tiles.length);
      if (bc7 || (astc && !quad)) {
        const side = quad ? tiles[0].width >> 1 : tiles[0].width;
        const parts: Uint8Array[][] = [];
        for (const b of tiles) parts.push(await blocks(b, false, quad)); // one at a time: small steps for the GPU
        const mips = parts[0].map((_, i) => {
          const s = side >> i, size = s * n, row = (s / 4) * 16;
          if (n === 1) return { data: parts[0][i], width: size, height: size };
          const data = new Uint8Array(row * n * (s / 4) * n);
          parts.forEach((p, k) => {
            const tx = k % n, ty = Math.floor(k / n);
            for (let y = 0; y < s / 4; y++) data.set(p[i].subarray(y * row, (y + 1) * row), ((ty * (s / 4) + y) * n + tx) * row);
          });
          return { data, width: size, height: size };
        });
        return packed(mips);
      }
      // no block format: put together on a canvas
      const side = quad ? tiles[0].width >> 1 : tiles[0].width * n;
      const cv = new OffscreenCanvas(tiles[0].width * n, tiles[0].height * n), c = cv.getContext('2d', { willReadFrequently: quad }) as OffscreenCanvasRenderingContext2D;
      tiles.forEach((b, k) => { c.drawImage(b, (k % n) * b.width, Math.floor(k / n) * b.height); b.close(); });
      if (!quad) return plain(cv.transferToImageBitmap());
      const d = c.getImageData(0, 0, cv.width, cv.height).data, out = new Uint8Array(side * side * 4);
      for (let y = 0, o = 0; y < side; y++) for (let x = 0; x < side; x++, o += 4) {
        const a = (y * cv.width + x) * 4, down = side * cv.width * 4;
        out[o] = d[a]; out[o + 1] = d[a + side * 4]; out[o + 2] = d[a + down]; out[o + 3] = d[a + down + side * 4];
      }
      const t = plain({ width: side, height: side } as ImageBitmap);
      (t as Texture & { isDataTexture: boolean }).isDataTexture = true;
      t.image = { data: out, width: side, height: side } as never;
      t.needsUpdate = true;
      return t;
    },
    dispose() {
      if (prog) gl.deleteProgram(prog);
      gl.deleteFramebuffer(fbo);
      gl.deleteVertexArray(vao);
    },
  };
}
