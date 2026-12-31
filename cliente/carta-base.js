/* Une cada plato de la página con su producto de la base, por nombre: sin tildes, mayúsculas, signos ni "x8". */
export const normal = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\bx ?\d+\b/g, ' ').replace(/\s+/g, ' ').trim();
/* nombres aceptados para cada plato (ya normalizados). BOWL PARIS existe en la base y no está en esta carta: se ignora. */
export const NOMBRES = {
  costeno: ['costeno'], crispy: ['crispy'], bacon: ['bacon cheese', 'bacon'], chiqui: ['chiqui'], europeo: ['europeo'], porky: ['porky'], sugar: ['sugar'], veggie: ['veggie'],
  'papas-parisina': ['papas parisina', 'papas parisinas'], 'papas-quilla': ['papas quilla'], 'papas-newyork': ['papas new york', 'papas newyork'], salchipape: ['le salchipape', 'salchipape'],
  aros: ['aros de cebolla'], nachos: ['nachos ouioui', 'nachos oui oui', 'nachos'], rollos: ['rollos', 'rollos de tocineta y mozzarella'],
  coca: ['coca cola'], 'coca-zero': ['coca cola zero', 'coca zero'],
};
/* filas de products -> { idPlato: { id, n, p, hay } }; un plato que no está en la base no aparece */
export function une(filas) {
  const por = new Map(); for (const f of filas || []) { if (!f?.id) continue; const k = normal(f.nom_produit), v = por.get(k); if (!v || (v.estado !== 'disponible' && f.estado === 'disponible')) por.set(k, f); }
  const r = {}; for (const [plato, nombres] of Object.entries(NOMBRES)) { const f = nombres.map(n => por.get(n)).find(Boolean); if (!f) continue; const p = Math.round(Number(f.prix_vente)); r[plato] = { id: f.id, n: String(f.nom_produit), p: p > 0 ? p : null, hay: f.estado === 'disponible', cat: f.categoria_id ?? null }; }
  return r;
}
