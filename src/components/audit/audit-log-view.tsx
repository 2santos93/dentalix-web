'use client';
import * as React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Lock, X } from 'lucide-react';
import { ApiError } from '@/lib/api/client';
import { cn } from '@/lib/utils';
import {
  canReadAuditLog,
  listAuditEvents,
  type AuditAction,
  type AuditEvent,
  type AuditEventsPage,
  type AuditEventsQuery,
  type AuditResourceType,
} from '@/lib/audit/audit-api';
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ACTION_OPTIONS,
  AUDIT_ACTION_VARIANT,
  AUDIT_RESOURCE_LABELS,
  AUDIT_RESOURCE_OPTIONS,
  actorRoleLabel,
  communicationDetail,
  confirmationLinkDetail,
  implantSearchDetail,
  isPatientOptOut,
  staffLoginDetail,
  staffDetail,
  locationNameMap,
  type LocationNames,
  appointmentMoveDetail,
  appointmentSeriesDetail,
  familyBlockDetail,
  staffNameMap,
  type StaffNames,
  cashSessionDetail,
  sedationDetail,
  chairDetail,
  recallViaDetail,
  scheduleChangeDetail,
  cancellationDetail,
  healthRegistrationDetail,
  clinicSettingsDetail,
  acquisitionDetail,
  receiptDetail,
  receiptsSummaryPeriodDetail,
  exchangeRateBackupDetail,
  exchangeRateDetail,
  paymentAllocationDetail,
  locationCalendarDetail,
  patientFlowDetail,
  bankReconciliationDetail,
  importBatchDetail,
  planItemAttributionDetail,
  anamnesisDetail,
  signatureRequestDetail,
  treatmentPlanAcceptanceDetail,
  externalOrderDetail,
  commissionPaymentDetail,
  dentalLabDetail,
  postOpCheckDetail,
  staffTaskDetail,
  photoSeriesDetail,
  sterilizationDetail,
  patientAccessDetail,
} from '@/lib/audit/audit-labels';
import { configChangeItems, type ConfigChangeItem } from '@/lib/audit/config-change';
import { auditTime, auditZoneHint, type AuditSedeTime, type AuditTime } from '@/lib/audit/audit-time';
import { listStaff, type StaffMember } from '@/lib/staff/staff-api';
import { getTokenRole } from '@/lib/auth/token-role';
import { screenLocation, sedeClockFor, type AgendaClock, type SedeClock, type SedeClockError } from '@/lib/locations/sede-clock';
import { SEDE_LOCALE_ERROR } from '@/lib/locations/use-sede-format';
import { useLocationsState } from '@/lib/locations/use-locations-state';
import { isValidRange, MAX_RANGE_DAYS } from '@/lib/payments/cash-period';
import { isCivilDay } from '@/lib/time/civil-day';
import { addCivilDays, wallInstant } from '@/lib/time/wall-clock';
import { SedeConfigError } from '@/components/locations/sede-config-error';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { DateRangePicker } from '@/components/ui/date-picker';
import { NativeSelect } from '@/components/ui/native-select';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { EmptyState } from '@/components/shared/empty-state';
import { FormField } from '@/components/shared/form-field';
import { FieldError } from '@/components/errors/field-error';
import { InlineError } from '@/components/errors/inline-error';
import { CursorPagination } from './cursor-pagination';
import { OriginCell, originText } from './origin-cell';

