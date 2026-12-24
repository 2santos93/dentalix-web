import * as React from 'react';
import Link from 'next/link';
import {
  cashSessionHref,
  type CashAdjustment,
  type CashClosing,
  type CashSessionDetail,
} from '@/lib/cash-sessions/cash-sessions-api';
import { ADJUSTMENT_KIND_LABELS } from '@/lib/cash-sessions/arqueo';
import { moneyList, sessionStatusLabel } from '@/lib/cash-sessions/presentation';
import { PAYMENT_METHOD_LABELS } from '@/lib/payments/payment-method';
import { documentFormat, documentTexts, type DocumentTexts } from '@/lib/format/document-format';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { civilDateInZone } from '@/lib/format/date';
import { addCivilDays } from '@/lib/time/wall-clock';
import { DescriptionItem, DescriptionList } from '@/components/ui/description-list';
import { Badge } from '@/components/ui/badge';

const copy = {
  titleClosed: 'Informe de cierre de caja',
  titleOpen: 'Turno de caja',
  status: 'Estado',
  location: 'Sede',
  openedBy: 'Abrió',
  closedBy: 'Cerró',
  at: (who: string, when: string) => `${who} · ${when}`,
  float: 'Fondo inicial',
  notes: 'Notas de la apertura',
  reopened: (n: number) => (n === 1 ? 'Reabierta 1 vez' : `Reabierta ${n} veces`),
  arqueoTitle: 'Arqueo por moneda y método',
  // DX-587: distinto del título de su sección (axe landmark-unique cuando la tabla no cabe).
  arqueoLabel: 'Tabla del arqueo por moneda y método',
  colLine: 'Moneda y método',
  colOpening: 'Fondo',
  colPayments: 'Cobros',
  colAdjustments: 'Ajustes',
  colOutflows: 'Salidas',
  colExpected: 'Esperado',
  colCounted: 'Contado',
  colDifference: 'Diferencia',
  notCounted: 'Sin contar',
  noLines: 'Sin movimientos en este turno.',
  blind:
    'Arqueo ciego: lo esperado, los cobros, las anulaciones y los ajustes del turno se ven cuando la caja está cerrada.',
  differenceReason: 'Motivo de la diferencia',
  squared: 'El arqueo cuadra.',
  // SEC-043: cerrada a ciegas sin motivo y sin cuadrar; la revisa administración.
  unjustified: 'Diferencia sin justificar',
  // SEC-043 (B4): a ciegas, el motivo que escribió quien contó aunque cuadrara.
  countedNote: (note: string) => `Nota de quien contó: ${note}`,
  // SEC-043 (M1): cuenta en otra caja aún abierta o pendiente, con arqueo ciego.
  amountHidden: 'Oculto durante el arqueo',
  unjustifiedHint: 'Se cerró a ciegas sin motivo: administración la revisa con quien contó.',
  closingNotes: 'Notas del cierre',
  lockDate: 'Fecha de bloqueo sugerida',
  lockDateHint: 'Para el cierre contable de la sede (aún no bloquea nada).',
  blindClose: 'Cerrada con arqueo ciego.',
  // SEC-043-bis: solo llega para ADMIN. El recibo lleva el importe que el
  // arqueo ciego oculta en Abonos.
  receiptViews: (who: string, receipts: number, views: number) =>
    `${who} consultó ${receipts === 1 ? '1 recibo' : `${receipts} recibos`} de esta caja antes de cerrar` +
    (views > receipts ? ` (${views} consultas).` : '.'),
  receiptViewsWho: 'Quien cerró',
  receiptViewsClosing: (n: number) => `Cierre ${n}: `,
  receiptViewsLink: 'Ver las consultas de recibos de esos días',
  paymentsTitle: 'Cobros del turno',
  // DX-516: ajustes por medio de pago que entran con los abonos.
  paymentAdjustments: (amount: string) => `${amount} por ajustes del medio`,
  // DX-570: lo recibido de más que se devolvió y el vuelto entregado desde este grupo.
  changeIn: (amount: string) => `+${amount} recibido para vuelto`,
  changeOut: (amount: string) => `−${amount} de vuelto entregado`,
  paymentChange: (tendered: string, change: string) =>
    change ? `Recibido ${tendered} · vuelto ${change}` : `Recibido ${tendered}`,
  paymentsLabel: 'Tabla de cobros del turno',
  colDate: 'Fecha',
  // DX-579: una venta de productos puede no tener paciente.
  noPatient: 'Venta sin paciente',
  colPatient: 'Paciente',
  colReceipt: 'Recibo',
  colMethod: 'Método',
  colAmount: 'Importe',
  colBy: 'Registró',
  methodNone: 'Otro',
  noPayments: 'Sin cobros en este turno.',
  voidedTitle: 'Anulaciones',
  voidedLabel: 'Abonos anulados',
  colReason: 'Motivo',
  colVoidedBy: 'Anuló',
  bookedElsewhere: 'Anulado con la caja ya cerrada: aquí sigue contando y la anulación es un ajuste en otra caja.',
  noVoided: 'Sin anulaciones.',
  adjustmentsTitle: 'Ajustes en este turno',
  adjustmentsLabel: 'Ajustes en este turno',
  laterTitle: 'Ajustes posteriores a este cierre',
  laterLabel: 'Ajustes posteriores a este cierre',
  colKind: 'Tipo',
  colOrigin: 'Origen',
  colDestination: 'Cuenta en',
  fromSession: (who: string, when: string) => `Caja de ${who} del ${when}`,
  pending: 'Pendiente de la próxima caja de la sede',
  otherSession: 'Otra caja de la sede',
  noAdjustments: 'Sin ajustes.',
  outflowsTitle: 'Salidas de caja',
  outflowsLabel: 'Tabla de salidas de caja',
  voidedOutflowsLabel: 'Salidas anuladas',
  colTime: 'Hora',
  colCategory: 'Categoría',
  colSupplier: 'Proveedor',
  noOutflows: 'Sin salidas de caja en este turno.',
  // DX-253: devoluciones de saldo a favor en efectivo (restan en «Salidas»).
  creditRefundsLabel: 'Devoluciones de saldo a favor',
  colRefund: 'Concepto',
  // DX-432: la fila dice qué es, no solo su número.
  refundRow: (number: string) => `Devolución ${number}`,
  outflowBookedElsewhere:
    'Anulada con la caja ya cerrada: aquí sigue restando y la anulación es un ajuste en otra caja.',
  historyTitle: 'Historial',
  closedEvent: (n: number, who: string, when: string) => `Cierre ${n}: ${who}, ${when}`,
  reopenedEvent: (n: number, who: string, when: string, reason: string) =>
    `Reapertura ${n}: ${who}, ${when}. Motivo: ${reason}`,
  signatures: 'Firmas',
  signOpened: 'Abrió',
  signClosed: 'Cerró',
};

