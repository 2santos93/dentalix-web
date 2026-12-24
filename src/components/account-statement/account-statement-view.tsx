'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { notifySuccess } from '@/components/errors/notify';
import { CalendarClock, ChevronDown, FileText, HandCoins, Link2, Lock, Printer, ReceiptText, ShoppingBag, Wallet } from 'lucide-react';
import { ApiError } from '@/lib/api/client';
import {
  accountStatementPrintHref,
  getAccountStatement,
  type AccountStatement,
  type AccountStatementMovement,
  type AccountStatementPlan,
  type AccountStatementSummary,
} from '@/lib/account-statement/account-statement-api';
import {
  installmentLabel,
  isEmptyStatement,
  methodLabel,
  movementMediumName,
  movementReferenceLabel,
  movementInvoiceLabel,
  movementDestination,
  openingAsOfLabel,
  openingNoteFor,
  planNamer,
  shownSummaryRows,
  statementCopy,
  voidedDetail,
} from '@/lib/account-statement/presentation';
import { planQuotePrintHref } from '@/lib/treatment-plans/plan-quote-api';
import { sedeMoney } from '@/lib/format/sede-number';
import { readyFormat, useSedeFormat } from '@/lib/locations/use-sede-format';
import { readyClock, useSedeClock } from '@/lib/locations/sede-clock';
import { useSedeStamp, type SedeStamp } from '@/lib/locations/sede-stamp';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { EmptyState } from '@/components/shared/empty-state';
import { Badge } from '@/components/ui/badge';
import { StatusBadge } from '@/components/ui/status-badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataList } from '@/components/ui/data-list';
import { SectionHeader } from '@/components/ui/section-header';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { VoidPaymentModal } from '@/components/payments/void-payment-modal';
import { PaymentReceiptDialog } from '@/components/payments/payment-receipt-dialog';
import { PaymentAllocationDetailDialog } from '@/components/payments/payment-allocation-detail-dialog';
import { paymentProofViewerCopy, usePaymentProofViewer } from '@/components/payments/payment-proof-viewer';
import {
  useVoidPayment,
  voidPaymentSubject,
  type VoidPaymentTarget,
} from '@/components/payments/use-void-payment';
import { SplitPaymentBadge, splitPaymentLabel } from '@/components/payments/split-payment-badge';
import { RecordPaymentModal } from '@/components/payments/record-payment-modal';
import { ReceiptsSummaryDialog } from '@/components/payments/receipts-summary-dialog';
import { receiptsSummaryCopy } from '@/components/payments/receipts-summary-copy';
import { StatementPaymentPlanModal } from './statement-payment-plan-modal';
import { PlanItemsBalance } from './plan-items-balance';
import { canRecordPayments } from '@/lib/payments/billable-plans-api';
import { RateProviderNotice } from '@/components/payments/rate-provider-notice';
import { WithoutRateNotice } from '@/components/payments/without-rate-notice';
import { getTokenRole } from '@/lib/auth/token-role';
import { cn } from '@/lib/utils';
import { CreditBalanceSection } from '@/components/patient-credit/credit-balance-section';
import { CreditRefundDialog } from '@/components/patient-credit/credit-refund-dialog';
import {
  RECEPTION_CAP_ZERO_MESSAGE,
  canMoveCredit,
  getCreditPolicy,
  type CreditRefund,
} from '@/lib/patient-credit/patient-credit-api';
import { CREDIT_MOVEMENTS_HEADING_ID, CreditMovementsSection } from '@/components/patient-credit/credit-movements-section';
import { ExternalLink } from '@/components/shared/external-link';
import { paymentLinkTargets, planTargetKey } from '@/lib/payment-links/payment-link-targets';

// DX-569: el modal del enlace de pago se carga al abrirlo (la ficha va justa de presupuesto).
const SendPaymentLinkModal = dynamic(
  () => import('@/components/payment-links/send-payment-link-modal').then((m) => m.SendPaymentLinkModal),
  { ssr: false },
);

// DX-579: la venta de productos, igual.
const SellProductsModal = dynamic(
  () => import('@/components/product-sales/sell-products-modal').then((m) => m.SellProductsModal),
  { ssr: false },
);

