/* LA LÁMPARA: un péndulo real, y una luz que se calcula por píxel sobre el Costeño, la pared, la mesa y el humo.
   No tiene reloj propio: app.js llama a LAMPARA.paso(dt, t, vel) en su único requestAnimationFrame. */
(() => {
const lim = (v, a, b) => Math.min(b, Math.max(a, v)), quieto = OUI.quieto(), her = document.querySelector('#inicio'), cv = her.querySelector('.luz'), caja = her.querySelector('[data-hero]'), lam = her.querySelector('.lampara'), plato = caja.querySelector('canvas'), asa = her.querySelector('.asa');
let W = 0, H = 0, T = {}, P = {}, th = quieto ? -.2 : -.52, om = 0, ve = true, fija = null, visto = false, t0 = -1, pot = quieto ? 1 : 0, cal = 1, listo = false, sucio = true;

/* ---------- la lámpara (dibujo) ---------- */
lam.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 200 172" aria-hidden="true"><path d="M100 -900V40" stroke="#2b0411" stroke-width="4"/><path d="M99 -900V40" stroke="#a84a3a" stroke-opacity=".55" stroke-width="1"/></svg><svg class="tulipa" viewBox="0 0 200 172" aria-hidden="true"><defs>
<linearGradient id="la"><stop offset="0" stop-color="#7a2405"/><stop offset=".13" stop-color="#d95d08"/><stop offset=".27" stop-color="#ffa63c"/><stop offset=".33" stop-color="#ffd08a"/><stop offset=".40" stop-color="#ff9526"/><stop offset=".66" stop-color="#e06a0a"/><stop offset=".88" stop-color="#96330a"/><stop offset="1" stop-color="#5e1a08"/></linearGradient>
<linearGradient id="lv" x2="0" y2="1"><stop offset="0" stop-color="#3a0617" stop-opacity=".5"/><stop offset=".5" stop-color="#3a0617" stop-opacity="0"/><stop offset="1" stop-color="#3a0617" stop-opacity=".22"/></linearGradient>
<linearGradient id="ll"><stop offset="0" stop-color="#6d3b12"/><stop offset=".3" stop-color="#ffe0a0"/><stop offset=".5" stop-color="#c98530"/><stop offset="1" stop-color="#5a2c0c"/></linearGradient>
<radialGradient id="lb" cx=".5" cy=".45" r=".55"><stop offset="0" stop-color="#fffdf2"/><stop offset=".3" stop-color="#ffeebc"/><stop offset=".64" stop-color="#ffbe5e"/><stop offset="1" stop-color="#b8541a"/></radialGradient>
<radialGradient id="lh"><stop offset="0" stop-color="#ffeec4" stop-opacity=".9"/><stop offset=".3" stop-color="#ffc46a" stop-opacity=".34"/><stop offset="1" stop-color="#ff8a2a" stop-opacity="0"/></radialGradient></defs>
<path d="M89 34h22l6 22H83z" fill="url(#ll)"/><path d="M82 54h36l4 8H78z" fill="url(#ll)"/>
<path d="M78 61h44c36 8 60 38 66 78H12c6-40 30-70 66-78z" fill="url(#la)"/><path d="M78 61h44c36 8 60 38 66 78H12c6-40 30-70 66-78z" fill="url(#lv)"/>
<path d="M58 74c-17 12-27 30-32 54" fill="none" stroke="#fff3dc" stroke-opacity=".75" stroke-width="5" stroke-linecap="round"/>
<ellipse cx="100" cy="139" rx="88" ry="13" fill="#5e1a08"/><g class="enc"><ellipse cx="100" cy="140.4" rx="84" ry="11" fill="url(#lb)"/><ellipse cx="100" cy="146" rx="22" ry="13" fill="#fffef6"/><ellipse cx="100" cy="146" rx="112" ry="50" fill="url(#lh)"/></g><path d="M12 139a88 13 0 0 0 176 0" fill="none" stroke="#ffd79a" stroke-width="2"/></svg>`);
const enc = lam.querySelector('.enc'), pan = lam.querySelector('.tulipa');

/* ---------- los programas ---------- */
const COM = `precision highp float;uniform vec3 B;uniform vec2 A;uniform vec4 R;uniform float W,I;
const vec3 LUZ=vec3(1.,.80,.53);
float cono(vec3 p){vec3 q=normalize(p-B);return smoothstep(.02,.80,dot(q,normalize(vec3(A.x,A.y,-.12))));}
vec3 sal(vec3 c){c=c/(1.+max(c-.72,0.)*.62);return pow(max(c,0.),vec3(.4545));}`;
const VF = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}', VQ = 'attribute vec2 a;uniform vec4 Q;uniform vec2 Z;varying vec2 v;varying vec2 s;void main(){v=a*.5+.5;s=Q.xy+v*Q.zw;gl_Position=vec4(s.x/Z.x*2.-1.,1.-s.y/Z.y*2.,0.,1.);}';
/* las cartas (luz.js, hecho por comun/foto-luz/hornear.py desde la foto de Flow): atlas 4x3 = luz de la lámpara en D.n posiciones, 9 = luz de la sala, 10 = sombras de mesa, 11 = fuerza del brillo */
const D = window.LUZ, G1 = v => { const s = String(+v); return /[.e]/.test(s) ? s : s + '.'; }, V3 = a => `vec3(${a.map(G1)})`;
const LOS = `uniform sampler2D M;vec2 los(vec2 u,float i){return vec2((mod(i,4.)+clamp(u.x,.002,.998))/4.,1.-(floor(i/4.)+clamp(u.y,.002,.998))/3.);}float lz(vec2 u,float i){float x=texture2D(M,los(u,i)).r;return x*x;}`;
/* pared y mesa: luz real de la bombilla; la sombra del taco en la mesa viene cocida, una por posición */
const F_ESC = COM + LOS + `uniform vec4 X;uniform vec2 Z;uniform vec3 F;uniform float S,Y;
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);vec4 h=fract(sin(vec4(dot(i,vec2(12.9,78.2)),dot(i+vec2(1,0),vec2(12.9,78.2)),dot(i+vec2(0,1),vec2(12.9,78.2)),dot(i+1.,vec2(12.9,78.2))))*437.58);return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);}
float som(vec2 u,float i){return texture2D(M,los(vec2((mod(i,2.)+clamp(u.x,.006,.994))/2.,(floor(i/2.)+clamp(u.y,.016,.984))/5.),10.)).r;}
void main(){vec2 p=vec2(gl_FragCoord.x,Z.y*S-gl_FragCoord.y)/S;float w=R.z,h=R.w,cx=R.x+w*.5,yb=R.y+h,yc=yb-h*APO,k=.78*w/(yc-Y);bool mesa=p.y>Y;
  vec3 q=mesa?vec3(p.x,yb,(p.y-yc)*k):vec3(p.xy,-.78*w),n0=mesa?vec3(0.,-1.,0.):vec3(0.,0.,1.),l=B-q;float d=length(l),e=max(dot(n0,l/d),0.)*pow(w*(mesa?1.15:.98)/max(d,w*.34),mesa?1.5:1.25)*cono(q);
  float g=n(p*.02)*.6+n(p*.055)*.3+n(p*.4)*.1-.5;
  vec3 c;if(mesa){float pr=smoothstep(Y,Y+26.,p.y);vec2 u=(p-R.xy)/R.zw;u=vec2(u.x*.5+.25,(u.y-SY0)/SYA);vec2 bo=smoothstep(vec2(0.),vec2(.10,.16),u)*smoothstep(vec2(0.),vec2(.10,.10),1.-u);float m=bo.x*bo.y,s=1.,s0=1.;
      if(m>0.){s=mix(1.,mix(som(u,F.x+1.),som(u,F.y+1.),F.z),m);s0=mix(1.,som(u,0.),m);}s=smoothstep(.10,1.,s);
      vec3 al=mix(vec3(.30,.012,.020),vec3(.44,.022,.022),.5+g*.8);c=al*(vec3(.30,.20,.36)*s0*s0+LUZ*e*(.03+.97*s)*1.9*I);
      vec2 r=(p-vec2(B.x+A.x*w*.45,yc))/vec2(w*.62,(Z.y-Y)*.62);c+=vec3(1.,.42,.13)*exp(-dot(r,r)*1.8)*.09*I*(.10+.90*s)*pr;c*=(.72+.28*pr)*mix(.30,1.,s0*s0);}
  else{vec3 al=mix(vec3(.70,.014,.008),vec3(.84,.030,.014),.5+g);c=al*(vec3(.21,.14,1.1)*mix(1.,.62,smoothstep(Y,0.,p.y))+LUZ*e*1.45*I);
      float a=length((p-B.xy)/w);c+=vec3(1.,.12,.02)*exp(-a*a*11.)*.12*I;c*=1.-.45*smoothstep(Y-34.,Y,p.y);}
  vec2 zt=max(abs(p-X.xy)-X.zw,0.);c*=mix(Z.x<700.?.52:.60,1.,smoothstep(0.,Z.x<700.?80.:190.,length(zt)));c=sal(c);c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5)-.5)/150.;gl_FragColor=vec4(c,1.);}`;
/* el plato: color x luz cocida (entre dos posiciones vecinas) + brillos calculados aquí, que resbalan con la lámpara y se apagan a la sombra */
const F_TAC = COM + LOS + `uniform sampler2D C,N;uniform vec3 b,F;uniform float J;varying vec2 v;varying vec2 s;
float fo(vec2 u,float i){return texture2D(N,vec2((i+clamp(u.x,.002,.998))/3.,1.-u.y)).r;}
vec3 tono(vec3 c){return pow(clamp(mix(c,.55+.45*(1.-exp((.55-c)/.45)),step(.55,c)),0.,1.),vec3(.4545));}
void main(){vec4 k=texture2D(C,vec2(v.x,1.-v.y));if(k.a<.004)discard;vec3 al=pow(k.rgb/max(k.a,.01),vec3(2.2))*ESCA;
  float g=mix(lz(v,F.x),lz(v,F.y),F.z)*GL*exp(b.x*.30*(v.x-.46)),o=lz(v,9.)*GO,fu=texture2D(M,los(v,11.)).r;vec3 c=al*(g*CLAVE*J*I+o*TINTE);
  vec3 n=vec3(fo(v,0.)*2.-1.,fo(v,1.)*2.-1.,0.);n.z=sqrt(max(1.-dot(n.xy,n.xy),.02));n=normalize(n);float ru=fo(v,2.),a=ru*ru;
  vec3 p=vec3((v.x-.5)*ANCHO,(.5-v.y)*ALTO,0.),V=normalize(vec3(0.,0.,DIST)-p),L=b-p;float d=length(L);L/=d;
  /* la lámpara es ancha: el brillo se abre lo mismo */
  float aq=mix(a*QB,a,smoothstep(.22,.30,ru))+.05,a2=aq*aq;vec3 H=normalize(L+V);float nl=max(dot(n,L),0.),nv=max(dot(n,V),.05),nh=max(dot(n,H),0.),x=nh*nh*(a2-1.)+1.,q=aq*.5;
  float f=.04+.96*pow(1.-max(dot(V,H),0.),5.),luzv=smoothstep(.9,4.5,g/max(o,.004));
  c+=LAMP*(D0*D0/(d*d))*min(a2/(x*x)/((nl*(1.-q)+q)*(nv*(1.-q)+q)*4.)*f*nl,3.)*fu*luzv*I;
  /* reflejo de la sala: ventana suave a la izquierda, rojo a la derecha */
  vec3 r=reflect(-V,n);float r1=max(dot(r,VV1),0.),r2=max(dot(r,VV2),0.),r3=r2*r2;r1*=r1;
  vec3 e=mix(vec3(.10,.030,.034),vec3(.32,.23,.18),smoothstep(-.3,.9,dot(r,ARR)))+vec3(1.05,.84,.60)*(r1*r1*1.3+smoothstep(.86-ru*.4,.95,r1)*2.2*(1.-ru))+vec3(.85,.42,.28)*r3*r3*r3*.55;
  c+=e*min(.04+.96*pow(1.-nv,5.),.45)*fu*1.6*AMBI*(.55+.45*I);
  gl_FragColor=vec4(tono(c)*k.a,k.a);}`;
/* la pared, la mesa y el haz son suaves: se calculan en pequeño y se amplían; así el plato puede ir a la densidad real de la pantalla */
const F_AMP = `precision highp float;uniform sampler2D C;uniform vec2 r;uniform float q;void main(){vec4 c=texture2D(C,gl_FragCoord.xy/r);c.rgb+=q*(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5)-.5)/110.;gl_FragColor=c;}`;
const cifras = f => { const K = { SY0: G1(D.sombra[0]), SYA: G1(D.sombra[1] - D.sombra[0]), ESCA: G1(D.escala), GL: G1(D.gl), GO: G1(D.go), TINTE: V3(D.tinte), ANCHO: G1(D.ancho), ALTO: G1(D.alto), DIST: G1(D.dist), QB: G1(2.2 - 1.65 * D.brillo), LAMP: V3(D.lampara), D0: G1(D.d0), VV1: V3(D.v1), VV2: V3(D.v2), ARR: V3(D.arriba), AMBI: G1(D.ambiente), CLAVE: V3(D.clave), APO: G1(D.apoyo) }; return f.replace(/\b(SY0|SYA|ESCA|GL|GO|TINTE|ANCHO|ALTO|DIST|QB|LAMP|D0|VV1|VV2|ARR|AMBI|CLAVE|APO)\b/g, m => K[m]); };
const F_HUM = `precision highp float;uniform vec2 r;uniform float t;
float h(vec2 p){p=fract(p*vec2(.1031,.1137));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.13);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float b(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.;a*=.5;}return s/.9375;}
void main(){vec2 u=gl_FragCoord.xy/r;float y=u.y,x=(u.x-.5)*2.;x+=(n(vec2(y*2.1-t*.32,3.))-.5)*.75*y+(n(vec2(y*4.6-t*.5,9.))-.5)*.22*y;vec2 p=vec2(x*1.5,y*1.7-t*.26);
vec2 q=vec2(b(p*1.25+vec2(0.,-t*.1)),b(p*1.25+vec2(5.2,1.3-t*.08))),w=p*vec2(2.1,.62)+2.7*(q-.5);float a=b(w),c=b(w*1.35+4.7),f=pow(1.-abs(2.*a-1.),3.)*.46+pow(1.-abs(2.*c-1.),3.)*.26,m=smoothstep(.28,.85,a)*.30;
float k=.46+.42*y,e=exp(-pow(abs(x)/k,2.6))*smoothstep(0.,.16,y)*pow(1.-y,1.1);gl_FragColor=vec4(clamp((f*(.5+.8*q.x)+m)*e*(.6+.6*n(vec2(x*2.2,t*.4))),0.,1.));}`;
/* el haz y el humo: suman luz, y el humo solo existe donde pasa la luz */
const F_HAZ = COM + `uniform sampler2D C;uniform vec4 U,X;uniform vec2 Z;varying vec2 v;varying vec2 s;
void main(){vec2 p=s-B.xy,a=normalize(A);float w=R.z,y=dot(p,a),x=dot(p,vec2(a.y,-a.x)),m=W*.42+max(y,0.)*.66,f=1.-smoothstep(.52,1.06,abs(x)/m);f*=smoothstep(-W*.02,W*.16,y);
  float hz=f*exp(-y/(w*.50))*.27+f*exp(-y/(w*1.5))*.040;vec2 u=(s-U.xy)/U.zw;float hu=0.;if(u.x>0.&&u.x<1.&&u.y>0.&&u.y<1.)hu=texture2D(C,vec2(u.x,1.-u.y)).r*smoothstep(0.,.14,u.x)*smoothstep(0.,.14,1.-u.x);
  float il=f*(.55+.9*exp(-y/(w*.55)));vec2 z=max(abs(s-X.xy)-X.zw,0.);float tx=mix(.08,1.,smoothstep(0.,60.,length(z)));float pl=smoothstep(R.y-R.w*.05,R.y+R.w*.09,s.y);hu*=1.-.86*pl;hz*=1.-.74*pl;
  float va=(1.-exp(-hu*il*1.9))*.62*tx*I;vec3 c=vec3(1.,.60,.24)*hz*(.86+hu*.4)*tx*I+vec3(1.,.93,.86)*va*.86;gl_FragColor=vec4(c,va);}`;

const g = cv.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'high-performance' }); let pr = {}, tex = {}, fb, roto = false; const HU = [192, 264];
const prog = (vs, fs) => { const p = g.createProgram(); for (const [t, s] of [[g.VERTEX_SHADER, vs], [g.FRAGMENT_SHADER, fs]]) { const x = g.createShader(t); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(x)); g.attachShader(p, x); } g.bindAttribLocation(p, 0, 'a'); g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw Error('enlace'); const u = {}; for (let i = 0; i < g.getProgramParameter(p, g.ACTIVE_UNIFORMS); i++) { const n = g.getActiveUniform(p, i).name; u[n] = g.getUniformLocation(p, n); } return { p, u }; };
const textura = (im, fo = g.RGBA, w = 1, h = 1) => { const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); if (im) g.texImage2D(g.TEXTURE_2D, 0, fo, fo, g.UNSIGNED_BYTE, im); else g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, null); for (const [k, v] of [[g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE], [g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR]]) g.texParameteri(g.TEXTURE_2D, k, v); return t; };
const lienzo = (w, h) => { const t = textura(null, g.RGBA, w, h), f = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0); g.bindFramebuffer(g.FRAMEBUFFER, null); return [t, f]; };
let ch = null; const chicos = () => { if (!pr.esc || !W) return; const e = Math.min(1, 1000 / W, P.s), w = Math.round(W * e), h = Math.round(H * e); if (ch && ch.w === w && ch.h === h) return; if (ch) for (const l of [ch.a, ch.b]) { g.deleteTexture(l[0]); g.deleteFramebuffer(l[1]); } ch = { w, h, e, a: lienzo(w, h), b: lienzo(w, h) }; };
const carga = s => new Promise((k, no) => { const i = new Image(); i.onload = () => i.decode ? i.decode().then(() => k(i), () => k(i)) : k(i); i.onerror = no; i.src = s; });
const sinGL = () => { if (roto) return; roto = true; her.classList.add('sin-gl'); her.classList.remove('con-gl'); aMano().catch(() => {}); };
/* sin WebGL el taco sale de las mismas cartas, multiplicadas en un canvas 2D con la lámpara quieta */
async function aMano() { if (!D) return; const [c, m] = await Promise.all([carga(D.color), carga(D.luces)]), w = c.width, h = c.height, z = plato.getContext('2d', { willReadFrequently: true }), lw = m.width / 4, lh = m.height / 3; plato.width = w; plato.height = h;
  const lee = f => { z.clearRect(0, 0, w, h); f(); return z.getImageData(0, 0, w, h); }, los = i => lee(() => z.drawImage(m, i % 4 * lw + 1, (i >> 2) * lh + 1, lw - 2, lh - 2, 0, 0, w, h)).data, im = lee(() => z.drawImage(c, 0, 0, w, h)), p = im.data;
  const l = los(Math.round((-.9 - D.x[0]) / (D.x[1] - D.x[0]) * (D.n - 1))), o = los(9), li = new Float32Array(256), sa = new Uint8Array(4097); for (let i = 0; i < 256; i++) li[i] = Math.pow(i / 255, 2.2) * D.escala; for (let i = 0; i <= 4096; i++) { const x = i / 1024; sa[i] = 255 * Math.pow(x < .55 ? x : .55 + .45 * (1 - Math.exp((.55 - x) / .45)), .4545); }
  for (let i = 0; i < p.length; i += 4) { if (!p[i + 3]) continue; const g = l[i] * l[i] / 65025 * D.gl, a = o[i] * o[i] / 65025 * D.go; for (let k = 0; k < 3; k++) p[i + k] = sa[Math.min(4096, li[p[i + k]] * (g * D.clave[k] + a * D.tinte[k]) * 1024 | 0)]; } z.putImageData(im, 0, 0); }
async function monta() { if (!g || !D) return sinGL(); try {
  pr = { esc: prog(VF, cifras(F_ESC)), tac: prog(VQ, cifras(F_TAC)), hum: prog(VF, F_HUM), amp: prog(VF, F_AMP), haz: prog(VQ, F_HAZ) }; g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
  const [c, m, f] = await Promise.all([carga(D.color), carga(D.luces), carga(D.forma)]); tex.c = textura(c); tex.m = textura(m, g.LUMINANCE); tex.f = textura(f, g.LUMINANCE); [tex.h, fb] = lienzo(...HU); chicos();
  listo = sucio = true; her.classList.add('con-gl'); } catch (e) { console.warn('luz', e.message || e); sinGL(); } }
cv.addEventListener('webglcontextlost', sinGL);

function mide() { W = her.clientWidth; H = her.clientHeight; P.pie = her.getBoundingClientRect().bottom + scrollY; T = { x: caja.offsetLeft, y: caja.offsetTop, w: plato.offsetWidth, h: plato.offsetWidth * D.alto / D.ancho }; const e = getComputedStyle(her); P.x = parseFloat(e.getPropertyValue('--px')) / 100 * W; P.a = lam.offsetWidth; P.b = parseFloat(e.getPropertyValue('--by')) / 100 * H; P.y = P.b - Math.max(P.a * 2.9, 330); P.L = P.b - P.y; P.li = W < 700 ? -.31 : -.74; if (t0 < 0 && !quieto && fija === null) th = W < 700 ? .37 : -.52; P.f = T.y + T.h * parseFloat(e.getPropertyValue('--me') || .6);
  const p = her.querySelector('.hero-t p'), r = p.getBoundingClientRect(), o = her.getBoundingClientRect(); P.t = [r.left - o.left + r.width / 2, r.top - o.top + r.height / 2, r.width / 2, r.height / 2];
  lam.style.left = P.x - P.a / 2 + 'px'; lam.style.top = P.b - P.a * .7 + 'px'; lam.style.transformOrigin = `50% ${P.y - (P.b - P.a * .7)}px`; talla(); }
function talla() { const s = Math.min(devicePixelRatio || 1, 3, Math.max(1, 1920 / W)) * cal; P.s = s; cv.width = Math.round(W * s); cv.height = Math.round(H * s); if (listo && !roto) chicos(); sucio = true; }

/* ---------- péndulo: gravedad, roce y aire de verdad. El aire es un ruido lento más rachas sueltas; nunca se para y nunca repite ---------- */
const G = 5.4, az = Math.random, nor = () => (az() + az() + az() - 1.5) * 1.63; let om2 = 0, ph = .05, ob2 = .05, ps = 0, op = 0, brisa = 0, brisa2 = 0, meta = .2, deriva = 0, racha = null, prox = 3 + az() * 4, tm = 0;
function fisica(dt, t, vel) { const v0 = om;
  /* brisa: deriva sola, sin compás */
  const r = Math.sqrt(dt); brisa += -brisa * dt / 1.7 + .30 * r * nor(); deriva += (-deriva * dt / 5 + .20 * r * nor()); brisa2 += -brisa2 * dt / 2.3 + .26 * r * nor();
  /* racha: cada tanto, corta o larga, de un lado u otro */
  prox -= dt; if (prox < 0) { racha = { d: .35 + az() * .9, s: 0, f: (az() < .5 ? -1 : 1) * (.45 + az() * az() * 1.7), z: nor() * .5 }; prox = 2.4 + az() * az() * 11; }
  let em = brisa, ez = brisa2; if (racha) { racha.s += dt; const q = racha.s / racha.d; if (q >= 1) racha = null; else { const e = Math.sin(q * Math.PI) ** 2; em += racha.f * e; ez += racha.z * e; } }
  /* cuánto se mece: una meta que cambia despacio; solo frena o sostiene, el compás lo pone la gravedad */
  tm -= dt; if (tm < 0) { meta = .10 + .27 * az(); tm = 3 + az() * 7; }
  if (agarra) { const ob = lim(Math.atan2(agarra.x - P.x, Math.max(60, agarra.y - P.y)) - agarra.d, P.li, .74); om += ((ob - th) * 340 - om * 32) * dt; }
  else { const E = om * om / G + th * th; om += (-G * Math.sin(th) - om * .50 * lim(E / (meta * meta) - 1, -1.1, 1.4) + em * .70 + deriva * .95 + aire - lim(vel, -4, 4) * .42) * dt; }
  aire *= Math.exp(-dt * 5); if (th < P.li + .05) om += (P.li + .05 - th) * 46 * dt; if (th > .52) om -= (th - .52) * 30 * dt; th = lim(th + om * dt, P.li - .1, .78);
  /* vaivén hacia nosotros: la lámpara dibuja una elipse, no una raya */
  const E2 = ob2 * ob2 / G + ph * ph; ob2 += (-G * 1.013 * ph - ob2 * .3 * lim(E2 / .0064 - 1, -.5, 1.4) + ez * .34) * dt; ph = lim(ph + ob2 * dt, -.24, .24);
  /* la pantalla cabecea en la punta del cable, un poco más tarde */
  op += (-62 * ps - 2.6 * op - (om - v0) / dt * .95) * dt; ps = lim(ps + op * dt, -.16, .16); }
let agarra = null, aire = 0, xa = null;
const enHero = e => { const r = her.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
asa.addEventListener('pointerdown', e => { if (quieto || fija !== null) return; const [x, y] = enHero(e); asa.setPointerCapture(e.pointerId); agarra = { x, y, d: Math.atan2(x - P.x, y - P.y) - th }; asa.classList.add('va'); });
asa.addEventListener('pointermove', e => { if (agarra) [agarra.x, agarra.y] = enHero(e); });
const deja = () => { if (!agarra) return; agarra = null; om = lim(om, -3.2, 3.2); asa.classList.remove('va'); }; for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) asa.addEventListener(k, deja);
asa.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); om += e.key === 'ArrowLeft' ? -.75 : .75; } }); asa.addEventListener('click', e => { if (!e.detail) om += th > 0 ? -.9 : .9; });
her.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse' || agarra) return; if (xa !== null) aire = lim(aire + (e.clientX - xa) * .012, -1.5, 1.5); xa = e.clientX; });
/* visible o no se calcula con el desplazamiento: dentro de un marco aislado, IntersectionObserver puede quedarse mudo */
const mira = () => { ve = scrollY < P.pie; };

/* ---------- dibujo ---------- */
/* la bombilla: cable hasta el cuello, pantalla cabeceando, y el vaivén hacia nosotros */
const foco = () => { const q = P.a * .5, k = (P.L - q) * Math.cos(ph), sx = Math.sin(th + ps), cx = Math.cos(th + ps); return { x: P.x + k * Math.sin(th) + q * sx, y: P.y + k * Math.cos(th) + q * cx, z: T.w * .20 + P.L * Math.sin(ph) * .8, sx, cx }; };
function usa(p) { g.useProgram(p.p); const u = p.u, { x, y, z, sx, cx } = foco(); u.B && g.uniform3f(u.B, x, y, z); u.A && g.uniform2f(u.A, sx, cx); u.R && g.uniform4f(u.R, T.x, T.y, T.w, T.h); u.W && g.uniform1f(u.W, P.a); u.I && g.uniform1f(u.I, pot); u.Z && g.uniform2f(u.Z, W, H); u.S && g.uniform1f(u.S, P.s); u.Y && g.uniform1f(u.Y, P.f); u.X && g.uniform4f(u.X, ...P.t); return u; }
function pinta(t) { if (!listo || roto || !W) return; if (!visto) { visto = true; cv.style.opacity = 1; } const sx = Math.sin(th), cx = Math.cos(th);
  g.disable(g.BLEND); let u = usa(pr.hum); g.bindFramebuffer(g.FRAMEBUFFER, fb); g.viewport(0, 0, HU[0], HU[1]); g.uniform2f(u.r, HU[0], HU[1]); g.uniform1f(u.t, t % 900 + 20); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); g.bindFramebuffer(g.FRAMEBUFFER, null);
  /* la lámpara de la página, en unidades del taco: de qué lado cuelga y hacia dónde se inclina */
  const X = lim(((P.x + P.L * sx - T.x) / T.w - .5) * D.ancho * 1.35 + 1.5 * Math.tanh(th * 2.4), D.x[0], D.x[1]), pos = n => { const v = (X - D.x[0]) / (D.x[1] - D.x[0]) * (n - 1), f = Math.min(n - 2, Math.floor(v)), q = v - f; return [f, f + 1, q * .5 + q * q * (3 - 2 * q) * .5]; }, F = pos(D.n), cerca = 1 + 1.1 * ph;
  g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D, tex.m); g.activeTexture(g.TEXTURE2); g.bindTexture(g.TEXTURE_2D, tex.f);
  /* en pequeño: pared y mesa, y luego el haz con el humo */
  g.bindFramebuffer(g.FRAMEBUFFER, ch.a[1]); g.viewport(0, 0, ch.w, ch.h); u = usa(pr.esc); g.uniform1f(u.S, ch.e); g.uniform1i(u.M, 1); g.uniform3f(u.F, ...pos(D.ns)); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
  g.bindFramebuffer(g.FRAMEBUFFER, ch.b[1]); u = usa(pr.haz); g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, tex.h); g.uniform1i(u.C, 0); g.uniform4f(u.Q, 0, 0, W, H); const hw = T.w * .92, hh = T.h * .86; g.uniform4f(u.U, T.x + T.w * .5 - hw / 2 + sx * 18, T.y + T.h * .30 - hh, hw, hh); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
  /* a toda densidad: fondo, plato, haz */
  const amp = (t, q) => { u = usa(pr.amp); g.bindTexture(g.TEXTURE_2D, t); g.uniform1i(u.C, 0); g.uniform2f(u.r, cv.width, cv.height); g.uniform1f(u.q, q); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); };
  g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, cv.width, cv.height); amp(ch.a[0], 1);
  g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); u = usa(pr.tac); g.bindTexture(g.TEXTURE_2D, tex.c); g.uniform1i(u.C, 0); g.uniform1i(u.M, 1); g.uniform1i(u.N, 2); g.uniform4f(u.Q, T.x, T.y, T.w, T.h); g.uniform1f(u.J, cerca); g.uniform3f(u.F, ...F); g.uniform3f(u.b, ...D.foco.map((q, i) => q + D.eje[i] * X)); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
  amp(ch.b[0], 0); }
const GR = 180 / Math.PI, coloca = () => { lam.style.transform = `translateY(${((Math.cos(ph) - 1) * P.L).toFixed(2)}px) rotate(${(-th * GR).toFixed(3)}deg)`; pan.style.transform = `rotate(${(-ps * GR).toFixed(3)}deg) scale(${(1 + ph * .42).toFixed(4)})`; };
const enciende = s => s < .12 ? 0 : s < .2 ? .55 : s < .3 ? .08 : s < .37 ? .8 : s < .46 ? .3 : Math.min(1, .3 + (s - .46) * 2.6);

window.LAMPARA = { mide, coste(n = 60) { const px = new Uint8Array(4); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); const t = performance.now(); for (let i = 0; i < n; i++) { pinta(20 + i * .016); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); } return (performance.now() - t) / n; }, calidad(k) { cal = k; if (W) talla(); }, get visible() { return ve && listo; }, get estado() { return { th, om, listo, roto, s: P.s }; },
  fija(a) { fija = a; if (a !== null) { th = a; om = 0; pot = 1; } sucio = true; },
  paso(dt, t, vel) { mira(); if (!ve || !W || !(dt > 0)) return; if (quieto || fija !== null) { if (sucio && listo) { coloca(); enc.style.opacity = pot; pinta(31); sucio = false; } else if (sucio) coloca(); return; }
    if (listo && t0 < 0) t0 = t; if (pot < 1 && t0 >= 0) { pot = enciende(t - t0); enc.style.opacity = pot; }
    const n = 4; for (let i = 0; i < n; i++) fisica(dt / n, t, vel); coloca(); if (!document.documentElement.classList.contains('o-fijo') && document.querySelector('#ficha').hidden) pinta(t); } };
cv.style.opacity = 0; mide(); coloca(); if (!quieto) enc.style.opacity = 0; monta().then(() => { if (roto) { enc.style.opacity = 1; pot = 1; } });
})();