interface ArqueoRow {
  key: string;
  currency: string;
  method: keyof typeof PAYMENT_METHOD_LABELS;
  opening: number;
  payments: number | null;
  /** DX-516: ajustes por medio de pago de esos cobros, con signo (0 o null: ninguno). */
  paymentAdjustments: number | null;
  /** DX-570: recibido de más (el vuelto que sale) y vuelto entregado desde este grupo. */
  changeIn: number | null;
  changeOut: number | null;
  adjustments: number | null;
  outflows: number | null;
  expected: number | null;
  counted: number | null;
  difference: number | null;
  /**
   * SEC-043: con arqueo ciego, el grupo de una caja cerrada con una
   * anulación posterior que cuenta en otra caja abierta o pendiente: sin
   * cobros, ajustes, salidas, esperado ni diferencia.
   */
  hidden: boolean;
}

/**
 * Las filas del arqueo: las del cierre vigente (esperado, contado, diferencia,
 * inmutables) con el desglose de cobros, ajustes y salidas del cálculo actual,
 * o, con la caja abierta, solo lo esperado.
 */
function arqueoRows(session: CashSessionDetail): ArqueoRow[] {
  const expected = new Map((session.expected ?? []).map((l) => [`${l.currency}|${l.method}`, l]));
  if (session.closing) {
    return session.closing.lines.map((line) => {
      const key = `${line.currency}|${line.method}`;
      const breakdown = expected.get(key);
      return {
        key,
        currency: line.currency,
        method: line.method,
        opening: line.opening,
        payments: breakdown?.payments ?? null,
        paymentAdjustments: breakdown?.paymentAdjustments ?? null,
        changeIn: breakdown?.changeIn ?? null,
        changeOut: breakdown?.changeOut ?? null,
        adjustments: breakdown?.adjustments ?? null,
        outflows: breakdown?.outflows ?? null,
        expected: line.expected,
        counted: line.counted,
        difference: line.difference,
        hidden: line.amountHidden || (breakdown?.amountHidden ?? false),
      };
    });
  }
  return (session.expected ?? []).map((line) => ({
    key: `${line.currency}|${line.method}`,
    currency: line.currency,
    method: line.method,
    opening: line.opening,
    payments: line.payments,
    paymentAdjustments: line.paymentAdjustments,
    changeIn: line.changeIn,
    changeOut: line.changeOut,
    adjustments: line.adjustments,
    outflows: line.outflows,
    expected: line.expected,
    counted: null,
    difference: null,
    hidden: line.amountHidden,
  }));
}

