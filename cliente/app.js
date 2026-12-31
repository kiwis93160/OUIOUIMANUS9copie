(() => {
const { $, $$, P, CAT, PACKS, cop, img, I, letra, de, cerca } = OUI, quieto = OUI.quieto(), pc = matchMedia('(min-width:900px) and (min-height:561px)');
const lim = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), suave = t => t * t * (3 - 2 * t), TONO = ['f-vino', 'f-nar', 'f-rojo'], tono = id => TONO[P.findIndex(p => p.id === id) % 3];
const ouis = P.filter(p => p.cat === 'oui'), taco = (id, alt = '') => `<span class="tc ${id}"><img src="${img(id)}" alt="${alt}" loading="lazy" decoding="async"></span>`;
const azar = s => () => (s = (s * 16807) % 2147483647) / 2147483647;

/* ================= QUESO: una sola materia, calculada por píxel (volumen, brillo y sombra) ================= */
/* la sección que queda debajo: la del 2x1 puede estar escondida */
const visibleDebajo = s => { let n = s?.nextElementSibling; while (n && n.style.display === 'none') n = n.nextElementSibling; return n; };
const N = 26, K = 30, M = 8, GL = (() => {
  const c = document.createElement('canvas'), g = c.getContext('webgl', { premultipliedAlpha: true, antialias: false }); if (!g) return null;
  const F = `precision highp float;uniform vec4 B,D[${M}];uniform vec3 C;uniform float S,H,T;
  float f(vec2 p){vec2 b=B.zw-B.xy;float h=clamp(dot(p-B.xy,b)/max(dot(b,b),.001),0.,1.),d=length(p-B.xy-b*h)-C.x-C.y*(sin(p.x*.017+C.z)+.7*sin(p.x*.041+C.z*2.));
    for(int i=0;i<${M};i++){vec4 q=D[i];if(q.w<=0.||abs(p.x-q.x)>q.w*1.5+${K + 12}.)continue;float t=clamp((p.y-q.y)/max(q.z,.01),0.,1.),e=length(p-vec2(q.x,q.y+q.z*t))-q.w*(mix(1.5,.74,smoothstep(0.,.5,t))+.26*smoothstep(.55,1.,t)),k=${K}.*min(1.,C.x/14.),m=max(k-abs(d-e),0.)/k;d=min(d,e)-m*m*k*.25;}return d;}
  float z(float d){float t=clamp(-d/21.,0.,1.);return 15.*sqrt(1.-(1.-t)*(1.-t));}
  void main(){vec2 p=vec2(gl_FragCoord.x,H-gl_FragCoord.y)/S;float d=f(p),s=(.36-.20*T)*(1.-smoothstep(-9.,11.,f(p-vec2(3.,9.)))),a=clamp(.5-d*S,0.,1.);if(a<=0.){gl_FragColor=vec4(vec3(.2,.01,.05)*s,s);return;}
    float o=z(d),w=.9*sin(p.x*.05+sin(p.y*.06)*1.6);vec3 n=normalize(vec3(o-z(f(p+vec2(1.,0.)))-.05*cos(p.x*.05+sin(p.y*.06)*1.6),o-z(f(p+vec2(0.,1.))),.9)),L=normalize(vec3(-.42,-.72,.82));float l=dot(n,L);
    vec3 c=mix(vec3(.80,.31,.0),vec3(.98,.60,.05),smoothstep(-.2,.7,l));c=mix(c,vec3(1.,.76,.24),smoothstep(.66,1.,l)*.8);c+=vec3(.34,.16,.01)*pow(max(dot(n,normalize(vec3(.35,.85,.35))),0.),4.);
    c=mix(c,vec3(.99,.758,.315)*(.86+.18*smoothstep(-.3,.9,l)),T);c+=vec3(1.,.96,.82)*pow(max(dot(n,normalize(L+vec3(0.,0.,1.))),0.),60.)*.8*smoothstep(1.5,6.,-d);c*=mix(.86,1.,smoothstep(0.,2.5,-d));gl_FragColor=vec4(c*a+vec3(.2,.01,.05)*s*(1.-a),a+s*(1.-a));}`;
  /* la salsa que sale de debajo de una sección: el borde de arriba es el borde de la sección (el lienzo empieza ahí), aquí solo hay película fina y chorreras.
     D = x, hasta dónde bajó, radio de la gota, cuello; E = grueso de la película, fase, escala */
  const FR = `precision highp float;uniform vec4 D[${M}];uniform vec3 E;uniform float S,H;
  vec2 f(vec2 p){float x=p.x/E.z,g=E.x*(.30+.62*sin(x*.023+E.y)+.46*sin(x*.057+E.y*2.3)+.22*sin(x*.121+E.y*.7)),d=(p.y-g)*.93,R=8.*E.z;
    for(int i=0;i<${M};i++){vec4 q=D[i];if(q.z<=0.)continue;float r=q.z,X=q.x+E.z*.9*sin(p.y*.075/E.z+q.x),dx=p.x-X;if(abs(dx)>r*2.+30.*E.z)continue;
      float n=mix(1.,q.w,smoothstep(1.5,5.5,q.y/r)),w=r*(mix(n,1.,smoothstep(q.y-r*3.4,q.y-r*.1,p.y))+.75*exp(-p.y*p.y/(r*r*3.2))*smoothstep(-1.,2.5,q.y/r)),e=p.y<q.y?abs(dx)-w:length(vec2(dx,(p.y-q.y)*.88))-w;
      float k=E.z*mix(17.,5.,smoothstep(0.,34.*E.z,p.y)),h=clamp(.5+.5*(d-e)/k,0.,1.);d=mix(d,e,h)-k*h*(1.-h);R=mix(R,max(w,3.*E.z),h);}return vec2(d,R);}
  float z(vec2 p){vec2 q=f(p);float t=clamp(-q.x/q.y,0.,1.);return q.y*.86*sqrt(1.-(1.-t)*(1.-t));}
  void main(){vec2 p=vec2(gl_FragCoord.x,H-gl_FragCoord.y)/S;vec2 q=f(p);float d=q.x,a=clamp(.5-d*S,0.,1.),s=.37*(1.-smoothstep(-6.*E.z,6.5*E.z,f(p-vec2(5.,3.5)*E.z).x));s=1.-(1.-s)*(1.-.34*exp(-p.y/(4.5*E.z)));vec3 sc=vec3(.22,.04,.03);if(a<=0.){gl_FragColor=vec4(sc*s,s);return;}
    float u=.6,o=z(p);vec3 n=normalize(vec3((z(p-vec2(u,0.))-z(p+vec2(u,0.)))/(2.*u)+.20*sin(p.x*.052/E.z+p.y*.05+E.y),(z(p-vec2(0.,u))-z(p+vec2(0.,u)))/(2.*u),1.)),L=normalize(vec3(-.60,-.42,.72));float l=dot(n,L),t=clamp(-d/q.y,0.,1.);
    vec3 c=mix(vec3(.86,.52,.07),vec3(.955,.695,.21),smoothstep(-.25,.58,l));c=mix(c,vec3(1.,.815,.42),smoothstep(.60,1.,l)*.85);c+=vec3(.12,.05,0.)*smoothstep(.1,.9,dot(n,normalize(vec3(.7,.5,.35))))*(1.-t);
    float b=pow(max(dot(n,normalize(L+vec3(0.,0.,1.))),0.),46.);c=mix(c,vec3(1.,.965,.85),b*.72*smoothstep(3.,9.,p.y/E.z)*smoothstep(1.,3.,-d));c*=mix(vec3(.90,.83,.70),vec3(1.),smoothstep(0.,1.6,-d));
    c*=1.-vec3(.46,.56,.60)*exp(-p.y/(2.2*E.z));gl_FragColor=vec4(c*a+sc*s*(1.-a),a+s*(1.-a));}`;
  const hace = F => { const pr = g.createProgram(); for (const [t, s] of [[g.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'], [g.FRAGMENT_SHADER, F]]) { const x = g.createShader(t); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) { console.warn(g.getShaderInfoLog(x)); return null; } g.attachShader(pr, x); }
    g.bindAttribLocation(pr, 0, 'a'); g.linkProgram(pr); return pr; }, pr = hace(F), pR = hace(FR); if (!pr || !pR) return null;
  g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
  const u = n => g.getUniformLocation(pr, n), U = { B: u('B'), D: u('D'), C: u('C'), S: u('S'), H: u('H'), T: u('T') }, v = n => g.getUniformLocation(pR, n), V = { D: v('D'), E: v('E'), S: v('S'), H: v('H') }; let roto = false; c.addEventListener('webglcontextlost', () => roto = true);
  return (q, x, w, h, s) => { if (roto) return false; if (c.width < w) c.width = w; if (c.height < h) c.height = h; g.viewport(0, 0, w, h); const recto = q.tipo === 'recto'; g.useProgram(recto ? pR : pr);
    if (recto) { const an = 64, e = q.esc, d = new Float32Array(M * 4), D = q.D; g.uniform3f(V.E, q.pel, q.fa, e); g.uniform1f(V.S, s); g.uniform1f(V.H, h); g.disable(g.BLEND); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT); g.enable(g.SCISSOR_TEST);
      for (let a = 0; a < w / s; a += an) { d.fill(0); let k = 0, y = 34 * e; for (let i = 0; i < N && k < M; i++) { const r = D[i * 4 + 2], X = D[i * 4], m = r * 2 + 36 * e; if (r && X > a - m && X < a + an + m) { d.set(D.subarray(i * 4, i * 4 + 4), k++ * 4); y = Math.max(y, D[i * 4 + 1] + r * 1.2 + 12 * e); } } y = Math.min(h, Math.ceil(y * s)); g.uniform4fv(V.D, d); const x0 = Math.round(a * s); g.scissor(x0, h - y, Math.round((a + an) * s) - x0, y); g.drawArrays(g.TRIANGLES, 0, 3); }
      g.disable(g.SCISSOR_TEST); x.clearRect(0, 0, w, h); x.drawImage(c, 0, c.height - h, w, h, 0, 0, w, h); return true; }
    g.uniform4fv(U.B, q.B); g.uniform3f(U.C, q.gr, q.on, q.fa); g.uniform1f(U.S, s); g.uniform1f(U.H, h); g.uniform1f(U.T, q.tono || 0); g.disable(g.BLEND); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT); g.enable(g.SCISSOR_TEST);
    /* por franjas: cada una solo calcula sus gotas vecinas y su altura útil */
    const an = 96, L = w / s, d = new Float32Array(M * 4); for (let a = 0; a < L; a += an) { d.fill(0); let k = 0, y = Math.max(q.B[1], q.B[3]) + q.gr + q.on * 2; for (let i = 0; i < N && k < M; i++) { const r = q.D[i * 4 + 3], X = q.D[i * 4]; if (r && X > a - r * 1.5 - K - 12 && X < a + an + r * 1.5 + K + 12) { d.set(q.D.subarray(i * 4, i * 4 + 4), k++ * 4); y = Math.max(y, q.D[i * 4 + 1] + q.D[i * 4 + 2] + r); } } y = Math.ceil((y + 24) * s); if (y <= 0) continue; g.uniform4fv(U.D, d); const x0 = Math.round(a * s); g.scissor(x0, h - y, Math.round((a + an) * s) - x0, y); g.drawArrays(g.TRIANGLES, 0, 3); }
    g.disable(g.SCISSOR_TEST); x.clearRect(0, 0, w, h); x.drawImage(c, 0, c.height - h, w, h, 0, 0, w, h); return true; };
})();
/* sin WebGL: la misma silueta dibujada en 2D */
function planoRecto(q, x, w, h, s) { const e = q.esc, D = q.D, F = q.fa, p = new Path2D(), R = v => Math.max(0, v), ss = (a, b, v) => suave(lim((v - a) / (b - a))), W = w / s; x.clearRect(0, 0, w, h); x.save(); x.scale(s, s); p.moveTo(W + 9, -9);
  for (let X = W + 9; X >= -9; X -= 3) { const u = X / e; let y = Math.max(-3, q.pel * (.30 + .62 * Math.sin(u * .023 + F) + .46 * Math.sin(u * .057 + F * 2.3) + .22 * Math.sin(u * .121 + F * .7))); for (let i = 0; i < N; i++) { const r = D[i * 4 + 2]; if (r) y += 8 * e * R(1 - Math.abs(X - D[i * 4]) / (r * 2 + 15 * e)) ** 2 * ss(-1, 2.5, D[i * 4 + 1] / r); } p.lineTo(X, y); } p.lineTo(-9, -9); p.closePath();
  const luz = new Path2D(); for (let i = 0; i < N; i++) { const [X, l, r, c] = D.subarray(i * 4, i * 4 + 4); if (!r || l < -r) continue; const n = 1 + (c - 1) * ss(1.5, 5.5, l / r), an = y => r * (n + (1 - n) * ss(l - r * 3.4, l - r * .1, y) + .75 * Math.exp(-y * y / (r * r * 3.2)) * ss(-1, 2.5, l / r)), ej = y => X + e * .9 * Math.sin(y * .075 / e + X), Y = []; for (let y = -9; y < l; y += 2) Y.push(y); Y.push(l);
    Y.forEach((y, j) => p[j ? 'lineTo' : 'moveTo'](ej(y) + an(y), y)); p.ellipse(ej(l), l, an(l), an(l) / .88, 0, 0, Math.PI); Y.reverse().forEach(y => p.lineTo(ej(y) - an(y), y)); p.closePath(); if (l > r * 1.2) Y.filter(y => y > 6 * e).forEach((y, j) => luz[j ? 'lineTo' : 'moveTo'](ej(y) - an(y) * .42, y)); }
  const pon = (dx, dy, c) => { x.save(); x.translate(dx, dy); x.fillStyle = c; x.fill(p); x.restore(); }; for (const [k, o] of [[1.5, .06], [2.7, .07], [3.9, .07], [5.1, .07], [6.3, .06], [7.5, .04]]) pon(k * e, k * .7 * e, `rgba(43,2,10,${o})`); pon(0, 0, '#CD7C0C'); x.save(); x.clip(p); pon(-1.1 * e, -1.1 * e, '#EFA62B'); x.save(); x.translate(-3 * e, -2 * e); x.clip(p); pon(3 * e, 1 * e, '#F6B943'); x.restore(); x.lineCap = x.lineJoin = 'round'; x.lineWidth = 1.7 * e; x.strokeStyle = 'rgba(255,244,212,.62)'; x.stroke(luz); x.restore();
  const g = x.createLinearGradient(0, 0, 0, 14 * e); [[0, .44], [.16, .2], [.4, .06], [1, 0]].forEach(([a, b]) => g.addColorStop(a, `rgba(60,8,6,${b})`)); x.fillStyle = g; x.fillRect(0, 0, W, 14 * e); x.restore(); }
function plano(q, x, w, h, s) { if (q.tipo === 'recto') return planoRecto(q, x, w, h, s); x.clearRect(0, 0, w, h); x.save(); x.scale(s, s); x.lineCap = 'round'; const traza = (dx, dy, k, col) => { x.strokeStyle = x.fillStyle = col; x.lineWidth = q.gr * 2 * k; x.beginPath(); x.moveTo(q.B[0] + dx, q.B[1] + dy); x.lineTo(q.B[2] + dx, q.B[3] + dy); x.stroke(); for (let i = 0; i < N; i++) { const [a, b, c, r] = q.D.subarray(i * 4, i * 4 + 4); if (!r) continue; x.lineWidth = r * 1.5 * k; x.beginPath(); x.moveTo(a + dx, b + dy); x.lineTo(a + dx, b + c + dy); x.stroke(); x.beginPath(); x.arc(a + dx, b + c + dy, r * k, 0, 7); x.fill(); } };
  traza(3, 8, 1, 'rgba(50,2,12,.28)'); traza(0, 0, 1, '#E98A08'); traza(-1, -2, .74, '#FFB51F'); traza(-3, -4, .2, 'rgba(255,240,200,.85)'); x.restore(); }

class Queso {
  constructor(cv, o) { Object.assign(this, { cv, x: cv.getContext('2d'), t: 0, ap: 0, ve: false, gr: 20, on: 4.2, fa: 1, y: 14, sem: 7, tipo: 'capa', largo: .92 }, o); this.B = new Float32Array(4); this.D = new Float32Array(N * 4); this.g = []; this.mide(); }
  mide() { const W = this.W = this.cv.clientWidth, H = this.H = this.cv.clientHeight; if (!W || !H) return; this.s = Math.min(devicePixelRatio || 1, this.tipo === 'recto' && W < 700 ? 3 : 2) * Queso.cal; this.cv.width = Math.round(W * this.s); this.cv.height = Math.round(H * this.s); this.fa = this.sem;
    const r = azar(this.sem * 7919), ant = this.g; this.g = [];
    if (this.tipo === 'foto') { this.g = [0, 1].map(i => ant[i] || { l: 0, v: 0 }); return; }
    if (this.tipo === 'barra') { [[.17, 9, 4.6], [.3, 22, 5.4], [.43, 6, 4.2], [.63, 15, 5], [.76, 27, 5.8], [.9, 8, 4.4]].forEach(([x, l, a], i) => this.g.push({ x: x * W, L: l, r: a, k: 90 + i * 9, l: ant[i]?.l || 0, v: 0, f: i })); return; }
    if (this.tipo === 'recto') { /* chorreras: cortas, medianas y largas en desorden, con claros; las largas llevan la gota más pesada */
      const e = this.esc = W < 700 || ALTO.v < 561 ? 1 : 1.4, sec = this.cv.closest('section,footer'), aba = this.cv.matches('.arriba') ? sec : visibleDebajo(sec), y0 = this.cv.getBoundingClientRect().top,
        topes = aba ? $$('h2,p,.bt,.sello-b', aba).map(t => t.getBoundingClientRect()).filter(t => t.width && t.top - y0 < H + 20 && t.bottom > y0) : []; /* ninguna gota llega a un texto, un botón o un sello */
      const an = e * Math.max(1, W / 1500), mx = H - 14 * e; let x = (6 + r() * 34) * an, i = 0, saco = [], ul = 0; this.pelo = 6 * e;
      while (x < W + 8 && i < N) { if (!saco.length) { saco = [2, 0, 1, 0, 3, 1, 0]; for (let j = 6; j; j--) { const k = r() * (j + 1) | 0; [saco[j], saco[k]] = [saco[k], saco[j]]; } } let c = saco.pop(); if (c === 3) { x += (34 + r() * 40) * an; continue; } if (c === 2 && ul === 2) c = 0; ul = c;
        const R = [3.4 + r() * 3.2, 3.8 + r() * 3, 5 + r() * 3][c] * e, tope = Math.min(mx, ...topes.filter(t => x + R > t.left - 6 && x - R < t.right + 6).map(t => t.top - y0 - 10)), L = Math.min(tope - R * 1.15, (this.corto || 1) * [1 + r() * 16, 22 + r() * 22, 48 + r() * 40][c] * e); this.g.push({ x, L, r: R, c: [.8, .62, .5][c] + r() * .1, k: 3.2 + r() * 5, es: r() * .9 + c * .15, l: ant[i]?.l ?? -R * 1.6, v: 0, f: r() * 6 }); x += (r() < .28 ? 13 + r() * 7 : 27 + r() * 44) * an; i++; } return; }
    const paso = Math.max(W < 700 ? 30 : 52, W / 17), esc = W < 700 ? .8 : 1.12; let x = paso * (.3 + r() * .5), i = 0;
    while (x < W + 6 && i < N) { const gordo = i % 4 === 1 ? 1 : i % 4 === 3 ? .5 : .16, L = this.H * this.largo * (gordo * (.52 + r() * .3)) * .82; this.g.push({ x, L, r: (9 + r() * 5 + gordo * 5) * esc * (this.fino || 1), k: 52 + r() * 46, l: ant[i]?.l || 0, v: 0, f: r() * 6 }); x += paso * (.95 + r() * .75) + gordo * 9; i++; } }
  paso(dt, vel, T) { if (!this.W) return; this.ap += (1 - this.ap) * (1 - Math.exp(-dt * (this.rap || 1.9))); if (quieto) this.ap = 1; const e = lim(vel * .42, -.55, .75), D = this.D; if (this.tipo === 'foto') return ARMADO.chorros(this, dt, T); D.fill(0);
    if (this.tipo === 'recto') { if (this.ap < .04 && this.t > .5) { this.t = 0; this.g.forEach(g => { g.l = -g.r * 1.6; g.v = 0; }); } this.t += dt; this.pel = this.pelo * (1 - 2.2 * (1 - this.ap)); this.g.forEach((g, i) => { const ob = quieto ? g.L * (this.sube || 1) : this.t < g.es ? -g.r * 1.6 : g.L * (this.sube || 1) * (1 + e * .10 + .018 * Math.sin(T * .5 + g.f)); const k = g.k * (this.vivo || 1); g.v += ((ob - g.l) * k - g.v * 2.1 * Math.sqrt(k)) * dt; g.l = quieto ? ob : Math.min(g.l + g.v * dt, this.H - g.r - 8); D.set([g.x, g.l, g.r, g.c], i * 4); }); return; }
    if (this.tipo === 'barra') { const m = 10 + this.gr, fin = m + (this.W - 38 - this.gr * 2) * this.niv; this.B.set([m, this.y, Math.max(m, fin), this.y]); if (this.niv < .004) this.B[0] = this.B[2] = -80; this.g.forEach((g, i) => { const hay = g.x < fin - 3, ob = hay ? g.L * (1 + .12 * Math.sin(T * .9 + g.f)) : 0; g.v += ((ob - g.l) * g.k - g.v * 8) * dt; g.l = quieto ? ob : lim(g.l + g.v * dt, 0, 34); if (hay || g.l > 1) D.set([Math.min(g.x, fin), this.y + 4, g.l, g.r * lim(g.l / 6)], i * 4); }); return; }
    this.B.set([-60, this.y, this.W + 60, this.y]); this.g.forEach((g, i) => { const mx = this.H - this.y - g.r - 14, ob = g.L * this.ap * (1 + e) * (1 + .05 * Math.sin(T * .7 + g.f)); g.v += ((ob - g.l) * g.k - g.v * 7.5) * dt; g.l = quieto ? ob : g.l + g.v * dt; if (g.l > mx) { g.l = mx; g.v *= -.2; } if (g.l < 0) { g.l = 0; g.v = 0; } D.set([g.x, this.y + 3, g.l, g.r], i * 4); }); }
  pinta() { if (!this.W) return; if (!GL || !GL(this, this.x, this.cv.width, this.cv.height, this.s)) plano(this, this.x, this.cv.width, this.cv.height, this.s); }
}
Queso.cal = 1;
const quesos = new Set(), ojo = new IntersectionObserver(es => es.forEach(e => e.target.q.ve = e.isIntersecting));
const capa = (cv, o) => { const q = cv.q = new Queso(cv, o); quesos.add(q); ojo.observe(cv); return q; };

/* ================= contenido ================= */
$$('[data-ico]').forEach(x => x.outerHTML = I(x.dataset.ico));
const flor = (() => { let d = ''; const n = 18; for (let i = 0; i <= n * 8; i++) { const a = i / (n * 8) * Math.PI * 2, r = 47 + 2.6 * Math.cos(a * n); d += `${i ? 'L' : 'M'}${(50 + r * Math.cos(a)).toFixed(2)} ${(50 + r * Math.sin(a)).toFixed(2)}`; } return d + 'Z'; })();
$$('[data-sello]').forEach(x => { const [a, b] = x.dataset.sello.split('|'); x.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${flor}"/></svg><span>${a}<b data-v="${x.dataset.sv}">${b}</b></span>`; });
/* a: lo que la base anuncia hoy; mientras carga, los textos de siempre. Cada promoción sale solo si existe */
function cinta(a = { envio: 'desde $60.000', dos: 'hoy de 6 a 10 p. m.', regalo: { nombre: 'Papas Parisina', t: 'desde $80.000' } }) { const L = [['Hazlo combo', '+<span data-v="combo">$10.000</span>', 'costeno-s'], ['Dúo OUI', '<span data-v="duo">$89.000</span>', 'crispy-s'], a.envio && ['Domicilio gratis', a.envio, 'bacon-s'], ['El parche', '<span data-v="parche">$149.000</span>', 'costeno-s'], a.dos && ['2x1 en Chiqui', a.dos, 'crispy-s'], a.regalo && [OUI.esc(a.regalo.nombre) + ' de regalo', a.regalo.t, 'bacon-s']].filter(Boolean), u = h => `<ul ${h}>${L.map(([a, b, c]) => `<li>${a}<b>${b}</b><img src="${img(c)}" alt="" loading="lazy" decoding="async"></li>`).join('')}</ul>`; $('[data-cinta]').innerHTML = u('') + u('aria-hidden="true"'); }
cinta();


/* ================= los ocho OUI ================= */
const zona = $('[data-oui]'); let pila = null, aban = null;
const info = p => { const x = p.pica ? I('flame') + 'Pica' : p.veg ? I('leaf') + 'Vegetariano' : ''; return `<p class="pan-d">${p.d}${x ? `. <b>${x}</b>` : p.promo ? `<span data-2x1>. <b>${p.promo}</b></span>` : ''}</p>`; };
/* ================= nombres detrás del plato: el taco tapa solo el pie de la última línea =================
   Se calcula con los píxeles de las letras y del borde real de cada foto: sirve con cualquier recorte. */
/* TOPE: hasta dónde puede subir el taco, en parte del alto del dibujo, cuando la regla general (PIE) no sirve:
   Costeño (el rabo de la C baja más que la palabra), Sugar y Veggie (la g tapada se lee como a) */
const PIE = .155, TOPE = { costeno: .755, crispy: .9, chiqui: .9, europeo: .9, porky: .745, sugar: .905, veggie: .91 }, LINEA2 = { bacon: .585 }, PERFIL = {};
const midiendo = {};
function perfil(n) { return midiendo[n] ||= new Promise(ok => { const im = new Image(); im.onload = () => { const w = 300, h = Math.round(w * im.naturalHeight / im.naturalWidth), c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, w, h); let a; try { a = x.getImageData(0, 0, w, h).data; } catch { return ok(); } const si = (i, j) => a[(j * w + i) * 4 + 3] > 110, alto = new Array(w).fill(Infinity); let vacio = h; for (let i = 0; i < w; i++) for (let j = 0; j < h - 1; j++) if (si(i, j) && si(i, j + 1)) { alto[i] = j; vacio = Math.min(vacio, j); break; } PERFIL[n] = { w, h, si, alto, vacio }; ok(); }; im.onerror = () => ok(); im.src = img(n); }); }
/* rectángulo sin transformaciones, dentro de su antepasado */
const caja = (e, en) => { let x = 0, y = 0; for (let n = e; n && n !== en; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; } return { x, y, w: e.offsetWidth, h: e.offsetHeight }; };
/* las letras dentro de su caja (máscara contain, centrada) */
const tinta = (c, m) => { const s = Math.min(c.w / m.w, c.h / m.h); return { x: c.x + (c.w - m.w * s) / 2, y: c.y + (c.h - m.h * s) / 2, w: m.w * s, h: m.h * s }; };
/* la foto dentro de su etiqueta img (abajo y centrada) */
const foto = (i, t, en) => { const c = caja(i, en), f = getComputedStyle(i).objectFit, s = f === 'contain' ? Math.min(c.w / t.w, c.h / t.h) : f === 'cover' ? Math.max(c.w / t.w, c.h / t.h) : c.w / t.w; return { x: c.x + (c.w - t.w * s) / 2, y: c.y + c.h - t.h * s, w: t.w * s, h: t.h * s }; };
/* cuánto hay que bajar el taco (o subir el nombre) para que tape justo PIE de la última línea */
function sobra(id, n, f, t = PERFIL[id]) { const m = PERFIL['t-' + id]; if (!m || !t) return 0; const k = n.w / m.w, q = f.w / t.w, tope = Math.floor(m.h * (TOPE[id] || 1 - PIE * (1 - (LINEA2[id] || 0)))); let d = -Infinity;
  for (let i = 0; i < m.w; i++) { const c = Math.floor((n.x + (i + .5) * k - f.x) / q); if (c < 0 || c >= t.w || t.alto[c] === Infinity) continue; for (let j = tope - 1; j >= 0; j--) if (m.si(i, j)) { d = Math.max(d, n.y + (j + 1) * k - (f.y + t.alto[c] * q)); break; } }
  return d === -Infinity ? 0 : d; }
/* fotos con aire transparente arriba: se quita, para que la caja empiece donde empieza el taco */
function ajustada(id, i, enCaja) { const t = PERFIL[id]; if (!t) return 1150 / 870; const r = t.w / (t.h - t.vacio); if (t.vacio / t.h > .012) { i.style.objectFit = 'cover'; i.style.objectPosition = '50% 100%'; if (!enCaja) i.style.aspectRatio = r; } else if (!enCaja) i.style.aspectRatio = ''; return r; }
function encajaPila() { $$('.pan', zona).forEach(pan => { const id = pan.className.match(/p-(\w+)/)[1], h = $('h3', pan), let_ = $('.o-let', pan), b = $('.pan-t', pan), tc = $('.tc', b), i = $('img', tc), en = $('.pan-in', pan); if (!PERFIL[id]) return;
  const acostado = matchMedia('(min-width:480px) and (max-height:560px) and (orientation:landscape)').matches, r = ajustada(id, i, true); tc.style.aspectRatio = r; let_.style.translate = b.style.marginTop = b.style.flexBasis = b.style.height = tc.style.height = tc.style.width = '';
  const mide = () => sobra(id, tinta(caja(let_, en), PERFIL['t-' + id]), foto(i, PERFIL[id], en));
  if (acostado) { let alto = b.offsetHeight; for (let k = 0; k < 8; k++) { const y = -mide(), min = -caja(let_, en).y + 2; if (y >= min) { let_.style.translate = `0 ${y}px`; break; } alto -= min - y + 2; b.style.height = alto + 'px'; } return; }
  b.style.flexBasis = Math.min(en.clientWidth - parseFloat(getComputedStyle(en).paddingLeft) * 2, 640) / r + 'px';
  for (let k = 0; k < 8; k++) { const d = mide(); if (Math.abs(d) < .6) break; b.style.marginTop = parseFloat(getComputedStyle(b).marginTop) + d + 'px'; } }); }
/* La ficha se calcula completa en los dos estados. Solo: el taco tapa el pie del nombre. Combo: el grupo (taco, papas y
   Coca-Cola sobre la misma mesa) queda centrado en alto y el nombre pasa detrás del taco, sin llegar nunca a la botella. */
const COMBO = { es: .7, izq: -.06, pie: .0144, coca: .355 };
function encajaFicha() { const e = $('.fi-e', fi); if (!e || fi.hidden || !fi.id_ || !PERFIL[fi.id_] || !PERFIL['t-' + fi.id_]) return; const id = fi.id_, n = $('.o-let', e), tc = $('.tc', e), i = $('img', tc), X = $('.fi-x', fi), P = PERFIL[id], T = PERFIL['t-' + id]; ajustada(id, i);
  tc.style.width = tc.style.marginLeft = n.style.top = ''; ['--sue', '--tx', '--ty', '--es', '--lx', '--ly', '--le', '--ps'].forEach(v => e.style.removeProperty(v));
  const xb = X.offsetLeft - e.getBoundingClientRect().left, techo = der => der > xb - 4 && xb < e.clientWidth ? 66 : 14, w0 = tc.offsetWidth, ml = parseFloat(getComputedStyle(tc).marginLeft) / w0; let ancho = w0, y = 0;
  for (let k = 0; k < 10; k++) { const nc = caja(n, e); nc.x -= nc.w / 2; const t = tinta(nc, T); y = nc.y - sobra(id, t, foto(i, P, e)); const min = techo(t.x + t.w) - (t.y - nc.y);
    if (y >= min - .5) break; ancho -= (min - y) * 1.3 + 2; tc.style.width = ancho + 'px'; tc.style.marginLeft = ancho * ml + 'px'; }
  n.style.top = y + 'px';
  /* combo */
  const H = e.clientHeight, W = e.clientWidth, s = $('.fi-s', e), c = $('.fi-c', e); if (!s || !c) return; const u = s.offsetWidth / 1.5, b = caja(tc, e), f0 = foto(i, P, e), es = COMBO.es * w0 / ancho, izq = W / 2 + ml * w0 + COMBO.izq * w0, sue0 = H - (s.offsetTop + s.offsetHeight);
  const nc = caja(n, e); nc.x -= nc.w / 2; const t = tinta(nc, T), R = W / 2 + u * COMBO.coca - 6, Lm = Math.max(14, izq - u * .1); let le = Math.min(1, (R - Lm) / t.w), sue = sue0, yy = 0;
  for (let k = 0; k < 6; k++) { const pie = H - sue - COMBO.pie * u, f = { x: izq + (f0.x - b.x) * es, y: pie - (b.y + b.h - f0.y) * es, w: f0.w * es, h: f0.h * es }, cx = (Lm + R) / 2, tt = { x: cx - t.w * le / 2, y: 0, w: t.w * le, h: t.h * le }; yy = -sobra(id, tt, f); const min = techo(tt.x + tt.w);
    if (k === 0) { const aire = yy - min; if (aire > 0) { sue = sue0 + aire * .4; continue; } } if (yy >= min - .5) break; if (sue > 8) sue = Math.max(8, sue - (min - yy)); else le *= .93; }
  /* con un taco bajito, las papas se achican lo justo para no subirse a las letras */
  const pp = $('.fi-p', e), PP = PERFIL['papas-parisina-corte']; if (pp && PP) { const pb = caja(pp, e), piso = H - sue - .075 * u; let ps = 1; for (let k = 0; k < 6; k++) { const q = { x: pb.x + pb.w * (1 - ps) / 2, y: piso - pb.h * ps, w: pb.w * ps, h: pb.h * ps }, d = sobra(id, { x: (Lm + R) / 2 - t.w * le / 2, y: yy, w: t.w * le, h: t.h * le }, q, PP); if (d < .6 || ps < .8) break; ps -= d / pb.h; } e.style.setProperty('--ps', Math.max(.78, ps)); }
  const pon = (v, x) => e.style.setProperty(v, x + 'px'), cx = (Lm + R) / 2; pon('--sue', sue); e.style.setProperty('--es', es); pon('--tx', izq - b.x - .4 * ancho * (1 - es)); pon('--ty', H - sue - COMBO.pie * u - (b.y + b.h));
  e.style.setProperty('--le', le); pon('--lx', cx - (nc.x + nc.w / 2) - ((t.x + t.w / 2) - (nc.x + nc.w / 2)) * le); pon('--ly', yy - (t.y - nc.y) * le - y); }
/* las fotos de los OUI se miden cuando la sección se acerca (o al abrir una ficha), no al entrar */
const PERFILES = new Promise(ok => cerca(zona, () => Promise.all(ouis.flatMap(p => [perfil(p.id), perfil('t-' + p.id)])).then(ok), 1.2, 350));
function encaja() { if (pila || zona.classList.contains('quieta')) encajaPila(); if (aban) { mideAban(); aban.viva = true; } encajaFicha(); }

function montaOui() {
  pila = aban = null; zona.className = 'oui-r';
  if (!pc.matches || quieto) { zona.classList.add(quieto ? 'quieta' : 'pila');
    zona.innerHTML = `<div class="fijo">${ouis.map((p, i) => `<article class="pan p-${p.id} ${tono(p.id)}" data-prod><div class="pan-in"><h3>${letra(p.id)}</h3><button class="pan-t" data-ficha="${p.id}" aria-label="Ver ${p.n}">${taco(p.id)}</button>${info(p)}<div class="pide"><button class="lk" data-ficha="${p.id}">Personalizar</button><button class="bt" data-add="${p.id}" aria-label="Agregar ${p.n}, ${cop(p.p)}"><span>Agregar</span><b data-v="${p.id}">${cop(p.p)}</b></button></div></div></article>`).join('')}</div>`;
    if (!quieto) pila = { q: 0, act: -1, l: $$('.pan', zona).map(e => ({ e, i: $('.pan-in', e), t: $('.tc', e), h: $('.o-let', e) })) };
  } else {
    zona.innerHTML = `<div class="abanico">${ouis.map(p => `<div class="col ${tono(p.id)}"></div>`).join('')}${ouis.map(p => `<article class="con ${tono(p.id)}" data-prod><div class="lv">${letra(p.id)}</div><h3 class="lh">${letra(p.id)}</h3><button class="con-t" data-abre="${p.id}" aria-label="Ver ${p.n}, ${cop(p.p)}">${taco(p.id)}</button><div class="con-i">${info(p)}<div class="pide"><button class="lk" data-ficha="${p.id}">Personalizar</button><button class="bt" data-add="${p.id}" aria-label="Agregar ${p.n}, ${cop(p.p)}"><span>Agregar</span><b data-v="${p.id}">${cop(p.p)}</b></button></div></div></article>`).join('')}</div>`;
    const s = $('.abanico', zona), C = $$('.col', s), O = $$('.con', s); aban = { s, act: 0, ojo: true, l: C.map((c, i) => ({ c, o: O[i], lv: $('.lv', O[i]), lh: $('.lh', O[i]), tc: $('.tc', O[i]), ci: $('.con-i', O[i]), x: null, vx: 0, k: i ? 0 : 1, vk: 0 })) }; mideAban(); activa(0);
    const donde = e => { const r = s.getBoundingClientRect(), x = e.clientX - r.left + (e.clientY - r.top - r.height / 2) * .158; let j = 0; aban.l.forEach((l, i) => { if (i && x >= l.x) j = i; }); return j; };
    s.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !e.target.closest('.con-i')) activa(donde(e)); });
    s.addEventListener('click', e => { if (e.target.closest('button')) return; const j = donde(e); j === aban.act && !e.target.closest('.con-i') ? OUI.ficha(ouis[j].id) : activa(j); });
    $$('.con-t', s).forEach((b, i) => { b.addEventListener('focus', () => activa(i)); b.addEventListener('click', () => OUI.ficha(ouis[i].id)); });
  }
}
function mideAban() { const a = aban, W = a.W = a.s.clientWidth, H = a.H = a.s.clientHeight; a.wA = Math.min(W * .37, 640); a.wC = (W - a.wA - 96) / 7; a.T = Math.min(a.wA * 1.08, H * .7); const sl = y => -(y - H / 2) * .158; a.sl = sl;
  a.l.forEach((l, i) => { const p = ouis[i], L = Math.min(H * .4, a.wC * .8 * p.r), al = L / p.r, cy = H * .33, V = l.lv.firstChild, U = l.lh.firstChild, w = Math.min(a.wA * .84, H * .215 * p.r), hy = H * .05, uh = w / p.r; V.style.width = L + 'px'; V.style.left = -L / 2 + 'px'; V.style.top = -al / 2 + 'px'; l.lv.style.cssText = `position:absolute;top:0;left:0;width:0;height:0`; l.lvb = `translate(${a.wC / 2 + sl(cy)}px,${cy}px) rotate(-81deg)`; U.style.width = w + 'px'; U.style.left = -w / 2 + 'px'; U.style.top = '0'; l.lh.style.cssText = 'position:absolute;top:0;left:0;width:0'; l.lhb = [a.wA / 2 + sl(hy + uh / 2), hy];
    const r = ajustada(p.id, $('img', l.tc)); let T = a.T, th = T / r, ny = hy;
    if (PERFIL[p.id]) for (let k = 0; k < 14; k++) { const yb = H * .765, n = { x: a.wA / 2 + sl(ny + uh / 2) - w / 2, y: ny, w, h: uh }, f = { x: a.wA / 2 + sl(yb - th / 2) - T / 2, y: yb - T * PERFIL[p.id].h / PERFIL[p.id].w, w: T, h: T * PERFIL[p.id].h / PERFIL[p.id].w }, d = sobra(p.id, tinta(n, PERFIL['t-' + p.id]), f); ny -= d; if (ny < 10) { T -= (10 - ny) * r + 2; th = T / r; ny = 10; } else if (Math.abs(d) < .6) break; }
    l.lhb = [a.wA / 2 + sl(ny + uh / 2), ny]; l.T = T; l.tc.style.width = T + 'px'; l.tc.style.left = -T / 2 + 'px'; l.th = th; l.tc.style.top = -l.th + 'px'; l.ci.style.width = a.wA * .92 + 'px'; l.ci.style.left = a.wA * .04 + sl(H * .88) + 'px'; }); a.viva = true; }
