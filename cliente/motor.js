/* El motor de la página: carta con precios y disponibilidad de la base, pedido, pago, envío y seguimiento.
   Las cuentas están en cuentas.js, los horarios en horario.js y la red en base.js. */
import './iconos.js';
import { REGLAS, cuenta as cuentas, segunBase, desglosa, unidad, precioCombo, precioPack, traeLinea, bogota } from './cuentas.js';
import { estado as horario, hora, DE_RESPALDO } from './horario.js';
import { une } from './carta-base.js';
import { anuncios } from '../utils/promociones.js';
import { leerProductos, leerAjustes, leerPromociones, validarCodigo, crearPedido, leerPedido, subirComprobante, nuevoId, sirve, TOPE_MB, WA } from './base.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)], ICO = window.ICO;
const img = n => `/cliente/img/${n}.webp`;
const I = n => `<svg class="o-i" viewBox="0 0 24 24" aria-hidden="true">${ICO[n]}</svg>`;
const cop = n => (n < 0 ? '−$' : '$') + String(Math.abs(n)).replace(/\B(?=(\d{3})+$)/g, '.');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])), min = t => t[0].toLowerCase() + t.slice(1);
const BASE = ['Papas a la francesa', 'Salsa queso fondu'];
/* los precios de aquí son de respaldo: mandan los de la base */
const T = (id, n, p, r, ing, x = {}) => ({ id, n, p, r, cat: 'oui', im: id, cut: true, ing: [...BASE, ...ing], d: ing.join(', ').toLowerCase().replace('bbq', 'BBQ').replace(/^./, c => c.toUpperCase()), ...x });
const O = (id, n, p, d, cat, x = {}) => ({ id, n, p, d, cat, im: id, ...x });
const P = [
  T('costeno', 'Costeño', 43000, 684 / 247, ['Pollo marinado', 'Butifarra', 'Maíz dulce', 'Queso costeño', 'Salsa tártara', 'Gratinado de mozzarella y tocineta'], { top: 1 }),
  T('crispy', 'Crispy', 37000, 613 / 250, ['Pollo marinado', 'Pollo apanado', 'Cebolla caramelizada', 'Champiñón'], { top: 1 }),
  T('bacon', 'Bacon cheese', 37000, 578 / 314, ['Carne molida', 'Tocineta ahumada', 'Cebolla caramelizada', 'Pepinillo dulce'], { top: 1 }),
  T('chiqui', 'Chiqui', 27000, 538 / 231, ['Maíz dulce', 'Pollo marinado'], { promo: '2x1 hoy' }),
  T('europeo', 'Europeo', 38000, 678 / 253, ['Doble pollo al pesto', 'Pimentón salteado', 'Cebolla caramelizada']),
  T('porky', 'Porky', 33000, 517 / 254, ['Doble cerdo BBQ', 'Maíz dulce', 'Jalapeños'], { pica: 1 }),
  T('sugar', 'Sugar', 32000, 583 / 277, ['Pollo marinado', 'Cerdo asado', 'Pepinillo dulce', 'Cebolla caramelizada']),
  T('veggie', 'Veggie', 38000, 556 / 253, ['Doble nuggets vegetarianos', 'Pimentón salteado', 'Champiñón'], { veg: 1 }),
  O('papas-parisina', 'Papas Parisina', 14000, 'Con salsa queso fondu', 'papas'), O('papas-quilla', 'Papas Quilla', 21000, 'Con salsa queso fondu, pollo marinado y maíz dulce', 'papas'),
  O('papas-newyork', 'Papas New York', 23000, 'Con salsa queso fondu y tocineta', 'papas'), O('salchipape', 'Le salchipape', 32000, 'Papas, salchicha, salsa queso fondu, pollo pesto, pimentón, cebolla grillé, vinagre balsámico y maní', 'papas'),
  O('aros', 'Aros de cebolla x8', 15000, 'Apanados', 'entradas'), O('nachos', 'Nachos ouioui', 15000, 'Con salsa napolitana y pesto casero', 'entradas'), O('rollos', 'Rollos', 18000, 'De tocineta y mozzarella', 'entradas'),
  O('coca', 'Coca-Cola', 6000, '400 ml', 'bebidas', { cut: true }), O('coca-zero', 'Coca-Cola Zero', 6000, '400 ml', 'bebidas', { cut: true }),
];
const CAT = [['oui', 'Los OUI'], ['papas', 'Papas'], ['entradas', 'Entradas'], ['bebidas', 'Bebidas']];
const EX = Object.entries(REGLAS.extras), COMBO = { d: 'Papas Parisina y Coca-Cola' };
const PACKS = [
  { id: 'duo', pack: 1, n: 'Dúo OUI', para: 'Para dos', im: 'costeno', d: 'Costeño, Crispy, Papas Parisina y 2 Coca-Cola' },
  { id: 'parche', pack: 1, n: 'El parche', para: 'Para cuatro', im: 'bacon', d: 'Bacon cheese, Porky, Sugar, Chiqui, Papas New York y 4 Coca-Cola' },
];
const de = id => P.find(p => p.id === id) || PACKS.find(p => p.id === id), ln = (id, o) => ({ id, q: 1, sin: [], ex: [], bowl: false, combo: false, nota: '', ...o });

/* ---------- lo que dice la base ---------- */
/* B.st: '' cargando, 'ok', 'no' = no responde. B.pr: plato -> { id, n, p, hay, cat }. B.filas: todos los productos.
   B.promos: null mientras cargan; [] si no hay o la base no las da: entonces no se promete ningún descuento */
const B = { st: '', pr: {}, filas: [], promos: null, aj: { llave: '', titular: '', efectivo: false, whatsapp: WA, horarios: DE_RESPALDO }, t: 0 };
const precio = id => de(id).p, hay = id => !B.pr[id] || B.pr[id].hay, producto = id => B.pr[id] || null;
const formulas = () => { Object.assign(COMBO, precioCombo(precio)); PACKS.forEach(k => Object.assign(k, precioPack(k.id, precio))); }; formulas();
const disponible = id => REGLAS.packs[id] ? REGLAS.packs[id].trae.every(([x]) => hay(x)) : hay(id), hayCombo = () => REGLAS.combo.trae.every(([x]) => hay(x));
const agotados = l => traeLinea(l).map(([id]) => id).filter(id => !hay(id));
async function trae(ms) { const filas = await leerProductos(ms); B.filas = filas; B.pr = une(filas); P.forEach(p => { const b = B.pr[p.id]; if (b?.p) p.p = b.p; }); formulas(); B.st = 'ok'; }
const traePromos = ms => leerPromociones(ms).then(f => { B.promos = f; }, () => { B.promos ||= []; });
let yendo = null;
/* productos y ajustes a la vez; si la base no responde se intenta otra vez y queda WhatsApp */
function carga() { return yendo ||= (async () => { B.t = Date.now(); ajustes(); traePromos().then(refresca); try { await trae(); } catch { await new Promise(f => setTimeout(f, 1500)); try { await trae(); } catch { B.st = 'no'; } } yendo = null; refresca(); })(); }
const ajustes = () => leerAjustes().then(a => { B.aj = a; if (!a.efectivo) E.pago = 'tra'; refresca(); }, () => {});
const abierto = () => horario(B.aj.horarios, Date.now());

