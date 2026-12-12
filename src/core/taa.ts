import { Pass } from 'postprocessing';
import {
  HalfFloatType, LinearFilter, Matrix4, NearestFilter, NoBlending, ShaderMaterial, Uniform, Vector2, WebGLRenderTarget,
  type DepthTexture, type PerspectiveCamera, type Texture, type WebGLRenderer,
} from 'three';

/**
 * Temporal antialiasing of the linear HDR frame: sub-pixel jitter + reprojected history. Everything in the villa is static, so
 * the motion of a pixel is the camera's alone (depth → previous screen position); water, doors and moving shadows are kept
 * honest by clipping the history to the colours around the pixel. At rest it converges to a supersampled picture in a few
 * frames (thin metal frames, leaves, speculars on bevels — what SMAA cannot see).
 */
const FRAG = /* glsl */ `
uniform sampler2D uCur; uniform sampler2D uHist; uniform highp sampler2D uDepth;
uniform mat4 uInv; uniform mat4 uPrev; uniform vec2 uRes; uniform vec2 uJit; uniform float uReset; uniform float uExp;
varying vec2 vUv;
vec3 enc( vec3 c ) { c *= uExp; return c / ( 1.0 + max( c.r, max( c.g, c.b ) ) ); }   // weigh in display space: no firefly trails
vec3 dec( vec3 c ) { return c / max( 1e-4, 1.0 - max( c.r, max( c.g, c.b ) ) ) / uExp; }
vec3 ycc( vec3 c ) { return vec3( dot( c, vec3( 0.25, 0.5, 0.25 ) ), dot( c, vec3( 0.5, 0.0, -0.5 ) ), dot( c, vec3( -0.25, 0.5, -0.25 ) ) ); }
vec3 rgb( vec3 c ) { float t = c.x - c.z; return vec3( t + c.y, c.x + c.z, t - c.y ); }
// 5-tap Catmull-Rom: the bilinear history gets soft in one second
vec3 hist( vec2 uv ) {
	vec2 p = uv * uRes, c = floor( p - 0.5 ) + 0.5, f = p - c;
	vec2 w0 = f * ( -0.5 + f * ( 1.0 - 0.5 * f ) ), w1 = 1.0 + f * f * ( -2.5 + 1.5 * f ), w2 = f * ( 0.5 + f * ( 2.0 - 1.5 * f ) ), w3 = f * f * ( -0.5 + 0.5 * f );
	vec2 w12 = w1 + w2, t0 = ( c - 1.0 ) / uRes, t3 = ( c + 2.0 ) / uRes, t12 = ( c + w2 / w12 ) / uRes;
	vec4 s = vec4( 0.0 );
	s += vec4( texture2D( uHist, vec2( t12.x, t0.y ) ).rgb, 1.0 ) * w12.x * w0.y;
	s += vec4( texture2D( uHist, vec2( t0.x, t12.y ) ).rgb, 1.0 ) * w0.x * w12.y;
	s += vec4( texture2D( uHist, t12 ).rgb, 1.0 ) * w12.x * w12.y;
	s += vec4( texture2D( uHist, vec2( t3.x, t12.y ) ).rgb, 1.0 ) * w3.x * w12.y;
	s += vec4( texture2D( uHist, vec2( t12.x, t3.y ) ).rgb, 1.0 ) * w12.x * w3.y;
	return max( s.rgb / s.a, 0.0 );
}
void main() {
	vec2 px = 1.0 / uRes;
	vec3 m1 = vec3( 0.0 ), m2 = vec3( 0.0 ), cur = vec3( 0.0 ); float wsum = 0.0;
	float dz = 1.0; vec2 dOff = vec2( 0.0 );
	for ( int y = -1; y <= 1; y ++ ) for ( int x = -1; x <= 1; x ++ ) {
		vec2 o = vec2( float( x ), float( y ) );
		vec3 c = ycc( enc( max( texture2D( uCur, vUv + o * px ).rgb, 0.0 ) ) );
		// Blackman-Harris-ish weight around the un-jittered centre
		vec2 q = o - uJit; float w = exp( -2.29 * dot( q, q ) );
		cur += c * w; wsum += w; m1 += c; m2 += c * c;
		float d = texture2D( uDepth, vUv + o * px ).r;
		if ( d < dz ) { dz = d; dOff = o * px; }
	}
	cur /= wsum; m1 /= 9.0; m2 /= 9.0;
	vec3 sd = sqrt( max( m2 - m1 * m1, 0.0 ) );
	// where was this point (the nearest surface around: edges move with what is in front)
	vec2 cuv = vUv + dOff;
	vec4 wp = uInv * vec4( cuv * 2.0 - 1.0, dz * 2.0 - 1.0, 1.0 ); wp /= wp.w;
	vec4 pp = uPrev * wp; vec2 puv = pp.xy / pp.w * 0.5 + 0.5 - dOff;
	float off = step( puv.x, 0.0 ) + step( puv.y, 0.0 ) + step( 1.0, puv.x ) + step( 1.0, puv.y );
	vec2 mv = ( vUv - puv ) * uRes; float moving = smoothstep( 0.02, 2.0, length( mv ) );
	if ( uReset > 0.5 || off > 0.0 || pp.w <= 0.0 ) { gl_FragColor = vec4( dec( rgb( cur ) ), 1.0 ); return; }
	vec3 h = ycc( enc( hist( puv ) ) );
	float g = mix( 1.6, 1.05, moving );
	vec3 lo = min( m1 - g * sd, cur ), hi = max( m1 + g * sd, cur );
	vec3 cen = 0.5 * ( lo + hi ), ext = 0.5 * ( hi - lo ) + 1e-4, dv = h - cen;
	vec3 a = abs( dv / ext ); float m = max( a.x, max( a.y, a.z ) );
	if ( m > 1.0 ) h = cen + dv / m;
	float k = mix( 0.055, 0.12, moving );
	gl_FragColor = vec4( dec( rgb( mix( h, cur, k ) ) ), 1.0 );
}`;
const VERT = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 1.0, 1.0 ); }';
// output = history + contrast-adaptive sharpening (what the resampling softens); the history itself stays unsharpened
const SHARP = /* glsl */ `
uniform sampler2D uCur; uniform vec2 uRes; uniform float uExp; varying vec2 vUv;
vec3 e( vec2 o ) { vec3 c = texture2D( uCur, vUv + o / uRes ).rgb * uExp; return c / ( 1.0 + max( c.r, max( c.g, c.b ) ) ); }
void main() {
	vec3 m = e( vec2( 0.0 ) ), n = e( vec2( 0.0, 1.0 ) ), s = e( vec2( 0.0, -1.0 ) ), w = e( vec2( -1.0, 0.0 ) ), a = e( vec2( 1.0, 0.0 ) );
	vec3 mn = min( m, min( min( n, s ), min( w, a ) ) ), mx = max( m, max( max( n, s ), max( w, a ) ) );
	vec3 k = sqrt( clamp( min( mn, 1.0 - mx ) / max( mx, 1e-3 ), 0.0, 1.0 ) ) * -0.17;
	vec3 c = clamp( ( m + ( n + s + w + a ) * k ) / ( 1.0 + 4.0 * k ), 0.0, 0.998 );
	gl_FragColor = vec4( c / ( 1.0 - max( c.r, max( c.g, c.b ) ) ) / uExp, 1.0 );
}`;

