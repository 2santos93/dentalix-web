'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, RotateCw } from 'lucide-react';
import type { ClinicRole } from '@/lib/me/me-api';
import type { RegionalFormat } from '@/lib/format/regional-format';
import { moneyWithCode } from '@/lib/format/sede-number';
import { ANAMNESIS_HREF, PAYMENT_REPORTS_HREF } from '@/components/layouts/nav-config';
import { getCurrentCashSession, type CurrentCashSession } from '@/lib/cash-sessions/cash-sessions-api';
import type { WorkQueueItem, WorkQueueKey } from '@/lib/work-queues/work-queues-api';
import { useWorkQueuesView } from '@/components/work-queues/work-queues-context';
import { POST_OP_CHECKS_HREF } from '@/lib/post-op-checks/post-op-checks-api';
import { LEADS_STALE_HREF } from '@/lib/leads/leads-api';
import { TASKS_HREF } from '@/lib/tasks/tasks-api';
import { getOnlinePendingCount, ONLINE_REQUESTS_HREF } from '@/lib/online-booking/online-booking-api';
import { EmptyState } from '@/components/shared/empty-state';
import { SectionError } from '@/components/errors/section-error';
import { SectionHeader } from '@/components/ui/section-header';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { canSeeBlock } from './inicio-roles';
import { useLoad, type LoadState } from './use-load';

export const pendingCopy = {
  heading: 'Pendientes',
  description: 'Lo que espera una acción. Cada fila abre donde se resuelve.',
  listLabel: 'Pendientes',
  upToDate: 'Al día',
  rowError: 'No se pudo cargar',
  retry: (label: string) => `Volver a cargar «${label}»`,
  loading: (label: string) => `Cargando «${label}»…`,
  // DX-201: las tareas internas abiertas, mías o de mi rol.
  staffTasks: { label: 'Mis tareas', hint: 'Encargos del equipo para ti o para tu rol' },
  closing: { label: 'Pendiente de cerrar', hint: 'Citas pasadas sin desenlace, evoluciones o tratamientos sin marcar' },
  closingMine: { label: 'Pendiente de cerrar', hint: 'Tus evoluciones y tratamientos sin marcar' },
  anamnesis: { label: 'Anamnesis por revisar', hint: 'Enviadas por los pacientes desde su enlace' },
  // DX-566: llamadas de control a los pacientes operados.
  postOpChecks: { label: 'Controles postoperatorios', hint: 'Llamadas de control de hoy y las vencidas' },
  // DX-556: prospectos abiertos a los que nadie ha escrito en un día.
  leadsUncontacted: {
    label: 'Prospectos sin contactar',
    hint: 'Hace más de 24 h y sin próxima acción pendiente',
  },
  followUp: { label: 'Presupuestos por seguir', hint: 'Presentados hace más de 7 días, sin respuesta ni cita' },
  unscheduled: { label: 'Aceptados sin agendar', hint: 'Planes aceptados con visitas por agendar' },
  waitlist: { label: 'Pendientes por agendar', hint: 'Lista de espera: cancelaron o no vinieron' },
  recall: { label: 'Recall por llamar', hint: 'Pacientes con el control vencido y sin cita' },
  receivables: { label: 'Cartera con saldo', hint: 'Pacientes que deben; lo vencido, por moneda' },
  receivablesOverdue: (parts: string[]) => `Vencido: ${parts.join(' · ')}`,
  receivablesNone: 'Nadie debe',
  patients: (n: string, one: boolean) => (one ? `${n} paciente` : `${n} pacientes`),
  cash: { label: 'Tu caja', hint: 'La caja del mostrador en la sede activa' },
  // DX-016: lo que piden los pacientes desde la reserva online.
  onlineRequests: { label: 'Solicitudes online', hint: 'Citas pedidas desde la reserva online, por aceptar o rechazar' },
  cashOpen: (time: string) => `Abierta desde ${time}`,
  cashClosed: 'Sin abrir',
  cashNeedsSede: 'Elige una sede',
  cashPayments: (n: string, one: boolean) => (one ? `${n} cobro` : `${n} cobros`),
  lowStock: { label: 'Bajo stock', hint: 'Insumos en su mínimo o por debajo' },
  paymentReports: { label: 'Pagos por confirmar', hint: 'Reportados por los pacientes desde su enlace de pago' },
  // DX-503: las listas a 0 se pliegan; todas a 0, estado vacío.
  allClearTitle: 'Todo al día',
  allClearDescription: 'Ninguna de tus listas espera una acción ahora mismo.',
  folded: (n: number) => (n === 1 ? 'Al día: 1 lista' : `Al día: ${n} listas`),
  foldedShow: 'Ver',
  foldedHide: 'Ocultar',
  sectionError: 'No se pudieron contar tus listas de trabajo.',
};
const copy = pendingCopy;

