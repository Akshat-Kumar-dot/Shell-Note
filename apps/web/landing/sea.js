// The sea on the first screen. The page's unit (--u) is the scene's unit too, so the picture and the words on it always
// keep together. Three small programs: light through the waves, what the sand remembers, and the picture itself.
const VS = `#version 300 es
void main(){vec2 v=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(v,0,1);}`
const HEAD = `#version 300 es
precision highp float;precision highp int;
#define S smoothstep
uniform vec4 V;uniform float T;uniform sampler2D E;
vec4 edge(float x){return textureLod(E,vec2(x/V.x+.5,.5),0.);}
`
// light bent by the waves: a net of points, each moved by the slope of the water above it
const LIGHT_VS = HEAD + `
uniform ivec2 G;uniform vec4 C;uniform float Y;out float det;
void main(){ivec2 i=ivec2(gl_VertexID%(G.x+1),gl_VertexID/(G.x+1));
 vec2 q=vec2((float(i.x)/float(G.x)-.5)*(V.x+140.),float(i.y)/float(G.y)*(Y+120.)-70.);
 float d=edge(q.x).r-q.y;vec2 c=(q-C.xy)/C.zw;float calm=exp(-pow(dot(c,c),1.5));
 float D=.27*S(-6.,34.,d)+.27*S(10.,260.,d);D*=1.-.30*calm;
 vec2 g=vec2(0);vec3 J=vec3(0);vec2 w=q+vec2(16.*sin(q.y*.0121+T*.05)+9.*sin(q.y*.023-q.x*.011),14.*sin(q.x*.0107-T*.04)+8.*sin(q.x*.021+q.y*.013+2.));
 for(int n=0;n<9;n++){float f=float(n),a=f*2.399963+.6,k=.0294+f*.0069,m=(.94-.045*f)/k;vec2 r=vec2(cos(a),sin(a));float h=dot(r,w)*k+T*(.30+.055*f)+f*1.7;
  g+=r*(m*cos(h));J-=vec3(r.x*r.x,r.x*r.y,r.y*r.y)*((.94-.045*f)*sin(h));}
 det=(1.-D*J.x)*(1.-D*J.z)-D*D*J.y*J.y;vec2 s=q-D*g;gl_Position=vec4(s.x/(V.x*.5),1.-2.*s.y/Y,0,1);}`
const LIGHT_FS = `#version 300 es
precision highp float;in float det;out vec4 o;void main(){o=vec4(min(1./(abs(det)+.17),3.6)*.2,0,0,1);}`
// what the sand remembers: how wet it is, how much of the writing is left, the froth and the film of water on it
const SAND_FS = HEAD + `
uniform sampler2D P;uniform vec4 Q;uniform float K;out vec4 o;
void main(){vec2 uv=gl_FragCoord.xy/Q.xy;vec2 p=vec2((uv.x-.5)*V.x,mix(Q.z,Q.w,uv.y));vec4 e=edge(p.x),s=texelFetch(P,ivec2(gl_FragCoord.xy),0);float d=e.r-p.y,u=S(-1.,2.+e.a*.35,d);
 s.r=max(s.r*exp(-K/3.4),u);s.g=s.g*exp(-K*7.*u);s.b=u>.5?max(s.b*exp(-K/9.),e.b*.92):s.b*exp(-K/1.25);s.a=max(s.a*exp(-K/1.5),u);o=s;}`