function activa(i) { if (aban.act === i && aban.hecho) return; aban.act = i; aban.hecho = aban.viva = true; aban.l.forEach((l, j) => { l.o.classList.toggle('act', j === i); l.o.style.zIndex = j === i ? 9 : 1; }); }
function pasoAban(dt) { const a = aban; if (!a.viva) return; let mov = 0; const mu = (x, v, o) => { v += ((o - x) * 190 - v * 25) * dt; return [x + v * dt, v]; };
  a.l.forEach((l, i) => { const ox = 50 + i * a.wC + (i > a.act ? a.wA - a.wC : 0), ok = i === a.act ? 1 : 0; if (l.x === null) l.x = ox; [l.x, l.vx] = mu(l.x, l.vx, ox); [l.k, l.vk] = mu(l.k, l.vk, ok); mov += Math.abs(ox - l.x) + Math.abs(l.vx) * .1 + Math.abs(ok - l.k) * 50; });
  if (mov < .4) { a.viva = false; a.l.forEach((l, i) => { l.x = 50 + i * a.wC + (i > a.act ? a.wA - a.wC : 0); l.vx = l.vk = 0; l.k = i === a.act ? 1 : 0; }); }
  a.l.forEach((l, i) => { const w = (i < 7 ? a.l[i + 1].x : a.W - 46) - l.x, k = l.k, e0 = a.wC * 1.2 / l.T, y = a.H * (.93 - .165 * k), th = l.th * (e0 + (1 - e0) * k); l.c.style.transform = `translateX(${l.x - (i ? 0 : 220)}px) skewX(-9deg)`; l.o.style.transform = `translateX(${l.x}px)`; l.tc.style.transform = `translate(${w / 2 + a.sl(y - th / 2)}px,${y}px) scale(${e0 + (1 - e0) * k}) rotate(${(1 - k) * -5}deg)`;
    l.lv.style.transform = l.lvb; l.lv.style.opacity = lim(1 - k * 2.4); l.lh.style.transform = `translate(${l.lhb[0] + (1 - k) * 60}px,${l.lhb[1]}px)`; l.lh.style.opacity = lim(k * 1.8 - .8); l.ci.style.opacity = lim(k * 2.5 - 1.5); l.ci.style.transform = `translateY(${(1 - k) * 22}px)`; }); }
