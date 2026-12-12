(function(){var e=class{canvas;still;drawn;gl;u={};s=null;k=0;v=0;goal=0;omega=.5;up=null;raf=0;last=0;t=0;live=!0;constructor(e,t=!1,n=()=>{}){this.canvas=e,this.still=t,this.drawn=n;let r=e.getContext(`webgl2`,{alpha:!1,antialias:!1,depth:!1,powerPreference:`high-performance`});if(!r)throw Error(`no webgl2`);this.gl=r;let i=r.createProgram();for(let[e,t]of[[r.VERTEX_SHADER,`#version 300 es
void main() { vec2 p = vec2( ( gl_VertexID << 1 ) & 2, gl_VertexID & 2 ); gl_Position = vec4( p * 2.0 - 1.0, 0.0, 1.0 ); }`],[r.FRAGMENT_SHADER,`#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes; uniform vec4 uSun; uniform float uT; uniform float uK;
float h1( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h1( i ), h1( i + vec2( 1, 0 ) ), f.x ), mix( h1( i + vec2( 0, 1 ) ), h1( i + vec2( 1, 1 ) ), f.x ), f.y ); }
float fbm( vec2 p ) { float a = 0.5, s = 0.0; for ( int i = 0; i < 5; i ++ ) { s += a * vn( p ); p = mat2( 1.6, 1.2, -1.2, 1.6 ) * p; a *= 0.5; } return s; }
float ridge( float x, float s ) { return vn( vec2( x * s, s * 3.1 ) ) * 0.62 + vn( vec2( x * s * 2.7, 9.0 + s ) ) * 0.27 + vn( vec2( x * s * 8.0, 4.0 ) ) * 0.11; }
vec3 aces( vec3 x ) { return clamp( ( x * ( 2.51 * x + 0.03 ) ) / ( x * ( 2.43 * x + 0.59 ) + 0.14 ), 0.0, 1.0 ); }
void main() {
  vec2 p = vec2( gl_FragCoord.x, uRes.y - gl_FragCoord.y );
  float R = uSun.z, H = uSun.w, k = uK;
  // it climbs from behind the hills to its place over the villa
  vec2 c = vec2( uSun.x, mix( H + R * 0.82, uSun.y, k ) );
  float up = ( H - p.y ) / uRes.y;                 // 0 at the horizon, towards the zenith
  vec2 q = ( p - c ) / R;

  // sky: night → the orange of the first minutes
  float y = clamp( up, 0.0, 1.0 );
  vec3 zen = mix( vec3( 0.008, 0.014, 0.034 ), vec3( 0.055, 0.085, 0.19 ), k );
  vec3 mid = mix( vec3( 0.02, 0.016, 0.034 ), vec3( 0.36, 0.17, 0.15 ), k );
  vec3 hor = mix( vec3( 0.10, 0.032, 0.02 ), vec3( 1.15, 0.43, 0.13 ), k );
  vec3 col = mix( mix( hor, mid, smoothstep( 0.0, 0.24, y ) ), zen, smoothstep( 0.12, 0.75, y ) );

  // glow: tight, wide, and a band along the horizon
  float d = length( q );
  float band = exp( - pow( abs( p.y - H ) / ( R * 0.55 ), 1.4 ) ) * exp( - abs( p.x - c.x ) / ( R * 3.2 ) );
  float on = 0.25 + 0.75 * k;
  col += vec3( 1.0, 0.42, 0.12 ) * ( 1.35 * exp( - max( d - 1.0, 0.0 ) * 2.3 ) + 0.5 * exp( - d * 0.62 ) ) * on;
  col += vec3( 1.0, 0.5, 0.2 ) * band * 0.9 * on;
  // rays through the haze
  float a = atan( q.y, q.x );
  float ray = fbm( vec2( a * 3.2 + uT * 0.02, uT * 0.05 ) ) * fbm( vec2( a * 9.0 - uT * 0.03, 3.0 ) );
  col += vec3( 1.0, 0.55, 0.25 ) * ray * 1.3 * exp( - max( d - 0.9, 0.0 ) * 0.75 ) * smoothstep( 0.9, 1.4, d ) * on;

  // the disc: the air bends it in strips near the horizon, squashes it, reddens its lower half
  float low = exp( - max( H - p.y, 0.0 ) / ( R * 0.5 ) );
  vec2 w = q;
  w.x += ( vn( vec2( p.y / R * 17.0, uT * 0.9 ) ) - 0.5 ) * 0.075 * low + sin( p.y / R * 38.0 + uT * 1.6 ) * 0.008 * low;
  w.y *= 1.035;
  float r2 = length( w );
  float disc = smoothstep( 1.0 + 1.6 / R, 1.0 - 1.6 / R, r2 );
  if ( disc > 0.0 ) {
    float mu = sqrt( max( 0.0, 1.0 - r2 * r2 ) );
    // a slow, boiling surface wrapped on the sphere
    vec2 s = w / ( 0.55 + 0.6 * mu );
    float g = fbm( s * 5.0 + vec2( uT * 0.05, - uT * 0.03 ) + 2.0 * vec2( fbm( s * 2.2 - uT * 0.04 ), fbm( s * 2.2 + 8.0 ) ) );
    float gran = vn( s * 42.0 + uT * 0.4 );
    vec3 core = mix( vec3( 2.5, 0.8, 0.1 ), vec3( 4.4, 2.5, 0.95 ), pow( mu, 0.7 ) );
    float red = smoothstep( -0.55, 0.95, w.y );
    core = mix( core, core * vec3( 0.8, 0.33, 0.14 ), red );
    core *= 0.84 + 0.3 * ( g - 0.5 ) + 0.07 * ( gran - 0.5 );
    core += vec3( 1.2, 0.7, 0.25 ) * smoothstep( 0.5, 0.8, g ) * 0.3 * mu;
    col = mix( col, core, disc );
  }
  // strata of cloud crossing it
  float st = fbm( vec2( p.x / R * 0.5 + uT * 0.012, ( p.y - H ) / R * 4.2 ) );
  float cl = smoothstep( 0.52, 0.72, st ) * smoothstep( 0.0, 0.03, up ) * exp( - up * 4.2 ) * ( 0.35 + 0.5 * k );
  vec3 lit = mix( vec3( 0.20, 0.07, 0.07 ), vec3( 1.5, 0.52, 0.18 ), exp( - d * 0.8 ) * on );
  col = mix( col, lit, cl * 0.75 );

  // hills, one behind another, each nearer one darker, the light spilling over their edges
  for ( int i = 0; i < 3; i ++ ) {
    float f = float( i );
    float x = p.x / uRes.y + f * 7.3;
    float top = H - uRes.y * ( ( 0.072 - f * 0.052 ) + ( ridge( x, 1.5 + f * 1.3 ) - 0.5 ) * ( 0.085 - f * 0.012 ) );
    float in_ = smoothstep( -1.0, 1.0, p.y - top );
    float near = exp( - length( vec2( p.x - c.x, ( top - c.y ) * 0.6 ) ) / ( R * 1.6 ) );
    vec3 hill = mix( vec3( 0.013, 0.012, 0.02 ), vec3( 0.42, 0.16, 0.08 ) / ( 1.0 + f * 1.7 ), k ) * ( 0.35 + 1.9 * near );
    hill = mix( hill, vec3( 0.9, 0.34, 0.1 ) * on, exp( - ( p.y - top ) / ( R * 0.3 ) ) * 0.5 * near );
    hill *= 1.0 - 0.75 * smoothstep( 0.0, uRes.y * 0.5, p.y - top );
    hill += vec3( 1.5, 0.6, 0.2 ) * exp( - abs( p.y - top ) / ( R * 0.012 + 1.0 ) ) * near * 0.55 * on;
    col = mix( col, hill, in_ );
  }
  col = pow( aces( col * 0.92 ), vec3( 1.0 / 2.2 ) );
  col += ( h1( gl_FragCoord.xy + fract( uT ) * 61.0 ) - 0.5 ) / 90.0;  // no banding
  o = vec4( col, 1.0 );
}`]]){let n=r.createShader(e);r.shaderSource(n,t),r.compileShader(n),r.attachShader(i,n)}if(r.linkProgram(i),!r.getProgramParameter(i,r.LINK_STATUS))throw Error(r.getProgramInfoLog(i)??`link`);r.useProgram(i),r.bindVertexArray(r.createVertexArray());for(let e of[`uRes`,`uSun`,`uT`,`uK`])this.u[e]=r.getUniformLocation(i,e)}resize(e){this.s=e,this.canvas.width=Math.round(e.w*e.dpr),this.canvas.height=Math.round(e.h*e.dpr),this.gl.viewport(0,0,this.canvas.width,this.canvas.height),this.raf||this.frame(0)}aim(e,t){this.goal=e,this.omega=t,this.still&&(this.k=e,this.frame(0))}onUp(e){this.up=e}frame=e=>{if(!this.live||!this.s)return;let t=Math.min(.05,this.last?(e-this.last)/1e3:.016);if(this.last=e,this.t+=t,!this.still){let e=this.omega,n=this.k-this.goal,r=Math.exp(-e*t),i=this.v+e*n;this.k=this.goal+(n+i*t)*r,this.v=(this.v-e*i*t)*r}if(this.up&&this.goal===1&&this.k>.985){let e=this.up;this.up=null,e()}let{dpr:n,x:r,y:i,r:a,horizon:o}=this.s,s=this.gl;s.uniform2f(this.u.uRes,this.canvas.width,this.canvas.height),s.uniform4f(this.u.uSun,r*n,i*n,a*n,o*n),s.uniform1f(this.u.uT,this.still?4:this.t+4);let c=this.k;s.uniform1f(this.u.uK,c),s.drawArrays(s.TRIANGLES,0,3),this.drawn(),this.drawn=()=>{},this.still||(this.raf=requestAnimationFrame(this.frame))};stop(){this.live=!1,cancelAnimationFrame(this.raf),this.gl.getExtension(`WEBGL_lose_context`)?.loseContext()}};let t=null;self.onmessage=n=>{let r=n.data;if(`canvas`in r)try{t=new e(r.canvas,!1,()=>self.postMessage(`drawn`)),t.onUp(()=>self.postMessage(`up`))}catch{self.postMessage(`fail`)}else`size`in r?t?.resize(r.size):`aim`in r?t?.aim(...r.aim):(t?.stop(),self.close())}})();