import type { SelectedProductExtraOption } from '../../types';
import { formatTableName } from '../../utils/tableName';
import { numeroPedido } from '../../utils/numeroPedido';
import type {
  AvisoAnulado,
  Estacion,
  FilaAnulado,
  FilaPedido,
  FilaPlato,
  FiltroEstacion,
  IngredienteCarta,
  Linea,
  PlatoCarta,
  Preparacion,
  Ticket,
  TicketReciente,
} from './tipos';

/** Plats terminés sur cet appareil : `<id du plat>@<heure d'envoi>` → heure du « Listo ». */
export type Memoria = Record<string, number>;

export interface Contexto {
  ingredientes: Record<string, string>;
  estaciones: Record<string, Estacion>;
  memoria: Memoria;
}

interface Envio {
  envio: number;
  platos: FilaPlato[];
}

/** Écart toléré entre l'horloge de la salle et celle de la cuisine. */
const MARGEN_RELOJ = 2 * 60_000;

const ms = (fecha: string | null | undefined): number | undefined => {
  const valor = fecha ? Date.parse(fecha) : NaN;
  return Number.isNaN(valor) ? undefined : valor;
};

const sinAcentos = (texto: string) =>
  texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/* ---------- stations ---------- */

const estacionDeTexto = (texto?: string | null): Estacion | undefined => {
  const t = sinAcentos(texto ?? '');
  if (/bebida|gaseosa|jugo|cerveza|coca|agua\b/.test(t)) return 'Bebidas';
  if (/entrada|acompana|freidora|frito|papas|aros|nachos|salchipap|rollos/.test(t)) return 'Freidora';
  if (/\boui\b|taco|plancha/.test(t)) return 'Plancha';
  return undefined;
};

/** La catégorie décide ; le nom du plat sert si elle est inconnue ; sinon Plancha. */
export const estacionDe = (categoria?: string | null, plato?: string | null): Estacion =>
  estacionDeTexto(categoria) ?? estacionDeTexto(plato) ?? 'Plancha';

/* ---------- envois d'une commande ---------- */

export const claveMemoria = (platoId: string, envio: number) => `${platoId}@${envio}`;

export const enviosDe = (pedido: FilaPedido): Envio[] => {
  const porHora = new Map<number, FilaPlato[]>();
  (pedido.order_items ?? []).forEach(plato => {
    if (plato.estado === 'en_attente' || plato.estado === 'annule') return;
    const envio = ms(plato.date_envoi) ?? ms(pedido.date_envoi_cuisine) ?? ms(pedido.date_creation) ?? 0;
    porHora.set(envio, [...(porHora.get(envio) ?? []), plato]);
  });
  return [...porHora].map(([envio, platos]) => ({ envio, platos })).sort((a, b) => a.envio - b.envio);
};

/**
 * Un envoi est terminé si tous ses plats sont « listo » (base ou mémoire de l'appareil),
 * ou si la commande entière est passée à « listo » après lui et qu'un envoi plus récent existe.
 * Ce second cas protège des tables restées ouvertes en salle, qui réécrivent « enviado ».
 */
const terminado = (envio: Envio, pedido: FilaPedido, esUltimo: boolean, memoria: Memoria): boolean => {
  if (envio.platos.every(p => p.estado === 'listo' || memoria[claveMemoria(p.id, envio.envio)] !== undefined)) {
    return true;
  }
  const listo = ms(pedido.date_listo_cuisine);
  return !esUltimo && listo !== undefined && envio.envio + MARGEN_RELOJ <= listo;
};

export const enviosPendientes = (pedido: FilaPedido, memoria: Memoria): Envio[] => {
  const envios = enviosDe(pedido);
  return envios.filter((e, i) => !terminado(e, pedido, i === envios.length - 1, memoria));
};

/* ---------- lignes d'un ticket ---------- */

const ES_ID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
const ES_TAMANO = /tama|talla|porcion|presentacion/;
const ES_RETIRO = /^(retirar|quitar|sin)\b/;

const nombreIngrediente = (id: string, ingredientes: Record<string, string>) =>
  ingredientes[id] ?? (ES_ID.test(id) ? 'ingrediente sin nombre, pregunta en salón' : id);

const unicos = (lista: string[]) => [...new Set(lista.filter(Boolean))];