/* cada plato entra resbalando y girando un poco; su tamaño no cambia nunca */
function pasoPila(dt, y) { const p = pila, r = p.top, paso = ALTO.v * .265, q = lim((y - r) / paso, 0, 7); if (y < r - ALTO.v * 1.4 || y > r + p.alto + 200) { if (p.q === q) return; p.q = q; } p.q += (q - p.q) * (1 - Math.exp(-dt * 16)); if (Math.abs(q - p.q) < .0008) p.q = q; 
  /* con la barra del navegador recogida sobra alto abajo: el contenido baja la mitad, sin cambiar de tamaño */
  const so = lim(innerHeight - ALTO.v, 0, 160) / 2; p.so = p.so === undefined ? so : p.so + (so - p.so) * (1 - Math.exp(-dt * 7)); if (Math.abs(so - p.so) < .2) p.so = so;
  if (p.ult === p.q && p.sou === p.so) return; p.ult = p.q; p.sou = p.so;
  const ent = p.l.map((_, i) => i ? suave(lim((p.q - i + 1 - .1) / .8)) : 1), act = ent.reduce((a, e, i) => e > .5 ? i : a, 0);
  p.l.forEach((l, i) => { const e = ent[i], s = ent[i + 1] || 0; l.e.style.visibility = Math.abs(i - p.q) > 1.6 ? 'hidden' : 'visible'; l.e.style.transform = `translateY(${(1 - e) * 104}%)`; l.i.style.transform = `translateY(${-s * 9}%) translateY(${p.so}px)`; l.t.style.transform = `translateY(${(1 - e) * 36}px) rotate(${(1 - e) * 8}deg)`; l.h.style.transform = `translateX(${(1 - e) * 26}%)`; if (act !== p.act) l.e.inert = i !== act; }); p.act = act; }