const SCENE_FS = HEAD + `
uniform vec2 R;uniform float N,B,Y,X;uniform vec4 Q,C,M,W1,W2,O;uniform sampler2D A,F,L,P,W,Z,U;out vec4 o;
vec2 H(vec2 c){return texelFetch(Z,ivec2(c)&255,0).rg;}
float gn(vec2 p){return textureLod(Z,p/64.,0.).b*2.-1.;}
vec3 lin(vec3 c){return pow(c,vec3(2.2));}
float fo(vec2 q,float l){return textureLod(F,q/340.,l).r*51.;}
void main(){
 vec2 px=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y),p=px/B;p.x-=V.x*.5;
 vec4 e=edge(p.x);float d=e.r-p.y,dn=max(d,0.)/900.,z=dn*.52+dn*dn*.55;
 vec2 su=vec2(p.x/V.x+.5,(p.y-Q.z)/(Q.w-Q.z));vec4 st=su.y>0.?textureLod(P,su,0.):vec4(1,0,0,1);
 float in0=S(-.4,1.+e.a,d); // under water
 vec2 c=(p-C.xy)/C.zw;float calm=exp(-pow(dot(c,c),1.5));
 // the swell
 float sl=0.;vec2 sg=vec2(0);for(int n=0;n<4;n++){float f=float(n),a=1.15+f*1.9,k=.011+f*.0062;vec2 r=normalize(vec2(cos(a)*.55,sin(a)));float h=dot(r,p)*k+T*(.32+.07*f)+f*2.1;sl+=cos(h);sg+=r*sin(h);}sl*=.25;
 // the sand
 float tone=.5+.5*gn(p*vec2(.0041,.0062)+3.)+.22*gn(p*vec2(.013,.019));
 float gr=1.+.74*(textureLod(A,px/M.x,0.).r*1.7-1.+textureLod(A,px.yx/M.x*.87+.31,0.).r*1.7-1.);
 vec4 w=vec4(.5,.5,0,0);vec2 wu=p.x<V.z?(p-W1.xy)/W1.zw:(p-W2.xy)/W2.zw;if(wu.x>0.&&wu.x<1.&&wu.y>0.&&wu.y<1.)w=textureLod(W,vec2((wu.x+(p.x<V.z?0.:1.))*.5,wu.y),0.);
 float on=p.x<V.z?S(O.x,O.x-.006,w.a)*st.g:1.;w.rg=mix(vec2(1),w.rg*2.,on);w.b*=on;
 float yu=(p.y-Q.z)/(V.y-Q.z);if(yu>0.){vec4 y=textureLod(U,vec2(p.x/V.x+.5,yu)+vec2(gn(p*.45),gn(p.yx*.45+9.))*vec2(.55/V.x,.55/(V.y-Q.z)),0.);float yo=O.y>.5?1.:st.g;w.rg*=mix(vec2(1),y.rg*2.,yo);w.b=max(w.b,y.b*yo);}
 float rc=e.r-e.g+40.+26.*gn(vec2(p.x*.0068,17.))+5.*gn(vec2(p.x*.031,1.))+2.6*gn(p*.085),band=S(9.,-6.,p.y-rc)*(1.-.0*N);float wet=clamp(max(max(st.r,in0),band),0.,1.);
 vec3 dry=mix(lin(vec3(.965,.815,.700)),lin(vec3(.992,.915,.840)),clamp(tone,0.,1.));
 vec3 ws=dry*mix(vec3(.74,.70,.68),vec3(.60,.55,.53),max(st.a,S(30.,-26.,p.y-rc)*band*.9));
 vec2 dw=vec2(0);
 // foam: distance to the middle of a wall between bubbles, cut thicker near the edge and thinner out at sea
 float ff=0.,fs=0.,fb=0.,veil=0.,rim=0.;
 float n1=gn(vec2(p.x*.0085+3.,p.y*.006+T*.03)),n2=gn(p*.031+vec2(T*.05,7.));
 float lm=M.y,len=max(30.,(112.+64.*n1+30.*gn(vec2(p.x*.034,p.y*.012+3.)))*(.72+.62*e.b)+e.g*.55);
 if(d>-2.&&d<420.){
  vec2 q=vec2(p.x+T*1.1,(p.y-e.g)*(.80-.20*S(0.,1.,e.a/40.)));q+=vec2(9.*sin(p.y*.021+T*.11+p.x*.013),8.*sin(p.x*.019-T*.09))+vec2(3.4*sin(p.y*.071+1.),3.*sin(p.x*.063+T*.13));
  float u=clamp(d/len,0.,1.),v1=fo(q,lm),v2=fo(q.yx*3.3+40.,lm+1.2);
  float T1=(36.*pow(1.-u,3.4)+4.2*pow(1.-u,1.3))*(1.+.50*n2+.35*n1)*mix(.62,1.,S(.05,.55,e.b))-1.3*S(.72,1.,u);
  float T2=mix(13.,3.,S(.04,.62,u))*(1.+.45*n2);
  float aa=.8+M.y*.55,a1=S(T1+aa+3.*u,T1-aa-1.2*u,v1),a2=S(T2+aa*3.2,T2-aa*2.2,v2);
  ff=a1*mix(1.,a2,.86*S(3.,12.,d))*(1.-.42*u*u);fb=clamp((T1-v1)/max(T1,1.),0.,1.);
  float rw=(4.6+3.2*n2+2.5*gn(vec2(p.x*.11,T*.4)))*(.35+.95*e.b);rim=S(-.2,1.1,d)*(1.-S(rw,rw+3.4,d))*mix(.55,1.,S(.10,.40,e.b));rim*=mix(.80,1.,S(17.,10.,v2));
  ff=max(ff*S(0.,1.4+e.a*.4,d)*(1.-S(.86,1.,u))*mix(.80,1.,S(.05,.4,e.b)),rim);
  veil=exp(-d/(26.+60.*e.b))*S(0.,3.,d)*(.10+.42*S(.6,1.,e.b));
  fs=S(T1+2.4,T1-1.6,fo(q-vec2(5.,6.)*(1.+dn*9.),lm+.6))*(1.-S(.86,1.,u))*S(2.,9.,d);
 }
 float li=textureLod(L,vec2(p.x/V.x+.5,1.-p.y/Y)+sg*.0011,0.).r*5.;li=pow(li,.74);
 // over a page instead of over sand: only the water, the foam and the shadow of its edge, and whatever stands in it shows through
 if(X>.5){
  float s=S(0.,185.,d),sh=(1.-in0)*exp(min(d,0.)/9.)*S(.1,.5,e.b),net=(li-1.)*S(6.,50.,d);vec4 da=vec4(0),ni=vec4(0);
  if(N<1.){
   vec3 w1=mix(vec3(.62,.905,.895),vec3(.36,.795,.83),s)*(1.+.05*sl*s)+.16*net;float a=in0*mix(.30,.86,S(0.,150.,d));a=clamp(a+.20*max(net,0.)*in0,0.,1.);
   da=vec4(clamp(w1,0.,1.)*a,a);da.rgb*=1.-.16*fs;float f=clamp(ff+veil*.5,0.,1.)*.975;da=da*(1.-f)+vec4(vec3(.965,.992,1.)*(.93+.07*S(0.,.35,fb))*f,f);
   float q=.30*sh+.055*S(0.,1.,st.r)*(1.-in0);da+=vec4(vec3(.03,.22,.29)*q,q)*(1.-da.a);
   float lf=S(3.2*st.b,3.2*st.b-1.4,fo(vec2(p.x*1.3,p.y*1.1)*1.9,lm+.9))*st.b*(1.-in0)*.5;da=da*(1.-lf)+vec4(vec3(.72,.90,.91)*lf,lf);
  }
  if(N>0.){
   vec3 w1=mix(vec3(.03,.20,.31),vec3(.022,.115,.19),s)*(1.+.25*sl*s)+vec3(.02,.10,.16)*max(net,0.);float a=in0*mix(.38,.87,S(0.,150.,d));ni=vec4(w1*a,a);
   float fr=exp(-max(d,0.)/34.),f=clamp(ff,0.,1.)*(.34+.60*fr);ni=ni*(1.-f)+vec4(mix(vec3(.05,.42,.80),vec3(.45,.90,1.),fr*(.55+.45*S(.1,.6,e.b)))*f,f);
   ni.rgb+=vec3(.02,.34,.72)*(.26*exp(-abs(d-10.)/30.)+.05*exp(-abs(d-14.)/110.))*(.55+.45*e.b)*(1.-.6*f);
   float lf=S(3.2*st.b,3.2*st.b-1.4,fo(vec2(p.x*1.3,p.y*1.1)*1.9,lm+.9))*st.b*(1.-in0)*.5;ni.rgb+=vec3(.03,.22,.36)*lf;
  }
  float m=N*N*(3.-2.*N);o=mix(da,ni,m);o=vec4(min(o.rgb,vec3(1)),clamp(o.a,0.,1.));return;
 }
 vec3 day=vec3(0),nig=vec3(0);vec2 r1=H(px),r2=H(px/1.7+91.);
 if(N<1.){
  vec3 lit=mix(dry,ws,wet)*mix(gr,1.+(gr-1.)*.62,wet)*w.r;
  lit*=1.-.30*step(.982,r2.x)*(.3+.5*r2.y)*(1.-wet);lit=mix(lit,vec3(.80,.90,.94),.17*st.a*(1.-in0)*(.65+.35*gn(p*.035)));
  float ca=mix(1.,.69+.36*li,S(8.,78.,d)*mix(1.,.20,S(150.,470.,d))*(1.-.86*calm));
  vec3 fl=dry*mix(vec3(.76,.73,.72),vec3(.92,.95,.95),S(0.,90.,d))*mix(gr,1.,.30+.55*S(10.,150.,d))*mix(1.,w.r,.8)*ca*(1.-.26*fs);
  vec3 tr=exp(-z*vec3(6.4,2.5,2.3)),body=mix(lin(vec3(.56,.855,.84)),lin(vec3(.333,.749,.796)),S(110.,700.,d));
  vec3 wc=fl*tr+body*(1.-exp(-z*4.2));wc*=1.+.075*sl*S(20.,270.,d)*(1.-.5*calm);wc+=vec3(.55,.70,.74)*pow(clamp(.5+.62*sl,0.,1.),7.)*.05*S(45.,360.,d)*(1.-.7*calm);
  wc=mix(wc,vec3(.83,.95,.95),veil);
  day=mix(lit,wc,in0);day*=1.-.30*exp(-pow((d+1.4)/1.5,2.))*S(.2,.5,e.b);
  float left=S(3.2*st.b,3.2*st.b-1.4,fo(vec2(p.x*1.3,p.y*1.1)*1.9,lm+.9))*st.b*(1.-in0);day=mix(day,vec3(.95,.97,.965),left*.62);
  day=mix(day,vec3(.965,.99,.995)*(.90+.10*S(0.,.35,fb)),ff*.965);
 }
 if(N>0.){
  float lum=dot(mix(dry,ws,wet),vec3(.35,.45,.2));nig=vec3(lum)*vec3(.276,.44,.69)*(.034+.108*pow(gr,2.1)*w.g);
  nig+=vec3(.010,.022,.034)*st.a*(1.-in0);
  float pt=S(-.6,.5,n1+.5*n2),fr=exp(-max(d,0.)/27.);vec3 B1=vec3(.02,.42,1.),B2=vec3(.18,.92,1.);
  vec3 wv=mix(lin(vec3(.039,.180,.267)),lin(vec3(.020,.059,.110)),S(0.,540.,d))*.8;wv+=B1*.012*pow(li,1.35)*S(9.,90.,d)*(1.-S(120.,330.,d))*(1.-.9*calm);wv*=1.+.42*sl*S(18.,180.,d);wv+=vec3(.10,.17,.24)*pow(clamp(.5+.62*sl,0.,1.),8.)*.30*mix(1.,.3,calm);
  nig=mix(nig,wv,in0*S(-1.,76.,d)*.9+in0*.1);
  float en=.86+.95*S(.55,1.,e.b);
  if(d>-2.){nig+=en*(B1*ff*(.15+.60*pt)*(.32+.68*fr)+B2*ff*ff*fr*(.10+.58*pt)+vec3(.55,.75,.8)*ff*exp(-max(d,0.)/4.)*(.10+.40*pt));nig+=B1*veil*.55*en;
   float sp=S(.9925,1.,H(px/2.).x)*H(px/2.+7.).y;nig+=(B1*.7+B2*.3)*sp*exp(-dn*9.)*1.05*(.55+.45*sin(T*1.3+r2.y*40.));}
  nig+=B1*en*(.085*exp(-abs(d-13.)/36.)+.020*exp(-abs(d-18.)/135.))*(.35+.65*pt);
  float left=S(3.0*st.b,3.0*st.b-1.4,fo(vec2(p.x*1.3,p.y*1.1)*1.9,lm+.9))*st.b*(1.-in0);nig+=(B1*.20+B2*.07)*left*st.b;
  float tip=p.x<V.z?exp(-max(O.x-w.a,0.)*O.z)*step(w.a,O.x)*O.w:0.;nig+=(B1*.60+B2*.34)*w.b*w.b*(tip+.115+.10*pt+.55*wet*wet*S(70.,4.,-d))*(.72+.28*gn(p*.09));
  nig=nig/(1.+.18*nig);
 }
 vec3 col=mix(day,nig,N*N*(3.-2.*N));
 float du=N*(1.-N)*4.;col=mix(col,col*vec3(1.20,.74,.62)+vec3(.05,.014,.03)*in0,du*.8); // the light of a setting sun on the way
 col=pow(clamp(col,0.,1.),vec3(1./2.2));col+=(r1.y-.5)*.011;o=vec4(col,1.);}`
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const hash = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}
const dots = Float32Array.from({ length: 4096 }, (_, i) => hash(i & 63, i >> 6) * 2 - 1)
const noise = (x, y) => {
  const i = Math.floor(x)
  const j = Math.floor(y)
  const f = x - i
  const g = y - j
  const u = f * f * (3 - 2 * f)
  const v = g * g * (3 - 2 * g)
  const a = (j & 63) << 6
  const b = (j + 1 & 63) << 6
  const c = i & 63
  const d = i + 1 & 63
  return (dots[a + c] * (1 - u) + dots[a + d] * u) * (1 - v) + (dots[b + c] * (1 - u) + dots[b + d] * u) * v
}
// Where the water ends: tongues of the last wave, side by side. x, lowest point, how narrow, how far the big wave runs, when it comes
export const LAND = {
  tongues: [[-1880, 512, 1.8, 90, .5], [-1560, 545, 2.0, 100, .4], [-1230, 505, 1.5, 120, .3], [-872, 498, 1.5, 150, .12], [-545, 564, 2.2, 214, 0], [-205, 598, 2.3, 130, .16], [117, 604, 2.0, 100, .3], [398, 566, 2.7, 34, .42], [668, 552, 2.1, 26, .5], [985, 500, 1.6, 44, .55], [1300, 536, 2.0, 60, .6], [1620, 505, 1.7, 60, .7], [1900, 540, 1.9, 60, .8]],
  words: { x: -682, y: 673, size: 33, pen: 9.2 }, mark: { x: 552, y: 655, size: 2.75, pen: 9.2 }, calm: [0, 268, 520, 268], sea: 640, sand: [420, 800],
}
export const TALL = {
  tongues: [[-960, 470, 1.6, 90, .5], [-640, 452, 1.8, 110, .3], [-318, 474, 1.7, 130, .14], [-6, 482, 1.55, 168, 0], [312, 460, 1.9, 120, .2], [640, 478, 1.6, 110, .4], [960, 460, 1.7, 90, .6]],
  words: { x: -129, y: 571, size: 30, pen: 8.6 }, mark: null, calm: [0, 240, 330, 230], sea: 520, sand: [340, 700],
}
export const STORY = { length: 15, up: 3.2, hold: .3, back: 4.4, write: 7.8, wrote: 10.7, first: 12.4 }
// how far the big wave has run, 0 to 1, t seconds after it set off
const run = t => {
  const { up, hold, back } = STORY
  if (t < 0) return -.075 * smooth(-1.7, -.25, t) * (1 - smooth(-.35, 0, t) * .35)
  if (t < up) {
    const s = Math.pow(t / up, 1.18)
    const a = 1 - Math.pow(1 - s, 2.05)
    return a - .049 * (1 - s) ** 6
  }
  if (t < up + hold) return 1
  const s = (t - up - hold) / back
  if (s < 1) return 1 - 1.085 * Math.pow(smooth(0, 1, Math.pow(s, .92)), 1.05)
  return -.085 * (1 - smooth(0, 1.7, t - up - hold - back))
}
const SWEPT = STORY.up + .25
export function createSea(canvas, { tall = false, night = 0, strokes, foam, sand, shore: coast, clear = false }) {
  const g = canvas.getContext('webgl2', { alpha: clear, antialias: false, powerPreference: 'low-power', preserveDrawingBuffer: false })
  if (!g || !(g.getExtension('EXT_color_buffer_float') || g.getExtension('EXT_color_buffer_half_float'))) return null
  const par = g.getExtension('KHR_parallel_shader_compile')
  let D = coast ?? (tall ? TALL : LAND)
  const make = (vs, fs) => {
    const p = g.createProgram()
    for (const [t, s] of [[g.VERTEX_SHADER, vs], [g.FRAGMENT_SHADER, fs]]) {
      const x = g.createShader(t)
      g.shaderSource(x, s)
      g.compileShader(x)
      g.attachShader(p, x)
    }
    g.linkProgram(p)
    return p
  }
  const progs = [make(LIGHT_VS, LIGHT_FS), make(VS, SAND_FS), make(VS, SCENE_FS)]
  const uni = []
  const ready = () => progs.every(p => !par || g.getProgramParameter(p, par.COMPLETION_STATUS_KHR))
  const tex = (w, h, inf, f, t, data, filter = g.LINEAR, wrap = g.CLAMP_TO_EDGE) => {
    const x = g.createTexture()
    g.bindTexture(g.TEXTURE_2D, x)
    if (w) g.texImage2D(g.TEXTURE_2D, 0, inf, w, h, 0, f, t, data ?? null)
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, filter)
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR)
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, wrap)
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, wrap)
    return x
  }
  const target = t => {
    const f = g.createFramebuffer()
    g.bindFramebuffer(g.FRAMEBUFFER, f)
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0)
    return f
  }
  const picture = (img, mip) => {
    const x = tex(0, 0, 0, 0, 0, null, mip ? g.LINEAR_MIPMAP_LINEAR : g.LINEAR, g.REPEAT)
    g.pixelStorei(g.UNPACK_COLORSPACE_CONVERSION_WEBGL, g.NONE)
    g.texImage2D(g.TEXTURE_2D, 0, g.R8, g.RED, g.UNSIGNED_BYTE, img)
    if (mip) g.generateMipmap(g.TEXTURE_2D)
    return x
  }
  let started = false
  let W = 0
  let H = 0
  let u = 1
  let px = 1
  let cap = 1
  let scale = 1
  let vw = 0
  let vh = 0
  let tFoam
  let tSand
  let tChance
  let tHand
  let tEdge
  let tLight
  let fLight
  let lw
  let lh
  let tSt
  let fSt
  let sw
  let sh
  let tWords
  let w1 = [0, 0, 1, 1]
  let w2 = [1e5, 0, 1, 1]
  let edgeN = 0
  let edgeData
  let raw
  let even
  let story = STORY.first
  let clock = 40
  let N = night
  let fresh = true
  const grid = [240, 84]
  let come // the seconds since the water came to a dry shore; undefined once it is there
  const start = () => {
    if (started) return
    for (const p of progs) {
      if (!g.getProgramParameter(p, g.LINK_STATUS)) {
        const e = g.getAttachedShaders(p).map(s => g.getShaderInfoLog(s)).join('\n') + g.getProgramInfoLog(p)
        throw Error(e)
      }
      const U = {}
      const n = g.getProgramParameter(p, g.ACTIVE_UNIFORMS)
      for (let i = 0; i < n; i++) {
        const a = g.getActiveUniform(p, i).name
        U[a] = g.getUniformLocation(p, a)
      }
      uni.push(U)
    }
    tFoam = picture(foam, true)
    tSand = picture(sand)
    const Z = new Uint8Array(65536 * 4)
    for (let y = 0, k = 0; y < 256; y++)
      for (let x = 0; x < 256; x++, k += 4) {
        Z[k] = 256 * hash(x + 3, y)
        Z[k + 1] = 256 * hash(x, y + 311)
        Z[k + 2] = 127.5 + 127.5 * noise(x / 4, y / 4)
        Z[k + 3] = 255
      }
    tChance = tex(256, 256, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, Z, g.LINEAR, g.REPEAT)
    const idx = new Uint16Array(grid[0] * grid[1] * 6)
    let k = 0
    for (let y = 0; y < grid[1]; y++)
      for (let x = 0; x < grid[0]; x++) {
        const a = y * (grid[0] + 1) + x
        const b = a + grid[0] + 1
        idx.set([a, a + 1, b, b, a + 1, b + 1], k)
        k += 6
      }
    g.bindVertexArray(g.createVertexArray())
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, g.createBuffer())
    g.bufferData(g.ELEMENT_ARRAY_BUFFER, idx, g.STATIC_DRAW)
    started = true
  }
  // a line drawn with a finger: how far each point is from it, and when the finger was there
  const groove = (lines, box, pen, seed) => {
    const w = box.w
    const h = box.h
    const dist = new Float32Array(w * h).fill(99)
    const time = new Float32Array(w * h)
    const r = pen * 1.75
    let total = 0
    const pause = 26
    for (const l of lines) {
      for (let i = 1; i < l.length; i++) total += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1])
      total += pause
    }
    let at = 0
    for (const l of lines) {
      for (let i = 1; i < l.length; i++) {
        const [ax, ay] = l[i - 1]
        const [bx, by] = l[i]
        const dx = bx - ax
        const dy = by - ay
        const L2 = dx * dx + dy * dy || 1e-6
        const L1 = Math.sqrt(L2)
        const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - box.x) * box.k))
        const x1 = Math.min(w - 1, Math.ceil((Math.max(ax, bx) + r - box.x) * box.k))
        const y0 = Math.max(0, Math.floor((Math.min(ay, by) - r - box.y) * box.k))
        const y1 = Math.min(h - 1, Math.ceil((Math.max(ay, by) + r - box.y) * box.k))
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const X = x / box.k + box.x - ax
            const Y = y / box.k + box.y - ay
            const s = Math.min(1, Math.max(0, (X * dx + Y * dy) / L2))
            const q = Math.hypot(X - s * dx, Y - s * dy)
            const j = y * w + x
            if (q < dist[j]) {
              if (dist[j] > r * .9 || q < dist[j] - .35) time[j] = (at + s * L1) / total
              dist[j] = q
            }
          }
        at += L1
      }
      at += pause
    }
    const high = new Float32Array(w * h)
    const deep = new Float32Array(w * h)
    const R = pen / 2
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const j = y * w + x
        const X = x / box.k + box.x
        const Y = y / box.k + box.y
        let q = dist[j]
        if (q > r) continue
        q += .62 * noise(X * .20 + seed, Y * .20) + .30 * noise(X * .5, Y * .5 + seed)
        const a = 1 - smooth(R * .30, R * 1.12, q)
        const b = Math.exp(-(((q - R * 1.42) / (R * .42)) ** 2)) * (.62 + .55 * noise(X * .12 + 9, Y * .12 + seed))
        deep[j] = a
        high[j] = -4.6 * a + 1.75 * b + .5 * a * noise(X * .5, Y * .5) + .55 * b * noise(X * .7 + 3, Y * .7)
      }
    return { high, deep, time }
  }
  const words = () => {
    const k = Math.min(px, 1.6)
    const m = 22
    const place = (P, o) => P.map(l => l.map(([x, y]) => [o.x + x * o.size, o.y + y * o.size]))
    const all = [[strokes.words, D.words], ...(D.mark ? [[strokes.mark, D.mark]] : [])]
    let bw = 0
    let bh = 0
    const boxes = all.map(([s, o]) => {
      const L = place(s, o)
      let a = 1e9
      let b = 1e9
      let c = -1e9
      let d = -1e9
      for (const l of L)
        for (const [x, y] of l) {
          a = Math.min(a, x)
          b = Math.min(b, y)
          c = Math.max(c, x)
          d = Math.max(d, y)
        }
      const B = { L, x: a - m, y: b - m, pen: o.pen }
      bw = Math.max(bw, c - a + 2 * m)
      bh = Math.max(bh, d - b + 2 * m)
      return B
    })
    const w = Math.ceil(bw * k)
    const h = Math.ceil(bh * k)
    const out = new Uint8Array(w * 2 * h * 4)
    for (let i = 0; i < w * 2 * h; i++) out.set([128, 128, 0, 0], i * 4)
    const sun = [-.60, -.62, .62]
    const moon = [-.60, -.62, .40]
    boxes.forEach((B, n) => {
      const G = groove(B.L, { x: B.x, y: B.y, w, h, k }, B.pen, n * 7.3)
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const j = y * w + x
          const gx = (G.high[j + 1] - G.high[j - 1]) * k / 2
          const gy = (G.high[j + w] - G.high[j - w]) * k / 2
          if (!gx && !gy && !G.deep[j]) continue
          const f = l => {
            const s = 1 / Math.hypot(gx, gy, 1)
            return Math.max(0, (-gx * l[0] - gy * l[1] + l[2]) * s / l[2])
          }
          const ao = 1 - .60 * G.deep[j]
          const o = (y * w * 2 + x + n * w) * 4
          out[o] = Math.min(255, 128 * (.30 + .70 * f(sun)) * ao)
          out[o + 1] = Math.min(255, 128 * Math.min(1.98, .12 + .98 * f(moon) ** 1.8) * (1 - .80 * G.deep[j]))
          out[o + 2] = 255 * G.deep[j]
          out[o + 3] = 1 + 252 * G.time[j]
        }
    })
    if (tWords) g.deleteTexture(tWords)
    g.pixelStorei(g.UNPACK_ALIGNMENT, 1)
    tWords = tex(w * 2, h, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, out)
    w1 = [boxes[0].x, boxes[0].y, w / k, h / k]
    w2 = boxes[1] ? [boxes[1].x, boxes[1].y, w / k, h / k] : [1e5, 0, 1, 1]
  }
  // drawn coarser, only a part of the canvas is used, and that part is stretched over the beach: nothing has to be made anew
  const stretch = () => {
    canvas.style.width = 100 * W / Math.round(W * scale) + '%'
    canvas.style.height = 100 * H / Math.round(H * scale) + '%'
  }
  const size = () => {
    const r = canvas.parentNode.getBoundingClientRect()
    const d = Math.min(devicePixelRatio || 1, 1.5)
    u = canvas.unit || 1
    cap = Math.min(1, Math.sqrt(3.4e6 / (r.width * r.height)) / d)
    px = d * cap * u
    vw = r.width / u
    vh = r.height / u
    const w = Math.round(vw * px)
    const h = Math.round(vh * px)
    if (w === W && h === H) return
    W = canvas.width = w
    H = canvas.height = h
    stretch()
    for (const t of [tEdge, tLight, ...(tSt || [])]) if (t) g.deleteTexture(t)
    edgeN = Math.min(2048, Math.ceil(vw / 1.8))
    edgeData = new Float32Array(edgeN * 4)
    raw = new Float32Array(edgeN)
    even = new Float32Array(edgeN)
    tEdge = tex(edgeN, 1, g.RGBA16F, g.RGBA, g.FLOAT, edgeData)
    const q = Math.min(px, .95)
    lw = Math.ceil(vw * q)
    lh = Math.ceil(D.sea * q)
    tLight = tex(lw, lh, g.R16F, g.RED, g.HALF_FLOAT)
    fLight = target(tLight)
    sw = Math.ceil(vw * .5)
    sh = Math.ceil((D.sand[1] - D.sand[0]) * .5)
    tSt = [0, 1].map(() => tex(sw, sh, g.RGBA16F, g.RGBA, g.HALF_FLOAT))
    fSt = tSt.map(target)
    fresh = true
    words()
    paint()
  }
  const line = () => {
    const E = edgeData
    const now = D.tongues.map((l, n) => {
      const t = story - l[4]
      const a = run(t > STORY.length - 1.9 ? t - STORY.length : t)
      const run0 = Math.max(0, a)
      const lap = 5.2 * Math.sin(clock * 1.02 + n * 2.3) + 2.6 * Math.sin(clock * 1.73 + n * 4.1)
      const big = Math.min(1, l[3] / 120)
      const up = smooth(0, .35, t) * (1 - smooth(STORY.up * .62, STORY.up + .5, t))
      const top = STORY.up + STORY.hold
      const back = smooth(top + .2, top + 1.5, t) * (1 - smooth(top + STORY.back - .3, top + STORY.back + 1, t))
      const off = come === undefined ? 0 : (l[1] + 40) * (1 - Math.min(1, Math.max(0, (come - l[4] * .6) / 1.8))) ** 2
      return [l[0], l[1] - off + l[3] * a + lap * (1 - .6 * run0), l[2] * (1 - .34 * run0) / 900, l[3] * a, .56 + .06 * Math.sin(clock * 1.02 + n * 2.3 - 1) + (.44 * up - .50 * back) * big, 44 * back * big]
    })
    for (let i = 0, k = 0; i < edgeN; i++, k += 4) {
      const x = (i / (edgeN - 1) - .5) * vw
      let y = -1e4
      for (let n = 0; n < now.length; n++) {
        const l = now[n]
        const dx = x - l[0]
        if (dx > 560 || dx < -560) continue
        const v = l[1] - l[2] * dx * dx
        const s = Math.max(10 - Math.abs(v - y), 0) / 10
        if (v > y) {
          E[k + 1] = l[3]
          E[k + 2] = l[4]
          E[k + 3] = l[5]
          y = v
        }
        y += s * s * 2.5
      }
      raw[i] = y
    }
    // neighbours are evened out, so that the foam does not tear between two tongues
    const m = edgeN - 1
    const blur = (c, r) => {
      let s = 0
      const n = 2 * r + 1
      for (let i = -r; i <= r; i++) s += E[(i < 0 ? 0 : i > m ? m : i) * 4 + c]
      for (let i = 0; i <= m; i++) {
        even[i] = s / n
        const a = i + r + 1
        const b = i - r
        s += E[(a > m ? m : a) * 4 + c] - E[(b < 0 ? 0 : b) * 4 + c]
      }
      for (let i = 0; i <= m; i++) E[i * 4 + c] = even[i]
    }
    const r = Math.round(26 * edgeN / vw)
    blur(1, r)
    blur(1, r)
    blur(2, r)
    blur(3, r)
    for (let i = 0; i < edgeN; i++) {
      const x = (i / m - .5) * vw
      const q = E[i * 4 + 1]
      E[i * 4] = raw[i] + 7.5 * noise(x / 128 + 5, q / 150 + clock * .02) + 2.9 * noise(x / 31, q / 46 + clock * .05 + 7) + noise(x / 10.5, q / 17 + 3)
    }
    g.bindTexture(g.TEXTURE_2D, tEdge)
    g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, edgeN, 1, g.RGBA, g.FLOAT, E)
  }
  const bind = (n, t, name, U) => {
    g.activeTexture(g.TEXTURE0 + n)
    g.bindTexture(g.TEXTURE_2D, t)
    g.uniform1i(U[name], n)
  }
  const remember = dt => {
    const U = uni[1]
    g.useProgram(progs[1])
    g.bindFramebuffer(g.FRAMEBUFFER, fSt[1])
    g.viewport(0, 0, sw, sh)
    g.disable(g.BLEND)
    bind(0, tEdge, 'E', U)
    bind(1, tSt[0], 'P', U)
    g.uniform4f(U.V, vw, vh, 0, 0)
    g.uniform4f(U.Q, sw, sh, D.sand[0], D.sand[1])
    g.uniform1f(U.K, dt)
    g.drawArrays(g.TRIANGLES, 0, 3)
    tSt.reverse()
    fSt.reverse()
  }
  const clean = v => {
    for (const f of fSt) {
      g.bindFramebuffer(g.FRAMEBUFFER, f)
      g.clearColor(...v)
      g.clear(g.COLOR_BUFFER_BIT)
    }
  }
  // what a visitor writes in the sand themselves, until the next wave has it
  const pad = document.createElement('canvas')
  const pen = pad.getContext('2d')
  const PEN = 9
  let hand = []
  const paint = () => {
    const k = Math.min(px, 1.15)
    const w = Math.ceil(vw * k)
    const h = Math.ceil((vh - D.sand[0]) * k)
    if (pad.width !== w || pad.height !== h) {
      pad.width = w
      pad.height = h
    }
    pen.setTransform(1, 0, 0, 1, 0, 0)
    pen.globalAlpha = 1
    pen.fillStyle = 'rgb(128,128,0)'
    pen.fillRect(0, 0, w, h)
    pen.lineCap = pen.lineJoin = 'round'
    for (const [size, shift, look, a] of [[1.78, 1.2, 'rgb(152,172,0)', .6], [1.52, 1.9, 'rgb(172,214,0)', .7], [1.44, -1.2, 'rgb(146,150,0)', .5], [1.18, 0, 'rgb(86,64,150)', .75], [1.0, -.2, 'rgb(50,30,225)', .9], [.66, -.8, 'rgb(38,20,255)', .8], [.36, 1.7, 'rgb(74,54,235)', .8]])
      for (const l of hand) {
        pen.setTransform(k, 0, 0, k, (vw / 2 + shift) * k, (shift - D.sand[0]) * k)
        pen.globalAlpha = a * (l.age ? .45 : 1)
        pen.strokeStyle = look
        pen.lineWidth = PEN * size
        pen.beginPath()
        pen.moveTo(l[0][0], l[0][1])
        if (l.length === 1) pen.lineTo(l[0][0] + .1, l[0][1])
        for (let i = 1; i < l.length - 1; i++) pen.quadraticCurveTo(l[i][0], l[i][1], (l[i][0] + l[i + 1][0]) / 2, (l[i][1] + l[i + 1][1]) / 2)
        if (l.length > 1) pen.lineTo(...l.at(-1))
        pen.stroke()
      }
    g.activeTexture(g.TEXTURE0)
    if (!tHand) tHand = tex(0, 0, 0, 0, 0, null)
    g.bindTexture(g.TEXTURE_2D, tHand)
    g.pixelStorei(g.UNPACK_ALIGNMENT, 4)
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, pad)
  }
  const shore = x => edgeData[4 * Math.min(edgeN - 1, Math.max(0, Math.round((x / vw + .5) * (edgeN - 1))))]
  const sweep = () => {
    if (!hand.length) return
    const left = []
    for (const l of hand) {
      let part = []
      const keep = () => {
        if (part.length) {
          part.age = (l.age || 0) + 1
          if (part.age < 2) left.push(part)
        }
        part = []
      }
      for (const p of l) {
        if (p[1] > shore(p[0]) + 4) part.push(p)
        else keep()
      }
      keep()
    }
    hand = left
    paint()
  }
  let renewed = true
  const step = dt => {
    const was = story
    story += dt
    clock += dt
    if (story >= STORY.length) {
      story -= STORY.length
      renewed = false
    }
    if (!renewed && story >= STORY.write) {
      g.bindFramebuffer(g.FRAMEBUFFER, fSt[0])
      g.colorMask(false, true, false, false)
      g.clearColor(0, 1, 0, 0)
      g.clear(g.COLOR_BUFFER_BIT)
      g.colorMask(true, true, true, true)
      renewed = true
    }
    if (come !== undefined && (come += dt) > 3) come = undefined
    g.activeTexture(g.TEXTURE0)
    line()
    if (was < SWEPT && story >= SWEPT) sweep()
    remember(dt)
  }
  const draw = () => {
    let U = uni[0]
    g.useProgram(progs[0])
    g.bindFramebuffer(g.FRAMEBUFFER, fLight)
    g.viewport(0, 0, lw, lh)
    g.clearColor(0, 0, 0, 1)
    g.clear(g.COLOR_BUFFER_BIT)
    g.enable(g.BLEND)
    g.blendFunc(g.ONE, g.ONE)
    bind(0, tEdge, 'E', U)
    g.uniform4f(U.V, vw, vh, 0, 0)
    g.uniform1f(U.T, clock)
    g.uniform2i(U.G, ...grid)
    g.uniform4f(U.C, ...D.calm)
    g.uniform1f(U.Y, D.sea)
    g.drawElements(g.TRIANGLES, grid[0] * grid[1] * 6, g.UNSIGNED_SHORT, 0)
    g.disable(g.BLEND)
    U = uni[2]
    const w = Math.round(W * scale)
    const h = Math.round(H * scale)
    const p = px * scale
    g.useProgram(progs[2])
    g.bindFramebuffer(g.FRAMEBUFFER, null)
    g.viewport(0, 0, w, h);
    [tEdge, tSand, tFoam, tLight, tSt[0], tWords, tChance, tHand].forEach((t, i) => bind(i, t, 'EAFLPWZU'[i], U))
    const wrote = story < STORY.write || story > STORY.wrote ? 1.01 : (story - STORY.write) / (STORY.wrote - STORY.write)
    g.uniform4f(U.V, vw, vh, D.mark ? 0 : 1e5, 0)
    g.uniform2f(U.R, w, h)
    g.uniform1f(U.T, clock)
    g.uniform1f(U.N, N)
    g.uniform1f(U.B, p)
    g.uniform1f(U.X, +clear)
    g.uniform1f(U.Y, D.sea)
    g.uniform4f(U.Q, sw, sh, D.sand[0], D.sand[1])
    g.uniform4f(U.C, ...D.calm)
    g.uniform4f(U.W1, ...w1)
    g.uniform4f(U.W2, ...w2)
    g.uniform4f(U.M, 640 * Math.max(1, (devicePixelRatio || 1) * cap * scale / 1.35), Math.max(0, Math.log2(640 / 340 / p)), 0, 0)
    g.uniform4f(U.O, wrote, story > SWEPT && story < STORY.write ? 1 : 0, 9, story > STORY.write - .1 ? 1 - smooth(STORY.wrote - .2, STORY.wrote + 2.2, story) : 0)
    g.drawArrays(g.TRIANGLES, 0, 3)
  }
  // before the first picture the sand has to know the wave that came before
  const settle = () => {
    const s = story
    const c = clock
    clean([0, 1, 0, 0])
    renewed = false
    clock = c - STORY.length
    for (let i = 0; i < 73; i++) step(.2)
    if (Math.abs(story - s) > .01) story = s
    clock = c
    line()
    fresh = false
  }
  return {
    // no water yet: the next step begins the wave that brings it
    dry() {
      come = 0
      story = 0
      clock = 40
      clean([0, 1, 0, 0])
      renewed = true
      g.activeTexture(g.TEXTURE0)
      line()
      fresh = false
    },
    ready, start, size, draw, step: dt => {
      if (fresh) settle()
      step(dt)
    }, settle: () => fresh && settle(),
    at(t, c) {
      story = t
      if (c !== undefined) clock = c
      fresh = true
      settle()
    },
    set tall(v) {
      tall = v
      D = v ? TALL : LAND
      W = 0
    }, set coast(v) {
      D = v
      W = 0
    }, set strokes(v) { strokes = v }, get tall() { return tall }, set night(v) { N = v }, get night() { return N }, get scale() { return scale }, set scale(v) {
      scale = v
      stretch()
    }, get story() { return story },
    // a point on the sand, in the scene's own units; null over the water
    sand(x, y) {
      const X = x / u - vw / 2
      const Y = y / u
      return Y > shore(X) + 5 && Y < vh ? [X, Y] : null
    },
    write(p, begins) {
      if (begins || !hand.length || hand.at(-1).age) hand.push([p])
      else {
        const l = hand.at(-1)
        const q = l.at(-1)
        if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.4) return
        l.push(p)
      }
      let n = 0
      for (const l of hand) n += l.length
      if (n > 2600) hand.shift()
      paint()
    },
  }
}