const leerExtras = (extras: SelectedProductExtraOption[]) => {
  const con: string[] = [];
  const sin: string[] = [];
  const tamanos: string[] = [];
  extras.forEach(extra => {
    const grupo = sinAcentos(extra.extraName ?? '');
    const opcion = (extra.optionName ?? '').trim();
    if (!opcion) return;
    if (ES_TAMANO.test(grupo)) tamanos.push(opcion);
    else if (ES_RETIRO.test(grupo)) sin.push(opcion.replace(/^sin\s+/i, ''));
    else if (/^sin\s/i.test(opcion)) sin.push(opcion.slice(4).trim());
    else con.push(opcion.replace(/^con\s+/i, ''));
  });
  return { con, sin, tamanos };
};

/** La carta guarda nombres en mayúsculas («BACON CHEESE»): en cocina se leen mejor así: «Bacon cheese». */
export const nombreVisible = (nombre: string): string => {
  const letras = nombre.replace(/\bx\s*\d+/gi, '');
  if (letras !== letras.toUpperCase()) return nombre;
  return nombre.toLowerCase().replace(/(^|-)(\p{L})/gu, (_, antes: string, letra: string) => antes + letra.toUpperCase());
};

const esDomicilio = (plato: Pick<FilaPlato, 'nom_produit'>) => sinAcentos(plato.nom_produit) === 'domicilio';

const avanceDe = (platos: FilaPlato[]): Preparacion | null => {
  if (platos.every(p => p.preparacion === 'hecho')) return 'hecho';
  return platos.some(p => p.preparacion) ? 'en_curso' : null;
};

const lineasDe = (platos: FilaPlato[], ctx: Contexto): Linea[] => {
  const lineas = new Map<string, Linea>();
  const grupos = new Map<string, FilaPlato[]>();
  const deCocina = platos.filter(p => !esDomicilio(p));
  (deCocina.length > 0 ? deCocina : platos).forEach(plato => {
    const { con, sin: retirados, tamanos } = leerExtras(plato.selected_extras ?? []);
    const sin = unicos([
      ...(plato.excluded_ingredients ?? []).map(id => nombreIngrediente(id, ctx.ingredientes)),
      ...retirados,
    ]);
    const nota = plato.commentaire?.trim() ?? '';
    const visible = nombreVisible(plato.nom_produit);
    const nombre = tamanos.length > 0 ? `${visible} (${tamanos.join(', ')})` : visible;
    const base = [plato.produit_id ?? nombre, nombre, [...sin].sort().join('+'), [...con].sort().join('+')].join('|');
    /* Une note vaut pour un plat précis : on ne le regroupe pas. */
    const clave = nota ? `${base}|${plato.id}` : base;
    const existente = lineas.get(clave);
    const grupo = [...(grupos.get(clave) ?? []), plato];
    grupos.set(clave, grupo);
    if (existente) {
      existente.cantidad += plato.quantite;
      existente.platoIds.push(plato.id);
      existente.preparacion = avanceDe(grupo);
      return;
    }
    lineas.set(clave, {
      clave,
      cantidad: plato.quantite,
      nombre,
      estacion: (plato.produit_id ? ctx.estaciones[plato.produit_id] : undefined) ?? estacionDe(null, plato.nom_produit),
      sin,
      con: unicos(con),
      nota,
      platoIds: [plato.id],
      preparacion: avanceDe(grupo),
    });
  });
  return [...lineas.values()];
};

/* ---------- titre du ticket ---------- */

const nombreMesa = (nombre: string | null) => formatTableName(nombre).replace(/^table\b/i, 'Mesa');

const titulo = (nombre: string, corto: string): { numero: string; destino: string } => {
  const mesa = nombreMesa(nombre);
  const cifra = mesa.match(/\d+/)?.[0];
  return cifra ? { numero: cifra, destino: mesa } : { numero: mesa, destino: `Pedido ${corto}` };
};

const identidad = (pedido: FilaPedido): { numero: string; destino: string } => {
  const corto = numeroPedido(pedido);
  if (nombreMesa(pedido.table_nom)) return titulo(pedido.table_nom!, corto);
  const aDomicilio = pedido.type === 'pedir_en_linea' || (pedido.order_items ?? []).some(esDomicilio);
  const cliente = pedido.client_nom?.trim();
  return { numero: corto, destino: `${aDomicilio ? 'Domicilio' : 'Para llevar'}${cliente ? `, ${cliente}` : ''}` };
};

const aTicket = (pedido: FilaPedido, { envio, platos }: Envio, primero: boolean, ctx: Contexto): Ticket => ({
  clave: `${pedido.id}-${envio}`,
  pedidoId: pedido.id,
  envio,
  ...identidad(pedido),
  adicion: !primero,
  lineas: lineasDe(platos, ctx),
  platoIds: platos.map(p => p.id),
  empezado: platos.some(p => p.preparacion),
});