interface RowValue {
  /** Lo que se lee a la derecha: un número o un estado corto. */
  value: string;
  /** Hay algo que hacer: tinta; si no, `muted` («Al día»). */
  pending: boolean;
  tone?: 'warning';
  /** Sustituye a la línea de apoyo cuando el dato la concreta. */
  hint?: string;
}

/** Una lista de trabajo de «Mi día» (DX-503): su fila y a dónde lleva. */
interface QueueRow {
  id: string;
  label: string;
  hint: string;
  href: string;
}

function queueRow(key: WorkQueueKey, role: ClinicRole): QueueRow {
  switch (key) {
    case 'STAFF_TASKS':
      return { id: 'staff-tasks', ...copy.staffTasks, href: TASKS_HREF };
    case 'CLOSING_QUEUE':
      return { id: 'closing', ...(role === 'DENTIST' ? copy.closingMine : copy.closing), href: '/agenda/pendiente-de-cerrar' };
    case 'ANAMNESIS_REVIEW':
      return { id: 'anamnesis', ...copy.anamnesis, href: ANAMNESIS_HREF };
    case 'POST_OP_CHECKS':
      return { id: 'post-op-checks', ...copy.postOpChecks, href: POST_OP_CHECKS_HREF };
    case 'LEADS_UNCONTACTED':
      return { id: 'leads-uncontacted', ...copy.leadsUncontacted, href: LEADS_STALE_HREF };
    case 'QUOTE_FOLLOW_UP':
      return { id: 'follow-up', ...copy.followUp, href: '/presupuestos' };
    case 'ACCEPTED_UNSCHEDULED':
      return { id: 'unscheduled', ...copy.unscheduled, href: '/presupuestos' };
    case 'WAITLIST':
      return { id: 'waitlist', ...copy.waitlist, href: '/agenda' };
    case 'RECALL':
      return { id: 'recall', ...copy.recall, href: '/recall' };
    case 'RECEIVABLES':
      return { id: 'receivables', ...copy.receivables, href: '/caja/cartera' };
    case 'LOW_STOCK':
      return { id: 'low-stock', ...copy.lowStock, href: '/inventory' };
    case 'PAYMENT_REPORTS':
      return { id: 'payment-reports', ...copy.paymentReports, href: PAYMENT_REPORTS_HREF };
  }
}

function count(n: number, fmt: RegionalFormat | null): RowValue {
  return n > 0 ? { value: fmt ? fmt.number(n) : String(n), pending: true } : { value: copy.upToDate, pending: false };
}

/**
 * La cartera de «Mi día»: pacientes con saldo (la API ya da el mayor por
 * moneda: nunca una suma que cuente dos veces a quien debe en dos) y lo
 * vencido por moneda, sin convertir.
 */
export function receivablesValue(
  item: { count: number; overdue?: { currency: string; amount: number }[] },
  fmt: RegionalFormat | null,
): RowValue {
  if (item.count === 0) return { value: copy.upToDate, pending: false, hint: copy.receivablesNone };
  const overdue = (item.overdue ?? [])
    .filter((t) => t.amount > 0)
    .map((t) => (fmt ? moneyWithCode(t.amount, t.currency, fmt) : `${t.currency} ${t.amount}`));
  const n = fmt ? fmt.number(item.count) : String(item.count);
  return {
    value: copy.patients(n, item.count === 1),
    pending: true,
    hint: overdue.length > 0 ? copy.receivablesOverdue(overdue) : undefined,
  };
}

function queueValue(item: WorkQueueItem, fmt: RegionalFormat | null): RowValue | null {
  if (item.status !== 'OK' || item.count === null) return null;
  return item.key === 'RECEIVABLES'
    ? receivablesValue({ count: item.count, overdue: item.overdue }, fmt)
    : count(item.count, fmt);
}

export function cashValue(current: CurrentCashSession, timeZone: string, fmt: RegionalFormat | null): RowValue {
  const session = current.session;
  if (!session) return { value: copy.cashClosed, pending: true, tone: 'warning' };
  const time = fmt ? fmt.time(new Date(session.openedAt), timeZone) : '';
  const payments = session.expected?.reduce((sum, line) => sum + (line.paymentsCount ?? 0), 0) ?? null;
  return {
    value: copy.cashOpen(time),
    pending: false,
    hint:
      payments === null
        ? undefined
        : copy.cashPayments(fmt ? fmt.number(payments) : String(payments), payments === 1),
  };
}