const halton = (i: number, b: number): number => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const JITTER = Array.from({ length: 16 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);

export class TaaPass extends Pass {
  private hist: WebGLRenderTarget;
  private next: WebGLRenderTarget;
  private mat: ShaderMaterial;
  private copy: ShaderMaterial;
  private view = new Matrix4();
  private size = new Vector2();
  private frame = 0;
  private reset = true;
  private resized = false;
  /** exposure, so that the history weights match what is seen */
  exposure = 1;

  constructor(private cam: PerspectiveCamera) {
    super('TaaPass');
    this.needsSwap = true;
    this.needsDepthTexture = true;
    const rt = () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
    this.hist = rt();
    this.next = rt();
    this.mat = new ShaderMaterial({
      name: 'Taa', vertexShader: VERT, fragmentShader: FRAG, blending: NoBlending, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: {
        uCur: new Uniform(null), uHist: new Uniform(this.hist.texture), uDepth: new Uniform(null), uInv: new Uniform(new Matrix4()),
        uPrev: new Uniform(new Matrix4()), uRes: new Uniform(new Vector2(1, 1)), uJit: new Uniform(new Vector2()), uReset: new Uniform(1), uExp: new Uniform(1),
      },
    });
    this.copy = new ShaderMaterial({ name: 'TaaSharp', vertexShader: VERT, fragmentShader: SHARP, blending: NoBlending, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { uCur: new Uniform(null), uRes: new Uniform(new Vector2(1, 1)), uExp: new Uniform(1) } });
  }

  override setDepthTexture(t: Texture): void {
    (t as DepthTexture).minFilter = NearestFilter;
    this.mat.uniforms.uDepth.value = t;
  }

  override setSize(w: number, h: number): void {
    this.size.set(Math.max(1, w), Math.max(1, h));
    // the history stays at its old size for one more frame (it is read by uv): a change of resolution does not show
    this.next.setSize(this.size.x, this.size.y);
    this.copy.uniforms.uRes.value.copy(this.size);
    this.mat.uniforms.uRes.value.copy(this.size);
    this.resized = true;
  }

  /** before the scene pass: shifts the projection by a fraction of a pixel */
  jitter(): void {
    const [x, y] = JITTER[this.frame++ % JITTER.length];
    const c = this.cam;
    c.updateMatrixWorld();
    c.clearViewOffset();
    // un-jittered view-projection of this frame = "previous" of the next one
    this.view.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    c.setViewOffset(this.size.x, this.size.y, x, y, this.size.x, this.size.y);
    this.mat.uniforms.uJit.value.set(x, -y);
    this.mat.uniforms.uInv.value.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse);
  }

  override render(gl: WebGLRenderer, input: WebGLRenderTarget, output: WebGLRenderTarget): void {
    const u = this.mat.uniforms;
    u.uCur.value = input.texture;
    u.uHist.value = this.hist.texture;
    u.uReset.value = this.reset ? 1 : 0;
    u.uExp.value = this.exposure;
    this.reset = false;
    this.fullscreenMaterial = this.mat;
    gl.setRenderTarget(this.next);
    gl.render(this.scene, this.camera);
    this.copy.uniforms.uCur.value = this.next.texture;
    this.copy.uniforms.uExp.value = this.exposure;
    this.fullscreenMaterial = this.copy;
    gl.setRenderTarget(output);
    gl.render(this.scene, this.camera);
    [this.hist, this.next] = [this.next, this.hist];
    if (this.resized) { this.next.setSize(this.size.x, this.size.y); this.resized = false; }
    u.uPrev.value.copy(this.view);
    this.cam.clearViewOffset();
  }
}