export const ticketsPendientes = (pedidos: FilaPedido[], ctx: Contexto): Ticket[] =>
  pedidos
    .filter(p => p.estado_cocina === 'recibido')
    .flatMap(pedido => {
      const envios = enviosDe(pedido);
      let pendientes = enviosPendientes(pedido, ctx.memoria);
      /* Commande encore « recibido » sans envoi en attente : l'écriture a été coupée.
         Le dernier ticket reste à l'écran, sinon la salle ne serait jamais prévenue. */
      if (pendientes.length === 0) pendientes = envios.slice(-1);
      return pendientes.map(e => aTicket(pedido, e, e.envio === envios[0]?.envio, ctx));
    })
    .sort((a, b) => a.envio - b.envio);

export const ticketsRecientes = (pedidos: FilaPedido[], ctx: Contexto): TicketReciente[] =>
  pedidos
    .flatMap(pedido => {
      const envios = enviosDe(pedido);
      const enCocina = pedido.estado_cocina === 'recibido';
      const pendientes = new Set(
        enCocina ? ticketsPendientes([pedido], ctx).map(t => t.envio) : [],
      );
      return envios
        .filter(e => !pendientes.has(e.envio))
        .map(e => {
          const enEquipo = Math.max(0, ...e.platos.map(p => ctx.memoria[claveMemoria(p.id, e.envio)] ?? 0));
          const esUltimo = e.envio === envios[envios.length - 1]?.envio;
          return {
            ...aTicket(pedido, e, e.envio === envios[0]?.envio, ctx),
            listoEn: enEquipo || (esUltimo && !enCocina ? ms(pedido.date_listo_cuisine) : undefined),
            puedeVolver: enCocina || pedido.estado_cocina === 'listo',
          };
        });
    })
    .sort((a, b) => (b.listoEn ?? b.envio) - (a.listoEn ?? a.envio));

/* ---------- plats anulés ---------- */

/** Écart toléré entre l'horloge de la base et celle de la cuisine, quand seule la quantité a baissé. */
const MARGEN_TOQUE = 10_000;

/**
 * Le plat était-il commencé ? La base le dit, sauf si le retrait est arrivé avant le toucher de la cuisine (réseau lent) :
 * on regarde alors ce qui a été touché sur cet écran.
 */
const estabaEmpezado = (fila: FilaAnulado, tocados: Memoria): boolean => {
  if (fila.empezado) return true;
  const { id, estado, quantite } = fila.plato ?? {};
  const tocado = id === undefined ? undefined : tocados[id];
  if (tocado === undefined || estado !== 'enviado') return false;
  return fila.cantidad >= (quantite ?? 0) || (ms(fila.anulado_en) ?? 0) >= tocado - MARGEN_TOQUE;
};

export const avisosAnulados = (filas: FilaAnulado[], vistos: Memoria, ctx: Contexto, tocados: Memoria = {}): AvisoAnulado[] => {
  const porPedido = new Map<string, FilaAnulado[]>();
  filas.forEach(fila => {
    if (vistos[fila.id] !== undefined || esDomicilio(fila) || !estabaEmpezado(fila, tocados)) return;
    porPedido.set(fila.order_id, [...(porPedido.get(fila.order_id) ?? []), fila]);
  });
  return [...porPedido]
    .map(([pedidoId, quitados]) => {
      const { numero, mesa } = quitados[0]!;
      const corto = numeroPedido({ id: pedidoId, numero });
      return {
        clave: pedidoId,
        ...(mesa ? titulo(mesa, corto) : { numero: corto, destino: `Pedido ${corto}` }),
        desde: Math.max(...quitados.map(f => ms(f.anulado_en) ?? 0)),
        lineas: lineasDe(
          quitados.map(f => ({
            produit_id: f.plato?.produit_id ?? null,
            excluded_ingredients: f.plato?.excluded_ingredients ?? null,
            commentaire: f.plato?.commentaire ?? null,
            selected_extras: f.plato?.selected_extras ?? null,
            id: String(f.id),
            nom_produit: f.nom_produit,
            quantite: f.cantidad,
            estado: 'annule',
            date_envoi: null,
          })),
          ctx,
        ),
      };
    })
    .sort((a, b) => a.desde - b.desde);
};

/* ---------- filtre et compteur ---------- */

export const lineasVisibles = (ticket: Pick<Ticket, 'lineas'>, filtro: FiltroEstacion): Linea[] =>
  filtro === 'Todo' ? ticket.lineas : ticket.lineas.filter(l => l.estacion === filtro);

