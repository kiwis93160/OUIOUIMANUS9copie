/* EL ARMADO: la tortilla llega, cada ingrediente cae en su sitio, se cierra, pasa por la plancha, se parte, la salsa escurre y se explica.
   Una sola función del desplazamiento (q en tiempos), reversible. Sin reloj propio: app.js llama a ARMADO.paso(dt, y).
   La vista desde arriba (comida, pliegue, plancha) la dibuja MESA en pliegue.js; el corte y la salsa que escurre, REMATE en remate.js; aquí van la cámara, las palabras y las leyendas. */
(() => {
const { $, $$, img } = OUI, quieto = OUI.quieto(), pc = matchMedia('(min-width:900px),(min-width:480px) and (max-height:560px) and (orientation:landscape)'), sec = $('#arma'), esc = $('.escena', sec);
const lim = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), sua = t => { t = lim(t); return t * t * (3 - 2 * t); }, sale = t => 1 - (1 - lim(t)) ** 3, mez = (a, b, k) => a + (b - a) * k, tr = (q, a, b) => lim((q - a) / (b - a));

/* la frase se arma palabra por palabra: [palabra, línea, tiempo en que entra] */
const ING = [['Tortilla,', 'dorada a la plancha', -1], ['papas,', 'a la francesa, van adentro', .62], ['proteína,', 'pollo, carne o cerdo', 1.80], ['toppings,', 'maíz, champiñón, jalapeños', 2.70], ['queso.', 'salsa queso fondu, que lo baña todo', 3.84]];
$('[data-arma]', sec).innerHTML = ING.map(([a, b]) => `<li><div><b>${a}</b><span>${b}</span></div></li>`).join('');
/* leyendas: clave, título, texto y punto sobre la foto (0-744, 136-1030): en el teléfono y en pantalla ancha */
const NOTA = [['torti', 'Tortilla', 'cerrada a la plancha', [178, 214], [596, 208]], ['queso', 'Salsa queso fondu', 'la costura que une todo', [566, 306], [533, 590]], ['papas', 'Papas a la francesa', 'adentro, no al lado', [250, 976], [78, 962]], ['prote', 'Proteína', 'la eliges tú', [592, 896], [612, 398]]];
$('.notas', sec).innerHTML = NOTA.map(([k, a, b]) => `<li class="n-${k}"><i></i><p><b>${a}</b>${b}</p></li>`).join('');
$('.taco3', sec).innerHTML = '<div class="filo"></div>'; $('.taco3', sec).prepend(REMATE.lienzo);
OUI.armaCerca.then(() => { $$('.humo img', sec).forEach(x => x.src = img('p2-humo')); pla.style.setProperty('--acero', V.acero = `url(${img('p4-plancha')})`); });

/* ---------- medidas ---------- */
const L = $$('[data-arma] li', sec).map((e, i) => ({ tx: $('div', e), b: $('b', e), s: $('span', e), t: ING[i][2] })), cap = $$('.frase span', sec), nota = $$('.notas li', sec), t3 = $('.taco3', sec), hum = $$('.humo img', sec), h2 = $('.arma-h', sec), filo = $('.filo', t3), cq = $('.queso-c', sec), pla = $('.plan', sec), mesa = $('.mesa', sec), caja = $('.caja3', sec), cx2 = mesa.getContext('2d');
let V = {}, q = -1, ult = -9, top = 0, alto = 0, queso = null; const FIN = 10.4, AN = 652 / 903, HF = 894 / 744; /* FIN: el taco abierto con sus leyendas queda quieto un momento y la página sigue; va con el alto de .arma en estilo.css. HF: alto del taco abierto y levantado, en anchos */
function mide() { const fj = V.fija, ac = V.acero, T = V.T || 0, W = esc.clientWidth, an = pc.matches; V = { W, an, fija: fj, acero: ac, T }; top = sec.getBoundingClientRect().top + scrollY; const m = V.m = quieto ? 20 : h2.offsetLeft; /* el mismo margen que la hoja de estilo */ let H; V.dpr = Math.min(devicePixelRatio || 1, 2);
  if (quieto) { H = V.H = caja.offsetHeight; V.cx = W / 2; V.cy = H / 2; const d = Math.min(W * 1.16, 760); V.k0 = d / 2.9; mesa.style.cssText = `width:${d}px;height:${d}px;margin:-10px ${(W - d) / 2}px -30px`; mesa.width = mesa.height = d * V.dpr; MESA.talla(V.k0 * V.dpr); }
  else { H = V.H = caja.clientHeight; /* sin la cola del panel */ alto = sec.offsetHeight - H; V.dpr = Math.min(V.dpr, Math.sqrt(2.9e6 / (W * H))); mesa.width = Math.round(W * V.dpr); mesa.height = Math.round(H * V.dpr);
    if (an) { V.Ht = Math.min(H * .68, W * .40); V.cx = W * .53; V.cy = 72 + (H - 72) * .49; } else { V.Ht = Math.min(W * 1.03, (H - 216) * .8); V.cx = W / 2; V.cy = H / 2 + 20; }
    palabras(W, H, an, m); MESA.talla(Math.max(V.k0 * V.zu, V.Ht * AN * .92) * V.dpr); }
  /* el taco abierto: tan grande como dejan la frase, las leyendas y el botón */
  const a = quieto ? 8 : an ? 96 : 91 + Math.min(W * .111, 55), b = quieto ? H - (an ? 58 : 8) : an ? H - 34 : H - 84, cor = !quieto && H < 780, ley = an ? 0 : cor ? 66 : 76, Wf = V.Wf = Math.min(an ? W * .36 : W * .91, (b - a - ley * 2) / HF), hp = Wf * HF; V.xf = V.cx; V.yf = (a + b) / 2 - (an ? 6 : 0); V.kM = Math.min(devicePixelRatio || 1, 3, Math.sqrt(3.4e6 / (W * H))); REMATE.talla(W, H, V.kM);
  if (!quieto) { const Ht = V.Ht; V.pw = an ? Ht * 1.5 : W * 1.16; V.ph = Math.min(Ht * 1.34, an ? H - 104 : H - 222); pla.style.cssText = `width:${V.pw}px;height:${V.ph}px;left:${-V.pw / 2}px;top:${-V.ph / 2}px;--acero:${V.acero || 'none'}`; const wc = Ht * AN * 1.16; filo.style.cssText = `width:${wc}px;left:${V.cx - wc / 2}px;top:${V.cy - 1.5}px`; }
  /* leyendas: cada punto cae sobre el ingrediente de la foto */
  const x0 = V.xf - Wf / 2, y0 = V.yf - hp / 2, u = Wf / 744, ar = y0 - (cor ? 13 : 22), ab = y0 + hp + (cor ? 26 : 32), al = { torti: [ar, m], queso: [ar, Math.max(m + 150, W - m - 190)], papas: [ab, m, 1], prote: [ab, Math.max(m + 196, Math.min(x0 + 556 * u, W - m - 90)), 1] };
  nota.forEach((n, k) => { const [id, , , pa, pb] = NOTA[k], [fx, fy] = an ? pb : pa, x = x0 + fx * u, y = y0 + (fy - 136) * u, i = $('i', n), p = $('p', n); n.style.left = x + 'px'; n.style.top = y + 'px';
    if (an) { const iz = id === 'papas', aire = Math.min(56, W * .03), fin = iz ? x0 - aire : x0 + Wf + aire, l = Math.abs(fin - x); i.style.cssText = `width:${l}px;height:2px;top:-1px;left:${iz ? -l : 0}px;transform-origin:${iz ? 100 : 0}% 50%`; p.style.cssText = `top:-18px;${iz ? `right:${l + 14}px;text-align:right` : `left:${l + 14}px`}`; }
    else { const [ty, tx, ab] = al[id], l = Math.abs(ty - y); i.style.cssText = `width:2px;height:${l}px;left:-1px;top:${ab ? 0 : -l}px;transform-origin:50% ${ab ? 0 : 100}%`; p.style.cssText = `left:${tx - x}px;${ab ? `top:${l + 6}px` : `bottom:${l + 6}px`}`; } });
  /* el queso sigue bajando desde las dos coladas de la foto */
  if (queso) { queso.mide(); const yb = queso.yb = y0 + (1014 - 136) * u - cq.offsetTop; queso.foto = [[x0 + 204 * u, 18.5 * u, .066 * Wf], [x0 + 514 * u, 18.5 * u, .100 * Wf]]; cq.style.maskImage = cq.style.webkitMaskImage = `linear-gradient(transparent ${yb}px,#000 ${yb + 14 * u}px)`; } /* nace dentro de la gota de la foto, sin borde */
  ult = -9; if (quieto) { V.qu = 1; fijo(); plato(); } }
const fin = () => ({ k: V.Ht * AN, x: V.cx, y: V.cy, kf: V.Wf, xf: V.xf, yf: V.yf }), fijo = () => REMATE.pinta(9.6, { ...fin(), k: V.Wf });
const plato = () => { if (!MESA.listo) return; const k = V.k0 * V.dpr; cx2.setTransform(k, 0, 0, k, mesa.width / 2, mesa.height / 2); cx2.clearRect(-2, -2, 4, 4); MESA.plato(cx2); };

/* el sitio de cada palabra: grande cuando es su turno, pequeña en la frase después */
function palabras(W, H, an, m) { L.forEach(l => { l.b.style.fontSize = '100px'; l.em = l.b.offsetWidth / 100; }); let D, col;
  if (an) { D = Math.min(H * .8, H - 116, W * .48); V.tx = W - m * .7 - D * .53; V.ty = 72 + (H - 72) * .5; V.zu = Math.min(1.08, (H - 84) / D); col = V.tx - D * .54 - 30 - m; } else col = W - 2 * m;
  const fr = V.fr = an ? Math.min(58, col * .092) : Math.min(26, H * .032), yF = an ? Math.max(150, H * .235) : 116, gr = an ? Math.min(190, H * .245) : Math.min(104, H * .124); let x = 0, y = 0;
  L.forEach((l, i) => { const w = l.em * fr; if (x && x + w > col) { x = 0; y += fr * 1.12; } l.px = m + x; l.py = yF + y; x += w + fr * .24; l.fs = Math.min(gr, (col - 4) / l.em); if (i === 3) V.sub = l.py + fr * 1.12 + (an ? 22 : 9) + gr * .97; });
  if (!an) { const a = V.sub + 34, b = H - 86; D = Math.min(W * .94, b - a); V.tx = W / 2; V.ty = (a + b) / 2; V.zu = lim((b - a + 12) / D, 1, 1.24); } V.k0 = D / 2.24; }

const pon = (e, t, o) => { e.style.transform = t; if (o !== undefined) { o = o < .004 ? 0 : o; e.style.opacity = o; e.style.visibility = o ? 'visible' : 'hidden'; } };

/* ---------- la escena en el tiempo q ---------- */
function pinta(q) { const { W, H, an, m, cx, cy, Ht } = V;
  /* 1. las palabras */
  L.forEach((l, i) => { const sig = L[i + 1], ch = sig ? sua(tr(q, sig.t - .20, sig.t + .04)) : 0, ap = sua(tr(q, l.t - .10, l.t + .10)), va = 1 - tr(q, 4.86 + i * .02, 5.0 + i * .02), fs = mez(l.fs, V.fr, ch); pon(l.tx, `translate(${mez(m, l.px, ch) - (1 - ap) * 30 - (1 - va) * 50}px,${mez(V.sub - l.fs * .97, l.py, ch)}px)`, ap * va); l.b.style.transform = `scale(${fs / 100})`; l.s.style.transform = `translate(3px,${fs * .97}px)`; l.s.style.opacity = (1 - ch) ** 5; });
  h2.style.opacity = 1 - tr(q, 4.88, 5.0);
  /* 2. la cámara: se acerca despacio mientras se llena, y del todo cuando se cierra */
  const corte = q >= REMATE.CORTE && REMATE.listo, c2 = sua(tr(q, 5.0, 5.98)), cam = { k: mez(V.k0 * mez(1, V.zu, sua(tr(q, .6, 4.6))), Ht * AN, c2), x: mez(V.tx, cx, sua(an ? tr(q, 6.98, 7.36) : c2)), y: mez(V.ty, cy, an ? c2 : sua(tr(q, 4.92, 5.6))), fuera: corte };
  MESA.pinta(cx2, q, cam, V.dpr);
  /* 3. la plancha pasa por debajo; vapor al cerrar y al prensar */
  const gol = Math.sin(tr(q, 6.55, 6.83) * Math.PI), pe = 1 - sale(tr(q, 6.01, 6.31)) + sua(tr(q, 6.98, 7.36)); pon(pla, `translate(${cam.x + pe * (W - cam.x + V.pw / 2 + 40)}px,${cam.y + gol * 3}px)`, q > 4 && q < 7.4 ? 1 : 0); pla.style.setProperty('--cal', sua(tr(q, 6.35, 6.75)) * (1 - tr(q, 6.85, 7.09)));
  const [ha, hb, h0, hf, hy] = q < 6.4 ? [5.80, 6.25, .20, .92, .34] : q < 7.7 ? [6.57, 7.55, 0, .92, .34] : [7.92, 9.0, .10, .62, .42], hu = tr(q, ha, hb), ho = Math.sin(hu * Math.PI) ** .8; hum.forEach((x, k) => pon(x, `translate(${cam.x + (k ? 1 : -1) * Ht * (.17 + .06 * hu)}px,${cam.y - Ht * (hy - h0 + hu * .30 + k * .05)}px) translate(-50%,-50%) scale(${(k ? -1 : 1) * (.62 + hu * .6)},${.6 + hu * .65})`, hu > 0 && hu < 1 ? ho * hf : 0));
  /* 4. la hoja, el corte de verdad y el queso que baja */
  pon(t3, 'none', corte ? 1 : 0); if (corte) REMATE.pinta(q, fin(), V.T);
  const fi = tr(q, 7.42, 7.56); filo.style.transform = `scaleX(${sale(fi)})`; filo.style.opacity = fi > 0 ? 1 - sua(tr(q, 7.54, 7.64)) : 0; V.qu = sua(tr(q, 8.8, 9.6)); V.vivo = q > 8.85;
  /* 5. frases y leyendas */
  [[5.0, 6.01], [6.07, 7.34], [7.42, 99]].forEach(([a, b], k) => pon(cap[k], `translateY(${(1 - sale(tr(q, a, a + .3))) * 34}px)`, sale(tr(q, a, a + .22)) * (1 - tr(q, b - .08, b))));
  nota.forEach((n, k) => { const a = 8.95 + k * .15, d = tr(q, a, a + .12), l = sua(tr(q, a + .05, a + .28)); n.style.visibility = d > 0 ? 'visible' : 'hidden'; n.style.setProperty('--d', sale(d)); n.children[0].style.transform = an ? `scaleX(${l})` : `scaleY(${l})`; n.children[1].style.opacity = sua(tr(q, a + .2, a + .4)); }); }

window.ARMADO = { mide, get q() { return q; }, fija(v) { V.fija = v; V.T = 0; ult = -9; }, queso(c) { queso = c; },
  /* chorros de la foto: los pide la clase Queso */
  chorros(c, dt, T) { c.B.fill(-90); c.D.fill(0); if (!c.foto) return; c.foto.forEach(([x, r, l], i) => { const ob = (V.qu || 0) * l * (1 + .05 * Math.sin(T * .8 + i * 2)), g = c.g[i]; g.v += ((ob - g.l) * 60 - g.v * 9) * dt; g.l = quieto ? ob : Math.max(0, g.l + g.v * dt); if (V.qu > .01 || g.l > 1) c.D.set([x, c.yb, g.l, r * lim(g.l / 5)], i * 4); }); },
  paso(dt, y) { const cerca = y > top - V.H * 1.3 && y < top + alto + V.H * 1.1; if (queso) { const v = quieto || cerca && q > 8.6; queso.ve = v; cq.style.visibility = v ? 'visible' : 'hidden'; }
    if (quieto) return; const e0 = V.H * .30, ob = V.fija ?? lim((y - top + e0) / (alto + e0 - 40), -.06, 1) * FIN; if (!cerca && ult !== -9 && V.fija == null) return; if (ult === -9 || V.fija != null) q = ob;
    const mx = dt * 11; q += lim((ob - q) * (1 - Math.exp(-dt * 10)), -mx, mx); if (Math.abs(ob - q) < .0008) q = ob; if (q === ult) { if (V.vivo && cerca && V.fija == null && REMATE.listo) REMATE.pinta(q, fin(), V.T = (V.T || 0) + dt); return; } if (V.vivo) V.T = (V.T || 0) + (V.fija == null ? dt : 0); ult = q; pinta(q); } };
MESA.alLista = () => { if (quieto) plato(); else ult = -9; }; REMATE.alLista = () => { if (!V.W) return; fijo(); if (!quieto) ult = -9; /* un dibujo de calentamiento: el primer corte no se traba */ };
if (quieto) { sec.classList.add('quieta'); $('.frase', sec).before(mesa); $('.frase', sec).after(caja); }
})();