/* ================= barra de regalos en queso ================= */
const barras = new Map(); let nivel = 0;
function vistebarras() { const c = OUI.cuenta(); nivel = c.metas.length ? Math.min(1, c.neto / Math.max(...c.metas.map(m => m.valor))) : 0; $$('.o-riel').forEach(r => { const k = r.closest('.o-panel') ? 'panel' : 'pag'; let q = barras.get(k); if (!q) { const cv = document.createElement('canvas'); cv.setAttribute('aria-hidden', 'true'); r.append(cv); q = capa(cv, { tipo: 'barra', tono: 1, gr: 10, on: 0, y: 22, niv: 0 }); barras.set(k, q); } if (q.cv.parentNode !== r) r.append(q.cv); r.classList.add('q'); if (q.W !== q.cv.clientWidth) q.mide(); }); }

/* ================= agregado: baja una ola de queso ================= */
const to = $('#toast'), tq = capa($('canvas', to), { tono: 1, gr: 31, y: -70, on: 1.6, sem: 51, largo: .36, fino: .72 }); let tT = 0, tOb = -70, tV = 0; ojo.unobserve(tq.cv); tq.ve = false;
function avisa(p) { to.style.top = Math.max(0, $('#barra').getBoundingClientRect().bottom - 1) + 'px'; $('p', to).textContent = `${p.n}, agregado`; if (!to.classList.contains('ve')) { tq.y = quieto ? 21 : -70; tV = 0; tq.g.forEach(g => { g.l = g.v = 0; }); tq.ap = .2; } to.classList.add('ve', 'txt'); tq.ve = true; tq.rap = 5; tOb = 21; clearTimeout(tT); tT = setTimeout(() => { to.classList.remove('txt'); tOb = -110; if (quieto) { to.classList.remove('ve'); tq.ve = false; } }, 1900); }
function pasoToast(dt) { if (!tq.ve || quieto) return; tV += ((tOb - tq.y) * 120 - tV * 17) * dt; tq.y += tV * dt; if (tOb < 0) { tq.ap = Math.max(0, tq.ap - dt * 6); if (tq.y < -95) { to.classList.remove('ve'); tq.ve = false; } } }