// Copy como constantes (i18n-ready), igual que el resto de vistas.
const copy = {
  tableLabel: 'Registro de auditoría',
  patientTableLabel: 'Accesos a la ficha',
  filtersLabel: 'Filtros de la auditoría',
  actorLabel: 'Usuario',
  actorAll: 'Todos los usuarios',
  // SEC-043-bis: el usuario del enlace ya no está en el personal.
  actorInactive: 'Persona ya no activa',
  actorUnavailable: 'Usuarios no disponibles',
  actionLabel: 'Acción',
  actionAll: 'Todas las acciones',
  resourceLabel: 'Recurso',
  resourceAll: 'Todos los recursos',
  periodLabel: 'Período',
  fromLabel: 'Desde',
  toLabel: 'Hasta',
  rangeHint: 'Sin fechas se ven los últimos 30 días.',
  invalidRangeOrder: 'La fecha final no puede ser anterior a la inicial.',
  invalidRangeLength: `El período no puede superar ${MAX_RANGE_DAYS} días. Acórtalo e intenta de nuevo.`,
  clearFilters: 'Limpiar filtros',
  // DX-095: el nombre lo trae la API con el filtro (aunque no haya eventos);
  // mientras llega, solo «Paciente», nunca un «seleccionado» genérico.
  patientChip: (name: string | null) => (name ? `Paciente: ${name}` : 'Paciente'),
  /** DX-360: un texto que la API no guarda (cuerpo, notas): solo que cambió. */
  configHidden: 'cambió',
  clearPatient: 'Quitar el filtro de paciente',
  colWhen: 'Fecha y hora',
  // DX-362: la hora en la sede del evento, cuando su reloj marca otra.
  sedeTime: ({ name, when, offset }: AuditSedeTime) => `En ${name}: ${when}${offset ? ` ${offset}` : ''}`,
  colActor: 'Usuario',
  colAction: 'Acción',
  colResource: 'Recurso',
  colPatient: 'Paciente',
  colOrigin: 'Origen',
  unknownActor: 'Usuario no identificado',
  // DX-128: la baja de recordatorios por enlace o mensaje la hace el paciente.
  patientActor: 'El propio paciente',
  // DX-464: la conformidad del pago la firma el profesional con su enlace, sin sesión.
  professionalLinkActor: 'El profesional, con su enlace',
  // DX-561: el aviso del seguimiento automático lo manda el sistema, sin usuario.
  followUpActor: 'Seguimiento automático',
  formerMember: 'Usuario retirado',
  // Sin "Intenta de nuevo.": alimenta AsyncSection -> SectionError, que trae su botón.
  loadError: 'No pudimos cargar la auditoría.',
  badRequest: 'Los filtros no son válidos: revisa las fechas (como mucho 366 días).',
  forbiddenTitle: 'Solo la administración de la clínica puede ver la auditoría.',
  forbiddenHint: 'Pídele a quien administra la clínica que lo revise contigo.',
  empty: 'No hay eventos con estos filtros.',
  emptyHint: 'Prueba con otro período, usuario o acción.',
  patientEmpty: 'Nadie ha accedido a esta ficha en el período.',
};

const PAGE_SIZE = 50;

export interface Filters {
  actorUserId: string;
  action: AuditAction | '';
  resourceType: AuditResourceType | '';
  from: string;
  to: string;
}