/* ---------- el pedido ---------- */
const uni = l => unidad(l, precio);
const det = (l, crudo) => [de(l.id).pack && de(l.id).d, l.combo && 'En combo: ' + COMBO.d, l.bowl && 'En bowl', ...l.sin.map(x => 'Sin ' + min(x)), ...l.ex.map(x => 'Con ' + min(x)), crudo ? l.nota.trim() : esc(l.nota)].filter(Boolean).join('. ');
const E = { car: [], f: null, ed: null, modo: 'dom', cod: false, cupon: '', ficha: null, srv: null, pago: 'tra', bil: 0, adj: null, err: {}, aviso: null, fase: '', visto: null, paso: '', d: { nom: '', cel: '', dir: '', bar: '', ref: '' } };
let A = null; /* el pedido enviado que se está siguiendo */
const regalos = () => B.filas.filter(f => f.estado === 'disponible' && f.prix_vente > 0).map(f => ({ producto: f.id, nombre: f.nom_produit, precio: Math.round(f.prix_vente) }));
/* las automáticas de la base, más la ficha del código que la base aceptó */
const promos = () => [...(B.promos || []), ...(E.cupon && E.ficha ? [E.ficha] : [])];
const datos = () => ({ car: E.car, modo: E.modo, cupon: E.cupon, ahora: Date.now(), precio, producto, promociones: promos(), regalos: regalos() });
/* si la base respondió con otro total, mandan sus cifras mientras el pedido no cambie */
const clave = () => JSON.stringify([E.car, E.modo, E.cupon, celular()]);
const cuenta = () => { const c = cuentas(datos()); return E.srv && E.srv.k === clave() && Date.now() - E.srv.t < 10 * 60e3 ? segunBase(c, E.srv.r) : c; };
const num = id => id.slice(-4).toUpperCase(), ref = p => p.numero ?? num(p.id);
/* el plato de la carta que corresponde a un producto de la base */
const platoDe = uuid => Object.keys(B.pr).find(k => B.pr[k].id === uuid), nombreRegalo = r => { const k = platoDe(r.producto); return k ? de(k).n : r.nombre; };

/* ---------- memoria del teléfono: el pedido no se pierde al recargar ---------- */
const K = { ped: 'ouioui-pedido', act: 'ouioui-activo', int: 'ouioui-intento' }, H = 3600e3;
const lee = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, graba = (k, v) => { try { v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); } catch { /* sin memoria: sigue igual */ } };
const guarda = () => graba(K.ped, { car: E.car, modo: E.modo, cupon: E.cupon, ficha: E.ficha, pago: E.pago, d: E.d, t: Date.now() }), guardaA = () => graba(K.act, A);
function recupera() {
  const g = lee(K.ped), txt = (x, n) => typeof x === 'string' ? x.slice(0, n) : '';
  if (g && typeof g === 'object') { for (const k in E.d) E.d[k] = txt(g.d?.[k], 120); if (g.modo === 'rec') E.modo = 'rec'; if (g.pago === 'efe') E.pago = 'efe';
    if (Date.now() - g.t < 24 * H && Array.isArray(g.car)) { E.car = g.car.filter(l => l && de(l.id)).slice(0, 40).map(l => { const p = de(l.id), oui = p.cat === 'oui', de_ = (a, ok) => Array.isArray(a) ? a.filter(x => ok.includes(x)) : []; return ln(l.id, { q: Math.min(50, Math.max(1, Math.round(+l.q) || 1)), sin: oui ? de_(l.sin, p.ing) : [], ex: oui ? de_(l.ex, EX.map(x => x[0])) : [], bowl: oui && !!l.bowl, combo: oui && !!l.combo, nota: oui ? txt(l.nota, 200) : '' }); }); if (typeof g.cupon === 'string' && g.cupon && g.ficha && typeof g.ficha === 'object') { E.cupon = g.cupon.slice(0, 40); E.ficha = g.ficha; } } }
  const a = lee(K.act); if (a?.id && a.c && Date.now() - a.t < (a.et === 3 ? 2 : 14) * H) A = a; else if (a) graba(K.act, null);
}

const emite = (n, detail) => document.dispatchEvent(new CustomEvent('oui:' + n, { detail }));
const clona = x => JSON.parse(JSON.stringify(x)); /* structuredClone falta en teléfonos viejos */
const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const letra = (id, h) => { const p = de(id); return `<span class="o-let" role="img" aria-label="${p.n}" style="--m:url(${img('t-' + id)});aspect-ratio:${p.r};${h ? `height:${h}` : ''}"></span>`; };
const mini = p => `<span class="o-fo ${p.cut || p.pack ? 'cut' : ''}"><img src="${img((p.im + (['oui'].includes(p.cat) || p.pack ? '-s' : '')))}" alt=""></span>`;
/* reemplaza el contenido sin perder el foco ni el desplazamiento */
function pon(el, h) { const a = document.activeElement, k = a && el.contains(a) ? [...a.attributes].filter(x => x.name.startsWith('data-')).map(x => `[${x.name}="${CSS.escape(x.value)}"]`).join('') : '', y = $('.o-cu', el)?.scrollTop, s = a?.selectionStart; el.innerHTML = h; if (k) { const n = $(k, el); n?.focus({ preventScroll: true }); if (n?.matches('input,textarea') && s != null) try { n.setSelectionRange(s, s); } catch { /* sin selección */ } } if (y && $('.o-cu', el)) $('.o-cu', el).scrollTop = y; }

const paraQue = m => m.tipo === 'envio' ? 'el domicilio gratis' : m.tipo === 'regalo' ? deRegalo(m) : `el descuento ${esc(m.nombre)}`;
const deRegalo = m => { const p = (B.promos || []).find(x => x.id === m.id), id = (p?.discount?.product_ids || p?.conditions?.product_ids || p?.conditions?.buy_x_get_y_config?.product_ids || []).find(x => platoDe(x)), k = platoDe(id); return !k ? 'tu regalo' : k === 'papas-parisina' ? 'tus Papas Parisina de regalo' : `tu regalo: ${de(k).n}`; };
const metasH = () => { const c = cuenta(); if (!c.metas.length) return ''; const M = Math.max(...c.metas.map(m => m.valor)), s = c.sig; return `<div class="o-metas"><p aria-live="polite">${s ? `Te faltan <b>${cop(s.falta)}</b> para ${paraQue(s)}` : '<b>Lograste todos los regalos</b>'}</p><div class="o-riel"><i style="transform:scaleX(${Math.min(1, c.neto / M)})"></i>${c.metas.map(m => `<span class="${m.ok ? 'ok' : ''}" style="left:${m.valor / M * 100}%" title="${esc(m.nombre)}">${I(m.ok ? 'check' : { envio: 'bike', regalo: 'gift' }[m.tipo] || 'sparkles')}</span>`).join('')}</div></div>`; };
const opciones = () => { const l = E.f, p = l && de(l.id); if (!l) return ''; const taco = p.cat === 'oui'; if (!taco) return '';
  return `${hayCombo() || l.combo ? `<button class="o-combo" data-combo aria-pressed="${l.combo}"><span class="o-cim"><img src="${img('papas-parisina')}" alt=""><img src="${img('coca')}" alt=""></span><span class="o-ct"><b>Hazlo combo</b><small>${COMBO.d}</small><span class="o-pr">+${cop(COMBO.p)} <s>${cop(COMBO.antes)}</s></span></span><i>${I('check')}</i></button>` : ''}
  <h3>¿Cómo lo quieres?</h3><div class="o-chs"><button class="o-ch" data-bowl="" aria-pressed="${!l.bowl}">En tortilla</button><button class="o-ch" data-bowl="1" aria-pressed="${l.bowl}">En bowl, +$1.000</button></div>
  <h3>Ponle más</h3><div class="o-exs">${EX.map(([n, v]) => `<button class="o-ex" data-ex="${n}" aria-pressed="${l.ex.includes(n)}"><i>${I('check')}</i>${n}<span>+${cop(v)}</span></button>`).join('')}</div>
  <h3>Trae <small>toca lo que no quieras</small></h3><div class="o-chs">${p.ing.map(x => `<button class="o-ch o-ing ${l.sin.includes(x) ? 'no' : ''}" data-sin="${x}" aria-pressed="${!l.sin.includes(x)}">${I(l.sin.includes(x) ? 'x' : 'check')}${x}</button>`).join('')}</div>
  <h3>Comentarios <small>opcional</small></h3><textarea rows="2" maxlength="200" data-nota placeholder="Alergias o instrucciones" aria-label="Comentarios">${esc(l.nota)}</textarea>`; };
