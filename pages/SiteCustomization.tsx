import React, { FormEvent, useEffect, useState } from 'react';
import { Clock, KeyRound, Phone } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { SITE_CUSTOMIZER_PERMISSION_KEY } from '../constants';
import useSiteContent from '../hooks/useSiteContent';
import useOnlineOrderingSchedules from '../hooks/useOnlineOrderingSchedules';
import type { WeeklySchedule } from '../types';

const DIAS: Array<{ clave: keyof WeeklySchedule; nombre: string }> = [
  { clave: 'monday', nombre: 'Lunes' },
  { clave: 'tuesday', nombre: 'Martes' },
  { clave: 'wednesday', nombre: 'Miércoles' },
  { clave: 'thursday', nombre: 'Jueves' },
  { clave: 'friday', nombre: 'Viernes' },
  { clave: 'saturday', nombre: 'Sábado' },
  { clave: 'sunday', nombre: 'Domingo' },
];

type Datos = { llave: string; titular: string; whatsapp: string; informe: string };
type Aviso = { texto: string; bien: boolean } | null;

const cifras = (telefono: string) => telefono.replace(/\D/g, '');

const revisaDatos = (d: Datos): string | null => {
  if (Boolean(d.llave) !== Boolean(d.titular)) return 'Escribe la llave y el titular: el cliente necesita los dos.';
  if (cifras(d.whatsapp).length < 10) return 'Escribe el WhatsApp del restaurante con todos sus números.';
  if (cifras(d.informe).length < 10) return 'El número del informe diario está incompleto.';
  return null;
};

const revisaHorario = (h: WeeklySchedule): string | null => {
  const malo = DIAS.find(({ clave }) => !h[clave].closed && (!h[clave].startTime || !h[clave].endTime || h[clave].startTime === h[clave].endTime));
  return malo ? `${malo.nombre}: escribe la hora de apertura y la de cierre.` : null;
};

const mensaje = (error: unknown) => (error instanceof Error ? error.message : 'No se pudo guardar. Inténtalo de nuevo.');

const Mensaje: React.FC<{ aviso: Aviso }> = ({ aviso }) =>
  aviso && (
    <p role={aviso.bien ? 'status' : 'alert'} className={`text-sm font-medium ${aviso.bien ? 'text-emerald-700' : 'text-red-700'}`}>
      {aviso.texto}
    </p>
  );

const SinLeer: React.FC<{ texto: string; recargar: () => void }> = ({ texto, recargar }) => (
  <div role="alert" className="flex flex-col gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 sm:flex-row sm:items-center sm:justify-between">
    <span>{texto}</span>
    <button type="button" onClick={recargar} className="ui-btn-secondary">Recargar</button>
  </div>
);

const Titulo: React.FC<{ Icono: typeof Clock; titulo: string; texto: string }> = ({ Icono, titulo, texto }) => (
  <div className="flex items-start gap-3">
    <Icono size={20} className="mt-0.5 shrink-0 text-brand-primary" />
    <div>
      <h2 className="text-base font-semibold text-gray-900">{titulo}</h2>
      <p className="text-sm text-gray-600">{texto}</p>
    </div>
  </div>
);

const Campo: React.FC<{ id: string; nombre: string; ayuda?: string; tipo?: string; ejemplo?: string; valor: string; cambia: (v: string) => void }> = ({
  id, nombre, ayuda, tipo = 'text', ejemplo, valor, cambia,
}) => (
  <div>
    <label htmlFor={id} className="block text-sm font-medium text-gray-900">{nombre}</label>
    <input
      id={id}
      type={tipo}
      autoComplete="off"
      placeholder={ejemplo}
      value={valor}
      onChange={e => cambia(e.target.value)}
      className="ui-input mt-1 w-full"
    />
    {ayuda && <p className="mt-1 text-xs text-gray-600">{ayuda}</p>}
  </div>
);