/* ================= ficha ================= */
const fi = $('#ficha'); let foco, tF; const fuera = v => $$('main,.barra,.aviso,.pie,.pulgar').forEach(x => x.inert = v);
document.addEventListener('oui:ficha', e => { const p = de(e.detail.id); foco = document.activeElement; clearTimeout(tF); fi.hidden = false; fi.setAttribute('aria-label', p.n);
  fi.innerHTML = `<div class="fi-e ${tono(p.id)}" data-prod>${taco(p.id, p.n)}${letra(p.id)}<i class="fi-s"></i><img class="fi-p" src="${img('papas-parisina-corte')}" alt=""><img class="fi-c" src="${img('coca')}" alt=""><canvas class="queso" aria-hidden="true"></canvas></div><div class="fi-o"><p><b>${p.n}</b>${p.d}. Con papas a la francesa y salsa queso fondu.</p><div data-opciones></div></div><div class="fi-b" data-compra data-prod></div><button class="fi-x" data-cierra aria-label="Cerrar">${I('x')}</button>`;
  $$('canvas', fi).forEach(c => { if (getComputedStyle(c).display !== 'none') fi.q = capa(c, { tipo: 'recto', sem: 61 }); }); fi.scrollTop = 0; fi.classList.toggle('con-combo', e.detail.combo); fi.id_ = p.cat === 'oui' ? p.id : null; encajaFicha(); if (fi.id_) Promise.all([perfil('papas-parisina-corte'), perfil(p.id), perfil('t-' + p.id)]).then(encajaFicha); void fi.offsetWidth; fi.classList.add('ab'); fuera(true); $('.fi-x', fi).focus({ preventScroll: true }); });