const compra = () => { const l = E.f; if (!l) return ''; const no = agotados(l).length > 0; return `<div class="o-cant"><button data-q="-1" aria-label="Quitar uno">${I('minus')}</button><b>${l.q}</b><button data-q="1" aria-label="Agregar uno">${I('plus')}</button></div>${no ? '<button class="o-b" data-guarda disabled><span>Agotado hoy</span></button>' : `<button class="o-b" data-guarda><span>${E.ed != null ? 'Guardar' : 'Agregar'}</span><span>${cop(uni(l) * l.q)}</span></button>`}`; };

/* ---------- WhatsApp ---------- */
const enlace = t => `https://wa.me/${B.aj.whatsapp}?text=${encodeURIComponent([...t].slice(0, 1800).join(''))}`;
function mensaje(id, numero, c = cuenta()) { const d = E.d, dom = E.modo === 'dom', L = [id ? `Hola OuiOui Tacos, hice el pedido ${ref({ id, numero })} en la página:` : 'Hola OuiOui Tacos, quiero hacer este pedido:', '', ...E.car.map(l => `${l.q} x ${de(l.id).n}${det(l, 1) ? ` (${det(l, 1)})` : ''}: ${cop(uni(l) * l.q)}`)];
  if (c.regalo) L.push(`1 x ${nombreRegalo(c.regalo)} de regalo`); c.descuentos.forEach(x => L.push(`${x.n}: ${cop(-x.monto)}`)); if (dom) L.push(`Domicilio: ${c.env ? cop(c.env) : 'gratis'}`);
  L.push(`Total: ${cop(c.tot)}`, '', dom ? `Domicilio en: ${lugar() || 'te escribo la dirección'}` : 'Lo recojo en el local'); if (d.nom.trim()) L.push(`Nombre: ${d.nom.trim()}${d.cel.trim() ? `, celular ${d.cel.trim()}` : ''}`); L.push(E.pago === 'efe' && B.aj.efectivo ? `Pago en efectivo${E.bil > c.tot ? ` con ${cop(E.bil)}` : ''}` : 'Pago por transferencia'); return L.join('\n'); }
const lugar = () => [E.d.dir, E.d.bar, E.d.ref].map(x => x.trim()).filter(Boolean).join(', ');
const botonWa = (t, texto, k = 's') => `<a class="o-b ${k}" href="${esc(enlace(texto))}" target="_blank" rel="noopener">${I('message-circle')}${t}</a>`;

/* ---------- panel: pedido, datos, recibido, seguimiento ---------- */
const sug = () => { const r = [], i = E.car.findIndex(l => de(l.id).cat === 'oui' && !l.combo && !agotados(l).length), pk = E.car.some(l => de(l.id).pack || l.combo), tiene = c => E.car.some(l => de(l.id).cat === c);
  if (i >= 0 && !tiene('papas') && !pk && hayCombo()) r.push(`<div class="o-sug fuerte"><span class="o-cim"><img src="${img('papas-parisina')}" alt=""><img src="${img('coca')}" alt=""></span><div><b>Haz combo tu ${de(E.car[i].id).n}</b><small>${COMBO.d}</small><span class="o-pr">+${cop(COMBO.p)} <s>${cop(COMBO.antes)}</s></span></div><button class="o-b s" data-hazcombo="${i}">Sumar</button></div>`);
  for (const [c, id] of [['entradas', 'aros'], ['bebidas', 'coca']]) if (hay(id) && !tiene(c) && r.length < 2 && !(c === 'bebidas' && pk)) { const p = de(id); r.push(`<div class="o-sug">${mini(p)}<div><b>${p.n}</b><small>${p.d}</small><span class="o-pr">${cop(p.p)}</span></div><button class="o-b s" data-add="${id}">Sumar</button></div>`); }
  return r.length ? `<h3>Va bien con tu pedido</h3><div class="o-sugs">${r.join('')}</div>` : ''; };
const fila = (a, b, k = '') => `<p class="o-fl ${k}"><span>${a}</span><span>${b}</span></p>`;
/* lo que se dice de un código aceptado que este pedido todavía no puede usar */
const NO_APLICA = { maximo: 'Este código no aplica para un pedido tan grande.', cantidad: 'Este código no aplica para esta cantidad de platos.', productos: 'Este código es para otros platos.', entrega: 'Este código no aplica para esta forma de entrega.', sin_efecto: 'Tu pedido ya tiene ese beneficio.', no_valido: 'Este código no es válido o ya lo usaste.' };
const avisoCodigo = c => !E.cupon || !c.n || !c.codigo || c.codigo.ok ? '' : `<p class="o-nota">${c.codigo.motivo === 'minimo' ? `Te faltan ${cop(c.codigo.falta)} para usar este código.` : NO_APLICA[c.codigo.motivo] || NO_APLICA.no_valido} <button class="o-lk" data-quitacod>Quitar código</button></p>`;
const fuera2x1 = () => { const a = anuncios(B.promos, Date.now()).find(x => x.modo === 'lleva' && x.productos.includes(B.pr.chiqui?.id)); return a && !a.ahora && a.de !== null && E.car.filter(l => l.id === 'chiqui').reduce((s, l) => s + l.q, 0) > 1 ? `<p class="o-nota">El 2x1 en Chiqui se descuenta ${tramo(a)}</p>` : ''; };
const resumen = (cod, c = cuenta(), modo = E.modo, vivo = true) => `<div class="o-res">${fila('Productos', cop(c.sub))}${(c.descuentos || []).map(x => fila(esc(x.n), cop(-x.monto), 'ok')).join('')}${modo === 'dom' ? fila('Domicilio', c.env ? cop(c.env) : 'Gratis', c.env ? '' : 'ok') : ''}${c.regalo ? fila(`${esc(nombreRegalo(c.regalo))} de regalo`, 'Gratis', 'ok') : ''}${cod ? fuera2x1() : ''}${vivo ? avisoCodigo(c) : ''}
  ${cod && !E.cupon ? (E.cod ? `<form data-cupon class="${E.err.cod ? 'er' : ''}"><input name="cod" placeholder="Tu código" aria-label="Código" autocapitalize="characters" maxlength="30"><button class="o-b s">Aplicar</button>${E.err.cod ? `<em role="alert">${esc(E.err.cod)}</em>` : ''}</form>` : '<button class="o-lk" data-cod>¿Tienes un código?</button>') : ''}${fila('Total', cop(c.tot), 'T')}${c.ahorro ? `<p class="o-aho">${I('sparkles')}Ahorras ${cop(c.ahorro)} en este pedido</p>` : ''}</div>`;