interface CashSessionReportProps {
  session: CashSessionDetail;
  /** En la app, los ajustes enlazan con su caja de origen; en papel, no. */
  linkSessions?: boolean;
  /**
   * Nivel del título del documento: `h1` en la vista imprimible (es la página)
   * y `h2` dentro de la ficha del turno, que ya tiene su h1. Las secciones van
   * un nivel por debajo.
   */
  titleAs?: 'h1' | 'h2';
  /**
   * Ancho de hoja A4 (210 mm): la vista imprimible. En la ficha del turno el
   * documento usa el ancho de la columna, para que el arqueo (ocho columnas)
   * quepa sin desplazarse en escritorio.
   */
  paper?: boolean;
}

/**
 * El arqueo es una tabla de comparación: en el teléfono no se apila, se
 * desplaza de lado con «Moneda y método» fija (en papel no aplica).
 */
const STICKY_FIRST = 'max-sm:sticky max-sm:left-0 max-sm:z-[1] max-sm:border-r max-sm:border-border-subtle max-sm:bg-surface print:static';

const HeadingLevel = React.createContext<'h2' | 'h3'>('h2');

/**
 * El turno de caja como DOCUMENTO (DX-027): lo mismo en la ficha del turno,
 * en la vista imprimible A4 y en el PDF. Fondo, cobros por moneda y método,
 * anulaciones, ajustes, contado, diferencia, quién abrió y cerró y la fecha de
 * bloqueo sugerida. Es papel: colores claros fijos también con el tema oscuro
 * (`.cash-report-print-root` fija los tokens del tema claro, como la tarjeta
 * de implante).
 */