document.addEventListener('oui:opciones', e => { fi.classList.toggle('con-combo', e.detail.combo); encajaFicha(); });
document.addEventListener('oui:cierra', () => { fi.classList.remove('ab'); fuera(false); foco?.isConnected && foco.focus({ preventScroll: true }); tF = setTimeout(() => { fi.hidden = true; if (fi.q) quesos.delete(fi.q); fi.innerHTML = ''; }, quieto ? 0 : 480); });
document.addEventListener('oui:agregado', e => avisa(e.detail)); document.addEventListener('oui:cambio', vistebarras);
let hq; document.addEventListener('oui:panel', e => { if (!e.detail) { if (hq) hq.ap = 0; return; } const h = $('.o-panel .o-hd'); if (!hq) { const c = document.createElement('canvas'); c.setAttribute('aria-hidden', 'true'); h.append(c); hq = capa(c, { tipo: 'recto', sem: 71, corto: .6, rap: 3, vivo: 5 }); hq.cv.style.zIndex = 2; } h.append(hq.cv); if (hq.W !== hq.cv.clientWidth) hq.mide(); recoge($('.o-panel .o-cu')); vistebarras(); });
/* al desplazar el pedido, el queso se recoge: ninguna gota tapa un texto */
function recoge(c) { if (!hq || !c) return; const s = c.scrollTop > 6 ? .16 : 1; if (s === hq.sube) return; hq.sube = s; if (quieto) { hq.paso(0, 0, 0); hq.pinta(); } }
document.addEventListener('scroll', e => { if (e.target.classList?.contains('o-cu')) recoge(e.target); }, { capture: true, passive: true });
document.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if ('dos' in b.dataset) { OUI.sumar('chiqui'); OUI.refresca(); $('p', to).textContent = 'Dos Chiqui, agregados'; } if ('armar' in b.dataset) { OUI.ficha('costeno'); $('[data-combo]', fi).click(); } });