export const contarPorPreparar = (tickets: Ticket[], filtro: FiltroEstacion): Array<[string, number]> => {
  const total = new Map<string, number>();
  tickets.forEach(ticket =>
    lineasVisibles(ticket, filtro).forEach(linea => {
      if (linea.preparacion === 'hecho') return;
      total.set(linea.nombre, (total.get(linea.nombre) ?? 0) + linea.cantidad);
    }),
  );
  return [...total];
};

/* ---------- heures ---------- */

export const formatoTranscurrido = (milisegundos: number): string => {
  const segundos = Math.max(0, Math.floor(milisegundos / 1000));
  const minutos = Math.floor(segundos / 60);
  if (minutos < 100) return `${minutos}:${String(segundos % 60).padStart(2, '0')}`;
  const horas = Math.floor(minutos / 60);
  return horas < 24 ? `${horas} h ${minutos % 60}` : `${Math.floor(horas / 24)} d`;
};

export const formatoHora = (instante: number): string => {
  const fecha = new Date(instante);
  const h = fecha.getHours();
  return `${h % 12 || 12}:${String(fecha.getMinutes()).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`;
};

/* ---------- agotado ---------- */

export const platosConIngredientes = (platos: PlatoCarta[], elegidos: ReadonlySet<string>): PlatoCarta[] =>
  platos.filter(p => p.ingredientes.some(id => elegidos.has(id)));

/** Seuls les ingrédients présents dans une recette peuvent retirer un plat. */
export const ingredientesUtiles = (ingredientes: IngredienteCarta[], platos: PlatoCarta[]): IngredienteCarta[] => {
  const usados = new Set(platos.flatMap(p => p.ingredientes));
  return ingredientes.filter(i => usados.has(i.id)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
};

/* ---------- mémoire de l'appareil ---------- */

const UN_DIA = 24 * 60 * 60_000;

export const podar = <T = number>(
  registro: Record<string, T>,
  ahora: number,
  cuando: (valor: T) => number = Number,
): Record<string, T> =>
  Object.fromEntries(Object.entries<T>(registro).filter(([, valor]) => ahora - cuando(valor) < UN_DIA));

/* ---------- avancement pas encore enregistré dans la base ---------- */

/** `<id du plat>` → valeur à écrire. Gardé sur l'appareil tant que la base ne l'a pas. */
export type SinGuardar = Record<string, { valor: Preparacion; cuando: number }>;

export const anotar = (cola: SinGuardar, ids: string[], valor: Preparacion, cuando: number): SinGuardar => ({
  ...cola,
  ...Object.fromEntries(ids.map(id => [id, { valor, cuando }])),
});

/** Retire ce qui vient d'être écrit, sauf si une valeur plus récente l'a remplacé. */
export const quitarGuardados = (cola: SinGuardar, lote: SinGuardar): SinGuardar =>
  Object.fromEntries(Object.entries(cola).filter(([id, cambio]) => lote[id] !== cambio));

/** Un plat retiré ou servi n'est plus dans la lecture : le garder dans la file ferait échouer chaque envoi. */
export const soloPresentes = (cola: SinGuardar, pedidos: FilaPedido[]): SinGuardar => {
  const presentes = new Set(pedidos.flatMap(p => (p.order_items ?? []).filter(i => i.estado === 'enviado' || i.estado === 'listo').map(i => i.id)));
  const quedan = Object.entries(cola).filter(([id]) => presentes.has(id));
  return quedan.length === Object.keys(cola).length ? cola : Object.fromEntries(quedan);
};

/** La valeur en attente l'emporte sur celle lue dans la base. */
export const aplicarSinGuardar = (pedidos: FilaPedido[], cola: SinGuardar): FilaPedido[] =>
  pedidos.map(pedido => ({
    ...pedido,
    order_items: (pedido.order_items ?? []).map(p => {
      const cambio = cola[p.id];
      return cambio ? { ...p, preparacion: cambio.valor } : p;
    }),
  }));

/** Écrit la file, valeur par valeur. S'arrête au premier échec : la suite attend la prochaine lecture. */
export const enviarSinGuardar = async (
  cola: () => SinGuardar,
  escribir: (ids: string[], valor: Preparacion) => Promise<void>,
  guardado: (lote: SinGuardar) => void,
): Promise<void> => {
  let bien = true;
  while (bien) {
    const entradas = Object.entries(cola());
    if (entradas.length === 0) return;
    for (const valor of new Set(entradas.map(([, c]) => c.valor))) {
      const lote = Object.fromEntries(entradas.filter(([, c]) => c.valor === valor));
      try {
        await escribir(Object.keys(lote), valor);
        guardado(lote);
      } catch (error) {
        bien = false;
        console.warn('[cocina] avance sin guardar', error);
      }
    }
  }
};
