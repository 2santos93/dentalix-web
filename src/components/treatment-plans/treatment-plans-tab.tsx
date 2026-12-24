'use client';
import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { ApiError } from '@/lib/api/client';
import { IDEMPOTENCY_KEY_REUSED, newIdempotencyKey } from '@/lib/api/idempotency-key';
import { apiErrorMessage, sedeCivilDateOption } from '@/lib/api/error-message';
import { QUOTE_EXPIRED, canPrintPlanQuote, isPlanAcceptable, type PlanQuote } from '@/lib/treatment-plans/plan-quote-api';
import {
  createPlan,
  getPlan,
  listPlans,
  removeItem,
  updateItem,
  updatePlan,
  type TreatmentPlan,
  type TreatmentPlanItem,
  type TreatmentPlanItemStatus,
  type TreatmentPlanStatus,
} from '@/lib/treatment-plans/treatment-plans-api';
import { PLAN_STATUS_LABELS, isPlanBillable, isPlanClosed } from '@/lib/treatment-plans/plan-status';
import {
  getPlanBalance,
  listPayments,
  voidPayment,
  type Payment,
  type PlanBalance,
} from '@/lib/payments/payments-api';
import { listCatalogItems, type DentalCatalogItem } from '@/lib/odontogram/catalog-api';
import type { ClinicLocation } from '@/lib/locations/locations-api';
import { invalidateLocations, loadLocations } from '@/lib/session/session-store';
import { getActiveLocationId } from '@/lib/locations/location-store';
import { recallNoticeFor } from '@/lib/recall/recall-notice';
import { activeSedeCurrency } from '@/lib/locations/location-settings';
import { paymentLocationHint } from '@/lib/payments/payment-location';
import { getTokenAllowedLocationIds, getTokenRole, getTokenUserId } from '@/lib/auth/token-role';
import { canManagePayments, canRegisterPayments, useEffectivePermissions } from '@/lib/auth/permissions';
import { optionGroupOf, patchableStatuses } from '@/lib/treatment-plans/plan-options';
import { useSedeTimeZone } from '@/lib/locations/use-sede-time-zone';
import { readyFormat, useSedeFormat } from '@/lib/locations/use-sede-format';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { getDiscountPolicy } from '@/lib/discounts/discounts-api';
import type { DiscountRules } from '@/lib/discounts/discount-rules';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/shared/empty-state';
import { usePaymentProofViewer } from '@/components/payments/payment-proof-viewer';
import type { ExternalInvoiceTarget } from '@/components/payments/external-invoice-modal';
import { voidPaymentErrorMessage } from '@/components/payments/use-void-payment';
import { SectionError } from '@/components/errors/section-error';
import { InlineError } from '@/components/errors/inline-error';
import { notifyError } from '@/components/errors/notify';
import { bulkDiscountCopy } from '@/components/discounts/bulk-discount-modal';
import dynamic from 'next/dynamic';
import { PlanQuoteActions } from './plan-quote-actions';
import { planPrimaryAction } from '@/lib/treatment-plans/plan-primary-action';
import { canRepricePlan, isPlanRepriceable } from '@/lib/treatment-plans/plan-repricing-api';
import { PlanOptionsPanel } from './plan-options-panel';
import { canWriteClinicalHistory } from '@/lib/clinical/clinical-roles';
import { PlanItemForm } from './plan-item-form';
import { PlanMoneySummary } from './plan-money-summary';
import { paymentRowActionsButton, paymentRowLabel } from './plan-payments-list';
import { PlanDetailHeader, PlanSelectorSection } from './treatment-plan-plan';
import { PlanItemsSection } from './treatment-plan-items';
import { PlanBillingSection } from './treatment-plan-payments';
import { TreatmentPlanModals } from './treatment-plan-modals';
import { PAYMENTS_TRIGGER_ID, copy, procedureName } from './treatment-plans-tab-copy';

// DX-041: «Financiar» llega en su propio trozo, solo con un presupuesto que se
// puede aceptar (la ficha tiene presupuesto de bundle, DX-266).
const PlanFinancing = dynamic(() => import('./plan-financing').then((m) => m.PlanFinancing), {
  ssr: false,
  loading: () => null,
});

/*
 * La pestaña «Plan de tratamiento» de la ficha. Aquí viven el estado, las
 * cargas y las acciones; lo que se pinta, en ficheros propios (DX-117): el
 * bloque «Planes» y la cabecera del plan (`treatment-plan-plan`), los ítems
 * (`treatment-plan-items`, con `plan-items-table`), los abonos
 * (`treatment-plan-payments`, con `plan-payment-form-modal` y
 * `plan-payments-list`) y los modales (`treatment-plan-modals`). También
 * el formulario «Agregar ítem» (`plan-item-form`) y las cifras
 * (`plan-money-summary`); el copy, en `treatment-plans-tab-copy`.
 */

interface TreatmentPlansTabProps {
  patientId: string;
  token: string;
  /**
   * The tooth carried in the page's `?tooth=` param (the odontogram's half of
   * the bridge): its items come highlighted and "Agregar ítem" opens on it.
   */
  focusedTooth?: string | null;
  /** Builds the href of the odontogram tab focused on `toothNumber`. */
  odontogramHref?: (toothNumber: string) => string;
  /**
   * DX-191: href de «Registrar implante» para un ítem (sección «Implantes» con
   * el formulario abierto, el diente y el ítem puestos). Sin él (rol que no
   * registra implantes) no se pinta.
   */
  implantHref?: (item: TreatmentPlanItem) => string;
  /**
   * DX-017: href de «Orden de laboratorio» para un ítem (sección «Laboratorio»
   * con «Nueva orden» abierta desde él). Sin él (rol que no crea órdenes) no se
   * pinta.
   */
  labOrderHref?: (item: TreatmentPlanItem) => string;
  /**
   * DX-558: el plan de `?planId=` (p. ej. desde el embudo de presupuestos):
   * llega elegido en el selector al cargar. Si no es de este paciente o ya no
   * está, el primero, como sin él.
   */
  initialPlanId?: string | null;
  /**
   * DX-560: `?aceptar=1` (desde «Elegir esta opción» de «Presentar»): abre
   * «Aceptar con firma» del plan de `initialPlanId` al cargarlo, una vez;
   * `onInitialAcceptHandled` quita el parámetro.
   */
  initialAccept?: boolean;
  onInitialAcceptHandled?: () => void;
}

/**
 * `'use client'` tab for the patient-detail page's "Plan de tratamiento" tab
 * — mirrors `OdontogramTab`'s data-fetching shape: it owns its own fetch(es)
 * and refreshes in place after every mutation (never unmounting the table/
 * form subtree), and `AgendaView`'s row-level "await the refresh before
 * re-enabling" pattern for status/remove controls (`updatingItemId`,
 * `updatingPlanStatus`).
 *
 * Two independent resources are loaded:
 * - the patient's plans (`listPlans`) + the procedure catalog
 *   (`listCatalogItems`, kind=PROCEDURE) together on mount/retry — this
 *   pairing (like `OdontogramTab`'s `getOdontogram` + `listCatalogItems`
 *   `Promise.all`) is what builds `catalogById` (id -> name/defaultPrice),
 *   used both to render the procedure name in the items table (falling
 *   back to the raw id when a catalog item isn't found — e.g. deactivated)
 *   and to prefill the add-item form's price when a procedure is picked.
 * - the SELECTED plan's detail (`getPlan`, which alone populates `items` +
 *   `total`) — loaded whenever `selectedPlanId` changes (tracked via
 *   `loadedPlanIdRef`, a plain ref rather than state, so switching plans
 *   doesn't need an extra render to know it's a genuinely new resource and
 *   therefore a full "loading" state, not a background "refreshing" one).
 * - the SELECTED plan's balance + abonos (`getPlanBalance`/`listPayments`,
 *   PAY-T4) — a genuinely separate pair of endpoints from `getPlan` above,
 *   but loaded with the exact same `loadedPaymentsPlanIdRef` shape whenever
 *   `selectedPlanId` changes.
 *
 * All item/plan mutations (`addItem`, `updateItem`, `removeItem`,
 * `updatePlan`) call `refreshPlanDetail()` directly and AWAIT it before
 * clearing their own busy flag — this is `AgendaView.handleStatusChange`'s
 * fix, not `OdontogramTab`'s reload-key bump: a row's disabled control must
 * stay disabled for the whole window until the refetched `planDetail`
 * actually lands, not just until the mutation's own promise settles,
 * otherwise the control re-enables showing the stale pre-change value. The
 * abono mutations (`recordPayment`/`voidPayment`) follow the identical
 * pattern against `refreshBalanceAndPayments()`.
 */