export function CashSessionReport({ session, linkSessions = true, titleAs: Title = 'h1', paper = true }: CashSessionReportProps) {
  // DX-354: fechas, horas e importes con la zona, el reloj y el formato de la sede del turno; sin ellos, «—».
  const txt = documentTexts(documentFormat(session.regional));
  const when = txt.dateTime;
  const closing = session.closing;
  const rows = arqueoRows(session);

  return (
    <HeadingLevel.Provider value={Title === 'h1' ? 'h2' : 'h3'}>
    <article
      data-testid="cash-session-report"
      aria-labelledby="cash-report-title"
      className={cn(
        'cash-report-print-root mx-auto w-full bg-surface',
        paper && 'max-w-[210mm]',
        'px-4 py-6 text-sm text-ink sm:px-10 sm:py-10 print:max-w-none print:p-0',
      )}
    >
      <header className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <Title id="cash-report-title" className="t-display">
            {closing ? copy.titleClosed : copy.titleOpen}
          </Title>
          <p className="mt-1 text-muted">
            {copy.location}: <span className="font-medium text-ink">{session.location.name}</span>
          </p>
        </div>
        <p className="text-sm sm:text-right">
          <span className="text-muted">{copy.status}: </span>
          <span className="font-semibold">{sessionStatusLabel(session)}</span>
          {session.reopenCount > 0 ? (
            <span className="block text-xs text-muted">{copy.reopened(session.reopenCount)}</span>
          ) : null}
        </p>
      </header>

      <DescriptionList className="gap-y-3 border-b border-border py-4">
        <Fact label={copy.openedBy}>
          {copy.at(session.openedBy.fullName ?? '—', when(session.openedAt))}
        </Fact>
        <Fact label={copy.closedBy}>
          {closing ? copy.at(closing.closedBy.fullName ?? '—', when(closing.closedAt)) : '—'}
        </Fact>
        <Fact label={copy.float}>
          <span className="tabular-nums">{moneyList(session.floats, undefined, txt.amount)}</span>
        </Fact>
        {session.notes ? <Fact label={copy.notes}>{session.notes}</Fact> : null}
      </DescriptionList>

      <Section title={copy.arqueoTitle}>
        {session.blindHidden ? (
          <p className="text-muted">{copy.blind}</p>
        ) : rows.length === 0 ? (
          <p className="text-muted">{copy.noLines}</p>
        ) : (
          <div className="border-y border-border-subtle">
            <Table aria-label={copy.arqueoLabel} stack={false}>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead scope="col" className={STICKY_FIRST}>{copy.colLine}</TableHead>
                  <TableHead scope="col" className="text-right">{copy.colOpening}</TableHead>
                  <TableHead scope="col" className="text-right">{copy.colPayments}</TableHead>
                  <TableHead scope="col" className="text-right">{copy.colAdjustments}</TableHead>
                  <TableHead scope="col" className="text-right">{copy.colOutflows}</TableHead>
                  <TableHead scope="col" className="text-right">{copy.colExpected}</TableHead>
                  <TableHead scope="col" className="text-right">{copy.colCounted}</TableHead>
                  <TableHead scope="col" className="text-right">{copy.colDifference}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const money = (n: number | null) => (n === null ? '—' : txt.amount(n, row.currency));
                  // SEC-043: en un grupo oculto, las cifras que delatarían la anulación.
                  const figure = (n: number | null) => (row.hidden ? <HiddenAmount inTable /> : money(n));
                  return (
                    <TableRow key={row.key} className="cash-report-row">
                      <TableCell className={cn('font-medium whitespace-nowrap', STICKY_FIRST)}>
                        {PAYMENT_METHOD_LABELS[row.method]} · {row.currency}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(row.opening)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {figure(row.payments)}
                        {/* DX-516: impuestos y recargos (+) o descuentos (−) cobrados con esos abonos. */}
                        {!row.hidden && row.paymentAdjustments ? (
                          <span className="block t-caption text-muted">
                            {copy.paymentAdjustments(
                              `${row.paymentAdjustments > 0 ? '+' : '−'}${txt.amount(Math.abs(row.paymentAdjustments), row.currency)}`,
                            )}
                          </span>
                        ) : null}
                        {!row.hidden && row.changeIn ? (
                          <span className="block t-caption text-muted">
                            {copy.changeIn(txt.amount(row.changeIn, row.currency))}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {figure(row.adjustments)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {/* Se restan: con signo, para que la fila se lea como una suma. */}
                        {figure(row.outflows ? -row.outflows : row.outflows)}
                        {!row.hidden && row.changeOut ? (
                          <span className="block t-caption text-muted">
                            {copy.changeOut(txt.amount(row.changeOut, row.currency))}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell
                       
                        className={cn('text-right font-medium tabular-nums', row.expected !== null && row.expected < 0 && 'text-danger-text')}
                      >
                        {figure(row.expected)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.counted === null ? copy.notCounted : money(row.counted)}
                      </TableCell>
                      <TableCell
                       
                        className={cn(
                          'text-right font-semibold tabular-nums',
                          row.difference !== null && row.difference !== 0 && 'text-danger-text',
                        )}
                      >
                        {figure(row.difference)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
        {closing ? (
          <DescriptionList className="mt-4 gap-y-3">
            <Fact label={copy.differenceReason}>
              {closing.unjustifiedDifference ? (
                <>
                  <Badge variant="warning" dot>
                    {copy.unjustified}
                  </Badge>
                  <span className="mt-1 block text-xs text-muted">{copy.unjustifiedHint}</span>
                </>
              ) : closing.hasDifference ? (
                closing.differenceReason
              ) : (
                <>
                  {copy.squared}
                  {closing.differenceReason ? (
                    <span className="mt-1 block text-xs text-muted">{copy.countedNote(closing.differenceReason)}</span>
                  ) : null}
                </>
              )}
            </Fact>
            <Fact label={copy.lockDate}>
              <span className="tabular-nums">{txt.civilDate(closing.suggestedLockDate)}</span>
              <span className="block text-xs text-muted">{copy.lockDateHint}</span>
            </Fact>
            {closing.notes ? <Fact label={copy.closingNotes}>{closing.notes}</Fact> : null}
          </DescriptionList>
        ) : null}
        {closing?.blind ? <p className="mt-3 text-xs text-muted">{copy.blindClose}</p> : null}
        {/* SEC-043-bis: solo en pantalla (el papel circula) y solo para ADMIN
            (la API no lo manda a nadie más): cada cierre a ciegas del
            historial en el que quien cerró consultó recibos de la caja. */}
        {linkSessions ? <ReceiptViewsLines session={session} /> : null}
      </Section>

      {session.payments ? (
        <Section title={copy.paymentsTitle}>
          {session.payments.length === 0 ? (
            <p className="text-muted">{copy.noPayments}</p>
          ) : (
            <div className="border-y border-border-subtle">
              <Table aria-label={copy.paymentsLabel} stack={false}>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead scope="col">{copy.colDate}</TableHead>
                    <TableHead scope="col">{copy.colPatient}</TableHead>
                    <TableHead scope="col">{copy.colReceipt}</TableHead>
                    <TableHead scope="col">{copy.colMethod}</TableHead>
                    <TableHead scope="col" className="text-right">{copy.colAmount}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {session.payments.map((p) => (
                    <TableRow key={p.id} className="cash-report-row">
                      <TableCell className="tabular-nums">
                        {txt.civilDate(p.paidOn)}
                      </TableCell>
                      <TableCell>{p.patient?.fullName ?? copy.noPatient}</TableCell>
                      <TableCell className="tabular-nums">
                        {p.receiptNumber ?? '—'}
                      </TableCell>
                      <TableCell>
                        {p.method ? PAYMENT_METHOD_LABELS[p.method] : copy.methodNone}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {txt.amount(p.amount, p.currency)}
                        {/* DX-570: lo recibido y el vuelto entregado (su moneda y medio). */}
                        {p.cashChange ? (
                          <span className="block t-caption font-normal text-muted">
                            {copy.paymentChange(
                              txt.amount(p.cashChange.tendered, p.currency),
                              p.cashChange.lines
                                .map((l) => `${txt.amount(l.amount, l.currency)} · ${l.paymentMethodName}`)
                                .join(' + '),
                            )}
                          </span>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Section>
      ) : null}

      {/* SEC-043: con arqueo ciego llegan a null (dejarían deducir lo esperado). */}
      {session.voidedPayments ? (
        <Section title={copy.voidedTitle}>
          {session.voidedPayments.length === 0 ? (
            <p className="text-muted">{copy.noVoided}</p>
          ) : (
            <ul className="divide-y divide-border-subtle border-y border-border-subtle" aria-label={copy.voidedLabel}>
              {session.voidedPayments.map((p) => (
                <li key={p.id} className="cash-report-row flex flex-col gap-1 py-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-medium">
                      {p.patient?.fullName ?? copy.noPatient}
                      {p.receiptNumber ? <span className="ml-2 text-xs text-muted tabular-nums">{p.receiptNumber}</span> : null}
                    </span>
                    {p.amount === null ? (
                      <HiddenAmount />
                    ) : (
                      <span className="font-medium tabular-nums line-through decoration-1">
                        {txt.amount(p.amount, p.currency)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted">
                    {copy.colReason}: {p.voidReason ?? '—'} · {copy.colVoidedBy}: {p.voidedBy?.fullName ?? '—'}
                    {p.voidedAt ? ` · ${when(p.voidedAt)}` : ''}
                  </p>
                  {p.bookedAsAdjustment ? <p className="text-xs text-warning-text">{copy.bookedElsewhere}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </Section>
      ) : null}

      <Section title={copy.outflowsTitle}>
        <OutflowList session={session} txt={txt} />
      </Section>

      {session.adjustments ? (
        <Section title={copy.adjustmentsTitle}>
          <AdjustmentList
            items={session.adjustments}
            label={copy.adjustmentsLabel}
            txt={txt}
            linkSessions={linkSessions}
            mode="origin"
          />
        </Section>
      ) : null}

      {session.laterAdjustments.length > 0 ? (
        <Section title={copy.laterTitle}>
          <AdjustmentList
            items={session.laterAdjustments}
            label={copy.laterLabel}
            txt={txt}
            linkSessions={linkSessions}
            mode="destination"
          />
        </Section>
      ) : null}

      {session.closings.length > 1 || session.reopenings.length > 0 ? (
        <Section title={copy.historyTitle}>
          <ul className="flex flex-col gap-1 text-sm">
            {[
              ...session.closings.map((c) => ({
                at: c.closedAt,
                text: copy.closedEvent(c.sequence, c.closedBy.fullName ?? '—', when(c.closedAt)),
              })),
              ...session.reopenings.map((r) => ({
                at: r.reopenedAt,
                text: copy.reopenedEvent(r.sequence, r.reopenedBy.fullName ?? '—', when(r.reopenedAt), r.reason),
              })),
            ]
              .sort((a, b) => a.at.localeCompare(b.at))
              .map((event) => (
                <li key={`${event.at}-${event.text}`}>{event.text}</li>
              ))}
          </ul>
        </Section>
      ) : null}

      <section className="cash-report-signatures mt-8 grid gap-8 sm:grid-cols-2" aria-label={copy.signatures}>
        {[
          { label: copy.signOpened, name: session.openedBy.fullName },
          { label: copy.signClosed, name: closing?.closedBy.fullName ?? null },
        ].map((sig) => (
          <div key={sig.label} className="border-t border-ink pt-2 text-xs">
            <span className="text-muted">{sig.label}: </span>
            <span className="font-medium">{sig.name ?? ''}</span>
          </div>
        ))}
      </section>
    </article>
    </HeadingLevel.Provider>
  );
}

/**
 * SEC-043-bis: la auditoría filtrada por quien cerró y los recibos, en los
 * días del turno: desde la apertura (o la reapertura de esa vuelta) hasta el
 * cierre, contados en la zona de la sede de la caja. La auditoría cuenta los
 * días con el reloj de la sede activa de la pantalla, que puede ser otra: se
 * amplía un día a cada lado para que la lista nunca se quede corta (puede
 * traer de más; la cifra de la línea es la exacta).
 */
export function receiptViewsAuditHref(
  session: Pick<CashSessionDetail, 'openedAt' | 'timeZone' | 'reopenings'>,
  closing: Pick<CashClosing, 'sequence' | 'closedAt' | 'closedBy'>,
): string | null {
  const reopening = session.reopenings.find((r) => r.sequence === closing.sequence - 1);
  const fromDay = civilDateInZone(reopening?.reopenedAt ?? session.openedAt, session.timeZone);
  const toDay = civilDateInZone(closing.closedAt, session.timeZone);
  if (!fromDay || !toDay) return null;
  const params = new URLSearchParams({
    actorUserId: closing.closedBy.id,
    resourceType: 'PAYMENT_RECEIPT',
    from: addCivilDays(fromDay, -1),
    to: addCivilDays(toDay, 1),
  });
  return `/settings/auditoria?${params.toString()}`;
}

function ReceiptViewsLines({ session }: { session: CashSessionDetail }) {
  const flagged = session.closings.filter((c) => c.blind && c.receiptViews && c.receiptViews.receipts > 0);
  if (flagged.length === 0) return null;
  const numbered = session.closings.length > 1;
  return (
    <ul className="mt-2 flex flex-col gap-1 text-sm">
      {[...flagged]
        .sort((a, b) => a.sequence - b.sequence)
        .map((closing) => {
          const views = closing.receiptViews!;
          const href = receiptViewsAuditHref(session, closing);
          return (
            <li key={closing.id} data-testid="closing-receipt-views">
              {numbered ? copy.receiptViewsClosing(closing.sequence) : null}
              {copy.receiptViews(closing.closedBy.fullName ?? copy.receiptViewsWho, views.receipts, views.views)}
              {href ? (
                <>
                  {' '}
                  <Link className="font-medium text-primary-text underline-offset-2 hover:underline" href={href}>
                    {copy.receiptViewsLink}
                  </Link>
                </>
              ) : null}
            </li>
          );
        })}
    </ul>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <DescriptionItem label={label}>{children}</DescriptionItem>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const id = React.useId();
  const level = React.useContext(HeadingLevel);
  return (
    <section aria-labelledby={id} className="cash-report-section border-b border-border py-4 last:border-b-0">
      {React.createElement(level, { id, className: 't-title mb-2' }, title)}
      {children}
    </section>
  );
}

/** «Mensajería · Mensajeros Ya», o solo la categoría sin proveedor. */
function outflowSubject(outflow: { category: string; supplier: string | null }): string {
  return outflow.supplier ? `${outflow.category} · ${outflow.supplier}` : outflow.category;
}

/**
 * Salidas de caja menor del turno (DX-274): se ven también con arqueo ciego
 * (R6), porque no dicen cuánto se espera. Las anuladas van aparte, con su
 * título, el importe tachado (como los abonos anulados) y su motivo.
 */
function OutflowList({ session, txt }: { session: CashSessionDetail; txt: DocumentTexts }) {
  const { outflows, voidedOutflows } = session;
  const creditRefunds = session.creditRefunds ?? [];
  const voidedId = React.useId();
  if (outflows.length === 0 && voidedOutflows.length === 0 && creditRefunds.length === 0) {
    return <p className="text-muted">{copy.noOutflows}</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      {creditRefunds.length > 0 ? (
        <div className="border-y border-border-subtle">
          <Table aria-label={copy.creditRefundsLabel} stack={false}>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead scope="col">{copy.colTime}</TableHead>
                <TableHead scope="col">{copy.colRefund}</TableHead>
                <TableHead scope="col">{copy.colPatient}</TableHead>
                <TableHead scope="col">{copy.colBy}</TableHead>
                <TableHead scope="col" className="text-right">{copy.colAmount}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {creditRefunds.map((r) => (
                <TableRow key={r.id} className="cash-report-row">
                  <TableCell className="tabular-nums">
                    {txt.time(r.createdAt)}
                  </TableCell>
                  <TableCell className="tabular-nums">{copy.refundRow(r.number)}</TableCell>
                  <TableCell>{r.patient.fullName}</TableCell>
                  <TableCell>{r.createdBy.fullName ?? '—'}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {txt.amount(r.amount, r.currency)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
      {outflows.length > 0 ? (
        <div className="border-y border-border-subtle">
          <Table aria-label={copy.outflowsLabel} stack={false}>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead scope="col">{copy.colTime}</TableHead>
                <TableHead scope="col">{copy.colCategory}</TableHead>
                <TableHead scope="col">{copy.colSupplier}</TableHead>
                <TableHead scope="col">{copy.colBy}</TableHead>
                <TableHead scope="col" className="text-right">{copy.colAmount}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {outflows.map((o) => (
                <TableRow key={o.id} className="cash-report-row">
                  <TableCell className="tabular-nums">
                    {txt.time(o.createdAt)}
                  </TableCell>
                  <TableCell>{o.category}</TableCell>
                  <TableCell>{o.supplier ?? '—'}</TableCell>
                  <TableCell>{o.createdBy.fullName ?? '—'}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {txt.amount(o.amount, o.currency)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
      {voidedOutflows.length > 0 ? (
        <>
          <VoidedHeading id={voidedId}>{copy.voidedOutflowsLabel}</VoidedHeading>
          <ul className="divide-y divide-border-subtle border-y border-border-subtle" aria-labelledby={voidedId}>
            {voidedOutflows.map((o) => (
              <li key={o.id} className="cash-report-row flex flex-col gap-1 py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">
                    {txt.time(o.createdAt)} · {outflowSubject(o)}
                  </span>
                  {o.amount === null ? (
                    <HiddenAmount />
                  ) : (
                    <span className="font-medium tabular-nums line-through decoration-1">
                      {txt.amount(o.amount, o.currency)}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted">
                  {copy.colReason}: {o.voidReason ?? '—'} · {copy.colBy}: {o.createdBy.fullName ?? '—'} ·{' '}
                  {copy.colVoidedBy}: {o.voidedBy?.fullName ?? '—'}
                  {o.voidedAt ? ` · ${txt.dateTime(o.voidedAt)}` : ''}
                </p>
                {o.bookedAsAdjustment ? <p className="text-xs text-warning-text">{copy.outflowBookedElsewhere}</p> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** SEC-043: el importe que no se enseña mientras rige el arqueo ciego. */
function HiddenAmount({ inTable = false }: { inTable?: boolean }) {
  // En la tabla del arqueo (que en el teléfono se desplaza de lado), en una
  // línea: partido en cuatro, la fila crece y se lee peor.
  return (
    <span className={cn('text-sm text-muted', inTable && 'max-sm:whitespace-nowrap')} data-testid="amount-hidden">
      {copy.amountHidden}
    </span>
  );
}

function AdjustmentList({
  items,
  label,
  txt,
  linkSessions,
  mode,
}: {
  items: CashAdjustment[];
  label: string;
  txt: DocumentTexts;
  linkSessions: boolean;
  /** `origin`: de qué caja viene; `destination`: en qué caja cuenta. */
  mode: 'origin' | 'destination';
}) {
  if (items.length === 0) return <p className="text-muted">{copy.noAdjustments}</p>;
  return (
    <ul className="divide-y divide-border-subtle border-y border-border-subtle" aria-label={label}>
      {items.map((a) => {
        const origin = a.originalSession;
        const originText = origin ? copy.fromSession(origin.openedBy.fullName ?? '—', txt.dateTime(origin.openedAt)) : null;
        return (
          <li key={a.id} className="cash-report-row flex flex-col gap-1 py-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium">
                {ADJUSTMENT_KIND_LABELS[a.kind]}
                <span className="ml-2 text-xs text-muted">
                  {PAYMENT_METHOD_LABELS[a.method]} · {a.currency}
                </span>
              </span>
              {a.amount === null ? (
                <HiddenAmount />
              ) : (
                <span className={cn('font-semibold tabular-nums', a.amount < 0 && 'text-danger-text')}>
                  {txt.amount(a.amount, a.currency)}
                </span>
              )}
            </div>
            <p className="text-xs text-muted">
              {a.payment ? `${a.payment.patient?.fullName ?? copy.noPatient}${a.payment.receiptNumber ? ` · ${a.payment.receiptNumber}` : ''} · ` : ''}
              {a.expensePayment ? `${outflowSubject(a.expensePayment)} · ` : ''}
              {a.reason ? `${a.reason} · ` : ''}
              {a.createdBy.fullName ?? '—'} · {txt.dateTime(a.createdAt)}
            </p>
            {mode === 'origin' && origin ? (
              <p className="text-xs">
                {copy.colOrigin}:{' '}
                {linkSessions ? (
                  <Link href={cashSessionHref(origin.id)} className="text-primary-text underline-offset-4 hover:underline">
                    {originText}
                  </Link>
                ) : (
                  originText
                )}
              </p>
            ) : null}
            {mode === 'destination' ? (
              <p className="text-xs">
                {copy.colDestination}:{' '}
                {a.sessionId === null ? (
                  copy.pending
                ) : linkSessions ? (
                  <Link href={cashSessionHref(a.sessionId)} className="text-primary-text underline-offset-4 hover:underline">
                    {copy.otherSession}
                  </Link>
                ) : (
                  copy.otherSession
                )}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** «Salidas anuladas»: un nivel por debajo de la sección en la que va. */
function VoidedHeading({ id, children }: { id: string; children: React.ReactNode }) {
  const section = React.useContext(HeadingLevel);
  return React.createElement(section === 'h2' ? 'h3' : 'h4', { id, className: 't-label mt-1 text-muted' }, children);
}