/** Ancla de «Mi día» dentro de Inicio (la paleta ⌘K lleva aquí). */
export const PENDING_ANCHOR = 'pendientes';

/**
 * «Pendientes» de Inicio = «Mi día» (DX-503): los recuentos de las listas de
 * trabajo del rol en la sede activa, de UNA lectura de `GET /work-queues/summary`
 * (la misma que pinta los contadores del menú y de la Agenda). Las listas con
 * algo van arriba; las que están a 0 se pliegan en «Al día» (se despliegan con
 * teclado); si todas lo están, estado vacío. Una lista que no se pudo contar
 * avisa en su fila con Reintentar y las demás se pintan. La caja no es una
 * lista sino un estado: va aparte, con su propia lectura.
 */
export function PendingSection({
  token,
  role,
  activeLocationId,
  timeZone,
  fmt,
}: {
  token: string;
  role: ClinicRole;
  activeLocationId: string | null;
  timeZone: string;
  fmt: RegionalFormat | null;
}) {
  const view = useWorkQueuesView();
  const [unfolded, setUnfolded] = useState(false);
  // «Mi día» desde la paleta (⌘K) llega con el ancla: la sección se monta
  // después de la zona de la sede, así que el navegador no la encuentra solo.
  useEffect(() => {
    if (window.location.hash !== `#${PENDING_ANCHOR}`) return;
    document.getElementById(PENDING_ANCHOR)?.scrollIntoView({ block: 'start' });
  }, []);
  const showCash = canSeeBlock('cash', role);
  const scopeKey = `${activeLocationId ?? 'all'}|${fmt ? 'fmt' : 'raw'}`;
  const showOnline = canSeeBlock('onlineRequests', role);
  // DX-016: la bandeja de la reserva online no es una cola de `/work-queues`:
  // su recuento va aparte, pero se pinta como una lista más (activa o «Al día»).
  const online = useLoad(() => getOnlinePendingCount(token), `online|${scopeKey}`, showOnline, copy.rowError);
  const onlineActive = online.status === 'error' || (online.status === 'ready' && online.data > 0);
  const onlineClear = online.status === 'ready' && online.data === 0;
  const onlineRow = (
    <OnlineRequestsRow
      state={online.status === 'ready' ? { ready: count(online.data, fmt) } : 'error'}
      onRetry={online.reload}
    />
  );

  const items = view.status === 'ready' ? view.items : [];
  const active = items.filter((i) => i.status === 'ERROR' || (i.count ?? 0) > 0);
  const clear = items.filter((i) => i.status === 'OK' && i.count === 0);
  const foldId = 'inicio-pending-folded';

  const cash = showCash ? (
    <CashRow token={token} activeLocationId={activeLocationId} timeZone={timeZone} fmt={fmt} scopeKey={scopeKey} />
  ) : null;

  return (
    <section id={PENDING_ANCHOR} aria-labelledby="inicio-pending-title" className="flex scroll-mt-6 flex-col gap-3">
      <SectionHeader titleId="inicio-pending-title" title={copy.heading} description={copy.description} />
      {cash ? <ul aria-label={copy.cash.label} className={listClass}>{cash}</ul> : null}
      {view.status === 'error' ? (
        <SectionError description={copy.sectionError} onRetry={view.retry} />
      ) : view.status === 'loading' ? (
        <ul aria-label={copy.listLabel} aria-busy="true" className={listClass} data-testid="pending-loading">
          {[0, 1, 2].map((n) => (
            <li key={n} className="flex min-h-14 items-center gap-3 px-4 py-2.5 sm:px-5">
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-56 max-w-full" />
              </div>
              <Skeleton className="h-4 w-10 shrink-0" aria-label={copy.loading(copy.listLabel)} />
            </li>
          ))}
        </ul>
      ) : (
        <>
          {active.length === 0 && !onlineActive ? (
            <EmptyState
              role="status"
              icon={<CheckCircle2 aria-hidden />}
              title={copy.allClearTitle}
              description={copy.allClearDescription}
            />
          ) : (
            <ul aria-label={copy.listLabel} className={listClass}>
              {onlineActive ? onlineRow : null}
              {active.map((item) => (
                <QueueListRow key={item.key} row={queueRow(item.key, role)} item={item} fmt={fmt} onRetry={view.retry} />
              ))}
            </ul>
          )}
          {clear.length + (onlineClear ? 1 : 0) > 0 ? (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                aria-expanded={unfolded}
                aria-controls={foldId}
                onClick={() => setUnfolded((v) => !v)}
                className="flex min-h-11 items-center justify-between gap-3 rounded-md px-1 text-left text-sm text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-primary-text sm:pointer-fine:min-h-9"
                data-testid="pending-folded-toggle"
              >
                <span>{copy.folded(clear.length + (onlineClear ? 1 : 0))}</span>
                <span className="flex items-center gap-1 text-xs">
                  {unfolded ? copy.foldedHide : copy.foldedShow}
                  <ChevronDown aria-hidden className={cn('size-4 transition-transform', unfolded && 'rotate-180')} />
                </span>
              </button>
              <ul id={foldId} hidden={!unfolded} aria-label={copy.upToDate} className={listClass}>
                {onlineClear ? onlineRow : null}
                {clear.map((item) => (
                  <QueueListRow key={item.key} row={queueRow(item.key, role)} item={item} fmt={fmt} onRetry={view.retry} />
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

const listClass = 'divide-y divide-border-subtle overflow-hidden rounded-xl border border-border bg-surface';

function CashRow({
  token,
  activeLocationId,
  timeZone,
  fmt,
  scopeKey,
}: {
  token: string;
  activeLocationId: string | null;
  timeZone: string;
  fmt: RegionalFormat | null;
  scopeKey: string;
}) {
  const fixed = activeLocationId ? undefined : { value: copy.cashNeedsSede, pending: false };
  const load = useLoad(
    async () => cashValue(await getCurrentCashSession(token), timeZone, fmt),
    `cash|${scopeKey}`,
    !fixed,
    copy.rowError,
  );
  const state: LoadState<RowValue> = fixed ? { status: 'ready', data: fixed } : load;
  return (
    <PendingRow
      row={{ id: 'cash', ...copy.cash, href: '/caja' }}
      state={state.status === 'ready' ? { ready: state.data } : state.status === 'error' ? 'error' : 'loading'}
      onRetry={load.reload}
    />
  );
}

/** DX-016: la fila «Solicitudes online» (`GET /online-booking/requests/pending-count`). */
function OnlineRequestsRow({ state, onRetry }: { state: { ready: RowValue } | 'error'; onRetry: () => void }) {
  return (
    <PendingRow
      row={{ id: 'online-requests', ...copy.onlineRequests, href: ONLINE_REQUESTS_HREF }}
      state={state}
      onRetry={onRetry}
    />
  );
}

function QueueListRow({
  row,
  item,
  fmt,
  onRetry,
}: {
  row: QueueRow;
  item: WorkQueueItem;
  fmt: RegionalFormat | null;
  onRetry: () => void;
}) {
  const value = queueValue(item, fmt);
  return <PendingRow row={row} state={value ? { ready: value } : 'error'} onRetry={onRetry} />;
}

function PendingRow({
  row,
  state,
  onRetry,
}: {
  row: QueueRow;
  state: { ready: RowValue } | 'error' | 'loading';
  onRetry: () => void;
}) {
  const ready = typeof state === 'object' ? state.ready : null;
  const hint = ready?.hint ?? row.hint;

  return (
    <li className="relative flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-canvas sm:px-5" data-testid={`pending-${row.id}`}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Link
          href={row.href}
          className="w-fit text-sm font-medium text-ink after:absolute after:inset-0 hover:underline focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-primary-text"
        >
          {row.label}
        </Link>
        <span className="text-pretty text-xs text-muted">{hint}</span>
      </div>
      {state === 'error' ? (
        <span className="relative z-[1] flex shrink-0 items-center gap-1 text-xs text-danger-text">
          <span role="status">{copy.rowError}</span>
          <button
            type="button"
            onClick={onRetry}
            aria-label={copy.retry(row.label)}
            className="inline-flex size-9 items-center justify-center rounded-md text-muted hover:bg-surface-sunken hover:text-ink focus-visible:outline-2 focus-visible:outline-primary-text max-md:size-11"
          >
            <RotateCw aria-hidden className="size-4" />
          </button>
        </span>
      ) : ready ? (
        <span
          className={cn(
            't-data shrink-0 whitespace-nowrap text-right text-sm',
            ready.pending ? 'font-semibold text-ink' : 'text-muted',
            ready.tone === 'warning' && 'text-warning-text',
          )}
          data-testid={`pending-${row.id}-value`}
        >
          {ready.value}
        </span>
      ) : (
        <Skeleton className="h-4 w-10 shrink-0" aria-label={copy.loading(row.label)} />
      )}
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted" />
    </li>
  );
}