/* ================= un solo reloj ================= */
let lento = 16, bajo = 0, luz = 1, firme = 0, sy = scrollY, vel = 0, ta = performance.now(), par = 0; const hero = $('[data-hero]'), pul = $('#pulgar'), her = $('#inicio'); let eA;
function medidas() { const t = e => e.getBoundingClientRect().top + scrollY; eA = her.offsetHeight; LAMPARA.mide(); ARMADO.mide(); if (pila) { pila.top = t(zona); pila.alto = zona.offsetHeight; } }
/* el botón de pulgar se aparta cuando la sección ya trae su propio botón, y en la carta, donde cada plato tiene el suyo */
const propios = $$('.combo,.dosx,.oui-r,.duo,.parche,.carta');
function hayBoton() { const h = innerHeight; return propios.some(e => { const r = e.getBoundingClientRect(); /* el 2x1 es rojo como el botón: se aparta antes de tocarlo */ return r.top < h * (e.matches('.dosx') ? .9 : .7) && r.bottom > h * .4; }); }
function reloj(ahora) { const dt = Math.min(.05, Math.max(0, (ahora - ta) / 1000)) || .016; /* el primer cuadro puede traer una hora anterior al arranque */ ta = ahora; const y = scrollY, d = y - sy; sy = y; vel += (lim(d / (dt * 1000), -6, 6) - vel) * (1 - Math.exp(-dt * 11)); par++;
  if ((d || par < 3) && !quieto && y < eA * 1.2 && LAMPARA.estado.roto) hero.style.transform = `translateY(${y * .05}px) rotate(${Math.min(2.4, y * .004)}deg)`;
  if (par % 10 === 0) pul.classList.toggle('ve', y > eA * .62 && !hayBoton());
  LAMPARA.paso(dt, ahora / 1000, vel); ARMADO.paso(dt, y); if (pila) pasoPila(dt, y); if (aban) pasoAban(dt); pasoToast(dt); if (barras.size) barras.forEach(q => { q.niv += (nivel - q.niv) * (1 - Math.exp(-dt * 4.2)); if (quieto) q.niv = nivel; });
  /* si el equipo no da abasto, el queso baja de resolución antes que de fluidez */
  if (ahora > 1500 && document.visibilityState === 'visible') { lento += ((ahora - (reloj.a || ahora)) - lento) * .06; reloj.a = ahora; if (lento < 21) firme = ahora; if (LAMPARA.visible && luz > .5 && ahora > 4000 && ahora - firme > 1200 && ahora - bajo > 1500) { bajo = ahora; LAMPARA.calidad(luz -= .16); } else if (lento > 30 && Queso.cal > .5 && ahora - bajo > 900) { bajo = ahora; Queso.cal = Queso.cal > .8 ? .7 : .5; quesos.forEach(q => q.mide()); } }
  const mueve = Math.abs(vel) > .02; quesos.forEach(q => { if (!q.ve) return; const s = q === tq || q === hq || q === fi.q ? 0 : vel; q.paso(dt / 2, s, ahora / 1000); q.paso(dt / 2, s, ahora / 1000); if (mueve || q.ap < .97 || q === tq || q.tipo === 'barra' || par % 2) q.pinta(); });
  reloj.n = (reloj.n || 0) + 1;
  if (!quieto || par < 40 || true) requestAnimationFrame(reloj); }
