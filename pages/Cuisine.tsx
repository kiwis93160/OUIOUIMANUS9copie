import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BadgePercent, ChartColumn, ChefHat, Globe, LayoutDashboard, LayoutGrid, Package, ShoppingBag, Utensils } from 'lucide-react';
import { api, getBusinessDayStart } from '../services/api';
import { cocinaApi, ErrorCocina, olvidarListo, recordarListo } from '../services/cocinaApi';
import { useAuth } from '../contexts/AuthContext';
import { createIngredientNameMap } from '../utils/ingredientNames';
import { isPermissionGranted } from '../utils/navigation';
import type { Category, Ingredient, Product } from '../types';
import PantallaCocina from '../components/cocina/PantallaCocina';
import VentanaAgotado from '../components/cocina/VentanaAgotado';
import VentanaRecientes from '../components/cocina/VentanaRecientes';
import {
  anotar, aplicarSinGuardar, avisosAnulados, enviarSinGuardar, estacionDe, nombreVisible, podar, quitarGuardados,
  soloPresentes, ticketsPendientes, ticketsRecientes, type Contexto, type Memoria, type SinGuardar,
} from '../components/cocina/logica';
import { prepararSonido, sonar, sonarAnulado } from '../components/cocina/sonido';
import { useAvisoPedidos } from '../contexts/AvisoPedidosContext';
import type { EnlaceBarra, Estacion, EstadoAgotado, FilaAnulado, FilaPedido, FiltroEstacion, Linea, Preparacion, Ticket } from '../components/cocina/tipos';
import '../styles/cocina.css';

const CADA = 5000;
const CADA_CARTA = 5 * 60_000;
const DESHACER = 8000;
/** Après deux heures, un plat retiré n'intéresse plus la cuisine. */
const AVISO_ANULADO = 2 * 60 * 60_000;

const PAGINAS = [
  { href: '/dashboard', nombre: 'Panel', Icono: LayoutDashboard },
  { href: '/ventes', nombre: 'Salón', Icono: LayoutGrid },
  { href: '/para-llevar', nombre: 'Pedidos', Icono: ShoppingBag },
  { href: '/cocina', nombre: 'Cocina', Icono: ChefHat },
  { href: '/resume-ventes', nombre: 'Ventas', Icono: ChartColumn },
  { href: '/promotions', nombre: 'Promos', Icono: BadgePercent },
  { href: '/produits', nombre: 'Carta', Icono: Utensils },
  { href: '/ingredients', nombre: 'Stock', Icono: Package },
  { href: '/site-customizer', nombre: 'Sitio', Icono: Globe },
];

/* ---------- réglages gardés sur l'appareil ---------- */

const leerRegistro = <T = number,>(clave: string, cuando?: (valor: T) => number): Record<string, T> => {
  try {
    const valor: unknown = JSON.parse(localStorage.getItem(clave) ?? '{}');
    return valor && typeof valor === 'object' ? podar(valor as Record<string, T>, Date.now(), cuando) : {};
  } catch {
    return {};
  }
};

const guardar = (clave: string, valor: string) => {
  try {
    localStorage.setItem(clave, valor);
  } catch (error) {
    console.warn('[cocina] no se pudo guardar en el equipo', error);
  }
};

const leerTexto = (clave: string) => {
  try {
    return localStorage.getItem(clave);
  } catch {
    return null;
  }
};

const con = (conjunto: ReadonlySet<string>, valor: string) => new Set(conjunto).add(valor);
const sin = (conjunto: ReadonlySet<string>, valor: string) => {
  const copia = new Set(conjunto);
  copia.delete(valor);
  return copia;
};

const mensaje = (error: unknown, otro: string) => (error instanceof ErrorCocina ? error.message : otro);

interface Carta {
  productos: Product[];
  categorias: Category[];
  ingredientes: Ingredient[];
}