// Copy como constantes (i18n-ready), igual que el resto de vistas.
const copy = {
  title: 'Estado de cuenta',
  description:
    'Lo presupuestado, lo abonado y lo que falta, por moneda. De toda la historia del paciente, en todas las sedes.',
  print: 'Imprimir',
  sellProduct: 'Vender producto',
  // DX-203: un menor o un paciente sin email.
  addressee: (name: string) => `Sale a nombre de su responsable: ${name}.`,
  recordPayment: 'Registrar abono',
  paymentPlan: 'Plan de cuotas',
  // DX-569: el paciente reporta su pago desde un enlace.
  sendPaymentLink: 'Enviar enlace de pago',
  printHint: '(se abre en otra pestaña)',
  summaryLabel: (currency: string) => `Resumen en ${currency}`,
  budgeted: 'Presupuestado',
  paid: 'Abonado',
  balance: 'Saldo',
  overdue: 'Vencido',
  nextInstallment: 'Próxima cuota',
  nextInstallmentValue: (date: string, amount: string) => `${date} · ${amount}`,
  plansHeading: 'Planes',
  plansTable: 'Planes del paciente',
  movementsHeading: 'Movimientos',
  movementsTable: 'Movimientos (abonos)',
  movementsEmpty: 'Todavía no hay abonos registrados.',
  installmentsHeading: 'Cuotas',
  installmentsTable: 'Calendario de cuotas',
  colPlan: 'Plan',
  // QA D2: un abono va a un plan o a un saldo migrado.
  colDestination: 'Destino',
  colStatus: 'Estado',
  colBudgeted: 'Presupuestado',
  colPaid: 'Abonado',
  colBalance: 'Saldo',
  // Presupuesto imprimible del plan (DX-012): recepción lo imprime desde aquí,
  // sin entrar al plan de tratamiento (clínico).
  colQuote: 'Presupuesto',
  quoteLink: 'Presupuesto',
  quoteLinkSuffix: (plan: string) => ` · ${plan} (se abre en otra pestaña)`,
  // DX-051: cobrado y pendiente de cada ítem del plan, sin entrar al plan.
  colItems: 'Por ítem',
  itemsToggle: 'Ver por ítem',
  itemsToggleSuffix: (plan: string) => ` · ${plan}`,
  colDate: 'Fecha',
  colMethod: 'Método',
  colLocation: 'Sede',
  colAmount: 'Monto',
  colActions: 'Acciones',
  voidAction: 'Anular',
  receiptAction: 'Recibo',
  // DX-399: a qué ítems del plan se imputó el abono y con qué regla (solo lectura).
  allocationAction: 'Ver imputación',
  // El «⋯» de cada movimiento: «Acciones de abono de 150,00 USD del 15/10/2026».
  rowLabel: (amount: string, date: string) => `abono de ${amount} del ${date}`,
  rowLabelBare: 'abono',
  colDue: 'Vencimiento',
  colInstallment: 'Cuota',
  colOutstanding: 'Pendiente',
  // Sin "Intenta de nuevo.": SectionError trae su propio botón.
  loadError: 'No pudimos cargar el estado de cuenta.',
  forbiddenTitle: 'Tu rol no tiene acceso al estado de cuenta.',
  forbiddenHint:
    'Es un dato financiero: lo ven administración y recepción. Pídele acceso a quien administra la clínica.',
};

interface AccountStatementViewProps {
  token: string;
  patientId: string;
  /**
   * Tras registrar o anular un abono, o crear un plan de cuotas: lo que en la
   * ficha depende del saldo (la marca de la cabecera y el bloque «Cobranza»,
   * cuyo compromiso un abono puede dar por cumplido, DX-150) se vuelve a leer.
   */
  onChanged?: () => void;
}

/**
 * Pestaña «Estado de cuenta» de la ficha (DX-011): cuánto debe el paciente, en
 * segundos. Desde DX-067 también es donde se cobra: «Registrar abono» y «Plan
 * de cuotas» (solo PAYMENT_ROLES) eligen el plan entre los cobrables, sin
 * pasar por el plan de tratamiento. Patrón de carga de la app (estado local + `useEffect` +
 * `AsyncSection`); el 403 va aparte, como aviso sin reintento, igual que la caja.
 *
 * «Imprimir» abre la vista imprimible en otra pestaña, fuera del shell de la
 * app: un documento limpio (sin menús ni botones) que el navegador puede
 * «Guardar como PDF». Imprimir esta misma pantalla arrastraría el raíl, las
 * pestañas y los controles.
 */