const modos = () => `<div class="o-modo">${[['dom', 'bike', 'Domicilio', '35 a 45 min'], ['rec', 'store', 'Recoger', '20 min']].map(([k, i, n, t]) => `<button data-modo="${k}" aria-pressed="${E.modo === k}">${I(i)}<span><b>${n}</b><small>${t}</small></span></button>`).join('')}</div>`;
const cab = (t, a) => `<header class="o-hd">${a ? `<button class="o-cir" data-panel="${a}" aria-label="Volver">${I('chevron-left')}</button>` : ''}<h2>${t}</h2><button class="o-cir" data-panel-x aria-label="Cerrar">${I('x')}</button></header>`;
const cam = (k, t, x = '') => `<label class="o-c ${E.err[k] ? 'er' : ''}"><span>${t}</span><input data-d="${k}" value="${esc(E.d[k])}" maxlength="120" ${x}>${E.err[k] ? `<em>${E.err[k]}</em>` : ''}</label>`;
const ETAPA = ['esperando al restaurante', 'en la plancha', 'listo', 'entregado'];
const sigueH = () => A?.et === -2 ? `<div class="o-sug o-sigue"><div><b>Pedido ${ref(A)}</b><small>no lo pudimos aceptar</small></div><button class="o-b s" data-sigue>Ver</button></div>` : A && A.et >= 0 && A.et < 3 ? `<div class="o-sug o-sigue"><div><b>Pedido ${ref(A)}</b><small>${A.et === 2 && A.modo === 'dom' ? 'en camino' : ETAPA[A.et]}</small></div><button class="o-b s" data-sigue>Seguir</button></div>` : '';
const avisoH = () => { const a = E.aviso; return a ? `<div class="o-avi" role="alert"><p>${a.t}</p>${a.wa ? botonWa(a.wa, mensaje(a.id)) : ''}${a.listo ? '<button class="o-lk" data-nuevo>Ya lo envié, vaciar el pedido</button>' : ''}</div>` : ''; };
const desde = c => { const m = c.metas.find(x => x.id === c.regalo.promocion); return m ? `Regalo por pasar de ${cop(m.valor)}` : 'Regalo'; };
const S = {
  pedido: () => { const c = cuenta(), no = E.car.some(l => agotados(l).length); return cab('Tu pedido') + (!c.n ? `<div class="o-cu">${sigueH()}<div class="o-vac">${I('shopping-bag')}<p>Tu pedido está vacío.<br>Empieza por un OUI.</p><button class="o-b" data-panel-x>Ver la carta</button></div></div>` : `<div class="o-cu">${sigueH()}${metasH()}${E.car.map((l, i) => { const p = de(l.id), ag = agotados(l); return `<div class="o-li">${mini(p)}<div class="o-nm"><b>${p.n}</b>${det(l) ? `<small>${det(l)}</small>` : ''}${ag.length ? `<small class="o-ago">Agotado hoy${ag[0] === l.id ? '' : ': ' + ag.map(x => de(x).n).join(', ')}</small>` : ''}${p.cat === 'oui' ? `<button class="o-lk" data-editar="${i}">Cambiar</button>` : ''}</div><div class="o-de"><b>${cop(uni(l) * l.q)}</b><div class="o-cant"><button data-lm="${i}" aria-label="Quitar ${p.n}">${I(l.q > 1 ? 'minus' : 'trash-2')}</button><b>${l.q}</b><button data-lp="${i}" aria-label="Agregar ${p.n}">${I('plus')}</button></div></div></div>`; }).join('')}${c.regalo ? `<div class="o-li reg">${platoDe(c.regalo.producto) ? mini(de(platoDe(c.regalo.producto))) : ''}<div class="o-nm"><b>${esc(nombreRegalo(c.regalo))}</b><small>${desde(c)}</small></div><div class="o-de"><b class="ok">Gratis</b></div></div>` : ''}${sug()}${resumen(1)}</div><footer class="o-pie">${avisoH()}${no ? '<button class="o-b" disabled><span>Quita lo agotado para seguir</span></button>' : `<button class="o-b" data-panel="datos"><span>Continuar</span><span>${cop(c.tot)}</span></button>`}</footer>`); },
  datos: () => { const c = cuenta(), bs = [c.tot, ...[50000, 100000, 150000, 200000].filter(b => b > c.tot).slice(0, 2)]; if (!bs.includes(E.bil)) E.bil = bs[0]; const j = B.aj, tra = E.pago === 'tra' || !j.efectivo; E.visto = c.tot;
    const h = abierto(), porWa = B.st === 'no' || (B.st === 'ok' && desglosa(datos(), producto).faltan.length > 0);
    const pie = E.fase ? `<button class="o-b" disabled><span>${E.fase}</span></button>` : !h.abierto ? `<div class="o-avi" role="status"><p><b>Estamos cerrados.</b> ${h.abre ? `Abrimos ${h.abre.replace(/\.$/, '')}. ` : ''}Tu pedido queda guardado en este teléfono.</p>${botonWa('Escribir por WhatsApp', mensaje())}</div><button class="o-b" disabled><span>Enviar pedido</span><span>${cop(c.tot)}</span></button>`
      : porWa ? `${avisoH() || `<div class="o-avi" role="status"><p>${B.st === 'no' ? 'No pudimos conectarnos con el restaurante.' : 'Este pedido se toma por WhatsApp.'} Envíalo con un toque, ya va escrito.</p></div>`}<button class="o-b" data-wa><span>Pedir por WhatsApp</span><span>${cop(c.tot)}</span></button>` : `${avisoH()}<button class="o-b" data-envia><span>Enviar pedido</span><span>${cop(c.tot)}</span></button>`;
    return cab('Entrega y pago', 'pedido') + `<div class="o-cu">${modos()}${E.modo === 'dom' ? cam('dir', 'Dirección', 'autocomplete="street-address" placeholder="Cra 51B #82-100"') + `<div class="o-dos">${cam('bar', 'Barrio')}${cam('ref', 'Apto o referencia', 'placeholder="Opcional"')}</div>` : `<p class="o-av">${I('map-pin')}<span><b>Cra 53 #75-98</b><small>Dentro de Red Door</small></span></p>`}
    <div class="o-dos">${cam('nom', 'Nombre', 'autocomplete="given-name"')}${cam('cel', 'Celular', 'inputmode="tel" autocomplete="tel" placeholder="10 números"')}</div>
    <h3>¿Cómo pagas?</h3><div class="o-modo ${j.efectivo ? '' : 'uno'}">${[['tra', 'smartphone', 'Transferencia', 'Nequi o Bre-B'], ['efe', 'banknote', 'Efectivo', E.modo === 'dom' ? 'Al recibir' : 'Al recoger']].filter(([k]) => k === 'tra' || j.efectivo).map(([k, i, n, t]) => `<button data-pago="${k}" aria-pressed="${(k === 'tra') === tra}">${I(i)}<span><b>${n}</b><small>${t}</small></span></button>`).join('')}</div>
    ${tra ? `<div class="o-pag">${j.llave ? `<p class="o-fl"><span>Llave del restaurante<br><b class="o-llave">${esc(j.llave)}</b>${j.titular ? `<small>A nombre de ${esc(j.titular)}</small>` : ''}</span><button class="o-b s" data-copia="llave">${I('copy')}Copiar</button></p>` : '<p><b>La llave te llega por WhatsApp</b><small>Envía tu pedido y te escribimos para el pago.</small></p>'}<p class="o-fl"><span>Valor exacto<br><b>${cop(c.tot)}</b></span><button class="o-b s" data-copia="valor">${I('copy')}Copiar</button></p>${j.llave ? `<button class="o-b s" data-adj>${I(E.adj ? 'check' : 'paperclip')}${E.adj ? 'Comprobante adjunto' : 'Adjuntar comprobante'}</button>${E.err.adj ? `<em role="alert">${E.err.adj}</em>` : ''}<small>${E.adj ? `${esc(E.adj.n)}. Toca para cambiarlo.` : 'También puedes enviarlo después.'}</small>` : ''}</div>` : `<div class="o-pag"><p><b>¿Con cuánto pagas?</b></p><div class="o-chs">${bs.map((b, i) => `<button class="o-ch" data-bil="${b}" aria-pressed="${E.bil === b}">${i ? cop(b) : 'Valor justo'}</button>`).join('')}</div>${E.bil > c.tot ? `<p>Te llevamos <b>${cop(E.bil - c.tot)}</b> de cambio.</p>` : ''}</div>`}${resumen(0)}</div>
    <footer class="o-pie">${pie}</footer>`; },
  recibido: () => A ? cab('') + `<div class="o-cu o-rec"><div class="o-ver">${I('circle-check')}</div><h2>¡Pedido recibido!</h2><p>Pedido ${ref(A)}. El restaurante te responde en máximo 5 minutos.</p>${A.nota ? `<p class="o-nota">${A.nota}</p>` : ''}${resumen(0, A.c, A.modo, false)}<button class="o-b" data-sigue><span>Seguir mi pedido</span>${I('arrow-right')}</button>${botonWa('Enviar por WhatsApp', A.wa)}</div>` : S.pedido(),
  seguimiento: () => { if (!A) return S.pedido(); const e = A.et, dom = A.modo === 'dom';
    if (e === -2) return cab(`Pedido ${ref(A)}`) + `<div class="o-cu o-seg"><h2 role="status">No pudimos aceptar tu pedido</h2><p>Si ya pagaste, escríbenos por WhatsApp y lo solucionamos.</p>${botonWa('Escribir al restaurante', A.wa)}<button class="o-b" data-nuevo><span>Pedir otra vez</span></button></div>`;
    if (e < 0) return cab(`Pedido ${ref(A)}`) + `<div class="o-cu o-seg"><h2 role="status">No encontramos tu pedido</h2><p>Escríbele al restaurante, te responde enseguida.</p>${botonWa('Escribir al restaurante', A.wa)}<button class="o-b" data-nuevo><span>Pedir otra vez</span></button></div>`;
    const t = [['Esperando al restaurante', Date.now() - A.t > 12 * 60e3 ? 'Está tardando más de lo normal. Escríbele por WhatsApp.' : 'Te responde en máximo 5 minutos.'], ['Estamos preparando tu pedido', cuando(dom)], dom ? ['Tu pedido va en camino', cuando(dom)] : ['Tu pedido está listo', 'Recógelo en la Cra 53 #75-98.'], [`¡Buen provecho${A.nom ? ', ' + esc(A.nom) : ''}!`, 'Gracias por pedir en OuiOui Tacos.']][e];
    return cab(`Pedido ${ref(A)}`) + `<div class="o-cu o-seg"><h2 role="status">${t[0]}</h2><p>${t[1]}</p><ol>${[['Recibido', 'shopping-bag'], ['En la plancha', 'chef-hat'], dom ? ['En camino', 'bike'] : ['Listo', 'package-check'], ['Entregado', 'check']].map(([n, i], k) => `<li class="${k < e || e === 3 ? 'h' : k === e ? 'a' : ''}"><i>${I(k < e ? 'check' : i)}</i><b>${n}</b></li>`).join('')}</ol>${resumen(0, A.c, A.modo, false)}${botonWa('Escribir al restaurante', A.wa)}${e === 3 ? '<button class="o-b" data-nuevo><span>Pedir otra vez</span></button>' : ''}</div>`; },
};
/* la hora prometida sale de cuando la cocina lo tomó, con los mismos minutos que se anuncian al pedir */
function cuando(dom) { const h = m => hora(Math.ceil((bogota(A.ini || A.t).min + m) / 5) * 5), a = h(dom ? 35 : 20), b = h(45); if (Date.now() > (A.ini || A.t) + (dom ? 50 : 25) * 60e3) return dom ? 'Ya casi llega.' : 'Ya casi está listo.'; return dom ? `Llega entre las ${a.slice(-5) === b.slice(-5) ? a.slice(0, -6) : a} y ${b}` : `Listo a las ${a}`; }

let velo, panel, antes, ultimo = '';
function abre(paso) { if (!velo) { velo = document.createElement('div'); velo.className = 'o-velo'; velo.innerHTML = '<aside class="o-panel" role="dialog" aria-modal="true" aria-label="Tu pedido"></aside>'; document.body.append(velo); panel = velo.firstChild; velo.addEventListener('click', e => e.target === velo && cierraP()); }
  const nuevo = !E.paso; if (nuevo) antes = document.activeElement; const otro = E.paso !== paso; E.paso = paso; panel.dataset.paso = paso; panel.className = 'o-panel' + (otro && !nuevo ? ' o-cambia' : ''); const h = S[paso](), igual = !otro && h === ultimo; ultimo = h; otro ? (panel.innerHTML = h) : igual || pon(panel, h);
  if (nuevo) { void velo.offsetWidth; velo.classList.add('ab'); document.documentElement.classList.add('o-fijo'); $$('body > *').forEach(x => x !== velo && !['SCRIPT', 'STYLE'].includes(x.tagName) && (x.inert = true)); }
  if (otro) { $('[data-panel-x]', panel).focus({ preventScroll: true }); try { sessionStorage.setItem('ouioui-paso', paso); } catch { /* sin memoria */ } if (paso === 'seguimiento') mira(); if (paso === 'datos' && B.st === 'no' && Date.now() - B.t > 8000) carga(); } if (!igual || otro) emite('panel', paso); }
function cierraP() { if (!E.paso || ocupado) return; E.paso = ''; ultimo = ''; try { sessionStorage.removeItem('ouioui-paso'); } catch { /* sin memoria */ } velo.classList.remove('ab'); if (!E.f) document.documentElement.classList.remove('o-fijo'); $$('body > *').forEach(x => x.inert = false); antes?.isConnected && antes.focus({ preventScroll: true }); emite('panel', ''); }

/* ---------- enviar ---------- */
let ocupado = false;
function valida() { const x = E.d, r = {}; if (E.modo === 'dom') { if (!x.dir.trim()) r.dir = 'Escribe tu dirección'; if (!x.bar.trim()) r.bar = 'Escribe tu barrio'; } if (!x.nom.trim()) r.nom = 'Escribe tu nombre'; if (celular().length !== 10) r.cel = 'Deben ser 10 números'; E.err = r; if (Object.keys(r).length) { abre('datos'); $('.er input', panel)?.focus(); return false; } return true; }
const celular = () => E.d.cel.replace(/\D/g, '').replace(/^57(?=\d{10}$)/, '');
class Alto extends Error { constructor(aviso, paso = 'datos') { super('alto'); this.aviso = aviso; this.paso = paso; } }
const fase = t => { E.fase = t; if (E.paso === 'datos') abre('datos'); };
function recibe(id, f, v) { A = { id, numero: f.numero ?? null, t: Date.now(), ini: 0, et: etapa(f), ...v }; graba(K.int, null); E.car = []; E.cupon = ''; E.ficha = E.srv = null; E.cod = false; E.adj = null; E.aviso = null; guardaA(); guarda(); }
const quitaCodigo = () => { E.cupon = ''; E.ficha = null; E.cod = false; };
const YA_HABIA = 'Tu primer envío sí había llegado. Si cambiaste algo, escríbenos por WhatsApp.';
/* la base dijo que no (nada se creó): se pone al día lo que haga falta y se muestra su mensaje tal cual */
async function rechazo(r) {
  if (r.motivo !== 'freno') graba(K.int, null);
  if (r.motivo === 'codigo') quitaCodigo();
  if (['total', 'codigo', 'producto', 'formula'].includes(r.motivo)) await Promise.all([trae(9000).catch(() => {}), traePromos(9000)]);
  if (r.motivo === 'cerrado' || r.motivo === 'pago') await ajustes();
  if (r.motivo === 'pago') E.pago = 'tra';
  if (r.motivo === 'total' && typeof r.total === 'number') E.srv = { k: clave(), t: Date.now(), r };
  return new Alto({ t: esc(r.mensaje || 'No pudimos recibir tu pedido.'), wa: ['total', 'codigo'].includes(r.motivo) ? '' : 'Enviar por WhatsApp' }, ['producto', 'formula'].includes(r.motivo) ? 'pedido' : 'datos');
}
async function envia() {
  if (ocupado || !E.car.length || !valida()) return; ocupado = true; E.aviso = null; const visto = E.visto; let paso = 'datos', intento = null;
  try { fase('Enviando tu pedido…');
    /* un envío anterior quedó en duda: primero se mira si llegó, para no repetirlo */
    const previo = lee(K.int); if (previo?.pedido) { const f = await leerPedido(previo.pedido.id); if (f) { recibe(previo.pedido.id, f, { ...previo.vista, nota: previo.firma === firma() ? previo.vista.nota : YA_HABIA }); paso = 'recibido'; return; } }
    /* precios, disponibilidad y promociones de este momento */
    await Promise.all([trae(9000), traePromos(9000)]); const c = cuenta(), ag = [...new Set(E.car.flatMap(agotados))];
    if (ag.length) throw new Alto({ t: `Se acaba de agotar: ${ag.map(x => de(x).n).join(', ')}. Quítalo para seguir.` }, 'pedido');
    const h = abierto(); if (!h.abierto) throw new Alto(null); if (c.tot !== visto) throw new Alto({ t: `El valor cambió: ahora es <b>${cop(c.tot)}</b>. Revísalo y envía otra vez.` });
    const s = desglosa(datos(), producto); if (s.faltan.length) throw new Alto(null);
    /* el mismo identificador mientras no se sepa si llegó: así nunca sale doble */
    const id = previo?.pedido?.id || nuevoId(), dom = E.modo === 'dom', tra = E.pago === 'tra' || !B.aj.efectivo, notas = []; let recibo = null;
    if (tra && E.adj) { fase('Subiendo el comprobante…'); try { recibo = E.adj.url ||= await subirComprobante(E.adj.f, id); } catch { notas.push('El comprobante no subió. Envíalo por WhatsApp.'); } fase('Enviando tu pedido…'); } else if (tra) notas.push(B.aj.llave ? 'Falta tu comprobante. Envíalo por WhatsApp cuando pagues.' : 'Te escribimos por WhatsApp con la llave para el pago.');
    const pedido = { id, nombre: E.d.nom.trim(), telefono: celular(), direccion: dom ? lugar() : '', entrega: dom ? 'domicilio' : 'recoger', pago: tra ? 'transferencia' : 'efectivo', paga_con: !tra && E.bil > c.tot ? E.bil : null, comprobante_url: recibo,
      codigo: c.codigo?.ok ? E.cupon : '', total_visto: c.tot, formulas: E.car.flatMap(l => Array(l.q).fill(REGLAS.packs[l.id] ? l.id : l.combo ? 'combo' : '').filter(Boolean)),
      lineas: s.items.map(i => ({ produit_id: i.produit_id, quantite: i.quantite, extras: i.selected_extras.map(({ extraName, optionName }) => ({ extraName, optionName })), excluded_ingredients: i.excluded_ingredients, commentaire: i.commentaire })) };
    intento = { pedido, t: Date.now(), firma: firma(), vista: { c, modo: E.modo, cupon: E.cupon, nom: E.d.nom.trim(), wa: mensaje(id), nota: notas.join(' ') } }; graba(K.int, intento);
    /* con la red cortada se repite una vez, con el mismo pedido */
    let r; try { r = await crearPedido(pedido); } catch (e) { if (e.tipo !== 'red') throw e; await new Promise(z => setTimeout(z, 1800)); r = await crearPedido(pedido); }
    if (!r.ok) throw await rechazo(r);
    const final = segunBase(c, r), vista = { ...intento.vista, c: final, wa: mensaje(id, r.numero, final) };
    if (r.repetido && final.tot !== c.tot) vista.nota = YA_HABIA;
    recibe(id, r, vista); paso = 'recibido';
  } catch (e) {
    if (e instanceof Alto) { E.aviso = e.aviso; paso = e.paso; }
    else { const duda = !!intento && e.tipo === 'red'; if (intento && !duda) graba(K.int, null); console.warn('envío:', e.message); E.aviso = { t: '<b>Tu pedido no salió.</b> Sigue guardado aquí. Inténtalo otra vez o envíalo por WhatsApp.', wa: 'Enviar por WhatsApp', id: duda ? intento.pedido.id : null }; }
  } finally { ocupado = false; E.fase = ''; if (E.paso) abre(paso); refresca(); }
}
const firma = () => JSON.stringify([E.car, E.modo, E.cupon, E.pago, E.d]);

/* ---------- seguimiento: cada 10 s, solo con la página a la vista ---------- */
/* -1: ya no aparece; -2: el restaurante lo rechazó */
function etapa(f) { if (!f) return 0; const c = f.estado_cocina; return f.statut === 'rechazado' ? -2 : f.statut === 'finalisee' || c === 'servido' || c === 'entregada' ? 3 : c === 'listo' ? 2 : f.statut === 'en_cours' || c === 'recibido' ? 1 : 0; }
let tM, nada = 0;
async function mira() { clearTimeout(tM); if (!A || A.et === 3 || A.et < 0) return; if (document.visibilityState === 'visible') { const id = A.id; try { const f = await leerPedido(id); if (A?.id !== id) return; if (f) { nada = 0; A.et = etapa(f); A.ini = Date.parse(f.date_envoi_cuisine || '') || A.ini; } else if (++nada > 1) A.et = -1; guardaA(); refresca(); } catch { /* sin red: se intenta en la próxima vuelta */ } }
  clearTimeout(tM); if (E.paso === 'seguimiento' && A && A.et >= 0 && A.et < 3) tM = setTimeout(mira, 10000); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') return; if (A) mira(); if (Date.now() - B.t > 120e3) carga(); });

/* ---------- comprobante ---------- */
const archivo = document.createElement('input'); archivo.type = 'file'; archivo.accept = 'image/*,application/pdf'; archivo.hidden = true; archivo.tabIndex = -1; archivo.setAttribute('aria-hidden', 'true'); document.body.append(archivo);
archivo.addEventListener('change', () => { const f = archivo.files[0]; archivo.value = ''; if (!f) return; delete E.err.adj; if (!sirve(f)) E.err.adj = 'Debe ser una foto o un PDF.'; else if (f.size > (/pdf/i.test(f.type) ? TOPE_MB : 40) * 1048576) E.err.adj = `El archivo pesa demasiado. Máximo ${TOPE_MB} MB.`; else E.adj = { f, n: f.name || 'Comprobante' }; if (E.paso === 'datos') abre('datos'); });
async function copia(b, t) { try { await navigator.clipboard.writeText(t); } catch { const x = document.createElement('textarea'); x.value = t; x.style.cssText = 'position:fixed;opacity:0'; panel.append(x); x.select(); try { document.execCommand('copy'); } catch { /* no se puede copiar */ } x.remove(); } b.innerHTML = I('check') + 'Copiado'; }

function vuela(bot) { const im = (bot.closest('[data-prod]') || document).querySelector('img'), z = $$('[data-carrito]').find(x => x.offsetWidth && getComputedStyle(x).visibility !== 'hidden'); if (!im || !bot.closest('[data-prod]') || !z || quieto()) return; const a = im.getBoundingClientRect(), b = z.getBoundingClientRect(), k = im.cloneNode(); k.removeAttribute('class'); k.style.cssText = `position:fixed;left:${a.left}px;top:${a.top}px;width:${a.width}px;height:${a.height}px;object-fit:contain;z-index:999;pointer-events:none;margin:0`; document.body.append(k);
  const dx = b.left + b.width / 2 - a.left - a.width / 2, dy = b.top + b.height / 2 - a.top - a.height / 2; k.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${dx * .45}px,${dy * .45 - 90}px) scale(.55) rotate(-8deg)`, opacity: 1, offset: .5 }, { transform: `translate(${dx}px,${dy}px) scale(.08)`, opacity: .3 }], { duration: 620, easing: 'cubic-bezier(.5,0,.3,1)' }).onfinish = () => k.remove(); }