const Cuisine: React.FC = () => {
  const { role, logout } = useAuth();
  const navigate = useNavigate();
  const permisos = role?.permissions;
  const soloLectura = permisos?.['/cocina'] !== 'editor';

  /* ---------- commandes ---------- */
  const [filas, setFilas] = useState<FilaPedido[] | null>(null);
  const [ultimaLectura, setUltimaLectura] = useState<number>();
  const [sinConexion, setSinConexion] = useState(false);
  const [memoria, setMemoria] = useState<Memoria>(() => leerRegistro('cocina.listos'));
  /* Une lecture commencée avant une écriture est périmée : on la jette. */
  const version = useRef(0);
  const leyendo = useRef(false);
  const otraVez = useRef(false);
  const fallos = useRef(0);

  /* ---------- avancement des plats ---------- */
  const [sinGuardar, setSinGuardar] = useState<SinGuardar>(
    () => leerRegistro<SinGuardar[string]>('cocina.preparacion', c => c.cuando),
  );
  const cola = useRef(sinGuardar);
  const enviando = useRef(false);

  const cambiarCola = useCallback((siguiente: SinGuardar) => {
    cola.current = siguiente;
    setSinGuardar(siguiente);
    guardar('cocina.preparacion', JSON.stringify(siguiente));
  }, []);

  /** Un seul envoi à la fois : les écritures partent dans l'ordre des touchers. */
  const enviar = useCallback(async () => {
    if (soloLectura || enviando.current) return;
    enviando.current = true;
    let escrito = false;
    await enviarSinGuardar(
      () => cola.current,
      async (ids, valor) => {
        version.current += 1;
        try {
          await cocinaApi.marcarPreparacion(ids, valor);
        } finally {
          version.current += 1;
        }
      },
      lote => {
        escrito = true;
        setFilas(antes => antes && aplicarSinGuardar(antes, lote));
        cambiarCola(quitarGuardados(cola.current, lote));
      },
    );
    enviando.current = false;
    /* Jamais après un échec : la relecture relancerait l'envoi en boucle. */
    if (escrito) api.notifications.publish('orders_updated');
  }, [soloLectura, cambiarCola]);

  /** Plats touchés sur cet écran : si la salle les retire avant que la base le sache, la cuisine est quand même avertie. */
  const [tocados, setTocados] = useState<Memoria>(() => leerRegistro('cocina.tocados'));
  useEffect(() => guardar('cocina.tocados', JSON.stringify(tocados)), [tocados]);
  const tocar = (ids: string[]) => setTocados(antes => ({ ...antes, ...Object.fromEntries(ids.map(id => [id, Date.now()])) }));
  const soltar = (ids: string[]) => setTocados(antes => Object.fromEntries(Object.entries(antes).filter(([id]) => !ids.includes(id))));

  const preparar = (ids: string[], valor: Preparacion) => {
    if (soloLectura) return;
    tocar(ids);
    cambiarCola(anotar(cola.current, ids, valor, Date.now()));
    void enviar();
  };

  const alternarHecho = (linea: Linea) => preparar(linea.platoIds, linea.preparacion === 'hecho' ? 'en_curso' : 'hecho');

  /* ---------- plats anulés ---------- */
  const [filasAnuladas, setFilasAnuladas] = useState<FilaAnulado[]>([]);
  const [vistos, setVistos] = useState<Memoria>(() => leerRegistro('cocina.anulados'));
  /** Lecture à part : son échec garde les derniers avis et ne touche pas aux tickets. */
  const leerAnulados = useCallback(async () => {
    if (soloLectura) return;
    try {
      setFilasAnuladas((await cocinaApi.leerAnulados(new Date(Date.now() - AVISO_ANULADO))) ?? []);
    } catch (error) {
      console.warn('[cocina] anulados sin leer', error);
    }
  }, [soloLectura]);
  const marcarVisto = (ids: string[]) =>
    setVistos(antes => ({ ...antes, ...Object.fromEntries(ids.map(id => [id, Date.now()])) }));
  useEffect(() => guardar('cocina.anulados', JSON.stringify(vistos)), [vistos]);

  const leer = useCallback(async () => {
    if (leyendo.current) {
      otraVez.current = true;
      return;
    }
    leyendo.current = true;
    const inicio = version.current;
    void leerAnulados();
    try {
      const datos = await cocinaApi.leerPendientes();
      fallos.current = 0;
      setSinConexion(false);
      if (inicio === version.current) {
        setFilas(datos ?? []);
        const quedan = soloPresentes(cola.current, datos ?? []);
        if (quedan !== cola.current) cambiarCola(quedan);
        setUltimaLectura(Date.now());
      }
      void enviar();
    } catch (error) {
      fallos.current += 1;
      console.error('[cocina] lectura fallida', error);
      if (fallos.current >= 2 || !navigator.onLine) setSinConexion(true);
    } finally {
      leyendo.current = false;
      if (otraVez.current) {
        otraVez.current = false;
        void leer();
      }
    }
  }, [enviar, leerAnulados, cambiarCola]);

  useEffect(() => {
    const siVisible = () => {
      if (document.visibilityState === 'visible') void leer();
    };
    const alCortar = () => setSinConexion(true);
    void leer();
    const reloj = setInterval(siVisible, CADA);
    document.addEventListener('visibilitychange', siVisible);
    window.addEventListener('online', siVisible);
    window.addEventListener('offline', alCortar);
    const dejar = api.notifications.subscribe('orders_updated', siVisible);
    return () => {
      clearInterval(reloj);
      document.removeEventListener('visibilitychange', siVisible);
      window.removeEventListener('online', siVisible);
      window.removeEventListener('offline', alCortar);
      dejar();
    };
  }, [leer]);

  /* ---------- carte, noms et stations ---------- */
  const [carta, setCarta] = useState<Carta>({ productos: [], categorias: [], ingredientes: [] });
  const [cartaCargada, setCartaCargada] = useState(false);
  const cartaFallo = useRef(false);
  const leerCarta = useCallback(async () => {
    const [productos, categorias, ingredientes] = await Promise.allSettled([
      api.getProducts(), api.getCategories(), api.getIngredients(),
    ]);
    setCarta(antes => ({
      productos: productos.status === 'fulfilled' ? productos.value : antes.productos,
      categorias: categorias.status === 'fulfilled' ? categorias.value : antes.categorias,
      ingredientes: ingredientes.status === 'fulfilled' ? ingredientes.value : antes.ingredientes,
    }));
    cartaFallo.current = [productos, categorias, ingredientes].some(r => r.status === 'rejected');
    if (productos.status === 'fulfilled') setCartaCargada(true);
    return productos.status === 'fulfilled';
  }, []);
  useEffect(() => {
    void leerCarta();
    const reloj = setInterval(() => document.visibilityState === 'visible' && void leerCarta(), CADA_CARTA);
    const reintento = setInterval(() => cartaFallo.current && void leerCarta(), 20_000);
    return () => {
      clearInterval(reloj);
      clearInterval(reintento);
    };
  }, [leerCarta]);

  const contexto = useMemo<Contexto>(() => {
    const categorias = new Map(carta.categorias.map(c => [c.id, c.nom]));
    const estaciones: Record<string, Estacion> = {};
    carta.productos.forEach(p => {
      estaciones[p.id] = estacionDe(categorias.get(p.categoria_id), p.nom_produit);
    });
    return { ingredientes: createIngredientNameMap(carta.ingredientes), estaciones, memoria };
  }, [carta, memoria]);

  /* En lecture seule, seule la base compte : la file d'un cuisinier sur le même appareil ne s'affiche pas. */
  const tickets = useMemo(
    () => ticketsPendientes(aplicarSinGuardar(filas ?? [], soloLectura ? {} : sinGuardar), contexto),
    [filas, sinGuardar, soloLectura, contexto],
  );

  const anulados = useMemo(() => avisosAnulados(filasAnuladas, vistos, contexto, tocados), [filasAnuladas, vistos, contexto, tocados]);

  /* ---------- son ---------- */
  /* En lecture seule, le son est coupé tant qu'on ne l'a pas demandé. */
  const claveSilencio = soloLectura ? 'cocina.silencio.lectura' : 'cocina.silencio';
  const [silencio, setSilencio] = useState(() => (leerTexto(claveSilencio) ?? (soloLectura ? '1' : '0')) === '1');
  const [sonidoPosible, setSonidoPosible] = useState(false);
  const conocidos = useRef<Set<string> | null>(null);
  useEffect(() => {
    const activar = () => void prepararSonido().then(setSonidoPosible);
    activar();
    window.addEventListener('pointerdown', activar);
    window.addEventListener('keydown', activar);
    return () => {
      window.removeEventListener('pointerdown', activar);
      window.removeEventListener('keydown', activar);
    };
  }, []);
  useEffect(() => {
    if (!filas) return;
    const hayNuevo = conocidos.current !== null && tickets.some(t => !conocidos.current!.has(t.clave));
    conocidos.current = new Set([...(conocidos.current ?? []), ...tickets.map(t => t.clave)]);
    if (hayNuevo && !silencio) sonar();
  }, [filas, tickets, silencio]);
  const avisados = useRef<Set<string>>(new Set());
  useEffect(() => {
    const ids = anulados.flatMap(a => a.lineas.flatMap(l => l.platoIds));
    const hayNuevo = ids.some(id => !avisados.current.has(id));
    ids.forEach(id => avisados.current.add(id));
    if (hayNuevo && !silencio) sonarAnulado();
  }, [anulados, silencio]);
  const cambiarSonido = async () => {
    const posible = await prepararSonido();
    setSonidoPosible(posible);
    const siguiente = sonidoPosible ? !silencio : false;
    setSilencio(siguiente);
    guardar(claveSilencio, siguiente ? '1' : '0');
    if (!siguiente) sonar();
  };

  /* ---------- filtre ---------- */
  const [estacion, setEstacion] = useState<FiltroEstacion>(() => {
    const guardada = leerTexto('cocina.estacion');
    return guardada === 'Plancha' || guardada === 'Freidora' || guardada === 'Bebidas' ? guardada : 'Todo';
  });
  useEffect(() => guardar('cocina.listos', JSON.stringify(memoria)), [memoria]);

  /* ---------- Listo, Deshacer, Recientes ---------- */
  const [guardando, setGuardando] = useState<ReadonlySet<string>>(new Set());
  const [ventana, setVentana] = useState<'recientes' | 'agotado' | null>(null);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<{ texto: string; deshacer?: () => void } | null>(null);
  useEffect(() => {
    if (!aviso) return undefined;
    const reloj = setTimeout(() => setAviso(null), DESHACER);
    return () => clearTimeout(reloj);
  }, [aviso]);

  const avisarCambio = () => {
    api.notifications.publish('notifications_updated');
    api.notifications.publish('orders_updated');
  };

  const nombreTicket = (t: Ticket) => (t.destino.includes(t.numero) ? t.destino : `${t.numero}, ${t.destino}`);

  /** Une écriture : vrai si elle a réussi. */
  const escribir = async (ticket: Ticket, accion: () => Promise<void>, alFallar: (error: unknown) => void) => {
    if (soloLectura) return;
    setGuardando(antes => con(antes, ticket.clave));
    version.current += 1;
    try {
      await accion();
    } catch (error) {
      console.error('[cocina] cambio no guardado', error);
      alFallar(error);
    } finally {
      version.current += 1;
      setGuardando(antes => sin(antes, ticket.clave));
    }
    avisarCambio();
  };

  const devolver = (ticket: Ticket, listoAnterior: string | null, reiniciar: boolean, alFallar: (texto: string) => void) =>
    escribir(
      ticket,
      async () => {
        await cocinaApi.devolver(ticket, listoAnterior, reiniciar);
        if (reiniciar) {
          soltar(ticket.platoIds);
          cambiarCola(Object.fromEntries(Object.entries(cola.current).filter(([id]) => !ticket.platoIds.includes(id))));
        }
        setMemoria(antes => olvidarListo(antes, ticket));
        setVentana(antes => (antes === 'recientes' ? null : antes));
        setAviso({ texto: `${nombreTicket(ticket)} volvió a cocina` });
      },
      error => alFallar(mensaje(error, 'No se pudo devolver el ticket. Revisa la conexión e inténtalo de nuevo.')),
    );

  const marcarListo = (ticket: Ticket) => {
    if (!soloLectura) tocar(ticket.platoIds);
    return escribir(
      ticket,
      async () => {
        setErrores(({ [ticket.clave]: _quitado, ...resto }) => resto);
        const { pedidoCompleto, listoAnterior } = await cocinaApi.marcarListo(ticket, memoria);
        setMemoria(antes => recordarListo(antes, ticket, Date.now()));
        const ids = new Set(ticket.platoIds);
        setFilas(antes => (antes ?? []).flatMap(p => {
          if (p.id !== ticket.pedidoId) return [p];
          if (pedidoCompleto) return [];
          return [{ ...p, order_items: (p.order_items ?? []).map(i => (ids.has(i.id) ? { ...i, estado: 'listo' } : i)) }];
        }));
        const deshacer = () => void devolver(ticket, listoAnterior, false, texto => setAviso({ texto, deshacer }));
        setAviso({ texto: `${nombreTicket(ticket)} listo`, deshacer });
      },
      error => setErrores(antes => ({
        ...antes,
        [ticket.clave]: mensaje(error, 'No se guardó. Revisa la conexión y toca Listo otra vez.'),
      })),
    );
  };

  const [filasDia, setFilasDia] = useState<FilaPedido[] | null>(null);
  const [errorVentana, setErrorVentana] = useState<string>();
  const abrirRecientes = async () => {
    setVentana('recientes');
    setFilasDia(null);
    setErrorVentana(undefined);
    try {
      setFilasDia(await cocinaApi.leerDelDia(getBusinessDayStart()));
    } catch (error) {
      console.error('[cocina] recientes', error);
      setErrorVentana('No se pudieron cargar los pedidos terminados. Revisa la conexión.');
    }
  };

  /* ---------- Agotado ---------- */
  const [guardandoCarta, setGuardandoCarta] = useState(false);
  const platos = useMemo(
    () => carta.productos
      .filter(p => p.estado !== 'archive')
      .map(p => ({ id: p.id, nombre: nombreVisible(p.nom_produit), estado: p.estado, ingredientes: p.recipe.map(r => r.ingredient_id) })),
    [carta.productos],
  );
  const ingredientes = useMemo(
    () => carta.ingredientes.map(i => ({ id: i.id, nombre: i.nom })),
    [carta.ingredientes],
  );
  const cambiarEstado = async (ids: string[], estado: EstadoAgotado | 'disponible') => {
    if (soloLectura) return;
    setGuardandoCarta(true);
    setErrorVentana(undefined);
    const nombre = (id: string) => platos.find(p => p.id === id)?.nombre ?? 'Un plato';
    const resultados = await Promise.allSettled(ids.map(async id => {
      const guardado = await api.updateProduct(id, { estado });
      if (guardado.estado !== estado) throw new Error('estado sin cambios');
    }));
    const fallidos = ids.filter((_, i) => resultados[i]?.status === 'rejected');
    const hechosAhora = ids.filter(id => !fallidos.includes(id)).map(nombre);
    await leerCarta();
    setGuardandoCarta(false);
    if (hechosAhora.length > 0) {
      setAviso({
        texto: estado === 'disponible'
          ? `${hechosAhora.join(', ')}: de nuevo en venta`
          : `${hechosAhora.length > 3 ? `${hechosAhora.length} platos` : hechosAhora.join(', ')}: agotado en el salón y en la web`,
      });
    }
    if (fallidos.length > 0) setErrorVentana(`No se guardó: ${fallidos.map(nombre).join(', ')}. Inténtalo de nuevo.`);
    else if (estado !== 'disponible') setVentana(null);
  };

  /* ---------- barre ---------- */
  const { porValidar } = useAvisoPedidos();

  const stockBajo = carta.ingredientes.filter(i => i.stock_actuel <= i.stock_minimum).length;
  const cuentas: Record<string, number> = { '/para-llevar': porValidar ?? 0, '/cocina': tickets.length, '/ingredients': stockBajo };
  const enlaces: EnlaceBarra[] = PAGINAS
    .filter(p => isPermissionGranted(permisos?.[p.href]))
    .map(p => ({ ...p, cuenta: cuentas[p.href] }));

  return (
    <PantallaCocina
      tickets={tickets}
      anulados={anulados}
      sinDatos={filas === null}
      sinConexion={sinConexion}
      ultimaLectura={ultimaLectura}
      soloLectura={soloLectura}
      estacion={estacion}
      guardando={guardando}
      errores={errores}
      sonido={silencio ? 'silencio' : sonidoPosible ? 'activo' : 'bloqueado'}
      aviso={aviso}
      enlaces={enlaces}
      onEstacion={valor => {
        setEstacion(valor);
        guardar('cocina.estacion', valor);
      }}
      onHecho={alternarHecho}
      onEmpezar={ticket => preparar(ticket.platoIds, 'en_curso')}
      onListo={ticket => void marcarListo(ticket)}
      onVisto={marcarVisto}
      onRecientes={() => void abrirRecientes()}
      onAgotado={() => {
        setErrorVentana(undefined);
        setVentana('agotado');
        void leerCarta().then(bien => {
          if (!bien) setErrorVentana('No se pudo cargar la carta. Revisa la conexión y vuelve a abrir esta ventana.');
        });
      }}
      onSonido={() => void cambiarSonido()}
      onIr={href => navigate(href)}
      onSalir={() => {
        logout();
        navigate('/login');
      }}
    >
      {ventana === 'recientes' && (
        <VentanaRecientes
          tickets={filasDia && ticketsRecientes(filasDia, contexto)}
          error={errorVentana}
          soloLectura={soloLectura}
          guardando={guardando}
          onVolver={ticket => {
            setErrorVentana(undefined);
            void devolver(ticket, null, true, setErrorVentana);
          }}
          onCerrar={() => setVentana(null)}
        />
      )}
      {ventana === 'agotado' && !soloLectura && (
        <VentanaAgotado
          platos={platos}
          ingredientes={ingredientes}
          cargando={!cartaCargada}
          error={errorVentana}
          guardando={guardandoCarta}
          onAgotar={(ids, estado) => void cambiarEstado(ids, estado)}
          onReactivar={id => void cambiarEstado([id], 'disponible')}
          onCerrar={() => setVentana(null)}
        />
      )}
    </PantallaCocina>
  );
};

export default Cuisine;