export function AccountStatementView({ token, patientId, onChanged }: AccountStatementViewProps) {
  const [data, setData] = useState<AccountStatement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const headingId = React.useId();
  // Anular (DX-057): «Anular» solo en movimientos con `canVoid` (lo calcula la
  // API para quien consulta); tras anular se recarga todo el estado de cuenta,
  // porque cambian el abonado, el saldo y las cuotas.
  // DX-354: el importe y el día del aviso, con el formato de la sede de la pantalla.
  const sedeFmt = readyFormat(useSedeFormat(token));
  const voiding = useVoidPayment(
    token,
    () => {
      setReloadKey((k) => k + 1);
      onChanged?.();
    },
    sedeFmt,
  );
  // Cobrar (DX-067): recepción registra abonos y planes de cuotas aquí, sin
  // entrar al plan de tratamiento (clínico). Tras cada uno se recarga todo.
  const canCharge = canRecordPayments(getTokenRole(token));
  const [chargeModal, setChargeModal] = useState<'payment' | 'payment-plan' | null>(null);
  // DX-569: «Enviar enlace de pago» (estado de cuenta o una cuota); `key` por apertura.
  const [linkModal, setLinkModal] = useState<{ open: boolean; key: number; initial: { key: string; amount: number } | null }>(
    { open: false, key: 0, initial: null },
  );
  // DX-579: `key` por apertura: cada venta empieza vacía y con clave nueva.
  const [selling, setSelling] = useState({ open: false, key: 0 });
  const statementClock = readyClock(useSedeClock(token));
  // DX-401: recibo resumen de un periodo (mismos roles que cobrar).
  const [summaryOpen, setSummaryOpen] = useState(false);
  // Recibo de caja (DX-136) de cualquier movimiento, también de los anulados
  // (sale marcado «ANULADO»).
  const [receiptPaymentId, setReceiptPaymentId] = useState<string | null>(null);
  const [allocationPaymentId, setAllocationPaymentId] = useState<string | null>(null);
  // DX-389: «Ver comprobante» del abono (ADMIN y recepción).
  const proofViewer = usePaymentProofViewer(token);
  // Saldo a favor (DX-253): traspaso y devolución (con su comprobante).
  const canCredit = canMoveCredit(getTokenRole(token));
  // `reprint`: el comprobante viene del historial (DX-432), no de una devolución recién hecha.
  const [issuedRefund, setIssuedRefund] = useState<{ refund: CreditRefund; reprint: boolean } | null>(null);
  // DX-432: recepción con el tope de la clínica en 0 no puede mover saldo; se le dice antes del 403.
  // Si el tope no se lee, no se bloquea nada: la API sigue siendo la autoridad.
  const [receptionCapZero, setReceptionCapZero] = useState(false);
  const role = getTokenRole(token);
  useEffect(() => {
    if (role !== 'RECEPTION') return;
    let cancelled = false;
    getCreditPolicy(token)
      .then((policy) => {
        if (!cancelled) setReceptionCapZero(policy.receptionMaxAmount === 0);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [token, role]);
  // DX-432: tras un traspaso correcto el foco vuelve al historial cuando la recarga termina
  // (la fila de donde salió la acción ya no existe).
  const focusHistoryAfterLoad = React.useRef(false);
  function focusHistory(): boolean {
    const heading = document.getElementById(CREDIT_MOVEMENTS_HEADING_ID);
    heading?.focus();
    return heading !== null;
  }
  function transferred(notice: string) {
    focusHistoryAfterLoad.current = true;
    charged(notice);
  }

  function openCharge(kind: 'payment' | 'payment-plan') {
    setChargeModal(kind);
  }

  function charged(notice: string, opts?: { persistent?: boolean }) {
    setChargeModal(null);
    // DX-075: el éxito sale como aviso (sonner), a la vista a 390 y 1440 px;
    // antes era una línea al pie del estado de cuenta, fuera de pantalla.
    notifySuccess(notice, opts);
    setReloadKey((k) => k + 1);
    onChanged?.();
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await getAccountStatement(token, patientId);
        if (cancelled) return;
        setData(res);
        setError(null);
        setForbidden(false);
      } catch (err) {
        if (cancelled) return;
        setForbidden(err instanceof ApiError && err.status === 403);
        setError(copy.loadError);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, patientId, reloadKey]);

  useEffect(() => {
    if (loading || !data || !focusHistoryAfterLoad.current) return;
    if (focusHistory()) focusHistoryAfterLoad.current = false;
  }, [loading, data]);

  const empty = data ? isEmptyStatement(data) : false;
  const showPrint = !loading && !error && data !== null && !empty;
  // Cobrar no depende de que haya movimientos (un paciente nuevo con su primer
  // plan aceptado todavía no tiene ninguno); sí de poder ver el estado.
  const showCharge = canCharge && !forbidden;
  // UX v2 (critique-core §12): «Registrar abono» es la primaria solo cuando
  // hay algo que cobrar; sin saldo pendiente queda secundaria (un anticipo es
  // posible, pero no es la acción que la pantalla propone).
  const owes = data?.summary.some((row) => row.convertedBalance > 0) ?? false;
  const linkTargets = data
    ? paymentLinkTargets(data, planNamer(data.plans, statementClock), statementCopy.openingMovement)
    : [];
  function openLink(initial: { key: string; amount: number } | null) {
    setLinkModal((prev) => ({ open: true, key: prev.key + 1, initial }));
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 id={headingId} className="t-title text-ink">
            {copy.title}
          </h2>
          <p className="mt-1 max-w-[68ch] text-sm text-muted">{copy.description}</p>
          {data?.addressee?.kind === 'RESPONSIBLE' ? (
            <p className="mt-1 text-sm text-ink" data-testid="statement-addressee">
              {copy.addressee(data.addressee.name)}
            </p>
          ) : null}
        </div>
        {showCharge || showPrint ? (
          <div className="flex flex-col gap-2 sm:shrink-0 sm:flex-row sm:flex-wrap sm:justify-end">
            {showCharge ? (
              <>
                <Button
                  type="button"
                  variant={owes ? 'default' : 'secondary'}
                  className="w-full max-sm:min-h-11 sm:w-auto"
                  onClick={() => openCharge('payment')}
                >
                  <HandCoins aria-hidden />
                  {copy.recordPayment}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full max-sm:min-h-11 sm:w-auto"
                  onClick={() => openCharge('payment-plan')}
                >
                  <CalendarClock aria-hidden />
                  {copy.paymentPlan}
                </Button>
                {linkTargets.length > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full max-sm:min-h-11 sm:w-auto"
                    onClick={() => openLink(null)}
                  >
                    <Link2 aria-hidden />
                    {copy.sendPaymentLink}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full max-sm:min-h-11 sm:w-auto"
                  disabled={!data}
                  onClick={() => setSelling((s) => ({ open: true, key: s.key + 1 }))}
                >
                  <ShoppingBag aria-hidden />
                  {copy.sellProduct}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full max-sm:min-h-11 sm:w-auto"
                  onClick={() => setSummaryOpen(true)}
                >
                  <ReceiptText aria-hidden />
                  {receiptsSummaryCopy.trigger}
                </Button>
              </>
            ) : null}
            {showPrint ? (
              <Button asChild variant="secondary" className="w-full max-sm:min-h-11 sm:w-auto">
                <ExternalLink href={accountStatementPrintHref(patientId)}>
                  <Printer aria-hidden />
                  {copy.print}
                  <span className="sr-only"> {copy.printHint}</span>
                </ExternalLink>
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {forbidden ? (
        <EmptyState
          role="status"
          icon={<Lock aria-hidden />}
          title={copy.forbiddenTitle}
          description={copy.forbiddenHint}
        />
      ) : (
        <AsyncSection
          loading={loading}
          error={error}
          onRetry={() => setReloadKey((k) => k + 1)}
          isEmpty={empty}
          emptyTitle={statementCopy.emptyTitle}
          emptyDescription={statementCopy.emptyDescription}
          emptyIcon={<Wallet aria-hidden />}
          skeleton={<TableSkeleton rows={3} />}
        >
          {data ? (
            <StatementBody
              token={token}
              statement={data}
              onVoid={voiding.request}
              onReceipt={setReceiptPaymentId}
              onViewAllocation={setAllocationPaymentId}
              onViewProof={canCharge ? proofViewer.open : undefined}
              onSendLink={
                canCharge
                  ? (planId, amount) => openLink({ key: planTargetKey(planId), amount })
                  : undefined
              }
              linkTargetKeys={linkTargets.map((t) => t.key)}
              canCredit={canCredit}
              onRetry={() => setReloadKey((k) => k + 1)}
              actBlockedReason={receptionCapZero ? RECEPTION_CAP_ZERO_MESSAGE : null}
              onOpenReceipt={(refund) => setIssuedRefund({ refund, reprint: true })}
              patientId={patientId}
              onTransferred={transferred}
              onRefunded={(refund) => {
                setIssuedRefund({ refund, reprint: false });
                setReloadKey((k) => k + 1);
                onChanged?.();
              }}
            />
          ) : null}
        </AsyncSection>
      )}

      {/* Aviso de la última anulación (el del cobro es un toast): fuera de
          AsyncSection para que la recarga no los borre. */}
      <p role="status" className={voiding.notice ? 'text-sm text-success-text' : 'sr-only'}>
        {voiding.notice}
      </p>

      {showCharge ? (
        <>
          <RecordPaymentModal
            open={chargeModal === 'payment'}
            onOpenChange={(open) => setChargeModal(open ? 'payment' : null)}
            token={token}
            patientId={patientId}
            openingBalances={data?.openingBalances ?? []}
            onRecorded={charged}
          />
          <StatementPaymentPlanModal
            open={chargeModal === 'payment-plan'}
            onOpenChange={(open) => setChargeModal(open ? 'payment-plan' : null)}
            token={token}
            patientId={patientId}
            onCreated={charged}
          />
          {data && selling.key > 0 ? (
            <SellProductsModal
              key={`sale-${selling.key}`}
              open={selling.open}
              onOpenChange={(open) => setSelling((s) => ({ ...s, open }))}
              token={token}
              patient={{ id: patientId, fullName: `${data.patient.firstName} ${data.patient.lastName}`.trim() }}
              onSold={(paymentId) => {
                setSelling((s) => ({ ...s, open: false }));
                setReceiptPaymentId(paymentId);
              }}
            />
          ) : null}
          {linkModal.key > 0 ? (
            <SendPaymentLinkModal
              key={linkModal.key}
              open={linkModal.open}
              onOpenChange={(open) => setLinkModal((prev) => ({ ...prev, open }))}
              token={token}
              patientId={patientId}
              targets={linkTargets}
              initial={linkModal.initial}
            />
          ) : null}
          <ReceiptsSummaryDialog
            open={summaryOpen}
            onOpenChange={setSummaryOpen}
            token={token}
            patientId={patientId}
          />
        </>
      ) : null}

      <CreditRefundDialog
        token={token}
        refund={issuedRefund?.refund ?? null}
        reprint={issuedRefund?.reprint ?? false}
        onOpenChange={(open) => {
          if (!open) setIssuedRefund(null);
        }}
        onCloseAutoFocus={(event) => {
          // Un comprobante recién emitido: su origen (el «⋯» del saldo) ya no está; el foco va al
          // historial, donde la devolución acaba de aparecer. Una reimpresión vuelve a su fila.
          if (issuedRefund?.reprint !== false) return;
          event.preventDefault();
          if (!focusHistory()) focusHistoryAfterLoad.current = true;
        }}
      />

      <PaymentAllocationDetailDialog
        token={token}
        paymentId={allocationPaymentId}
        onOpenChange={(open) => {
          if (!open) setAllocationPaymentId(null);
        }}
      />

      {proofViewer.dialog}

      <PaymentReceiptDialog
        token={token}
        paymentId={receiptPaymentId}
        hasProof={data?.movements.find((m) => m.id === receiptPaymentId)?.hasProof ?? false}
        onOpenChange={(open) => {
          if (!open) setReceiptPaymentId(null);
        }}
      />

      {/* `key` por abono: cada anulación empieza con el motivo en blanco. */}
      <VoidPaymentModal
        key={voiding.target?.id ?? 'none'}
        open={voiding.target !== null}
        onOpenChange={(open) => {
          if (!open) voiding.close();
        }}
        onConfirm={(reason, lockOverrideReason) => void voiding.confirm(reason, lockOverrideReason)}
        token={token}
        paidOn={voiding.target?.paidOn}
        periodLocked={voiding.target?.periodLocked}
        submitting={voiding.submitting}
        error={voiding.error}
        // Pinta el aviso de la ventana de recepción; la regla la aplica la API.
        restrictedToOwnToday={getTokenRole(token) !== 'ADMIN'}
        subject={voiding.target ? voidPaymentSubject(voiding.target, sedeFmt) : undefined}
        splitLines={voiding.target?.splitLines ?? undefined}
      />
    </section>
  );
}

/** Un importe con el formato de la sede y el código ISO de su moneda (DX-522). */
type Money = (amount: number, code: string) => string;

function StatementBody({
  token,
  statement,
  onVoid,
  onReceipt,
  onViewAllocation,
  onViewProof,
  onSendLink,
  linkTargetKeys,
  canCredit,
  actBlockedReason,
  patientId,
  onOpenReceipt,
  onRetry,
  onTransferred,
  onRefunded,
}: {
  token: string;
  statement: AccountStatement;
  onVoid: (target: VoidPaymentTarget) => void;
  /** Abre el recibo de caja del abono (DX-136). */
  onReceipt: (paymentId: string) => void;
  /** DX-399: abre «Imputación del abono» (solo lectura). */
  onViewAllocation: (paymentId: string) => void;
  /** DX-389: abre el comprobante del cobro (solo ADMIN y recepción, y si el abono lo tiene). */
  onViewProof?: (paymentId: string) => void;
  /** DX-569: «Enviar enlace de pago» desde una cuota con algo pendiente (quien cobra). */
  onSendLink?: (treatmentPlanId: string, amount: number) => void;
  /** Destinos que se pueden cobrar por enlace (`plan:<id>`). */
  linkTargetKeys: string[];
  /** DX-253: ADMIN y recepción ven «Aplicar a otro plan» y «Devolver». */
  canCredit: boolean;
  /** DX-432: por qué las acciones del saldo a favor no se pueden ahora (tope de recepción en 0). */
  actBlockedReason: string | null;
  patientId: string;
  /** DX-432: reimprime el comprobante de una devolución del historial. */
  onOpenReceipt: (refund: CreditRefund) => void;
  /** DX-472: vuelve a pedir el estado de cuenta. */
  onRetry: () => void;
  onTransferred: (notice: string) => void;
  onRefunded: (refund: CreditRefund) => void;
}) {
  // DX-522: importes con el formato de la sede y el código ISO; cargando, «—».
  const fmt = readyFormat(useSedeFormat(token));
  // DX-354: las fechas de «Plan del …» y de corte, con la zona y el formato de la sede.
  const clock = readyClock(useSedeClock(token));
  const planName = planNamer(statement.plans, clock);
  const money: Money = (amount, code) => sedeMoney(amount, code, fmt);
  // DX-354b: los días civiles (cuotas, abonos) con el formato de la sede; el abono trae la suya, la cuota no.
  const stamp = useSedeStamp(
    token,
    statement.movements.map((m) => m.location.id),
  );
  const summary = shownSummaryRows(statement.summary);
  return (
    <div className="flex flex-col gap-8">
      <SedeStampNote stamp={stamp} />
      {statement.rateProviderTimedOut ? (
        <RateProviderNotice
          paymentsCount={statement.plans.reduce((n, p) => n + p.paymentsWithoutRate.length, 0)}
          onRetry={onRetry}
        />
      ) : (
        // DX-472: lo no contado no se ve en las cifras; el aviso lo enseña aquí.
        <WithoutRateNotice token={token} payments={statement.plans.flatMap((p) => p.paymentsWithoutRate)} />
      )}

      {summary.length > 0 ? (
        <div className="flex flex-col gap-3">
          {summary.map((row) => (
            <CurrencySummary key={row.currency} row={row} money={money} stamp={stamp} />
          ))}
        </div>
      ) : null}

      <CreditBalanceSection
        token={token}
        statement={statement}
        planName={planName}
        canAct={canCredit}
        actBlockedReason={actBlockedReason}
        onTransferred={onTransferred}
        onRefunded={onRefunded}
      />

      {/* DX-432: el historial del saldo a favor, aunque hoy sea 0. Solo quien mueve saldo lo ve. */}
      {canCredit ? (
        <CreditMovementsSection token={token} patientId={patientId} planName={planName} onOpenReceipt={onOpenReceipt} />
      ) : null}

      {statement.openingBalances.length > 0 ? (
        <SubSection title={statementCopy.openingHeading}>
          <DataList
            label={statementCopy.openingTable}
            phone="scroll"
            rows={statement.openingBalances}
            getRowKey={(o) => o.id}
            columns={[
              { id: 'concept', header: statementCopy.colConcept, cell: (o) => <span className="break-words">{o.concept}</span> },
              { id: 'asOf', header: statementCopy.colAsOf, cell: (o) => <span className="tabular-nums">{openingAsOfLabel(o, clock)}</span> },
              { id: 'amount', header: copy.colAmount, numeric: true, cell: (o) => money(o.amount, o.currency) },
              { id: 'paid', header: statementCopy.colOpeningPaid, numeric: true, cell: (o) => money(o.paid, o.currency) },
              {
                id: 'pending',
                header: statementCopy.colOpeningPending,
                numeric: true,
                cell: (o) => <span className="font-medium">{money(o.pending, o.currency)}</span>,
              },
            ]}
          />
          <p className="t-caption max-w-prose text-muted">{openingNoteFor(statement.openingBalances)}</p>
        </SubSection>
      ) : null}

      {statement.plans.length > 0 ? (
        <SubSection title={copy.plansHeading}>
          <Card className="overflow-hidden p-0">
            <Table aria-label={copy.plansTable}>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead scope="col">{copy.colPlan}</TableHead>
                  <TableHead scope="col">{copy.colStatus}</TableHead>
                  <TableHead scope="col" className="text-right">
                    {copy.colBudgeted}
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    {copy.colPaid}
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    {copy.colBalance}
                  </TableHead>
                  <TableHead scope="col">
                    <span className="sr-only">{copy.colItems}</span>
                  </TableHead>
                  <TableHead scope="col">
                    <span className="sr-only">{copy.colQuote}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {statement.plans.map((plan) => (
                  <PlanRows
                    key={plan.id}
                    token={token}
                    money={money}
                    plan={plan}
                    planName={planName(plan.id)}
                    quoteHref={planQuotePrintHref(statement.patient.id, plan.id)}
                  />
                ))}
              </TableBody>
            </Table>
          </Card>
        </SubSection>
      ) : null}

      {statement.installments.length > 0 ? (
        <SubSection title={copy.installmentsHeading}>
          {/* Tabla de comparación (se lee columna abajo): en el teléfono
              sigue siendo tabla, con desplazamiento lateral. */}
          <DataList
            label={copy.installmentsTable}
            phone="scroll"
            rows={statement.installments}
            getRowKey={(inst) => `${inst.paymentPlanId}-${inst.kind}-${inst.sequence ?? 0}`}
            getRowLabel={(inst) => `${installmentLabel(inst)} · ${stamp.maybe.civilDate(inst.dueDate) ?? planName(inst.treatmentPlanId)}`}
            rowActions={
              onSendLink
                ? (inst) =>
                    inst.outstanding > 0 && linkTargetKeys.includes(planTargetKey(inst.treatmentPlanId))
                      ? [
                          {
                            label: copy.sendPaymentLink,
                            icon: <Link2 aria-hidden />,
                            onSelect: () => onSendLink(inst.treatmentPlanId, inst.outstanding),
                          },
                        ]
                      : []
                : undefined
            }
            columns={[
              { id: 'due', header: copy.colDue, cell: (inst) => <span className="tabular-nums">{stamp.civilDate(inst.dueDate)}</span> },
              {
                id: 'installment',
                header: copy.colInstallment,
                cellClassName: 'whitespace-nowrap',
                cell: (inst) => <span className="tabular-nums">{installmentLabel(inst)}</span>,
              },
              {
                id: 'plan',
                header: copy.colPlan,
                cellClassName: 'whitespace-nowrap',
                cell: (inst) => <span className="text-muted">{planName(inst.treatmentPlanId)}</span>,
              },
              { id: 'amount', header: copy.colAmount, numeric: true, cell: (inst) => money(inst.amount, inst.currency) },
              {
                id: 'outstanding',
                header: copy.colOutstanding,
                numeric: true,
                cell: (inst) => <span className="font-medium">{money(inst.outstanding, inst.currency)}</span>,
              },
              {
                id: 'status',
                header: copy.colStatus,
                cell: (inst) => <StatusBadge kind="installment" status={inst.status} data-testid="installment-status" />,
              },
            ]}
          />
        </SubSection>
      ) : null}

      <SubSection title={copy.movementsHeading}>
        {statement.movements.length > 0 ? (
          // Tabla desde \`sm\`; en el teléfono, tarjeta de dos líneas (fecha +
          // monto / destino · medio · sede). Recibo y Anular en el «⋯».
          <DataList
            label={copy.movementsTable}
            rows={statement.movements}
            getRowKey={(m) => m.id}
            getRowLabel={(m) => {
              // Una etiqueta que se anuncia nunca lleva «—» (DESIGN.md): sin formato, solo «abono».
              const day = stamp.maybe.civilDate(m.paidOn, m.location.id);
              return day && fmt ? copy.rowLabel(money(m.amount, m.currency), day) : copy.rowLabelBare;
            }}
            columns={[
              {
                id: 'date',
                header: copy.colDate,
                mobile: 'primary',
                cell: (m) => <span className={cn('tabular-nums', m.voided && 'text-muted')}>{stamp.civilDate(m.paidOn, m.location.id)}</span>,
              },
              {
                id: 'destination',
                header: copy.colDestination,
                cell: (m) => (
                  <span className="text-muted">
                    {movementDestination(m, planName, statement.openingBalances)}
                    <VoidedDetail movement={m} />
                  </span>
                ),
                mobileCell: (m) =>
                  [movementDestination(m, planName, statement.openingBalances), voidedDetail(m)]
                    .filter(Boolean)
                    .join(' · '),
              },
              {
                id: 'method',
                header: copy.colMethod,
                cell: (m) => (
                  <>
                    {/* DX-395: el medio de la clínica (no el método antiguo) y la referencia. */}
                    {m.method ? (
                      <StatusBadge kind="paymentMethod" status={m.method}>
                        {movementMediumName(m)}
                      </StatusBadge>
                    ) : (
                      <span className="text-muted">{methodLabel(null)}</span>
                    )}
                    {movementReferenceLabel(m) ? (
                      <span className="t-caption mt-1 block font-mono text-muted">
                        <span className="sr-only"> · </span>
                        {movementReferenceLabel(m)}
                      </span>
                    ) : null}
                    {/* DX-414: las líneas de un cobro dividido, juntas por su recibo único. */}
                    <SplitPaymentBadge splitLines={m.splitLines} receiptNumber={m.receiptNumber} />
                    {/* DX-515: la factura fiscal emitida fuera. */}
                    {movementInvoiceLabel(m) ? (
                      <span className="t-caption mt-1 block break-all font-mono text-muted">
                        <span className="sr-only"> · </span>
                        {movementInvoiceLabel(m)}
                      </span>
                    ) : null}
                  </>
                ),
                mobileCell: (m) =>
                  [
                    m.method ? movementMediumName(m) : methodLabel(null),
                    movementReferenceLabel(m),
                    movementInvoiceLabel(m),
                    splitPaymentLabel(m),
                  ]
                    .filter(Boolean)
                    .join(' · '),
              },
              { id: 'location', header: copy.colLocation, cell: (m) => m.location.name },
              {
                id: 'amount',
                header: copy.colAmount,
                numeric: true,
                mobile: 'trailing',
                cell: (m) => (
                  <span className="inline-flex flex-wrap items-center justify-end gap-2">
                    {m.voided ? <Badge variant="neutral">{statementCopy.voided}</Badge> : null}
                    <span className={cn('font-medium', m.voided ? 'text-muted line-through' : 'text-ink')}>
                      {money(m.amount, m.currency)}
                    </span>
                  </span>
                ),
                // En el teléfono el «Anulado» lo dice la línea 2 («Anulado por …»);
                // en la 1 recortaba la fecha.
                mobileCell: (m) => (
                  <span className={cn('font-medium', m.voided ? 'text-muted line-through' : 'text-ink')}>
                    {money(m.amount, m.currency)}
                  </span>
                ),
              },
            ]}
            rowActions={(m) => [
              { label: copy.receiptAction, onSelect: () => onReceipt(m.id) },
              // Un abono a un plan que no está anulado: el de un saldo migrado no se imputa a ítems.
              ...(m.treatmentPlanId && !m.voided
                ? [{ label: copy.allocationAction, onSelect: () => onViewAllocation(m.id) }]
                : []),
              ...(onViewProof && m.hasProof
                ? [{ label: paymentProofViewerCopy.action, onSelect: () => onViewProof(m.id) }]
                : []),
              // DX-091: el de un período cerrado sale deshabilitado con su explicación.
              ...(m.canVoid || (m.periodLocked && m.voidBlockedReason)
                ? [
                    {
                      label: copy.voidAction,
                      destructive: true,
                      separatorBefore: true,
                      // DX-432: un abono de referencia de una devolución no se anula: se explica.
                      ...(m.voidBlockedReason ? { disabledReason: m.voidBlockedReason } : {}),
                      onSelect: () =>
                        onVoid({
                          id: m.id,
                          amount: m.amount,
                          currency: m.currency,
                          paidOn: m.paidOn,
                          splitLines: m.splitLines,
                          periodLocked: m.periodLocked,
                        }),
                    },
                  ]
                : []),
            ]}
          />
        ) : (
          <p className="text-sm text-muted">{copy.movementsEmpty}</p>
        )}
      </SubSection>

      <p className="t-caption max-w-[68ch] text-muted">{statementCopy.footnote}</p>
    </div>
  );
}

/** Columnas de la tabla de planes: la fila del detalle por ítem las abarca todas. */
const PLAN_COLUMNS = 7;

/**
 * La fila de un plan y, justo debajo, su detalle «Ver por ítem» (DX-051).
 *
 * Un `<details>` no puede vivir dentro de un `<tr>`: el desplegable es un
 * botón con `aria-expanded`/`aria-controls` en la fila del plan y una fila
 * siguiente de ancho completo (`colSpan`) que, a 390 px, la tabla apila como
 * una tarjeta bajo la del plan. La fila existe siempre (a `aria-controls` no
 * le falta su destino) y se oculta con `hidden`; el detalle se monta la
 * primera vez que se abre —es entonces cuando carga— y se queda montado al
 * plegarlo, para no volver a pedirlo.
 */
function PlanRows({
  token,
  money,
  plan,
  planName,
  quoteHref,
}: {
  token: string;
  money: Money;
  plan: AccountStatementPlan;
  planName: string;
  quoteHref: string;
}) {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const detailId = React.useId();

  function toggle() {
    setOpen((o) => !o);
    setOpened(true);
  }

  return (
    <>
      <TableRow>
        <TableCell className="font-medium" data-label={copy.colPlan}>
          {planName}
        </TableCell>
        <TableCell data-label={copy.colStatus}>
          <span className="inline-flex flex-wrap items-center gap-2">
            <StatusBadge kind="treatmentPlan" status={plan.status} />
            {!plan.countsTowardsBalance ? (
              <span className="t-caption text-muted">{statementCopy.notCounted}</span>
            ) : null}
          </span>
        </TableCell>
        <TableCell className="text-right tabular-nums" data-label={copy.colBudgeted}>
          {money(plan.budgeted, plan.currency)}
        </TableCell>
        <TableCell className="text-right tabular-nums" data-label={copy.colPaid}>
          {money(plan.paid, plan.currency)}
          {plan.paidOtherCurrencies.map((o) => (
            <span key={o.currency} className="t-caption block text-muted">
              {statementCopy.handedOver(money(o.amount, o.currency))}
            </span>
          ))}
        </TableCell>
        <TableCell
          className="text-right font-medium tabular-nums"
          data-label={copy.colBalance}
        >
          {money(plan.balance, plan.currency)}
        </TableCell>
        {/* Sin `data-label`: en la tarjeta móvil, «Por ítem» encima de «Ver
            por ítem» repetiría lo mismo. */}
        <TableCell className="text-right">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={open}
            aria-controls={detailId}
            onClick={toggle}
            className="max-sm:min-h-11"
          >
            {copy.itemsToggle}
            <span className="sr-only">{copy.itemsToggleSuffix(planName)}</span>
            <ChevronDown
              aria-hidden
              className={cn('size-4 transition-transform motion-reduce:transition-none', open && 'rotate-180')}
            />
          </Button>
        </TableCell>
        <TableCell className="text-right" data-label={copy.colQuote}>
          <ExternalLink
            href={quoteHref}
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary-text underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-text sm:min-h-0"
          >
            <FileText aria-hidden className="size-4" />
            {copy.quoteLink}
            <span className="sr-only">{copy.quoteLinkSuffix(planName)}</span>
          </ExternalLink>
        </TableCell>
      </TableRow>
      <TableRow id={detailId} hidden={!open} className="bg-canvas hover:bg-canvas">
        {/* `max-sm:block`: sin `data-label`, la celda no lleva etiqueta en
            móvil; el detalle ocupa la tarjeta entera. */}
        <TableCell colSpan={PLAN_COLUMNS} className="max-sm:block max-sm:py-2">
          {opened ? <PlanItemsBalance token={token} planId={plan.id} /> : null}
        </TableCell>
      </TableRow>
    </>
  );
}

/**
 * «Anulado por X: motivo» (SEC-013) bajo el plan del movimiento: es la columna
 * de texto, con ancho para un motivo. Nada para un abono activo.
 */
function VoidedDetail({ movement }: { movement: AccountStatementMovement }) {
  const detail = voidedDetail(movement);
  return detail ? <span className="t-caption mt-0.5 block max-w-[40ch] text-muted">{detail}</span> : null;
}

function SubSection({ title, children }: { title: string; children: React.ReactNode }) {
  const id = React.useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <SectionHeader as="h3" titleId={id} title={title} />
      {children}
    </section>
  );
}

/**
 * Resumen de UNA moneda como registro —etiqueta arriba, cifra tabular debajo,
 * celdas separadas por filete—, no como tarjetas de métrica sueltas (DESIGN.md
 * prohíbe el patrón "número grande / etiqueta pequeña" como estructura). Dos
 * columnas hasta `lg`, cuatro desde ahí; una moneda por bloque, a todo el ancho. Lo vencido es lo único que se
 * tiñe, y solo cuando hay algo vencido.
 */
function CurrencySummary({ row, money, stamp }: { row: AccountStatementSummary; money: Money; stamp: SedeStamp }) {
  const hasOverdue = row.overdueCount > 0;
  const inFavor = row.convertedBalance < 0;
  return (
    <section
      aria-label={copy.summaryLabel(row.currency)}
      className="overflow-hidden rounded-xl border border-border bg-surface"
    >
      <div className="flex items-baseline justify-between gap-4 border-b border-border-subtle px-4 py-3 sm:px-6">
        <p className="t-label text-muted">
          {row.currency}
        </p>
        {row.nextInstallment ? (
          <p className="t-caption text-right text-muted">
            <span>{copy.nextInstallment}</span>{' '}
            <span className="font-medium text-ink tabular-nums">
              {copy.nextInstallmentValue(
                stamp.civilDate(row.nextInstallment.dueDate),
                money(row.nextInstallment.amount, row.currency),
              )}
            </span>
          </p>
        ) : null}
      </div>
      <dl className="grid grid-cols-2 lg:grid-cols-4">
        <Figure label={copy.budgeted} testId="budgeted">
          {money(row.budgeted, row.currency)}
        </Figure>
        <Figure label={copy.paid} testId="paid">
          {money(row.convertedPaid, row.currency)}
        </Figure>
        <Figure label={copy.balance} testId="balance" emphasis>
          {money(Math.abs(row.convertedBalance), row.currency)}
          {inFavor ? (
            <span className="t-caption ml-1 font-normal text-success-text">{statementCopy.inFavor}</span>
          ) : null}
        </Figure>
        <Figure
          label={copy.overdue}
          testId="overdue"
          className={hasOverdue ? 'bg-danger-subtle text-danger-text' : undefined}
        >
          {hasOverdue ? (
            <>
              {money(row.overdueAmount, row.currency)}
              <span className="t-caption block font-normal">
                {statementCopy.overdueCount(row.overdueCount)}
              </span>
            </>
          ) : (
            <span className="text-sm font-normal text-muted">{statementCopy.noOverdue}</span>
          )}
        </Figure>
      </dl>
      {row.openingPending > 0 ? (
        <p
          data-testid="opening"
          className="t-caption border-t border-border-subtle px-4 py-2 text-muted sm:px-6"
        >
          {statementCopy.openingIncluded}{' '}
          <span className="font-medium tabular-nums text-ink">
            {money(row.openingPending, row.currency)}
          </span>
        </p>
      ) : null}
    </section>
  );
}

function Figure({
  label,
  testId,
  emphasis = false,
  className,
  children,
}: {
  label: string;
  testId: string;
  emphasis?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'border-border-subtle px-4 py-3 sm:px-6',
        // Filetes de la rejilla: 2 columnas hasta `lg` (con el raíl, una
        // tablet no tiene ancho para cuatro importes), 4 desde ahí.
        'max-lg:odd:border-r max-lg:[&:nth-child(n+3)]:border-t lg:[&:not(:first-child)]:border-l',
        className,
      )}
      data-testid={testId}
    >
      <dt className="t-label text-muted">{label}</dt>
      <dd
        className={cn(
          'mt-1 break-words tabular-nums',
          emphasis ? 'text-base font-semibold sm:text-lg' : 'font-medium',
        )}
      >
        {children}
      </dd>
    </div>
  );
}