const bordes = $$('[data-queso]').map(c => capa(c, { tipo: 'recto', sem: +c.dataset.queso })); addEventListener('load', () => document.fonts.ready.then(() => bordes.forEach(q => q.mide())));
/* en un marco aislado el observador puede quedarse mudo: entonces todo el queso se mueve siempre */
setTimeout(() => { const v = [...quesos].filter(q => q !== tq); if (scrollY < 60 && !v.some(q => q.ve)) { ojo.disconnect(); v.forEach(q => q.ve = true); } }, 1500);
ARMADO.queso(capa($('.queso-c'), { tipo: 'foto', tono: 1, sem: 5 }));
/* al esconder o mostrar el 2x1 cambian las alturas */
document.addEventListener('oui:avisos', e => { cinta(e.detail); bordes.forEach(q => q.mide()); medidas(); if (pila) pila.ult = -1; });
montaOui(); OUI.refresca(); vistebarras(); medidas(); requestAnimationFrame(reloj);
let anc = innerWidth, tR; addEventListener('resize', () => { clearTimeout(tR); tR = setTimeout(() => { if (!ALTO.mira()) return; /* la barra del navegador que sale o se recoge no mueve nada */ if (innerWidth !== anc) { anc = innerWidth; quesos.forEach(q => q.mide()); } encaja(); medidas(); if (pila) pila.ult = -1; }, 120); });
pc.addEventListener('change', () => { montaOui(); OUI.refresca(); encaja(); medidas(); }); addEventListener('load', () => { encaja(); medidas(); }); PERFILES.then(() => { encaja(); medidas(); }); document.fonts.ready.then(medidas);
/* las fotos grandes se decodifican antes de verse */
$$('.combo,.dosx,.oui,.duo,.parche').forEach(s => cerca(s, async () => { for (const i of $$('img', s)) { i.loading = 'eager'; try { await i.decode(); } catch { /* llega después */ } } }, 1, 350));
OUI.inicia();
window.PLANCHA = { lampara: a => LAMPARA.fija(a), armado: v => ARMADO.fija(v), get cuadros() { return reloj.n; }, get lento() { return lento; }, get luz() { return LAMPARA.estado; } };
})();