/* ---------- la página al día: precios, agotados, abierto o cerrado ---------- */
/* data-v: 'plato', 'combo', 'combo.antes', 'duo.ahorro', 'chiqui.dos', 'desde' */
const valor = k => { const [id, x] = k.split('.'); if (id === 'desde') return Math.min(...P.filter(p => p.cat === 'oui').map(p => p.p)); if (x === 'dos') return precio(id) * 2; return (id === 'combo' ? COMBO : de(id))[x || 'p']; };
function apaga(b, no, n) { if (b.disabled !== no) { const z = b.matches('.mas') ? $(':scope>span', b) : b; b.disabled = no; b.closest('[data-prod]')?.classList.toggle('ago', no); if (no) { b.antes = [...z.childNodes]; z.textContent = 'Agotado hoy'; } else z.replaceChildren(...b.antes); } if (b.hasAttribute('aria-label')) b.setAttribute('aria-label', no ? `${n}, agotado hoy` : `Agregar ${n}, ${cop(precio(b.dataset.add))}`); }
/* ---------- lo que se anuncia: solo lo que de verdad está en la base ---------- */
const reloj12 = m => `${Math.floor(m / 60) % 12 || 12}${m % 60 ? ':' + String(m % 60).padStart(2, '0') : ''}`, mitad = m => m % 1440 < 720 ? 'a.\u00a0m.' : 'p.\u00a0m.';
const tramo = a => a.de === null ? 'todo el día' : `de ${reloj12(a.de)}${mitad(a.de) === mitad(a.a) ? '' : ' ' + mitad(a.de)} a ${reloj12(a.a)}\u00a0${mitad(a.a)}`;
/* null mientras cargan: se quedan los textos de la página */
function avisos() {
  if (B.promos === null || B.st === '') return null;
  const hoy = anuncios(B.promos, Date.now()).filter(a => a.hoy), dos = hoy.find(a => a.modo === 'lleva' && a.lleva === 2 && a.gratis === 1 && a.min === null && a.productos.includes(B.pr.chiqui?.id));
  const envio = hoy.find(a => a.aplica === 'envio' && a.modo === 'porcentaje' && a.valor === 100), dan = regalos();
  let regalo = null; for (const a of hoy) { const r = a.modo === 'regalo' && dan.find(x => a.productos.includes(x.producto)); if (r) { regalo = { nombre: nombreRegalo(r), min: a.min }; break; } }
  return { dos: dos ? 'hoy ' + tramo(dos) : null, envio: envio ? (envio.min ? 'desde ' + cop(envio.min) : 'hoy') : null, regalo: regalo ? { nombre: regalo.nombre, t: regalo.min ? 'desde ' + cop(regalo.min) : 'hoy' } : null };
}
let anunciado = '';
function pintaAvisos() {
  const a = avisos(); if (!a) return;
  $$('[data-2x1]').forEach(x => x.style.display = a.dos ? '' : 'none');
  if (a.dos) $$('[data-cuando]').forEach(x => { const t = x.dataset.cuando ? a.dos[0].toUpperCase() + a.dos.slice(1) + x.dataset.cuando : a.dos; if (x.textContent !== t) x.textContent = t; });
  const k = JSON.stringify(a); if (k !== anunciado) { anunciado = k; emite('avisos', a); }
}
function pintaCarta() { pintaAvisos(); $$('main [data-add]').forEach(b => apaga(b, !disponible(b.dataset.add), de(b.dataset.add).n)); $$('main [data-pack]').forEach(b => apaga(b, !disponible(b.dataset.pack), de(b.dataset.pack).n)); $$('[data-v]').forEach(x => { const t = cop(valor(x.dataset.v)); if (x.textContent !== t) x.textContent = t; });
  const h = abierto(); $$('[data-estado]').forEach(e => { e.classList.toggle('no', !h.abierto); if (e.textContent !== h.corto) e.textContent = h.corto; }); $$('[data-wa-pie]').forEach(a => { a.href = `https://wa.me/${B.aj.whatsapp}`; const n = B.aj.whatsapp.slice(2); a.textContent = `${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`; });
  const sig = A && A.et >= 0 && A.et < 3; $$('.p-pedir').forEach(a => { const t = sig ? 'Seguir mi pedido' : 'Pedir'; if (a.textContent !== t) { a.textContent = t; sig ? a.setAttribute('data-sigue', '') : a.removeAttribute('data-sigue'); } }); }