export function TreatmentPlansTab({
  patientId,
  token,
  // El diente que trajo al usuario desde el odontograma (`?tooth=` en la
  // página). Se renombra al desestructurar porque dentro de este componente
  // «focusedTooth» ya es el nombre de la prop que baja a `ItemsTable`.
  focusedTooth: focusedToothOnPlan = null,
  odontogramHref,
  implantHref,
  labOrderHref,
  initialPlanId = null,
  initialAccept = false,
  onInitialAcceptHandled,
}: TreatmentPlansTabProps) {
  // DX-560: lo simulado en «Financiar» (`?cuotas=` ya codificado) viaja a «Presentar».
  const [presentFinancing, setPresentFinancing] = useState<{ planId: string; value: string } | null>(null);
  // DX-097: la fecha por defecto del abono es hoy en la zona de la sede. Sin
  // su zona, la fecha empieza vacía (nunca se cuenta en otra zona).
  const sedeZone = useSedeTimeZone(token);
  // DX-375/DX-378: la tasa congelada de cada abono, con el formato de la sede.
  const sedeFmt = readyFormat(useSedeFormat(token));
  // DX-051: saldo y abonos solo para los roles de cobro (los mismos
  // PAYMENT_ROLES que la API). DENTIST y ASSISTANT no ven datos de pago: ni se
  // piden (serían 403 y un toast en cada acción) ni se pinta su sección.
  // DX-090: también la asistente con PAYMENT_REGISTER (`effectivePermissions`
  // de `GET /me`): registra abonos y ve los del plan, pero anular, la factura
  // externa y el plan de cuotas siguen siendo de los roles de cobro.
  const permissions = useEffectivePermissions();
  const canSeeBilling = canRegisterPayments(getTokenRole(token), permissions);
  const canManageBilling = canManagePayments(getTokenRole(token));
  // Plans list + catalog (loaded together).
  const [plans, setPlans] = useState<TreatmentPlan[]>([]);
  const [catalogItems, setCatalogItems] = useState<DentalCatalogItem[]>([]);
  const [allCatalogItems, setAllCatalogItems] = useState<DentalCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [creatingPlan, setCreatingPlan] = useState(false);
  // DX-574: la clave del alta del plan se conserva entre reintentos (un fallo
  // de red no crea dos planes) y se renueva tras crearlo.
  const createPlanKeyRef = useRef<string | null>(null);
  const [createPlanError, setCreatePlanError] = useState<string | null>(null);
  // Transient "Plan creado" confirmation — the POST always succeeded, but with
  // same-day identical labels the create looked like a no-op; this makes the
  // success visible. Stays until the next create (cleared at its start).
  const [planCreated, setPlanCreated] = useState(false);
  // Distinct from `planCreated`: set when "Nuevo plan" reused an existing empty
  // DRAFT (no POST) instead of creating one. Cleared at the next create attempt.
  const [planReused, setPlanReused] = useState(false);
  // GLOBAL-G1 (R14): la moneda de un plan nuevo empieza vacía y se sugiere con
  // la de la sede activa o, sin sede activa, la común de la clínica (más abajo,
  // al tener las sedes). Si no hay ninguna, hay que elegirla. Nunca USD.
  const [newPlanCurrencyChoice, setNewPlanCurrency] = useState('');

  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);

  // Selected plan's detail (items + total).
  const [planDetail, setPlanDetail] = useState<TreatmentPlan | null>(null);
  // DX-354b: las fechas del plan salen con el reloj de la sede del dato (presentó, aceptó,
  // realizó el ítem); sin sede en el dato, con el de la pantalla. Un solo aviso (abajo).
  const stamp = useSedeStamp(token, [
    planDetail?.presentedLocationId,
    planDetail?.acceptedLocationId,
    ...(planDetail?.items ?? []).map((item) => item.performedLocationId),
  ]);
  const [planDetailLoading, setPlanDetailLoading] = useState(false);
  const [planDetailError, setPlanDetailError] = useState<string | null>(null);
  const [planDetailRefreshing, setPlanDetailRefreshing] = useState(false);
  // Bumped by the `planDetailRefreshError` toast's retry action — a
  // functional `setState` updater has stable identity across renders, so
  // this needs no ref to stay "fresh": the effect below re-derives from
  // whatever `selectedPlanId` currently is when it re-runs, rather than the
  // stale one captured when the toast was built (Fix round 1, see plan doc).
  const [planDetailReloadKey, setPlanDetailReloadKey] = useState(0);
  const loadedPlanIdRef = useRef<string | null>(null);

  const [updatingPlanStatus, setUpdatingPlanStatus] = useState(false);
  const [planStatusError, setPlanStatusError] = useState<string | null>(null);

  const [updatingItemId, setUpdatingItemId] = useState<string | null>(null);
  const [itemActionError, setItemActionError] = useState<string | null>(null);
  // Quitar un ítem es irreversible desde la app (soft-delete que ya no se
  // vuelve a listar): la fila abre un `ConfirmDialog` y el id vive aquí hasta
  // que se confirma o se cancela. El error va al diálogo, no a la línea
  // inline de arriba, que es la del cambio de estado.
  const [itemToRemove, setItemToRemove] = useState<string | null>(null);
  // SEC-050: el ítem cuyo cargo por inasistencia se está anulando.
  const [feeToVoid, setFeeToVoid] = useState<TreatmentPlanItem | null>(null);
  // DX-343: tras anular (o un 409) la fila del cargo puede desaparecer; el
  // foco va al encabezado de los ítems en vez de perderse.
  const itemsHeadingRef = useRef<HTMLHeadingElement>(null);
  const focusItemsHeadingOnClose = useRef(false);
  // DX-343: el plan cuyo cargo dio 409. Hasta que una lectura del plan salga
  // bien, sus «Anular cargo» quedan deshabilitados; el ref deja al efecto de
  // carga comprobarlo sin depender de este estado.
  const [feeStalePlanId, setFeeStalePlanId] = useState<string | null>(null);
  const feeStalePlanRef = useRef<string | null>(null);
  const feeStale = feeStalePlanId === selectedPlanId && selectedPlanId !== null;
  const [feeReloadFailed, setFeeReloadFailed] = useState(false);
  // DX-050: el ítem que se marca como realizado (eligiendo quién lo hizo) o
  // cuya atribución corrige un ADMIN.
  const [markDone, setMarkDone] = useState<{ itemId: string; mode: 'done' | 'correct' } | null>(null);
  // DX-455: tras marcar hecho un procedimiento con plantilla, su evolución.
  const [suggestedEvolution, setSuggestedEvolution] = useState<{
    key: string;
    templateId: string;
    procedure: string;
  } | null>(null);
  const [removeItemError, setRemoveItemError] = useState<string | null>(null);

  // Balance + abonos (PAY-T4) — a genuinely separate resource from
  // `planDetail` (its own endpoints, `getPlanBalance`/`listPayments`), loaded
  // together whenever `selectedPlanId` changes, same
  // isInitialLoad/loadedXIdRef shape as `planDetail` below.
  const [planBalance, setPlanBalance] = useState<PlanBalance | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [paymentsError, setPaymentsError] = useState<string | null>(null);
  const [paymentsRefreshing, setPaymentsRefreshing] = useState(false);
  // Same rationale as `planDetailReloadKey` above: the `paymentsRefreshError`
  // toast's retry bumps this instead of closing over a ref.
  const [paymentsReloadKey, setPaymentsReloadKey] = useState(0);
  const loadedPaymentsPlanIdRef = useRef<string | null>(null);


  // «Registrar abono»: `seq` remonta el modal en cada apertura (formulario
  // limpio e Idempotency-Key nueva); `open` aparte para cerrar con animación.
  const [paymentForm, setPaymentForm] = useState<{ open: boolean; seq: number } | null>(null);

  const [voidingPaymentId, setVoidingPaymentId] = useState<string | null>(null);
  // Igual que `itemToRemove`: anular mueve dinero en el saldo y no tiene
  // deshacer, así que pasa por confirmación y su fallo se queda en el diálogo.
  const [paymentToVoid, setPaymentToVoid] = useState<string | null>(null);
  // DX-051: el abono cuya imputación edita un ADMIN, y el botón que lo abrió
  // (para devolverle el foco, o llevarlo al pliegue si la fila ya no está).
  // `open` aparte del abono, para que el modal se cierre con su animación;
  // `seq` lo remonta (y relee) en cada apertura, aunque sea el mismo abono.
  const [allocation, setAllocation] = useState<{ paymentId: string; open: boolean; seq: number } | null>(null);
  const [paymentActionError, setPaymentActionError] = useState<string | null>(null);

  // Bumped whenever the balance/abonos refresh, so the payment-plan section
  // refetches and recomputes installment coverage.
  const [paymentPlanRefreshSignal, setPaymentPlanRefreshSignal] = useState(0);

  // Recibo de caja (DX-136): el id del abono es a la vez el destino del
  // diálogo y su bandera de apertura. El diálogo pide el recibo a la API (su
  // foto inmutable), así que aquí no hace falta nada más del paciente.
  const [receiptPaymentId, setReceiptPaymentId] = useState<string | null>(null);
  // DX-399: el abono cuya imputación se está mirando (solo lectura).
  const [viewAllocationPaymentId, setViewAllocationPaymentId] = useState<string | null>(null);
  // DX-389: «Ver comprobante» del abono (ADMIN y recepción).
  const proofViewer = usePaymentProofViewer(token);
  // DX-515: el abono cuyo nº de factura fiscal externa se anota.
  const [invoiceTarget, setInvoiceTarget] = useState<ExternalInvoiceTarget | null>(null);

  // Sedes de la clínica + sede activa: para decir a qué sede quedará
  // atribuido un abono nuevo y para sugerir la moneda de un plan nuevo. Se
  // piden una vez y fallan en silencio: si no se sabe la sede, la línea no
  // aparece y la moneda del plan nuevo queda por elegir.
  const [locations, setLocations] = useState<ClinicLocation[]>([]);
  const [locationsReloadKey, setLocationsReloadKey] = useState(0);
  const [activeLocationId, setActiveLocationId] = useState<string | null>(null);
  const newPlanCurrency =
    newPlanCurrencyChoice || activeSedeCurrency(locations, activeLocationId).currency || '';

  // DX-204: motivo del descuento del ítem nuevo, política de la clínica (para
  // avisar antes; la API la aplica) y la selección de «Descuento %».
  const [discountRules, setDiscountRules] = useState<DiscountRules | null>(null);
  const [selectedItemIds, setSelectedItemIds] = useState<ReadonlySet<string>>(() => new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkKey, setBulkKey] = useState(0);
  // DX-559: «Añadir desde plantilla» (una `key` por apertura).
  const [applyTemplateOpen, setApplyTemplateOpen] = useState(false);
  const [applyTemplateKey, setApplyTemplateKey] = useState(0);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);

  // Política de descuentos (DX-204): solo para avisar del tope y del motivo
  // antes de enviar. Si no carga, el formulario no avisa y la API sigue
  // aplicándola (sus 403/422 llegan en español).
  useEffect(() => {
    let cancelled = false;
    getDiscountPolicy(token)
      .then((policy) => {
        if (!cancelled) setDiscountRules(policy);
      })
      .catch(() => {
        /* sin política, sin aviso previo: decide la API */
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Otra selección de plan, otra selección de ítems.
  const [selectionPlanId, setSelectionPlanId] = useState(selectedPlanId);
  if (selectionPlanId !== selectedPlanId) {
    setSelectionPlanId(selectedPlanId);
    setSelectedItemIds(new Set());
    setBulkNotice(null);
  }

  // Plans + catalog: initial load vs. background refresh, same
  // isInitialLoad/hasLoadedOnce shape as `OdontogramTab`.
  useEffect(() => {
    let cancelled = false;
    const isInitialLoad = !hasLoadedOnce;

    async function load() {
      if (isInitialLoad) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      try {
        const [plansData, catalogData] = await Promise.all([
          listPlans(token, patientId),
          // Todos (también los inactivos): un ítem ya dado de alta conserva su
          // nombre aunque el procedimiento se retire (p. ej. el cargo por
          // inasistencia de DX-291, inactivo a propósito). El selector solo
          // ofrece los activos.
          listCatalogItems(token, { kind: 'PROCEDURE' }),
        ]);
        if (cancelled) return;
        setPlans(plansData);
        setAllCatalogItems(catalogData);
        setCatalogItems(catalogData.filter((item) => item.active));
        setLoadError(null);
        setHasLoadedOnce(true);
      } catch (err) {
        if (cancelled) return;
        const message = apiErrorMessage(err, copy.genericLoadError);
        if (isInitialLoad) {
          setLoadError(message);
        } else {
          // Retry re-triggers this same effect (dep below) rather than
          // closing over a ref — a functional `setState` updater has stable
          // identity, so it can't go stale even if `token`/`patientId`
          // change again before the toast is dismissed (Fix round 1).
          notifyError(copy.genericRefreshError, { onRetry: () => setReloadKey((k) => k + 1) });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
    // `hasLoadedOnce` intentionally excluded — same rationale as
    // `OdontogramTab`: it's read once per run to distinguish an initial load
    // from a background refresh, and is itself flipped true by this same
    // effect on success.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, patientId, reloadKey]);

  useEffect(() => {
    let cancelled = false;
    // La sede activa vive en localStorage, que solo existe en el cliente: se
    // lee en el efecto, no como estado inicial, para no romper la hidratación
    // (mismo criterio que `LocationSwitcher`). Cambiar de sede fuerza un
    // `window.location.reload()` allí, así que no hace falta suscribirse.
    //
    // Se lee DENTRO del `.then` y no en el cuerpo del efecto: sin la lista de
    // sedes el id no se puede convertir en nombre, así que antes de que
    // resuelva no sirve de nada — y un setState síncrono en el cuerpo de un
    // efecto encadena renders.
    loadLocations(token)
      .then((data) => {
        if (cancelled) return;
        setLocations(data ?? []);
        setActiveLocationId(getActiveLocationId());
      })
      .catch(() => {
        /* fail soft — sin la lista de sedes simplemente no se nombra ninguna */
      });
    return () => {
      cancelled = true;
    };
  }, [token, patientId, locationsReloadKey]);

  // Default the plan selector to the first plan once plans load, so the
  // detail shows without an extra click — adjusts state DURING render (the
  // React-recommended pattern, see `AgendaView`'s `prevStaffLen`) since it's
  // a pure derivation from `plans` becoming non-empty.
  const [prevPlansLen, setPrevPlansLen] = useState(0);
  if (plans.length !== prevPlansLen) {
    setPrevPlansLen(plans.length);
    if (!selectedPlanId && plans.length > 0) {
      // DX-206: el de las cuotas de socio, solo si no hay otro.
      const first = plans.find((p) => !p.membershipFeesOf) ?? plans[0];
      setSelectedPlanId(plans.find((p) => p.id === initialPlanId)?.id ?? first.id);
    }
  }

  // Reset the previously-selected plan's detail (a genuinely different
  // resource — nothing to preserve) and the in-progress add-item form
  // (carrying it over to a different plan would silently add it to the
  // wrong plan) whenever `selectedPlanId` changes. Adjusts state DURING
  // render (same pattern as `prevPlansLen` above / `ToothRecordPanel`'s
  // `prevToothNumber`) instead of a `useEffect`, since it's a pure
  // derivation from a prop/state change, not a synchronization with an
  // external system — a plain `useEffect` doing these `setState` calls
  // unconditionally on every run trips `react-hooks/set-state-in-effect`.
  const [prevSelectedPlanId, setPrevSelectedPlanId] = useState<string | null>(null);
  // D2: lo informa `PlanVisitsBoard` (¿queda alguna visita por agendar?).
  const [hasSchedulableVisit, setHasSchedulableVisit] = useState(false);
  if (selectedPlanId !== prevSelectedPlanId) {
    setPrevSelectedPlanId(selectedPlanId);
    setHasSchedulableVisit(false);
    setPlanDetail(null);
    // Balance/abonos (PAY-T4) — same rationale: a different plan is a
    // genuinely different resource, and an in-progress abono form must not
    // carry over to the wrong plan.
    setPlanBalance(null);
    setPayments([]);
  }

  const catalogById = new Map(allCatalogItems.map((item) => [item.id, item]));


  // Lo único de esta página donde la sede activa SÍ decide algo: a qué sede
  // queda atribuido un abono nuevo. Mismo aviso que el estado de cuenta
  // (`paymentLocationHint`: nada con una sola sede).
  const locationHint = paymentLocationHint(
    locations,
    activeLocationId,
    getTokenAllowedLocationIds(token),
  );


  function refreshPlansInPlace(): Promise<void> {
    setRefreshing(true);
    return listPlans(token, patientId)
      .then((data) => {
        setPlans(data);
      })
      .catch((err) => {
        // The toast's `onRetry` is built once inside this `catch` and can sit
        // on screen across renders. Bumping `reloadKey` (a functional
        // `setState` updater, stable identity) re-triggers the mount effect
        // above instead of closing over `refreshPlansInPlace` directly — a
        // ref-based guard was tried first but writing `ref.current` during
        // render trips this project's `react-hooks/refs` lint (Fix round 1;
        // see the plan doc's "Global Constraints" for the accepted forms).
        notifyError(apiErrorMessage(err, copy.genericRefreshError), {
          onRetry: () => setReloadKey((k) => k + 1),
        });
      })
      .finally(() => setRefreshing(false));
  }

  /**
   * Finds an existing reusable DRAFT plan (open + no items) to switch to
   * instead of POSTing another empty plan. `listPlans` returns plans WITHOUT
   * `items`/`total` (only `getPlan` populates them — see treatment-plans-api.ts),
   * so each DRAFT candidate's emptiness is confirmed with a `getPlan` fetch.
   * Returns the first empty DRAFT, or null when there's none to reuse (no DRAFT
   * at all, or every DRAFT already has items — a real in-progress plan we must
   * never collapse into).
   */
  async function findReusableDraftPlan(): Promise<TreatmentPlan | null> {
    const drafts = plans.filter((p) => p.status === 'DRAFT');
    for (const draft of drafts) {
      const detail = await getPlan(token, draft.id);
      if ((detail.items?.length ?? 0) === 0) return detail;
    }
    return null;
  }

  async function handleCreatePlan() {
    setCreatingPlan(true);
    setCreatePlanError(null);
    setPlanCreated(false);
    setPlanReused(false);
    try {
      // Dup guard: before POSTing, reuse an existing open DRAFT that has no
      // items — clicking "Nuevo plan" repeatedly used to accumulate empty
      // DRAFTs. Only create when there's genuinely nothing to reuse.
      const reusable = await findReusableDraftPlan();
      if (reusable) {
        await refreshPlansInPlace();
        setSelectedPlanId(reusable.id);
        setPlanReused(true);
        return;
      }
      if (!newPlanCurrency) {
        setCreatePlanError(copy.newPlanCurrencyRequired);
        document.getElementById('tp-new-plan-currency')?.focus();
        return;
      }
      createPlanKeyRef.current ??= newIdempotencyKey();
      const created = await createPlan(token, patientId, { currency: newPlanCurrency }, createPlanKeyRef.current);
      createPlanKeyRef.current = null;
      await refreshPlansInPlace();
      setSelectedPlanId(created.id);
      setPlanCreated(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === IDEMPOTENCY_KEY_REUSED) createPlanKeyRef.current = null;
      setCreatePlanError(apiErrorMessage(err, copy.genericCreatePlanError));
    } finally {
      setCreatingPlan(false);
    }
  }

  // Selected plan's detail: a genuinely new plan id (tracked via
  // `loadedPlanIdRef`, not state) is an initial load — full blocking status,
  // nothing to preserve from the previously-selected plan. Reloading the SAME
  // plan happens two ways: mutations call `refreshPlanDetail()` directly
  // (see below), and the `planDetailRefreshError` toast's retry bumps
  // `planDetailReloadKey` instead — either way this effect only ever treats
  // it as a background refresh (`isInitialLoad` stays false once a plan has
  // loaded once), never as the initial blocking load.
  // `planDetail` is already cleared synchronously (during render, see the
  // `prevSelectedPlanId` block above) whenever `selectedPlanId` changes —
  // including to `null` — so this effect only needs to handle the "fetch a
  // plan" case.
  useEffect(() => {
    if (!selectedPlanId) return;
    let cancelled = false;
    const isInitialLoad = loadedPlanIdRef.current !== selectedPlanId;

    async function load() {
      if (isInitialLoad) {
        setPlanDetail(null);
        setPlanDetailLoading(true);
      } else {
        setPlanDetailRefreshing(true);
      }
      try {
        const data = await getPlan(token, selectedPlanId as string);
        if (cancelled) return;
        setPlanDetail(data);
        if (feeStalePlanRef.current === selectedPlanId) {
          feeStalePlanRef.current = null;
          setFeeStalePlanId(null);
          setFeeReloadFailed(false);
        }
        loadedPlanIdRef.current = selectedPlanId;
        setPlanDetailError(null);
      } catch (err) {
        if (cancelled) return;
        const message = apiErrorMessage(err, copy.genericPlanDetailError);
        if (isInitialLoad) {
          setPlanDetailError(message);
        } else if (feeStalePlanRef.current === selectedPlanId) {
          setFeeReloadFailed(true);
        } else {
          // Retry bumps `planDetailReloadKey` (functional `setState`
          // updater, stable identity) rather than closing over a ref — see
          // `refreshPlanDetail`'s catch below for the full rationale.
          notifyError(copy.genericPlanDetailRefreshError, {
            onRetry: () => setPlanDetailReloadKey((k) => k + 1),
          });
        }
      } finally {
        if (!cancelled) {
          setPlanDetailLoading(false);
          setPlanDetailRefreshing(false);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
    // `planDetailReloadKey` is a dep purely so the toast above can retry by
    // bumping it — it re-runs this exact effect, which re-reads
    // `selectedPlanId` fresh rather than a value closed over when the toast
    // was built.
  }, [token, selectedPlanId, planDetailReloadKey]);

  /**
   * Re-fetches the selected plan's detail in place. Called directly by every
   * item/plan mutation below AND awaited by them before clearing their own
   * busy flag — see the component doc comment for why
   * (`AgendaView.handleStatusChange`'s fix).
   */
  function refreshPlanDetail(): Promise<void> {
    if (!selectedPlanId) return Promise.resolve();
    setPlanDetailRefreshing(true);
    return getPlan(token, selectedPlanId)
      .then((data) => {
        setPlanDetail(data);
        setPlanDetailError(null);
      })
      .catch((err) => {
        // The toast's `onRetry` is built once inside this `catch` and can
        // sit on screen across renders. Bumping `planDetailReloadKey`
        // re-triggers the effect above (which re-reads `selectedPlanId`
        // fresh) instead of closing over `refreshPlanDetail` directly — a
        // ref-based guard was tried first but writing `ref.current` during
        // render trips this project's `react-hooks/refs` lint (Fix round 1;
        // see the plan doc's "Global Constraints" for the accepted forms).
        notifyError(apiErrorMessage(err, copy.genericPlanDetailRefreshError), {
          onRetry: () => setPlanDetailReloadKey((k) => k + 1),
        });
      })
      .finally(() => setPlanDetailRefreshing(false));
  }

  // Balance + abonos (PAY-T4): a genuinely separate resource from
  // `planDetail` above (different endpoints), but fetched with the exact
  // same isInitialLoad/loadedXIdRef shape whenever `selectedPlanId` changes —
  // `planBalance`/`payments` are already cleared synchronously (during
  // render, see the `prevSelectedPlanId` block) whenever `selectedPlanId`
  // changes, so this effect only needs to handle the "fetch" case.
  useEffect(() => {
    if (!selectedPlanId || !canSeeBilling) return;
    let cancelled = false;
    const isInitialLoad = loadedPaymentsPlanIdRef.current !== selectedPlanId;

    async function load() {
      if (isInitialLoad) {
        setPlanBalance(null);
        setPayments([]);
        setPaymentsLoading(true);
      } else {
        setPaymentsRefreshing(true);
      }
      try {
        const [balanceData, paymentsData] = await Promise.all([
          getPlanBalance(token, selectedPlanId as string),
          listPayments(token, selectedPlanId as string),
        ]);
        if (cancelled) return;
        setPlanBalance(balanceData);
        setPayments(paymentsData);
        loadedPaymentsPlanIdRef.current = selectedPlanId;
        setPaymentsError(null);
      } catch (err) {
        if (cancelled) return;
        const message = apiErrorMessage(err, copy.genericBalanceError);
        if (isInitialLoad) {
          setPaymentsError(message);
        } else {
          // Retry bumps `paymentsReloadKey` (functional `setState` updater,
          // stable identity) rather than closing over a ref — see
          // `refreshBalanceAndPayments`'s catch below for the full rationale.
          notifyError(copy.genericBalanceRefreshError, {
            onRetry: () => setPaymentsReloadKey((k) => k + 1),
          });
        }
      } finally {
        if (!cancelled) {
          setPaymentsLoading(false);
          setPaymentsRefreshing(false);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
    // `paymentsReloadKey` is a dep purely so the toast above can retry by
    // bumping it — same rationale as `planDetailReloadKey` above.
  }, [token, selectedPlanId, paymentsReloadKey, canSeeBilling]);

  /**
   * Re-fetches the balance + abonos list in place. Called directly by
   * `handleAddPayment`/`handleVoidPayment` below AND awaited by them before
   * clearing their own busy flag — same "await the refresh before
   * re-enabling" fix as `refreshPlanDetail` above.
   */
  function refreshBalanceAndPayments(): Promise<void> {
    if (!selectedPlanId || !canSeeBilling) return Promise.resolve();
    setPaymentsRefreshing(true);
    return Promise.all([getPlanBalance(token, selectedPlanId), listPayments(token, selectedPlanId)])
      .then(([balanceData, paymentsData]) => {
        setPlanBalance(balanceData);
        setPayments(paymentsData);
        setPaymentPlanRefreshSignal((n) => n + 1);
        setPaymentsError(null);
      })
      .catch((err) => {
        // The toast's `onRetry` is built once inside this `catch` and can
        // sit on screen across renders. Bumping `paymentsReloadKey`
        // re-triggers the effect above (which re-reads `selectedPlanId`
        // fresh) instead of closing over `refreshBalanceAndPayments`
        // directly — a ref-based guard was tried first but writing
        // `ref.current` during render trips this project's `react-hooks/refs`
        // lint (Fix round 1; see the plan doc's "Global Constraints" for the
        // accepted forms).
        notifyError(apiErrorMessage(err, copy.genericBalanceRefreshError), {
          onRetry: () => setPaymentsReloadKey((k) => k + 1),
        });
      })
      .finally(() => setPaymentsRefreshing(false));
  }


  /** Abre «Registrar abono» con un formulario nuevo. */
  function openPaymentForm() {
    setPaymentForm((prev) => ({ open: true, seq: (prev?.seq ?? 0) + 1 }));
  }

  function openAllocation(paymentId: string) {
    setAllocation((prev) => ({ paymentId, open: true, seq: (prev?.seq ?? 0) + 1 }));
  }

  /**
   * Al cerrar «Imputar abono» el foco vuelve al «⋯» de su fila; si la fila ya
   * no está (p. ej. lo anuló otra persona), al pliegue de abonos.
   */
  function focusAfterAllocation(event: Event) {
    event.preventDefault();
    const payment = payments.find((p) => p.id === allocation?.paymentId);
    const trigger = payment ? paymentRowActionsButton(payment, sedeFmt) : null;
    (trigger ?? document.getElementById(PAYMENTS_TRIGGER_ID))?.focus();
  }

  /** La fila ya no anula: abre la confirmación. */
  function openVoidConfirm(paymentId: string) {
    setPaymentActionError(null);
    setPaymentToVoid(paymentId);
  }

  async function handleVoidPayment(reason: string, lockOverrideReason?: string) {
    const paymentId = paymentToVoid;
    if (!paymentId) return;
    setVoidingPaymentId(paymentId);
    setPaymentActionError(null);
    try {
      await voidPayment(token, paymentId, reason, ...(lockOverrideReason ? [lockOverrideReason] : []));
      // Se cierra antes de refrescar, como en `payment-plan-section`: el
      // diálogo solo sigue abierto si hay algo que decidir.
      setPaymentToVoid(null);
      await refreshBalanceAndPayments();
    } catch (err) {
      setPaymentActionError(voidPaymentErrorMessage(err, sedeFmt));
    } finally {
      setVoidingPaymentId(null);
    }
  }

  async function handlePlanStatusChange(status: TreatmentPlanStatus) {
    if (!selectedPlanId) return;
    setUpdatingPlanStatus(true);
    setPlanStatusError(null);
    try {
      await updatePlan(token, selectedPlanId, { status });
      // Aceptar pasa los ítems propuestos a aceptados (lo facturable deja de
      // ser 0) y cancelar anula también el plan de cuotas activo (DX-109): el
      // saldo y el plan de pagos se refrescan con el plan, como al firmar.
      await Promise.all([refreshPlanDetail(), refreshPlansInPlace(), refreshBalanceAndPayments()]);
    } catch (err) {
      // DX-091: cancelar el plan cancela su plan de cuotas; con cuotas vencidas
      // en un período cerrado, 409 `PERIOD_LOCKED` con el día del cierre.
      setPlanStatusError(
        apiErrorMessage(err, { fallback: copy.genericPlanStatusError, ...sedeCivilDateOption(sedeFmt) }),
      );
      // DX-379 (C): venció sin que la pantalla lo supiera; al recargar, el plan
      // sale `quoteExpired` y el selector deja de ofrecer «Aceptado».
      if (err instanceof ApiError && err.code === QUOTE_EXPIRED) {
        await Promise.all([refreshPlanDetail(), refreshPlansInPlace()]);
      }
    } finally {
      setUpdatingPlanStatus(false);
    }
  }

  async function handleItemStatusChange(itemId: string, status: TreatmentPlanItemStatus) {
    if (!selectedPlanId) return;
    // DX-050: «Realizado» pide antes quién lo hizo.
    const current = planDetail?.items?.find((i) => i.id === itemId);
    if (status === 'DONE' && current && current.status !== 'DONE') {
      setMarkDone({ itemId, mode: 'done' });
      return;
    }
    setUpdatingItemId(itemId);
    setItemActionError(null);
    try {
      const saved = await updateItem(token, selectedPlanId, itemId, { status });
      // DX-015-bis: sacar de realizado un procedimiento que reinicia un recall lo recalcula.
      const recallNotice = recallNoticeFor(saved, locations, getActiveLocationId());
      if (recallNotice) toast.success(recallNotice);
      // Propuesto ↔ aceptado cambia lo facturable: el saldo va con el ítem.
      await Promise.all([refreshPlanDetail(), refreshBalanceAndPayments()]);
    } catch (err) {
      setItemActionError(apiErrorMessage(err, copy.genericItemUpdateError));
    } finally {
      setUpdatingItemId(null);
    }
  }

  /**
   * DX-050: el modal guardó; el ítem (y lo facturable) se refrescan.
   * DX-455: si se acaba de marcar HECHO y su procedimiento tiene plantilla
   * activa (`suggestedClinicalNoteTemplateId`, que la API deja en null si
   * está desactivada), se abre «Nueva evolución» con ella elegida; sin
   * plantilla, todo sigue como antes. Corregir quién lo hizo no abre nada.
   */
  function handleMarkDoneSaved(saved: TreatmentPlanItem) {
    const justDone = markDone?.mode === 'done';
    setMarkDone(null);
    setItemActionError(null);
    void Promise.all([refreshPlanDetail(), refreshBalanceAndPayments()]);
    if (!justDone || !canWriteClinicalHistory(getTokenRole(token))) return;
    const procedure = catalogById.get(saved.catalogItemId);
    const templateId = procedure?.suggestedClinicalNoteTemplateId ?? null;
    if (procedure && templateId) {
      setSuggestedEvolution({ key: `${saved.id}-${Date.now()}`, templateId, procedure: procedure.labelEs });
    }
  }

  /** La fila ya no quita: abre la confirmación. */
  function openRemoveConfirm(itemId: string) {
    setRemoveItemError(null);
    setItemToRemove(itemId);
  }

  async function handleRemoveItem() {
    const itemId = itemToRemove;
    if (!selectedPlanId || !itemId) return;
    setUpdatingItemId(itemId);
    setRemoveItemError(null);
    try {
      await removeItem(token, selectedPlanId, itemId);
      setItemToRemove(null);
      // DX-051: quitar un ítem libera lo que tenía imputado y lo reparte.
      await Promise.all([refreshPlanDetail(), refreshBalanceAndPayments()]);
    } catch (err) {
      setRemoveItemError(apiErrorMessage(err, copy.genericRemoveItemError));
    } finally {
      setUpdatingItemId(null);
    }
  }

  /**
   * Tras aceptar con firma (DX-012) cambian el estado del plan (selector y
   * lista), sus ítems (propuestos → aceptados, ya congelados) y por tanto lo
   * facturable: se refresca todo en su sitio.
   */
  function handlePlanAccepted() {
    void Promise.all([refreshPlanDetail(), refreshPlansInPlace(), refreshBalanceAndPayments()]);
  }

  /**
   * DX-417: aceptado en parte. El plan original queda seleccionado (con el
   * enlace a su presupuesto pendiente en la cabecera) y la lista se refresca
   * con el pendiente nuevo. Sin presupuesto (`null`): otra firma ganó; solo
   * se refresca.
   */
  function handlePlanPartiallyAccepted(quote: PlanQuote | null) {
    if (quote) {
      const pendingPlanId = quote.acceptance?.pendingPlanId ?? null;
      // M-7: el aviso lleva al pendiente (el enlace sigue en la cabecera si el aviso se va).
      toast.success(copy.partiallyAccepted, {
        description: copy.partiallyAcceptedHint,
        action: pendingPlanId
          ? { label: copy.viewPendingPlan, onClick: () => setSelectedPlanId(pendingPlanId) }
          : undefined,
      });
      setSelectedPlanId(quote.planId);
    }
    void Promise.all([refreshPlanDetail(), refreshPlansInPlace(), refreshBalanceAndPayments()]);
  }

  /** DX-217: el retratamiento entra en este plan o, si ya no se puede editar, en otro. */
  function handleRedoSaved(saved: TreatmentPlanItem) {
    const elsewhere = saved.planId !== selectedPlanId;
    toast.success(saved.redoWaivedAmount !== null ? copy.redoSavedFree : copy.redoSavedCharged, {
      description: elsewhere ? copy.redoSavedElsewhere : undefined,
      action: elsewhere ? { label: copy.redoViewPlan, onClick: () => setSelectedPlanId(saved.planId) } : undefined,
    });
    void Promise.all([refreshPlanDetail(), refreshPlansInPlace(), refreshBalanceAndPayments()]);
  }

  /**
   * Presentar, rechazar o crear una alternativa (DX-040) cambian el estado del
   * plan y, con una alternativa nueva, la lista de planes: se refrescan los
   * dos en su sitio. Y el saldo: rechazar libera todo lo imputado (DX-051).
   */
  /**
   * DX-379 B: actualizar precios cambia los ítems, el total y la validez del
   * plan (y la de su opción en la lista y en la comparación).
   */
  function handlePlanRepriced() {
    void Promise.all([refreshPlanDetail(), refreshPlansInPlace(), refreshBalanceAndPayments()]);
  }

  async function handlePlanOptionsChanged(): Promise<void> {
    await Promise.all([refreshPlanDetail(), refreshPlansInPlace(), refreshBalanceAndPayments()]);
  }


  if (loading) {
    return (
      <div className="flex flex-col gap-3" role="status">
        <span className="sr-only">{copy.loading}</span>
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
      </div>
    );
  }

  if (loadError) {
    return <SectionError description={loadError} onRetry={() => setReloadKey((k) => k + 1)} />;
  }

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) ?? null;
  // DX-417: los enlaces entre el plan aceptado en parte y su presupuesto pendiente, con la fecha de la
  // partición. Ronda 1 (M-5): un pendiente aceptado en parte otra vez lleva los dos.
  const splitLinks: { planId: string; label: string }[] = [];
  if (selectedPlan?.splitFromPlanId) {
    const original = plans.find((p) => p.id === selectedPlan.splitFromPlanId);
    const at = original?.acceptedAt ?? selectedPlan.createdAt;
    splitLinks.push({
      planId: selectedPlan.splitFromPlanId,
      label: copy.partialRestLink(stamp.date(at, original?.acceptedLocationId ?? selectedPlan.presentedLocationId)),
    });
  }
  if (selectedPlan?.partialPendingPlanId) {
    const pending = plans.find((p) => p.id === selectedPlan.partialPendingPlanId);
    const at = pending?.createdAt ?? selectedPlan.acceptedAt ?? null;
    splitLinks.push({
      planId: selectedPlan.partialPendingPlanId,
      label: copy.partialPendingLink(stamp.date(at, selectedPlan.acceptedLocationId)),
    });
  }
  const signed = Boolean(planDetail?.acceptance);
  // DX-109: lo mismo que la API aplica con 409, para no ofrecerlo.
  const closed = planDetail ? isPlanClosed(planDetail.status) : false;
  const billable = planDetail ? isPlanBillable(planDetail.status) : true;
  // DX-206: solo lleva cuotas de socio; la API rechaza ítems, firma y estado.
  const feesOf = planDetail?.membershipFeesOf ?? null;
  const role = getTokenRole(token);
  const sessionUserId = getTokenUserId(token);
  // DX-051: cobrado por ítem y abonos fijados a mano. Solo existen si el saldo
  // respondió: DENTIST y ASSISTANT (403) no ven nada nuevo.
  const itemBalances = planBalance ? new Map(planBalance.items.map((item) => [item.itemId, item])) : undefined;
  const manualPaymentIds = planBalance ? new Set(planBalance.manualPaymentIds) : undefined;
  // DX-050: el ítem del modal «Marcar como realizado» / «Corregir».
  const markDoneItem = markDone ? (planDetail?.items?.find((i) => i.id === markDone.itemId) ?? null) : null;
  // DX-204: un presupuesto aceptado (firmado o no) o cerrado no se vuelve a
  // descontar.
  const discountable = Boolean(planDetail) && !signed && !closed && planDetail?.status !== 'ACCEPTED';
  const patchable = planDetail ? patchableStatuses(planDetail.status, role) : [];
  // DX-379 (C): vencido, «Aceptado» solo con firma (el modal pide cómo); la API lo rechaza con 409.
  const acceptHiddenByExpiry = Boolean(planDetail?.quoteExpired) && patchable.slice(1).includes('ACCEPTED');
  const statusChoices = acceptHiddenByExpiry ? patchable.filter((s) => s !== 'ACCEPTED') : patchable;
  const optionGroup = selectedPlan ? optionGroupOf(plans, selectedPlan) : [];
  // D2: UNA primaria con el plan abierto, elegida por su estado (borrador →
  // «Agregar ítem», presentado → «Aceptar con firma», aceptado → «Agendar
  // visita N» o cobrar). Todo lo demás del plan va en secundario.
  const primary = planDetail
    ? planPrimaryAction({
        status: planDetail.status,
        role,
        signed,
        itemCount: planDetail.items?.length ?? 0,
        canAddItems: !closed && feesOf === null && catalogItems.length > 0,
        hasSchedulableVisit: hasSchedulableVisit && feesOf === null,
        canBill: canSeeBilling && billable,
        balance: planBalance?.balance ?? null,
        // DX-379 B: vencido, la vía para renovarlo es «Actualizar precios».
        expiredRepriceable: planDetail.quoteExpired && canRepricePlan(role) && isPlanRepriceable(planDetail),
      })
    : null;

  // Sin planes, crear el primero ES la acción de la pestaña (primaria); con
  // planes, la primaria del bloque es «Agregar ítem» y «Nuevo plan» baja a
  // secundaria (una primaria por vista, DESIGN.md).
  const newPlanVariant = plans.length === 0 ? 'default' : 'secondary';

  return (
    <div className="flex flex-col gap-8">
      {refreshing && (
        <p role="status" aria-live="polite" className="t-caption text-muted">
          {copy.refreshing}
        </p>
      )}

      {/* Bloques planos con cabecera de sección (UX v2): antes cada bloque era
          una `Card` y los vacíos, tarjetas discontinuas dentro de ella
          (tarjetas anidadas). */}
      <PlanSelectorSection
        token={token}
        newPlanCurrency={newPlanCurrency}
        onNewPlanCurrencyChange={(code) => {
          setNewPlanCurrency(code);
          setCreatePlanError(null);
        }}
        newPlanVariant={newPlanVariant}
        creatingPlan={creatingPlan}
        onCreatePlan={handleCreatePlan}
        createPlanError={createPlanError}
        stamp={stamp}
        planCreated={planCreated}
        planReused={planReused}
        plans={plans}
        selectedPlanId={selectedPlanId}
        onSelectPlan={setSelectedPlanId}
      />

      {selectedPlanId && (
        <section className="flex flex-col gap-4 border-t border-border-subtle pt-6" aria-labelledby="tp-detail-heading">
          <PlanDetailHeader
            selectedPlan={selectedPlan}
            stamp={stamp}
            splitLinks={splitLinks}
            onSelectPlan={setSelectedPlanId}
            planDetail={planDetail}
            acceptHiddenByExpiry={acceptHiddenByExpiry}
            updatingPlanStatus={updatingPlanStatus}
            statusChoices={statusChoices}
            onPlanStatusChange={handlePlanStatusChange}
          />

          {planDetailLoading && (
            <div className="flex flex-col gap-3" role="status">
              <span className="sr-only">{copy.loadingPlanDetail}</span>
              <Skeleton className="h-5 w-1/3" />
              <Skeleton className="h-16 w-full rounded-lg" />
              <Skeleton className="h-16 w-full rounded-lg" />
            </div>
          )}
          {/* El reintento de un fallo de escalón 1 bombea la reload key, no
              llama a `refreshPlanDetail`. Las dos cargan lo mismo, pero
              `refreshPlanDetail` es el camino de escalón 3 y su `catch` lanza
              un toast: si el reintento vuelve a fallar, el aviso se apilaría
              sobre esta misma superficie. La reload key re-dispara el efecto,
              cuyo `isInitialLoad` sigue siendo cierto (la carga inicial nunca
              fijó `loadedPlanIdRef`), así que el fallo se queda en el escalón
              1 donde le corresponde. */}
          {planDetailError && (
            <SectionError description={planDetailError} onRetry={() => setPlanDetailReloadKey((k) => k + 1)} />
          )}

          {!planDetailLoading && !planDetailError && planDetail && (
            <>
              {planDetailRefreshing && (
                <p role="status" aria-live="polite" className="t-caption text-muted">
                  {copy.refreshing}
                </p>
              )}
              {planStatusError && <InlineError>{planStatusError}</InlineError>}
              {itemActionError && <InlineError>{itemActionError}</InlineError>}

              {/* El presupuesto del plan (DX-012): imprimirlo y aceptarlo con
                  firma. Va antes de las cifras porque es lo que se presenta al
                  paciente. */}
              {feesOf === null ? (
                <PlanQuoteActions
                  token={token}
                  patientId={patientId}
                  plan={planDetail}
                  role={role}
                  onAccepted={handlePlanAccepted}
                  acceptPrimary={primary === 'accept'}
                  stamp={stamp}
                  procedureOf={(item) => procedureName(item, catalogById)}
                  onRepriced={handlePlanRepriced}
                  repricePrimary={primary === 'reprice'}
                  onPartiallyAccepted={handlePlanPartiallyAccepted}
                  presentFinancing={presentFinancing?.planId === planDetail.id ? presentFinancing.value : null}
                  autoAccept={initialAccept && planDetail.id === initialPlanId}
                  onAutoAcceptHandled={onInitialAcceptHandled}
                />
              ) : (
                <p role="status" className="text-sm text-muted">
                  {copy.membershipFeesNotice(feesOf)}
                </p>
              )}

              {/* DX-041: opciones de pago en cuotas del presupuesto (simular,
                  imprimir, WhatsApp y aceptar con una). */}
              {feesOf === null && canPrintPlanQuote(role) && isPlanAcceptable(planDetail) && isPlanBillable(planDetail.status) ? (
                <PlanFinancing
                  token={token}
                  patientId={patientId}
                  plan={planDetail}
                  role={role}
                  stamp={stamp}
                  onAccepted={handlePlanAccepted}
                  onFinancingChange={(value) =>
                    setPresentFinancing(value ? { planId: planDetail.id, value } : null)
                  }
                />
              ) : null}

              {/* La opción que se le presenta al paciente (DX-040): presentar,
                  rechazar, crear alternativa y comparar. */}
              {feesOf === null ? (
                <PlanOptionsPanel
                  token={token}
                  plan={planDetail}
                  group={optionGroup}
                  role={role}
                  onChanged={handlePlanOptionsChanged}
                  onSelectPlan={setSelectedPlanId}
                  stamp={stamp}
                />
              ) : null}

              {/* UNA región de dinero: las cuatro cifras del PLAN en una fila
                  etiquetada; las del financiamiento se quedan bajo «Plan de
                  pagos». */}
              <PlanMoneySummary
                token={token}
                total={planDetail.total ?? 0}
                currency={planDetail.currency}
                balance={planBalance}
                fmt={sedeFmt}
                onRetryBalance={() => void refreshBalanceAndPayments()}
                retryingBalance={paymentsRefreshing}
              />
              {/* La nota de alcance califica la región entera, por eso va
                  pegada debajo y no repetida en cada número. */}
              <p className="t-label text-muted">{copy.paymentsScopeNote}</p>

              <PlanItemsSection
                token={token}
                role={role}
                planDetail={planDetail}
                focusedToothOnPlan={focusedToothOnPlan}
                headingRef={itemsHeadingRef}
                discountable={discountable}
                selectedItemIds={selectedItemIds}
                setSelectedItemIds={setSelectedItemIds}
                discountRules={discountRules}
                onOpenBulkDiscount={() => {
                  setBulkNotice(null);
                  setBulkKey((k) => k + 1);
                  setBulkOpen(true);
                }}
                signed={signed}
                closed={closed}
                bulkNotice={bulkNotice}
                feeStale={feeStale}
                feeReloadFailed={feeReloadFailed}
                onRetryFeeReload={() => {
                  setFeeReloadFailed(false);
                  setPlanDetailReloadKey((k) => k + 1);
                }}
                onPlanChanged={refreshPlanDetail}
                primary={primary}
                onSchedulableChange={setHasSchedulableVisit}
                catalogById={catalogById}
                updatingItemId={updatingItemId}
                odontogramHref={odontogramHref}
                implantHref={implantHref}
                labOrderHref={labOrderHref}
                onItemStatusChange={handleItemStatusChange}
                onRemoveItem={openRemoveConfirm}
                sessionUserId={sessionUserId}
                onCorrectAttribution={
                  role === 'ADMIN' ? (itemId) => setMarkDone({ itemId, mode: 'correct' }) : undefined
                }
                onVoidFee={role === 'ADMIN' ? setFeeToVoid : undefined}
                itemBalances={itemBalances}
                sedeFmt={sedeFmt}
                stamp={stamp}
                onRedoSaved={handleRedoSaved}
                onViewPlan={setSelectedPlanId}
              />

              {canSeeBilling ? (
                <PlanBillingSection
                  token={token}
                  planDetail={planDetail}
                  selectedPlanId={selectedPlanId!}
                  primary={primary}
                  billable={billable}
                  onOpenPaymentForm={openPaymentForm}
                  paymentsLoading={paymentsLoading}
                  paymentsError={paymentsError}
                  onRetryPayments={() => setPaymentsReloadKey((k) => k + 1)}
                  planBalance={planBalance}
                  paymentsRefreshing={paymentsRefreshing}
                  paymentForm={paymentForm}
                  onPaymentFormOpenChange={(open) =>
                    setPaymentForm((prev) => (prev && !open ? { ...prev, open: false } : prev))
                  }
                  onRetryBalance={() => void refreshBalanceAndPayments()}
                  sedeZone={sedeZone}
                  sedeFmt={sedeFmt}
                  locationHint={locationHint}
                  onRecorded={refreshBalanceAndPayments}
                  payments={payments}
                  voidingPaymentId={voidingPaymentId}
                  onVoid={canManageBilling ? openVoidConfirm : undefined}
                  onReceipt={setReceiptPaymentId}
                  manualPaymentIds={manualPaymentIds}
                  onAllocate={role === 'ADMIN' && billable ? openAllocation : undefined}
                  onViewAllocation={role === 'ADMIN' ? setViewAllocationPaymentId : undefined}
                  onViewProof={canSeeBilling ? (p) => proofViewer.open(p.id) : undefined}
                  onExternalInvoice={
                    canManageBilling
                      ? (p) =>
                          setInvoiceTarget({
                            paymentId: p.id,
                            subject: paymentRowLabel(p, sedeFmt),
                            externalInvoiceNumber: p.externalInvoiceNumber,
                          })
                      : undefined
                  }
                  showPaymentPlan={canManageBilling}
                  paymentPlanRefreshSignal={paymentPlanRefreshSignal}
                />
              ) : null}

              {/* Firmado (DX-012): no se agregan ítems; `PlanQuoteActions` ya
                  dice arriba que el plan quedó congelado. Cerrado (DX-109):
                  tampoco. */}
              {closed && planDetail && !signed ? (
                <p role="status" className="text-sm text-muted">
                  {planDetail.status === 'COMPLETED'
                    ? copy.completedItemsNotice
                    : copy.closedItemsNotice(PLAN_STATUS_LABELS[planDetail.status])}
                </p>
              ) : null}
              {signed || closed || feesOf !== null ? null : (
                <div className="border-t border-border-subtle pt-6">
                  {catalogItems.length === 0 ? (
                    <EmptyState
                      size="inline"
                      role="status"
                      title={copy.emptyCatalogTitle}
                      description={copy.emptyCatalogDescription}
                      action={
                        <Button asChild variant="secondary" size="sm">
                          <Link href="/catalog">{copy.manageCatalogCta}</Link>
                        </Button>
                      }
                    />
                  ) : (
                    <PlanItemForm
                      key={planDetail.id}
                      token={token}
                      patientId={patientId}
                      plan={planDetail}
                      catalogItems={catalogItems}
                      catalogById={catalogById}
                      discountRules={discountRules}
                      role={role}
                      fmt={sedeFmt}
                      onAdded={() => Promise.all([refreshPlanDetail(), refreshBalanceAndPayments()])}
                      submitPrimary={primary === 'addItem'}
                      // DX-559: secundaria junto a «Agregar ítem». Un aceptado
                      // (firmado o no) no admite plantillas: la API da 409.
                      headerActions={
                        planDetail.status !== 'ACCEPTED' ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setApplyTemplateKey((k) => k + 1);
                              setApplyTemplateOpen(true);
                            }}
                          >
                            {copy.addFromTemplate}
                          </Button>
                        ) : null
                      }
                    />
                  )}
                </div>
              )}
            </>
          )}
        </section>
      )}

      <TreatmentPlanModals
        token={token}
        patientId={patientId}
        role={role}
        planDetail={planDetail}
        catalogById={catalogById}
        sedeFmt={sedeFmt}
        discountRules={discountRules}
        applyTemplateKey={applyTemplateKey}
        applyTemplateOpen={applyTemplateOpen}
        onApplyTemplateOpenChange={setApplyTemplateOpen}
        onTemplateApplied={(result) => {
          const skipped = result.skipped.map((l) => l.catalogItemLabel);
          toast.success(copy.templateApplied(result.createdItems.length), {
            description: skipped.length ? copy.templateSkipped(skipped) : undefined,
          });
          void Promise.all([refreshPlanDetail(), refreshBalanceAndPayments()]);
        }}
        bulkKey={bulkKey}
        bulkOpen={bulkOpen}
        onBulkOpenChange={setBulkOpen}
        selectedItemIds={selectedItemIds}
        onBulkApplied={(updated, skippedNoDiscount) => {
          setSelectedItemIds(new Set());
          // DX-105: lo que no admite descuento se salta; se dice cuántos.
          setBulkNotice(
            [
              updated.length > 0 || skippedNoDiscount === 0 ? copy.bulkDiscountApplied(updated.length) : null,
              skippedNoDiscount > 0 ? bulkDiscountCopy.skipped(skippedNoDiscount) : null,
            ]
              .filter(Boolean)
              .join(' '),
          );
          // DX-051: el descuento baja lo facturable y libera lo imputado de más.
          void Promise.all([refreshPlanDetail(), refreshBalanceAndPayments()]);
        }}
        proofDialog={proofViewer.dialog}
        receiptPaymentId={receiptPaymentId}
        onReceiptClose={() => setReceiptPaymentId(null)}
        payments={payments}
        invoiceTarget={invoiceTarget}
        onInvoiceClose={() => setInvoiceTarget(null)}
        onInvoiceSaved={(result) => {
          const ids = new Set(result.paymentIds);
          setPayments((list) =>
            list.map((p) => (ids.has(p.id) ? { ...p, externalInvoiceNumber: result.externalInvoiceNumber } : p)),
          );
        }}
        markDone={markDone}
        markDoneItem={markDoneItem}
        onMarkDoneClose={() => setMarkDone(null)}
        locations={locations}
        onRetryLocations={() => {
          // Releer de verdad: la lista cacheada de la sesión no sirve.
          invalidateLocations();
          setLocationsReloadKey((k) => k + 1);
        }}
        onMarkDoneSaved={handleMarkDoneSaved}
        suggestedEvolution={suggestedEvolution}
        onSuggestedEvolutionClose={() => setSuggestedEvolution(null)}
        feeToVoid={feeToVoid}
        onFeeCloseAutoFocus={(event) => {
          if (!focusItemsHeadingOnClose.current) return;
          focusItemsHeadingOnClose.current = false;
          event.preventDefault();
          itemsHeadingRef.current?.focus();
        }}
        onFeeClose={() => setFeeToVoid(null)}
        onFeeDone={() => {
          focusItemsHeadingOnClose.current = true;
          setFeeToVoid(null);
          // El ítem sale del plan y deja de ser facturable.
          void Promise.all([refreshPlanDetail(), refreshBalanceAndPayments()]);
        }}
        onFeeStale={() => {
          focusItemsHeadingOnClose.current = true;
          feeStalePlanRef.current = selectedPlanId;
          setFeeStalePlanId(selectedPlanId);
          setFeeReloadFailed(false);
          setPlanDetailReloadKey((k) => k + 1);
        }}
        itemToRemove={itemToRemove}
        onRemoveClose={() => setItemToRemove(null)}
        onRemoveConfirm={handleRemoveItem}
        removing={updatingItemId !== null && updatingItemId === itemToRemove}
        removeItemError={removeItemError}
        viewAllocationPaymentId={viewAllocationPaymentId}
        onViewAllocationClose={() => setViewAllocationPaymentId(null)}
        onAllocationChange={role === 'ADMIN' && billable ? openAllocation : undefined}
        allocation={allocation}
        onAllocationOpenChange={(open) => {
          if (!open) setAllocation((prev) => (prev ? { ...prev, open: false } : prev));
        }}
        onAllocationSaved={() => void refreshBalanceAndPayments()}
        onAllocationCloseAutoFocus={focusAfterAllocation}
        paymentToVoid={paymentToVoid}
        onVoidClose={() => setPaymentToVoid(null)}
        onVoidConfirm={handleVoidPayment}
        voiding={voidingPaymentId !== null && voidingPaymentId === paymentToVoid}
        paymentActionError={paymentActionError}
      />
    </div>
  );
}
