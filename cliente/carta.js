/* OuiOui Tacos, Plancha 2: la carta (menú completo). Se carga antes de app.js. */
(() => {
const { $, $$, P, CAT, cop, img, I, letra } = OUI, quieto = OUI.quieto();
/* el panel del pedido usa las mismas fotos recortadas que la carta */
P.forEach(p => { if (p.cat !== 'oui') { p.im = 'c-' + p.id; p.cut = true; } });
/* cada plato: tamaño del nombre y cuánto sube la foto sobre su pie, en partes del ancho de la foto (lo calcula util/pies.py con el borde real de cada foto) */
const CALA = {"costeno":[0.93,-0.088,447],"crispy":[0.84,-0.042,458],"bacon":[0.74,-0.03,441],"chiqui":[0.8,-0.04,369],"europeo":[0.92,-0.048,393],"porky":[0.76,-0.102,429],"sugar":[0.84,-0.042,422],"veggie":[0.82,-0.04,453],"papas-parisina":[0.2,-0.038,467],"papas-quilla":[0.2,-0.038,282],"papas-newyork":[0.185,-0.042,375],"salchipape":[0.18,-0.037,411],"aros":[0.19,-0.038,373],"nachos":[0.21,-0.043,346],"rollos":[0.26,-0.05,344]};
/* los platos sin letra dibujada: el nombre en líneas */
const NOM = { 'papas-parisina': 'Papas|Parisina', 'papas-quilla': 'Papas|Quilla', 'papas-newyork': 'Papas|New York', salchipape: 'Le|salchipape', aros: 'Aros de|cebolla x8', nachos: 'Nachos|ouioui', rollos: 'Rollos', coca: 'Coca-|Cola', 'coca-zero': 'Coca-|Cola|Zero' };
/* los OUI llevan el mismo color que arriba y en su ficha; los demás, el que mejor separa la comida del fondo */
const C3 = ['f-vino', 'f-nar', 'f-rojo'], TONO = { 'papas-parisina': 0, 'papas-quilla': 2, 'papas-newyork': 1, salchipape: 0, aros: 2, nachos: 1, rollos: 0, coca: 1, 'coca-zero': 2 };
const flor = (() => { let d = ''; const n = 16; for (let i = 0; i <= n * 8; i++) { const a = i / (n * 8) * Math.PI * 2, r = 47 + 2.6 * Math.cos(a * n); d += `${i ? 'L' : 'M'}${(50 + r * Math.cos(a)).toFixed(1)} ${(50 + r * Math.sin(a)).toFixed(1)}`; } return `<svg class="flor" viewBox="0 0 100 100" aria-hidden="true"><path d="${d}Z"/></svg>`; })();
const marca = p => { const m = p.pica ? I('flame') + 'Pica' : p.veg ? I('leaf') + 'Vegetariano' : ''; return m ? ` <b>${m}</b>` : p.promo ? ` <b data-2x1>${p.promo}</b>` : ''; };
function plato(p, i) { const o = p.cat === 'oui', im = p.im, [k, m, h] = CALA[p.id] || [.2, 0], t = C3[o ? i % 3 : TONO[p.id]];
  const nom = o ? letra(p.id) : `<span class="nom">${NOM[p.id].split('|').join('<br>')}</span>`, dentro = `${nom}<span class="tc"><img src="${img(im)}" alt=""${h ? ` width="600" height="${h}"` : ''} loading="lazy" decoding="async"></span>`;
  return `<li class="it ${t}" style="--i:${i};--k:${k};--sub:${m}" data-prod><h4 class="it-h">${o ? `<button class="it-p" data-ficha="${p.id}" aria-label="Ver ${p.n}">${dentro}</button>` : `<span class="it-p">${dentro}</span>`}</h4><p class="it-d">${p.d}${marca(p)}</p><button class="mas" data-add="${p.id}" aria-label="Agregar ${p.n}, ${cop(p.p)}">${flor}<span>${I('plus')}<b data-v="${p.id}">${cop(p.p)}</b></span><em data-cuantos="${p.id}" hidden></em></button></li>`; }
$('[data-tabs]').innerHTML = CAT.map(([k, n], i) => `<button class="tab" data-cat="${k}"${i ? '' : ' aria-current="true"'}><span>${n}</span></button>`).join('');
$('[data-lista]').innerHTML = CAT.map(([k, n]) => `<div class="cat cat-${k}" id="carta-${k}"><h3>${n}</h3><ul>${P.filter(p => p.cat === k).map(plato).join('')}</ul></div>`).join('');
/* ir a una categoría; la barra marca la que se está viendo */
const barra = $('.tabs'), cats = $$('.cat'), tabs = $$('.tab'); let voy = 0;
const activa = k => tabs.forEach(t => t.dataset.cat === k ? t.setAttribute('aria-current', 'true') : t.removeAttribute('aria-current'));
barra.addEventListener('click', e => { const b = e.target.closest('.tab'); if (!b) return; const c = $('#carta-' + b.dataset.cat), pie = $('#barra').offsetHeight + barra.offsetHeight; activa(b.dataset.cat); voy = performance.now() + 900; scrollTo({ top: c.getBoundingClientRect().top + scrollY - pie + 1, behavior: quieto ? 'auto' : 'smooth' }); });
const vistas = new Set(), o1 = new IntersectionObserver(es => { es.forEach(e => vistas[e.isIntersecting ? 'add' : 'delete'](e.target)); if (performance.now() < voy) return; let c = null; cats.forEach(x => { if (vistas.has(x) && (!c || x.offsetTop > c.offsetTop + 4)) c = x; }); if (c) activa(c.id.slice(6)); }, { rootMargin: '-140px 0px -50% 0px' }); cats.forEach(c => o1.observe(c));
/* los platos entran una vez, desde su lado */
if (!quieto && 'IntersectionObserver' in window) { const l = $('[data-lista]'), o = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('ya'); o.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' }); l.classList.add('entra'); $$('.it', l).forEach(x => o.observe(x)); }
})();