function refresca() { const c = cuenta(); guarda(); $$('[data-n]').forEach(x => { if (x.textContent !== String(c.n)) { x.textContent = c.n; if (!quieto()) x.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.5)' }, { transform: 'scale(1)' }], { duration: 320, easing: 'ease-out' }); } }); $$('[data-total]').forEach(x => x.textContent = cop(c.tot)); $$('[data-si-carrito]').forEach(x => x.classList.toggle('hay', c.n > 0)); $$('[data-metas]').forEach(x => x.innerHTML = metasH());
  $$('[data-cuantos]').forEach(x => { const q = E.car.filter(l => l.id === x.dataset.cuantos).reduce((s, l) => s + l.q, 0); x.textContent = q || ''; x.hidden = !q; }); pintaCarta(); pintaF(); if (E.paso) abre(E.paso); emite('cambio', c); }
function pintaF() { $$('[data-opciones]').forEach(x => pon(x, opciones())); $$('[data-compra]').forEach(x => pon(x, compra())); }
function sumar(id, o) { const l = E.car.find(x => x.id === id && !det(ln(id, o)).length && !det({ ...x, id: x.id }).replace(de(id).pack ? de(id).d : '', '')); l ? l.q++ : E.car.push(ln(id, o)); }
const alt = (a, x) => a.includes(x) ? a.filter(y => y !== x) : [...a, x];
function ficha(id, i) { cierraP(); E.ed = i ?? null; E.f = i != null ? clona(E.car[i]) : ln(id); document.documentElement.classList.add('o-fijo'); emite('ficha', E.f); pintaF(); }
function cierraF() { if (!E.f) return; E.f = E.ed = null; document.documentElement.classList.remove('o-fijo'); emite('cierra'); }
document.addEventListener('click', ev => { const b = ev.target.closest('button,a,[data-ficha]'); if (!b || b.disabled) return; const d = b.dataset, f = E.f, has = k => k in d; if (ocupado) return;
  if (has('add')) { vuela(b); const p = de(d.add); E.aviso = null; sumar(d.add); refresca(); return emite('agregado', p); }
  if (has('pack')) { vuela(b); E.aviso = null; sumar(d.pack); refresca(); return emite('agregado', de(d.pack)); }
  if (has('panel')) { E.err = {}; E.aviso = null; return abre(d.panel || 'pedido'); } if (has('panelX')) return cierraP();
  if (has('ficha')) return ficha(d.ficha); if (has('editar')) return ficha(null, +d.editar); if (has('cierra')) return cierraF();
  if (has('guarda')) { vuela(b); const p = de(f.id), ed = E.ed; if (ed != null) E.car[ed] = f; else if (det(f)) E.car.push(f); else { const l = E.car.find(x => x.id === f.id && !det(x)); l ? l.q += f.q : E.car.push(f); } cierraF(); refresca(); if (ed != null) return abre('pedido'); return emite('agregado', p); }
  if (has('combo')) f.combo = !f.combo; else if (has('bowl')) f.bowl = !!d.bowl; else if (has('sin')) f.sin = alt(f.sin, d.sin); else if (has('ex')) f.ex = alt(f.ex, d.ex); else if (has('q')) f.q = Math.max(1, f.q + +d.q);
  else if (has('hazcombo')) E.car[+d.hazcombo].combo = true; else if (has('lp')) E.car[+d.lp].q++; else if (has('lm')) { E.aviso = null; if (!--E.car[+d.lm].q) E.car.splice(+d.lm, 1); } else if (has('menos')) { const i = E.car.findIndex(l => l.id === d.menos); if (i >= 0 && !--E.car[i].q) E.car.splice(i, 1); }
  else if (has('modo')) E.modo = d.modo; else if (has('pago')) E.pago = d.pago; else if (has('bil')) E.bil = +d.bil; else if (has('adj')) return archivo.click(); else if (has('quitacod')) { quitaCodigo(); E.err = {}; }
  else if (has('cod')) { E.cod = true; abre('pedido'); return $('[name=cod]').focus(); }
  else if (has('copia')) return copia(b, d.copia === 'llave' ? B.aj.llave : String(cuenta().tot));
  else if (has('envia')) return envia();
  else if (has('wa')) { if (!valida()) return; const t = enlace(mensaje()), v = window.open(t, '_blank'); if (v) v.opener = null; else location.href = t; E.aviso = { t: '<b>Te abrimos WhatsApp.</b> Tu pedido llega cuando envíes el mensaje.', listo: 1 }; }
  else if (has('sigue')) { ev.preventDefault(); return A ? abre('seguimiento') : abre('pedido'); } else if (has('nuevo')) { if (E.paso !== 'seguimiento') { E.car = []; quitaCodigo(); } /* desde el seguimiento, lo que haya es de un pedido nuevo */ E.srv = null; graba(K.int, null); E.aviso = null; if (E.paso === 'seguimiento') { A = null; guardaA(); } cierraP(); return refresca(); } else return;
  if ('combo bowl sin ex q'.split(' ').some(has)) { pintaF(); emite('opciones', E.f); } else refresca(); });
document.addEventListener('input', e => { const d = e.target.dataset; if (d.d) { E.d[d.d] = e.target.value; guarda(); delete E.err[d.d]; const c = e.target.closest('.er'); if (c) { c.classList.remove('er'); const m = $('em', c); if (m) m.style.visibility = 'hidden'; } } if ('nota' in d && E.f) E.f.nota = e.target.value; });
let revisando = false;
/* la base dice si el código sirve y devuelve su ficha: la cuenta del teléfono la usa y la base la repite al recibir el pedido */
async function aplica(cod) {
  if (revisando) return; revisando = true;
  try { const c = cuenta(), r = await validarCodigo(cod, celular().length === 10 ? celular() : null, { entrega: E.modo === 'dom' ? 'domicilio' : 'recoger', neto: c.neto });
    if (r.ok) { E.err = {}; E.cupon = cod; E.ficha = r.promocion; E.cod = false; } else E.err = { cod: r.mensaje };
  } catch { E.err = { cod: 'No pudimos revisar el código. Inténtalo otra vez.' }; }
  revisando = false; refresca();
}
document.addEventListener('submit', e => { e.preventDefault(); const cod = e.target.cod?.value.trim().toUpperCase(); if (cod) aplica(cod); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') E.paso ? cierraP() : cierraF(); });

/* llama a f una sola vez cuando e está cerca de la pantalla (margen en alturas de pantalla): las fotos bajan a medida que se acercan.
   espera: si la página solo pasa de largo (el botón Pedir salta a la carta), no se baja nada */
function cerca(e, f, margen = 1.5, espera = 0) { let ya = 0, t; const va = () => { if (!ya) { ya = 1; o?.disconnect(); f(); } }; const o = 'IntersectionObserver' in window ? new IntersectionObserver(es => { clearTimeout(t); if (es[es.length - 1].isIntersecting) espera ? t = setTimeout(va, espera) : va(); }, { rootMargin: `${margen * 100}% 0px` }) : null; o ? o.observe(e) : va(); }

const armaCerca = new Promise(f => cerca($('#arma'), f, .8, 350));

/* arranque: lo llama app.js cuando la página ya está armada */
async function inicia() {
  carga(); setInterval(() => { if (document.visibilityState === 'visible') { pintaCarta(); if (E.paso === 'pedido' || E.paso === 'datos') { if (!ocupado) refresca(); } } }, 30e3);
  let p = ''; try { p = sessionStorage.getItem('ouioui-paso') || ''; } catch { /* sin memoria */ } if (A && (p === 'recibido' || p === 'seguimiento')) abre('seguimiento'); else if (A) mira();
  /* si la página se cerró a mitad de un envío, se mira si alcanzó a llegar */
  const i = lee(K.int); if (i?.pedido) try { const f = await leerPedido(i.pedido.id); if (!f) return Date.now() - i.t > 24 * H && graba(K.int, null); if (ocupado) return; recibe(i.pedido.id, f, i.vista); refresca(); abre('recibido'); } catch { /* sin red: envia() lo vuelve a mirar */ }
}
recupera();
window.OUI = { $, $$, img, I, cop, esc, P, CAT, EX, COMBO, PACKS, E, de, ln, uni, det, cuenta, letra, mini, opciones, compra, metasH, abre, cierraP, ficha, cierraF, refresca, quieto, sumar, cerca, armaCerca, inicia };