/** Lo que la página del cliente lee de la base: pago, WhatsApp y horarios. El resto del sitio está en su propio código (cliente/). */
const SiteCustomization: React.FC = () => {
  const { role } = useAuth();
  const puede = role?.permissions?.[SITE_CUSTOMIZER_PERMISSION_KEY] === 'editor';
  const sitio = useSiteContent();
  const horarios = useOnlineOrderingSchedules();

  const [datos, setDatos] = useState<Datos | null>(null);
  const [guardandoDatos, setGuardandoDatos] = useState(false);
  const [avisoDatos, setAvisoDatos] = useState<Aviso>(null);
  const [semana, setSemana] = useState<WeeklySchedule | null>(null);
  const [guardandoHorario, setGuardandoHorario] = useState(false);
  const [avisoHorario, setAvisoHorario] = useState<Aviso>(null);

  // El formulario se llena una vez con lo leído de la base; lo que se está escribiendo no se pisa.
  useEffect(() => {
    if (sitio.loading || sitio.error || !sitio.content) return;
    const o = sitio.content.onlineOrdering;
    setDatos(d => d ?? { llave: o.paymentKey ?? '', titular: o.paymentHolder ?? '', whatsapp: o.confirmationWhatsappNumber ?? '', informe: o.reportWhatsappNumber ?? '' });
  }, [sitio.loading, sitio.error, sitio.content]);

  useEffect(() => {
    if (horarios.loading || horarios.error || !horarios.schedule) return;
    setSemana(s => s ?? horarios.schedule);
  }, [horarios.loading, horarios.error, horarios.schedule]);

  const cambiaDatos = (cambio: Partial<Datos>) => { setAvisoDatos(null); setDatos(d => d && { ...d, ...cambio }); };
  const cambiaDia = (dia: keyof WeeklySchedule, cambio: Partial<WeeklySchedule['monday']>) => {
    setAvisoHorario(null);
    setSemana(s => s && { ...s, [dia]: { ...s[dia], ...cambio } });
  };

  const guardaDatos = async (event: FormEvent) => {
    event.preventDefault();
    if (!datos || guardandoDatos) return;
    const d: Datos = { llave: datos.llave.trim(), titular: datos.titular.trim(), whatsapp: datos.whatsapp.trim(), informe: datos.informe.trim() || datos.whatsapp.trim() };
    const falta = revisaDatos(d);
    if (falta) return setAvisoDatos({ texto: falta, bien: false });
    setGuardandoDatos(true);
    try {
      // Se cambian solo estos ajustes sobre lo último guardado.
      await sitio.updateContent(actual => ({
        ...actual,
        onlineOrdering: {
          ...actual.onlineOrdering,
          paymentKey: d.llave,
          paymentHolder: d.titular,
          confirmationWhatsappNumber: d.whatsapp,
          supportPhoneNumber: d.whatsapp,
          reportWhatsappNumber: d.informe,
        },
      }));
      setDatos(d);
      setAvisoDatos({ texto: 'Guardado. La página del cliente ya usa estos datos.', bien: true });
    } catch (error) {
      setAvisoDatos({ texto: mensaje(error), bien: false });
    } finally {
      setGuardandoDatos(false);
    }
  };

  const guardaHorario = async (event: FormEvent) => {
    event.preventDefault();
    if (!semana || guardandoHorario) return;
    const falta = revisaHorario(semana);
    if (falta) return setAvisoHorario({ texto: falta, bien: false });
    setGuardandoHorario(true);
    try {
      setSemana(await horarios.updateSchedule(semana));
      setAvisoHorario({ texto: 'Horarios guardados.', bien: true });
    } catch (error) {
      setAvisoHorario({ texto: mensaje(error), bien: false });
    } finally {
      setGuardandoHorario(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {!puede && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
          Solo lectura: tu perfil puede ver los ajustes, pero no cambiarlos.
        </p>
      )}

      <form onSubmit={guardaDatos} className="ui-card space-y-6 p-4 sm:p-6">
        {sitio.error && <SinLeer texto={sitio.error} recargar={sitio.refresh} />}
        <fieldset disabled={!puede || !datos || guardandoDatos} className="space-y-6">
          <section className="space-y-4">
            <Titulo Icono={KeyRound} titulo="Pago por transferencia" texto="El cliente ve estos datos al pagar su pedido." />
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id="ajuste-llave" nombre="Llave Bre-B o número de Nequi" valor={datos?.llave ?? ''} cambia={llave => cambiaDatos({ llave })} />
              <Campo id="ajuste-titular" nombre="Titular de la cuenta" ayuda="Tal como aparece al transferir." valor={datos?.titular ?? ''} cambia={titular => cambiaDatos({ titular })} />
            </div>
          </section>
          <section className="space-y-4 border-t border-gray-200 pt-6">
            <Titulo Icono={Phone} titulo="WhatsApp" texto="Con el indicativo del país: +57." />
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id="ajuste-whatsapp" nombre="WhatsApp del restaurante" ayuda="El cliente escribe a este número." tipo="tel" ejemplo="+57 300 000 0000" valor={datos?.whatsapp ?? ''} cambia={whatsapp => cambiaDatos({ whatsapp })} />
              <Campo id="ajuste-informe" nombre="Número para el informe diario" ayuda="Vacío = el mismo WhatsApp del restaurante." tipo="tel" ejemplo="+57 300 000 0000" valor={datos?.informe ?? ''} cambia={informe => cambiaDatos({ informe })} />
            </div>
          </section>
        </fieldset>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
          <Mensaje aviso={avisoDatos} />
          <button type="submit" disabled={!puede || !datos || guardandoDatos} className="ui-btn-primary">{guardandoDatos ? 'Guardando...' : 'Guardar'}</button>
        </div>
      </form>

      <form onSubmit={guardaHorario} className="ui-card space-y-4 p-4 sm:p-6">
        <Titulo Icono={Clock} titulo="Horarios de pedidos en línea" texto="Fuera de estas horas la página muestra la carta, pero no recibe pedidos." />
        {horarios.error && <SinLeer texto={horarios.error} recargar={horarios.refresh} />}
        <fieldset disabled={!puede || !semana || guardandoHorario} className="divide-y divide-gray-200">
          {semana && DIAS.map(({ clave, nombre }) => (
            <div key={clave} className="flex min-h-[60px] flex-wrap items-center gap-x-4 gap-y-2 py-2">
              <span className="w-24 text-sm font-semibold text-gray-900">{nombre}</span>
              <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-900">
                <input type="checkbox" className="h-5 w-5" checked={!semana[clave].closed} onChange={e => cambiaDia(clave, { closed: !e.target.checked })} />
                Abierto
              </label>
              {semana[clave].closed ? (
                <span className="text-sm text-gray-600">Cerrado</span>
              ) : (
                <div className="flex items-center gap-2 text-sm text-gray-900">
                  <input type="time" aria-label={`${nombre}, apertura`} value={semana[clave].startTime} onChange={e => cambiaDia(clave, { startTime: e.target.value })} className="ui-input" />
                  <span>a</span>
                  <input type="time" aria-label={`${nombre}, cierre`} value={semana[clave].endTime} onChange={e => cambiaDia(clave, { endTime: e.target.value })} className="ui-input" />
                </div>
              )}
            </div>
          ))}
        </fieldset>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
          <Mensaje aviso={avisoHorario} />
          <button type="submit" disabled={!puede || !semana || guardandoHorario} className="ui-btn-primary">{guardandoHorario ? 'Guardando...' : 'Guardar horarios'}</button>
        </div>
      </form>
    </div>
  );
};

export default SiteCustomization;