const NO_FILTERS: Filters = {
  actorUserId: '',
  action: '',
  resourceType: '',
  from: '',
  to: '',
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * SEC-043-bis: filtros de partida desde la URL (`?actorUserId=&resourceType=
 * &from=&to=`), para enlazar desde otra pantalla a «estos eventos». Lo que no
 * se reconoce se ignora: nunca se pide a la API un filtro inválido.
 */
export function auditFiltersFromSearch(params: { get(name: string): string | null }): Partial<Filters> {
  const out: Partial<Filters> = {};
  const actor = params.get('actorUserId');
  if (actor && UUID.test(actor)) out.actorUserId = actor;
  const resource = params.get('resourceType');
  if (resource && (AUDIT_RESOURCE_OPTIONS as string[]).includes(resource)) {
    out.resourceType = resource as AuditResourceType;
  }
  const from = params.get('from');
  const to = params.get('to');
  if (from && isCivilDay(from)) out.from = from;
  if (to && isCivilDay(to)) out.to = to;
  // Un rango más largo del que admite la API se recorta por el principio
  // (lo más reciente es lo que se busca) en vez de abrir con un error.
  if (out.from && out.to && out.from <= out.to && !isValidRange({ from: out.from, to: out.to })) {
    out.from = addCivilDays(out.to, -(MAX_RANGE_DAYS - 1));
  }
  return out;
}

const MINUTES_PER_DAY = 24 * 60;

/** La lista de sedes no cargó: sin ella no hay reloj (la misma regla que `useSedeClock`). */
const LOCATIONS_ERROR: SedeClockError = {
  status: 'error',
  kind: 'locale',
  message: SEDE_LOCALE_ERROR,
  locationId: null,
};

/** El instante del minuto `minute` del día `day` en `timeZone`; `null` si el día no es válido. */
function dayInstant(day: string, minute: number, timeZone: string | null): string | null {
  if (!timeZone || !isCivilDay(day)) return null;
  return wallInstant(day, minute, timeZone).toISOString();
}

function rangeError({ from, to }: Filters): string | null {
  if (!from || !to || isValidRange({ from, to })) return null;
  return from > to ? copy.invalidRangeOrder : copy.invalidRangeLength;
}

interface AuditLogViewProps {
  token: string;
  /**
   * Paciente del filtro. Sin `onClearPatient` queda FIJO (la pestaña
   * «Accesos» de la ficha); con él, se pinta como un filtro que se puede
   * quitar (la pantalla de auditoría abierta con `?patientId=`).
   */
  patientId?: string;
  onClearPatient?: () => void;
  /** SEC-043-bis: filtros con los que se abre (de la URL). */
  initialFilters?: Partial<Filters>;
}

/**
 * Registro de auditoría de la clínica (DX-009): quién vio o cambió qué dato
 * clínico o financiero y cuándo. Solo ADMIN (la API responde 403 a los demás).
 *
 * Patrón de lista de la app (`CashRegisterView`): estado local + `useEffect`
 * que recarga al cambiar filtros o página, `AsyncSection` para carga, error y
 * vacío. La API pagina por CURSOR, así que la navegación es Anterior/Siguiente
 * con una pila de cursores, sin total.
 *
 * DX-362: todas las horas y los días de los filtros van en la zona y con el
 * formato de la sede de la pantalla (la activa, o la principal en «Todas las
 * sedes»), dicha junto a los filtros, y cada hora lleva su desfase: la lista,
 * que la API ordena por instante, se lee cronológica. Un evento de una sede
 * cuyo reloj marca otra hora añade debajo la de su sede (la que vio la
 * clínica, DX-009/DX-314). Sin el reloj de la sede no se pinta ninguna hora:
 * «Falta un dato de la sede» con su reintento, nunca otra zona ni otro
 * formato (G1-B).
 */
export function AuditLogView({ token, patientId, onClearPatient, initialFilters }: AuditLogViewProps) {
  const locked = Boolean(patientId) && !onClearPatient;
  // DX-095: sin el rol que lee la auditoría no se pide nada (ni la lista ni el
  // personal del filtro de usuario) y no se pintan los filtros: solo el aviso.
  // Solo decide qué se PINTA; la API vuelve a comprobarlo (403).
  const canRead = canReadAuditLog(getTokenRole(token));
  const [filters, setFilters] = useState<Filters>(() => ({ ...NO_FILTERS, ...initialFilters }));
  // Pila de cursores: el último es la página que se ve; `null` = la primera.
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  // El reloj de la pantalla. Hasta tenerlo no se pide nada: sin él no hay
  // con qué contar los días ni con qué pintar las horas.
  const locationsState = useLocationsState(token);
  const locations = locationsState.status === 'ready' ? locationsState.locations : null;
  const activeLocationId = locationsState.status === 'ready' ? locationsState.activeLocationId : null;
  const locationsFailed = locationsState.status === 'error';
  const sede = useMemo(
    () =>
      locationsFailed ? LOCATIONS_ERROR : locations ? sedeClockFor(locations, activeLocationId) : null,
    [locationsFailed, locations, activeLocationId],
  );
  const clock = sede?.status === 'ready' ? sede.clock : null;
  const timeZone = clock?.timeZone ?? null;
  const reference = useMemo(
    () => (locations ? screenLocation(locations, activeLocationId) : undefined),
    [locations, activeLocationId],
  );
  // DX-359: nombres de las sedes para los accesos del personal (`staffAccess`
  // solo trae ids) y para la hora de la sede de cada evento.
  const locationNames = useMemo(() => (locations ? locationNameMap(locations) : null), [locations]);
  // DX-133-bis: el personal, una sola vez, para el filtro de usuario y para
  // nombrar al profesional de una cita movida (la metadata solo trae ids).
  const [forbidden, setForbidden] = useState(false);
  const staff = useStaff(token, canRead && !forbidden);
  const staffNames = useMemo(() => (staff.members ? staffNameMap(staff.members) : null), [staff.members]);
  // El desfase de hoy en el aviso de la zona; cada fila dice el suyo.
  const [now] = useState(() => new Date());
  const [data, setData] = useState<AuditEventsPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const rangeErrorId = React.useId();
  const hintId = React.useId();
  const zoneHintId = React.useId();
  const actorId = React.useId();
  const actionId = React.useId();
  const resourceId = React.useId();
  const periodId = React.useId();

  // Otra sede activa, otra zona: los días cuentan otro rango, así que la
  // paginación vuelve a la primera página (ajuste en el render, sin efecto).
  const [cursorsZone, setCursorsZone] = useState(timeZone);
  if (cursorsZone !== timeZone) {
    setCursorsZone(timeZone);
    setCursors([null]);
  }

  const invalidRange = rangeError(filters);
  const cursor = cursors[cursors.length - 1];

  // La query que sale hacia la API. Sin el reloj de la sede o con el rango
  // inválido no hay query: no se pide nada que no se pueda pintar o que se
  // sabe que daría 400. Los días se cuentan en la zona de la pantalla, cada
  // uno con su desfase (el `to` de la API es excluido: el fin del día).
  const fromInstant = dayInstant(filters.from, 0, timeZone);
  const toInstant = dayInstant(filters.to, MINUTES_PER_DAY, timeZone);
  const query = useMemo<AuditEventsQuery | null>(() => {
    if (invalidRange || !timeZone) return null;
    const q: AuditEventsQuery = { limit: PAGE_SIZE };
    if (patientId) q.patientId = patientId;
    if (filters.actorUserId) q.actorUserId = filters.actorUserId;
    if (filters.action) q.action = filters.action;
    if (filters.resourceType) q.resourceType = filters.resourceType;
    if (fromInstant) q.from = fromInstant;
    if (toInstant) q.to = toInstant;
    if (cursor) q.cursor = cursor;
    return q;
  }, [invalidRange, timeZone, patientId, filters, fromInstant, toInstant, cursor]);

  // DX-095: la página que se pidió por última vez (token, query e intento).
  // El doble efecto de StrictMode o un render que no cambia la query no
  // repiten la petición, y solo la respuesta de la última pedida se pinta.
  const requested = useRef<string | null>(null);
  useEffect(() => {
    if (!canRead || !token || !query) return;
    const key = JSON.stringify([token, query, reloadKey]);
    if (requested.current === key) return;
    requested.current = key;
    const current = () => requested.current === key;
    async function load(q: AuditEventsQuery) {
      setLoading(true);
      try {
        const res = await listAuditEvents(token, q);
        if (!current()) return;
        setData(res);
        setLoadError(null);
        setForbidden(false);
      } catch (err) {
        if (!current()) return;
        const status = err instanceof ApiError ? err.status : null;
        setForbidden(status === 403);
        setLoadError(status === 400 ? copy.badRequest : copy.loadError);
      }
      if (current()) setLoading(false);
    }
    void load(query);
  }, [canRead, token, query, reloadKey]);

  // Cada cambio de filtro vuelve a la primera página en el MISMO render.
  function changeFilters(patch: Partial<Filters>) {
    setFilters((current) => ({ ...current, ...patch }));
    setCursors([null]);
  }

  const items = data?.items ?? [];
  const hasFilters =
    filters.actorUserId !== '' ||
    filters.action !== '' ||
    filters.resourceType !== '' ||
    filters.from !== '' ||
    filters.to !== '';
  const patientName = data?.patient?.fullName ?? items.find((e) => e.patient)?.patient?.fullName ?? null;
  const zoneHint = clock && reference ? auditZoneHint(reference, clock, now) : null;
  // La zona describe las fechas siempre, también junto al error del rango: el
  // día que se corrige se sigue contando en esa zona.
  const dateDescribedBy =
    [
      invalidRange ? rangeErrorId : null,
      zoneHint ? zoneHintId : null,
      !invalidRange && !filters.from && !filters.to ? hintId : null,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  const rows: AuditRowData[] = clock
    ? items.map((event) => ({
        event,
        time: auditTime(event, clock, locationNames),
        detail: eventDetail(event, locationNames, clock, staffNames),
        change: configChangeItems(event.metadata, clock.fmt, staffNames),
      }))
    : [];
  const columns = auditColumns(!patientId);

  // DX-095: sin permiso (por el rol o porque la API dijo 403), solo el aviso:
  // ni filtros (el de usuario listaría al personal) ni el chip del paciente.
  if (!canRead || forbidden) {
    return (
      <EmptyState
        role="status"
        icon={<Lock aria-hidden />}
        title={copy.forbiddenTitle}
        description={copy.forbiddenHint}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        role="group"
        aria-label={copy.filtersLabel}
        className="grid min-w-0 grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end"
      >
        <ActorFilter
          staff={staff}
          id={actorId}
          value={filters.actorUserId}
          onChange={(actorUserId) => changeFilters({ actorUserId })}
        />
        <FormField htmlFor={actionId} label={copy.actionLabel} className="min-w-0 sm:w-44">
          <NativeSelect
            id={actionId}
            value={filters.action}
            onChange={(e) => changeFilters({ action: e.target.value as Filters['action'] })}
          >
            <option value="">{copy.actionAll}</option>
            {AUDIT_ACTION_OPTIONS.map((a) => (
              <option key={a} value={a}>
                {AUDIT_ACTION_LABELS[a]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField htmlFor={resourceId} label={copy.resourceLabel} className="min-w-0 sm:w-44">
          <NativeSelect
            id={resourceId}
            value={filters.resourceType}
            onChange={(e) => changeFilters({ resourceType: e.target.value as Filters['resourceType'] })}
          >
            <option value="">{copy.resourceAll}</option>
            {AUDIT_RESOURCE_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {AUDIT_RESOURCE_LABELS[r]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        {/* «Desde – Hasta» en un solo campo, en el locale de la sede (dd/mm/aaaa
            donde toca), con atajos. Sin periodo, la API da los últimos 30 días. */}
        <FormField htmlFor={periodId} label={copy.periodLabel} className="col-span-2 min-w-0 sm:w-72">
          <DateRangePicker
            id={periodId}
            value={filters.from && filters.to ? { from: filters.from, to: filters.to } : null}
            onChange={(range) => changeFilters({ from: range?.from ?? '', to: range?.to ?? '' })}
            presets
            startLabel={copy.fromLabel}
            endLabel={copy.toLabel}
            isInvalid={invalidRange !== null}
            aria-describedby={dateDescribedBy}
          />
        </FormField>
        {hasFilters ? (
          <Button
            type="button"
            variant="ghost"
            className="col-span-2 sm:col-auto"
            onClick={() => changeFilters(NO_FILTERS)}
          >
            {copy.clearFilters}
          </Button>
        ) : null}
      </div>

      <div className="flex flex-col gap-1 empty:hidden">
        {zoneHint ? (
          <p id={zoneHintId} className="t-caption">
            {zoneHint}
          </p>
        ) : null}
        {invalidRange ? (
          <InlineError id={rangeErrorId}>{invalidRange}</InlineError>
        ) : !filters.from && !filters.to ? (
          <p id={hintId} className="t-caption">
            {copy.rangeHint}
          </p>
        ) : null}
      </div>

      {patientId && onClearPatient ? (
        <div>
          <span className="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-surface pl-3 pr-1 text-sm text-ink">
            {copy.patientChip(patientName)}
            <button
              type="button"
              onClick={onClearPatient}
              aria-label={copy.clearPatient}
              title={copy.clearPatient}
              className="flex size-6 items-center justify-center rounded-full text-muted hover:bg-surface-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-text pointer-coarse:size-10"
            >
              <X aria-hidden className="size-3.5" />
            </button>
          </span>
        </div>
      ) : null}

      {sede?.status === 'error' && !invalidRange ? (
        <SedeConfigError
          kind={sede.kind}
          description={sede.message}
          onRetry={locationsState.retry}
          locationId={sede.locationId}
        />
      ) : null}

      {sede?.status !== 'error' && !invalidRange ? (
        <AsyncSection
          loading={loading || !clock}
          error={loadError}
          onRetry={() => setReloadKey((k) => k + 1)}
          isEmpty={items.length === 0}
          emptyTitle={locked ? copy.patientEmpty : copy.empty}
          emptyDescription={copy.emptyHint}
          skeleton={<TableSkeleton rows={5} />}
        >
          {/* Sin reloj, AsyncSection pinta el esqueleto: ninguna fila se formatea. */}
          <DataList
            label={locked ? copy.patientTableLabel : copy.tableLabel}
            rows={rows}
            columns={columns}
            getRowKey={(row) => row.event.id}
          />
        </AsyncSection>
      ) : null}

      {clock && !invalidRange && !loadError && (cursors.length > 1 || data?.nextCursor) ? (
        <CursorPagination
          page={cursors.length}
          hasNext={Boolean(data?.nextCursor)}
          disabled={loading}
          onPrev={() => setCursors((stack) => stack.slice(0, -1))}
          onNext={() => {
            const next = data?.nextCursor;
            if (next) setCursors((stack) => [...stack, next]);
          }}
        />
      ) : null}
    </div>
  );
}

interface AuditRowData {
  event: AuditEvent;
  time: AuditTime;
  detail: string | null;
  /** DX-360: el antes y el después de un cambio de configuración. */
  change: ConfigChangeItem[] | null;
}

/**
 * DX-360: qué cambió, campo a campo, en una lista de definición: el término es
 * el campo y la definición su valor («60 → 75 min»). La flecha es visual; el
 * lector oye «60 a 75 min». Sin color: el sentido lo dan el texto y la acción.
 * `inline` para la línea 2 de la tarjeta del teléfono: los pares siguen el
 * texto y se separan con « · »; un valor largo se parte (390 px sin scroll).
 */
function ConfigChangeList({ items, inline = false }: { items: ConfigChangeItem[]; inline?: boolean }) {
  return (
    <dl
      className={cn(
        'min-w-0 [overflow-wrap:anywhere]',
        inline ? 'inline' : 't-caption mt-0.5 flex flex-col gap-0.5',
      )}
    >
      {items.map((item, i) => (
        <div key={item.field} className={inline ? 'inline' : 'min-w-0'}>
          {inline && i > 0 ? <span aria-hidden> · </span> : null}
          <dt className="inline font-medium text-ink">{item.label}:</dt>{' '}
          <dd className="t-data inline">
            <ConfigChangeValue item={item} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ConfigChangeValue({ item }: { item: ConfigChangeItem }) {
  if (item.kind === 'hidden') return <>{copy.configHidden}</>;
  if (item.kind !== 'changed') return <>{item.value}</>;
  return (
    <>
      {item.before} <span aria-hidden>→</span>
      <span className="sr-only"> a </span> {item.after}
    </>
  );
}

function eventDetail(
  event: AuditEvent,
  locationNames: LocationNames | null,
  clock: AgendaClock | null,
  staffNames: StaffNames | null = null,
): string | null {
  return (
    appointmentMoveDetail(event.metadata, moveClock(event, clock), staffNames) ??
    // DX-562: crear, cancelar o mover «esta y las siguientes» de una serie.
    appointmentSeriesDetail(event.metadata, moveClock(event, clock)) ??
    familyBlockDetail(event.metadata) ??
    communicationDetail(event.metadata) ??
    confirmationLinkDetail(event.metadata) ??
    implantSearchDetail(event.metadata) ??
    staffLoginDetail(event.metadata) ??
    staffDetail(event.metadata, locationNames) ??
    cashSessionDetail(event.metadata) ??
    sedationDetail(event.metadata) ??
    chairDetail(event.metadata) ??
    scheduleChangeDetail(event.metadata, clock?.fmt ?? null) ??
    cancellationDetail(event.metadata) ??
    patientFlowDetail(event.metadata) ??
    recallViaDetail(event.metadata) ??
    planItemAttributionDetail(event.metadata, clock) ??
    // DX-571: antes que la de pacientes (comparten `IMPORT_CONFIRMED`).
    bankReconciliationDetail(event.resourceType, event.metadata) ??
    importBatchDetail(event.metadata) ??
    healthRegistrationDetail(event.metadata) ??
    clinicSettingsDetail(event.metadata) ??
    locationCalendarDetail(event.metadata) ??
    receiptDetail(event.metadata) ??
    exchangeRateBackupDetail(event.metadata) ??
    exchangeRateDetail(event.metadata, clock?.fmt ?? null) ??
    receiptsSummaryPeriodDetail(event.metadata, clock?.fmt ?? null) ??
    paymentAllocationDetail(event.metadata, clock?.fmt ?? null) ??
    anamnesisDetail(event.metadata) ??
    signatureRequestDetail(event.metadata) ??
    treatmentPlanAcceptanceDetail(event.metadata) ??
    externalOrderDetail(event.metadata) ??
    commissionPaymentDetail(event.metadata) ??
    dentalLabDetail(event.metadata) ??
    postOpCheckDetail(event.metadata) ??
    staffTaskDetail(event.metadata) ??
    sterilizationDetail(event.metadata) ??
    photoSeriesDetail(event.metadata) ??
    patientAccessDetail(event.metadata) ??
    acquisitionDetail(event.metadata)
  );
}

function actorName(event: AuditEvent): string {
  if (event.actor) return event.actor.fullName ?? copy.formerMember;
  if (event.metadata.reason === 'COMMISSION_RECEIPT_SIGNED') return copy.professionalLinkActor;
  if (event.metadata.reason === 'QUOTE_FOLLOW_UP_SENT') return copy.followUpActor;
  return isPatientOptOut(event.metadata) ? copy.patientActor : copy.unknownActor;
}

/** El tono de la acción: neutro para leer, semántico para lo que cambia o alerta. */
function actionTone(action: AuditAction): NonNullable<BadgeProps['variant']> {
  return AUDIT_ACTION_VARIANT[action];
}

function PatientLink({ event }: { event: AuditEvent }) {
  if (!event.patient) return null;
  return (
    <Link
      href={`/patients/${event.patient.id}`}
      className="font-medium text-ink underline-offset-4 hover:text-primary-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-text"
    >
      {event.patient.fullName}
    </Link>
  );
}

/**
 * Las columnas: tabla de seis columnas desde `sm`; en el teléfono, tarjeta de
 * dos líneas: «Usuario · Acción» con la hora a la derecha, y debajo el rol (y
 * la hora de la sede del evento, si su reloj marca otra), el recurso, el
 * paciente y el origen.
 */
function auditColumns(showPatient: boolean): DataListColumn<AuditRowData>[] {
  const columns: (DataListColumn<AuditRowData> | null)[] = [
    {
      id: 'when',
      header: copy.colWhen,
      mobile: 'trailing',
      cell: ({ time }) => (
        <div className="t-data min-w-0">
          <time dateTime={time.iso} className="whitespace-nowrap text-ink">
            {time.reference.when}
          </time>{' '}
          <span className="t-caption whitespace-nowrap">{time.reference.offset}</span>
          {time.sede ? <span className="t-caption block">{copy.sedeTime(time.sede)}</span> : null}
        </div>
      ),
      mobileCell: ({ time }) => (
        <span className="flex flex-col items-end">
          <time dateTime={time.iso} className="whitespace-nowrap">
            {time.reference.when}
          </time>
          <span className="t-caption whitespace-nowrap">{time.reference.offset}</span>
        </span>
      ),
    },
    {
      id: 'actor',
      header: copy.colActor,
      mobile: 'primary',
      cell: ({ event }) => (
        <span className="flex min-w-0 flex-col">
          <span className="block">{actorName(event)}</span>
          <span className="t-caption block">{actorRoleLabel(event.actor?.role ?? null)}</span>
        </span>
      ),
      mobileCell: ({ event }) => `${actorName(event)} · ${AUDIT_ACTION_LABELS[event.action]}`,
    },
    {
      id: 'action',
      header: copy.colAction,
      cell: ({ event }) => <Badge variant={actionTone(event.action)}>{AUDIT_ACTION_LABELS[event.action]}</Badge>,
      // En el teléfono la acción ya va en la línea 1; esta posición de la
      // línea 2 lleva el rol y, si su reloj marca otra, la hora de la sede.
      mobileCell: ({ event, time }) => (
        <>
          <span>{actorRoleLabel(event.actor?.role ?? null)}</span>
          {time.sede ? (
            <>
              <span aria-hidden> · </span>
              <span>{copy.sedeTime(time.sede)}</span>
            </>
          ) : null}
        </>
      ),
    },
    {
      id: 'resource',
      header: copy.colResource,
      cell: ({ event, detail, change }) => (
        <div className="min-w-0">
          {AUDIT_RESOURCE_LABELS[event.resourceType]}
          {detail ? <span className="t-caption block">{detail}</span> : null}
          {change ? <ConfigChangeList items={change} /> : null}
        </div>
      ),
      mobileCell: ({ event, detail, change }) => (
        <>
          <span>{AUDIT_RESOURCE_LABELS[event.resourceType]}</span>
          {detail ? (
            <>
              <span aria-hidden> · </span>
              <span>{detail}</span>
            </>
          ) : null}
          {change ? (
            <>
              <span aria-hidden> · </span>
              <ConfigChangeList items={change} inline />
            </>
          ) : null}
        </>
      ),
    },
    showPatient
      ? {
          id: 'patient',
          header: copy.colPatient,
          cell: ({ event }) => (event.patient ? <PatientLink event={event} /> : <span className="text-muted">—</span>),
          mobileCell: ({ event }) => (event.patient ? <PatientLink event={event} /> : null),
        }
      : null,
    {
      id: 'origin',
      header: copy.colOrigin,
      cell: ({ event }) => <OriginCell ip={event.ip} userAgent={event.userAgent} />,
      mobileCell: ({ event }) => originText(event.ip, event.userAgent),
    },
  ];
  return columns.filter((c): c is DataListColumn<AuditRowData> => c !== null);
}

interface StaffState {
  members: StaffMember[] | null;
  failed: boolean;
  retry: () => void;
}

/**
 * El personal de la clínica (`GET /staff`), por nombre; `failed` si no cargó.
 * DX-095: solo con `enabled` (quien puede leer la auditoría): a quien no, no
 * se le lista el personal. Una vez por token e intento (también en StrictMode).
 */
function useStaff(token: string, enabled: boolean): StaffState {
  const [members, setMembers] = useState<StaffMember[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const requested = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const key = `${token}:${attempt}`;
    if (requested.current === key) return;
    requested.current = key;
    listStaff(token)
      .then((list) => {
        if (requested.current !== key) return;
        setMembers([...list].sort((a, b) => a.fullName.localeCompare(b.fullName, 'es')));
        setFailed(false);
      })
      .catch(() => {
        if (requested.current === key) setFailed(true);
      });
  }, [enabled, token, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { members, failed, retry };
}

/**
 * La hora de una cita movida va con el reloj de la sede de la cita (la del
 * evento); un evento sin sede, con el de la pantalla. Una sede sin reloj
 * conocido da null: «—», nunca otro formato (DX-354).
 */
function moveClock(event: AuditEvent, clock: AgendaClock | null): SedeClock | null {
  if (!clock) return null;
  return event.locationId ? clock.of(event.locationId) : clock;
}

/**
 * Filtro de usuario con el personal de la clínica (`GET /staff`). Si no carga,
 * escalón 2 de la escalera de errores: el control se sustituye en su sitio por
 * un `FieldError` con reintento; el resto de la pantalla sigue funcionando.
 */
function ActorFilter({
  staff: { members: staff, failed, retry },
  id,
  value,
  onChange,
}: {
  staff: StaffState;
  id: string;
  value: string;
  onChange: (actorUserId: string) => void;
}) {
  return (
    <FormField htmlFor={id} label={copy.actorLabel} className="col-span-2 min-w-0 sm:w-52">
      {failed ? (
        <FieldError label={copy.actorUnavailable} retryId={id} onRetry={retry} />
      ) : (
        <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={staff === null}>
          <option value="">{copy.actorAll}</option>
          {(staff ?? []).map((member) => (
            <option key={member.userId} value={member.userId}>
              {member.fullName}
            </option>
          ))}
          {/* SEC-043-bis: un enlace con alguien que ya no está en el personal
              no deja el filtro vacío: se ve qué se está filtrando. */}
          {value && staff && !staff.some((m) => m.userId === value) ? (
            <option value={value}>{copy.actorInactive}</option>
          ) : null}
        </NativeSelect>
      )}
    </FormField>
  );
}
