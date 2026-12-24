import { Fragment, type ReactNode } from 'react';
import { taxIdLine } from '@/lib/clinic/clinic-settings-api';
import { cn } from '@/lib/utils';
import { documentFormat, NO_DOCUMENT_FORMAT } from '@/lib/format/document-format';
import { moneyWithCode } from '@/lib/format/sede-number';
import { NO_CURRENCY_TEXTS, type CurrencyTexts } from '@/lib/format/currency-text';
import { documentText, dtoDocTypeName } from '@/lib/patients/doc-type';
import { PAYMENT_METHOD_LABELS } from '@/lib/payments/payment-method';
import { paymentRateCopy, ratePairLabel, rateDayLabel, rateUsedLabel } from '@/lib/payments/payment-rate';
import type { PaymentReceipt, ReceiptPrintFormat } from '@/lib/payments/payment-receipts-api';
import {
  PAYMENT_ADJUSTMENT_TYPE_LABELS,
  adjustmentBasisText,
  collectedAmount,
  signedAdjustmentAmount,
  type PaymentAdjustmentLine,
} from '@/lib/payments/payment-adjustments';

// Copy en español (i18n-ready), como el resto de documentos imprimibles.
const copy = {
  title: 'Recibo de caja',
  number: (reference: string) => `N.º ${reference}`,
  legacyBadge: 'Sin serie',
  legacyHint: 'Abono anterior a la numeración consecutiva: conserva su referencia.',
  issuedAt: 'Emitido',
  // Un «sin serie» no tuvo emisión: lo que se conserva es el alta del abono.
  registeredAt: 'Abono registrado el',
  fiscalPending: 'Datos fiscales pendientes',
  // DX-019: con el nombre que la clínica da a su identificador (congelado en
  // la foto); sin él, el genérico «Id. fiscal».
  taxId: (value: string, label?: string | null) => taxIdLine(value, label),
  location: (name: string, address: string | null) => (address ? `${name} · ${address}` : name),
  voidedStamp: 'ANULADO',
  voidedDetail: (when: string, reason: string) => `Anulado el ${when}. Motivo: ${reason}`,
  receivedFrom: 'Recibimos de',
  document: 'Documento',
  amount: 'Valor',
  method: 'Método',
  methodFallback: 'Sin especificar',
  // DX-377: referencia del pago, si la tiene.
  reference: 'Referencia',
  paidOn: 'Fecha del abono',
  concept: 'Concepto',
  // DX-579: lo vendido en el mostrador.
  products: 'Productos',
  soldOn: 'Fecha de la venta',
  // DX-262: abono contra el saldo migrado (sin plan).
  // DX-521: la fecha de corte llega ya con el formato del recibo.
  openingLabel: (opening: { concept: string; asOfDate: string } | null, asOfDate: string) =>
    opening ? `Saldo migrado · ${opening.concept} · corte ${asOfDate}` : 'Saldo migrado',
  planLabel: (date: string, optionLabel: string | null) =>
    `Abono al plan de tratamiento del ${date}${optionLabel ? ` · ${optionLabel}` : ''}`,
  balanceAfter: 'Saldo del plan tras este abono',
  // Revisión N1 / QA D2: sin plan, lo que queda del saldo migrado.
  openingBalanceAfter: 'Saldo pendiente tras este abono',
  balanceUnavailable: 'No disponible',
  // DX-376: abono en otra moneda que la del plan, con la tasa que congeló.
  rateTerm: 'Tasa de cambio',
  equivalent: (currency: string) => `Equivalente en ${currency}`,
  rateApplied: (pair: string, source: string, date: string) => `Tasa aplicada: ${pair} (${source}, ${date})`,
  rateMissing: 'Tasa aplicada: sin tasa de cambio de su día. El equivalente se calcula cuando se registre.',
  // DX-390: cobro dividido en varias formas de pago con un solo recibo.
  splitTotal: (currency: string) => `Total en ${currency}`,
  splitTotalMissing: 'Total pendiente de la tasa de cambio de alguna forma de pago.',
  splitLines: 'Formas de pago',
  splitEquivalent: (amount: string) => `equivale a ${amount}`,
  splitWithoutRate: 'sin tasa de su día',
  cashier: 'Recibió',
  // DX-516: ajustes por medio de pago congelados en el abono.
  adjustments: 'Ajustes por medio de pago',
  collected: 'Total cobrado',
  // DX-570: cobro en efectivo con vuelto.
  cashChange: 'Efectivo recibido y vuelto',
  tendered: 'Recibido',
  applied: 'Aplicado al plan',
  changeLine: 'Vuelto',
  changeRate: (pair: string, date: string) => `tasa ${pair} del ${date}`,
  remainderToCredit: 'Sin devolver, sumado al abono',
  signature: 'Firma y sello',
};

/** Lo que el documento del recibo necesita para pintar fechas e importes. */
export interface ReceiptFormatting {
  /** `false` si la sede del recibo no tiene formato: todo sale «—» (DX-354). */
  available: boolean;
  /** Un instante (fecha y hora) o `—` si falta o no es una fecha. */
  dateTime(value: string | null | undefined): string;
  /** La fecha de un instante. */
  date(value: string | null | undefined): string;
  /** Un día civil `YYYY-MM-DD`, sin zona. */
  civilDate(value: string | null | undefined): string;
  money(amount: number, currency: string): string;
}

const NO_VALUE = NO_DOCUMENT_FORMAT;

function instant(value: string | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * DX-521: el formato del recibo de caja. Con la región de su sede (`regional`
 * de la API: la congelada al emitir, o la de hoy en un recibo anterior), las
 * fechas salen en la zona de la sede y los importes con el código ISO (o el
 * texto de la foto) en el orden de su locale. DX-354: sin región, o con un
 * locale o una zona que este navegador no soporta, fechas e importes salen «—»
 * (y quien imprime muestra el aviso de la sede): nunca otro formato.
 *
 * `texts`: los textos de moneda CONGELADOS en la foto del recibo, nunca los de
 * hoy de la clínica (DX-517).
 */
export function receiptFormatting(
  regional: PaymentReceipt['regional'] | undefined,
  texts: CurrencyTexts,
): ReceiptFormatting {
  const format = documentFormat(regional);
  if (!format) {
    return {
      available: false,
      dateTime: () => NO_VALUE,
      date: () => NO_VALUE,
      civilDate: () => NO_VALUE,
      money: () => NO_VALUE,
    };
  }
  const { fmt, timeZone } = format;
  return {
    available: true,
    dateTime: (value) => {
      const d = instant(value);
      return d ? fmt.dateTime(d, timeZone) : NO_VALUE;
    },
    date: (value) => {
      const d = instant(value);
      return d ? fmt.date(d, timeZone) : NO_VALUE;
    },
    civilDate: (value) => {
      if (!value) return NO_VALUE;
      // Un día mal formado no rompe el documento: «—».
      try {
        return fmt.civilDate(value.slice(0, 10));
      } catch (error) {
        if (error instanceof RangeError) return NO_VALUE;
        throw error;
      }
    },
    money: (amount, currency) => moneyWithCode(amount, currency, fmt, texts),
  };
}

interface PaymentReceiptDocumentProps {
  receipt: PaymentReceipt;
  /** Hoja A4 (por defecto) o tirilla de 80 mm: cambia el ancho y la escala. */
  format?: ReceiptPrintFormat;
}

/**
 * El recibo de caja de un abono como DOCUMENTO (DX-136): lo mismo en el
 * diálogo de la ficha, en la vista imprimible y en el PDF. Todo sale de la
 * foto del recibo (`snapshot`), así que reimprimirlo da los mismos datos que
 * al emitirlo. Sin botones ni controles: solo lo que va al papel.
 *
 * Excepción de fidelidad de impresión (la misma que el estado de cuenta): usa
 * colores claros explícitos (papel blanco, tinta oscura) en vez de los tokens
 * del tema, porque el papel es blanco aunque la app esté en modo oscuro.
 */
export function PaymentReceiptDocument({ receipt, format = 'a4' }: PaymentReceiptDocumentProps) {
  const { snapshot } = receipt;
  const { clinic, location, patient, payment, plan, planBalance, cashier } = snapshot;
  // DX-517: con el texto de cada moneda CONGELADO al emitir (ninguno en un
  // recibo anterior o de una clínica sin textos), nunca con el de hoy: el
  // recibo se reimprime igual.
  const currencyTexts = snapshot.currencyTexts ?? NO_CURRENCY_TEXTS;
  // DX-521: fechas en la zona de la sede e importes con su locale y el código
  // ISO de la moneda (o el texto de la foto). DX-354: sin región, o con una que
  // este navegador no soporta, «—» (nunca el formato de antes).
  const { money, dateTime, date, civilDate } = receiptFormatting(receipt.regional, currencyTexts);
  const narrow = format === '80mm';
  // DX-376: la tasa congelada del abono (DX-375), no la del día: reimprimir da
  // la misma. Un abono anterior aún sin congelar (LEGACY) no imprime tasa.
  const exchange = receipt.exchangeRate;
  // DX-390: un cobro dividido lleva su total y una fila por forma de pago.
  const split = receipt.split ?? null;
  const frozen = exchange?.status === 'FROZEN' && exchange.rate && exchange.equivalentAmount !== null
    ? { rate: exchange.rate, equivalent: exchange.equivalentAmount }
    : null;

  return (
    <article
      data-testid="receipt-document"
      data-format={format}
      aria-labelledby="receipt-title"
      className={cn(
        'receipt-print-root mx-auto w-full bg-white text-[#111827] print:max-w-none print:p-0',
        narrow
          ? 'max-w-[80mm] px-3 py-4 text-[12px] leading-snug'
          : 'max-w-[210mm] px-4 py-6 text-sm sm:px-10 sm:py-10',
      )}
    >
      <header
        className={cn(
          'flex flex-col gap-3 border-b border-[#d1d5db] pb-4',
          !narrow && 'sm:flex-row sm:items-start sm:justify-between',
        )}
      >
        <div className="min-w-0">
          <p className="text-base font-semibold">{clinic.name}</p>
          {snapshot.fiscalDataPending ? (
            <p className="mt-1 inline-block rounded-sm border border-[#d1d5db] px-1.5 py-0.5 text-xs text-[#4b5563]">
              {copy.fiscalPending}
            </p>
          ) : (
            <p className="mt-1 text-xs text-[#4b5563]">
              {clinic.legalName}
              {clinic.taxId ? ` · ${copy.taxId(clinic.taxId, clinic.taxIdLabel)}` : null}
              {clinic.address ? (
                <>
                  <br />
                  {clinic.address}
                </>
              ) : null}
            </p>
          )}
          <p className="mt-1 text-xs text-[#4b5563]">{copy.location(location.name, location.address)}</p>
        </div>
        <div className={cn(!narrow && 'sm:text-right')}>
          <h1 id="receipt-title" className="text-xl font-semibold tracking-tight">
            {/* DX-515: el título que la clínica tenía al emitir (de la foto). */}
            {snapshot.title ?? copy.title}
          </h1>
          <p className="text-lg font-semibold tabular-nums">{copy.number(receipt.reference)}</p>
          {receipt.legacy ? (
            <p className="mt-1 text-xs text-[#4b5563]">
              <span className="mr-1 rounded-sm border border-[#d1d5db] px-1.5 py-0.5 font-medium">
                {copy.legacyBadge}
              </span>
              {copy.legacyHint}
            </p>
          ) : null}
          <p className="mt-1 text-xs text-[#4b5563]">
            {receipt.legacy ? copy.registeredAt : copy.issuedAt}{' '}
            <span className="tabular-nums">{dateTime(receipt.issuedAt)}</span>
          </p>
        </div>
      </header>

      {/* DX-515: la leyenda que la clínica o la sede tenía al emitir (de la
          foto): sin ella no se pinta nada y el recibo queda como antes. */}
      {snapshot.legend ? (
        <p
          data-testid="receipt-legend"
          className="mt-4 break-words border border-[#111827] px-3 py-2 text-center text-xs font-semibold"
        >
          {snapshot.legend}
        </p>
      ) : null}

      {receipt.voided ? (
        <div
          data-testid="receipt-voided"
          role="note"
          className="mt-4 border-2 border-[#be123c] px-3 py-2 text-[#be123c]"
        >
          <p className="text-2xl font-bold tracking-[0.3em]">{copy.voidedStamp}</p>
          <p className="text-sm font-medium">
            {copy.voidedDetail(dateTime(receipt.voidedAt), receipt.voidReason ?? '')}
          </p>
        </div>
      ) : null}

      <dl className={cn('mt-4 grid gap-3', narrow ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2')}>
        {/* DX-579: una venta de productos puede no tener paciente. */}
        {patient ? <Field label={copy.receivedFrom}>{patient.fullName}</Field> : null}
        {patient?.docNumberMasked ? (
          <Field label={copy.document}>
            <span className="tabular-nums">
              {documentText(dtoDocTypeName(patient), patient.docNumberMasked)}
            </span>
          </Field>
        ) : null}
        {split ? (
          <SplitFields
            split={split}
            narrow={narrow}
            voided={receipt.voided}
            money={money}
            civilDate={civilDate}
            dateTime={dateTime}
          />
        ) : (
          <>
            <Field label={copy.amount}>
              <span
                className={cn(
                  'font-semibold tabular-nums',
                  narrow ? 'text-base' : 'text-lg',
                  receipt.voided && 'line-through',
                )}
              >
                {money(payment.amount, payment.currency)}
              </span>
            </Field>
            {payment.adjustments?.length ? (
              <ReceiptAdjustments
                lines={payment.adjustments}
                amount={payment.amount}
                currency={payment.currency}
                narrow={narrow}
                voided={receipt.voided}
                money={money}
              />
            ) : null}
            {frozen ? (
              <Field label={copy.equivalent(frozen.rate.currency)}>
                <span className={cn('font-semibold tabular-nums', receipt.voided && 'line-through')}>
                  {money(frozen.equivalent, frozen.rate.currency)}
                </span>
              </Field>
            ) : null}
            {frozen || exchange?.status === 'MISSING' ? (
              <div data-testid="receipt-rate" className={cn('min-w-0 text-xs text-[#4b5563]', !narrow && 'sm:col-span-2')}>
                <dt className="sr-only">{copy.rateTerm}</dt>
                <dd className="break-words tabular-nums">
                  {frozen && exchange?.rateUsed
                    ? // DX-586: qué tasa y cuándo: «Tasa usada: 1 USD = Bs. 918,77 (BCV, fecha valor 20/11/2026)».
                      rateUsedLabel(exchange.rateUsed, { money, civilDate, dateTime })
                    : frozen
                    ? copy.rateApplied(
                        ratePairLabel(payment.currency, frozen.rate, money),
                        paymentRateCopy.source[frozen.rate.source],
                        rateDayLabel(frozen.rate.date, payment.paidOn, civilDate),
                      )
                    : copy.rateMissing}
                </dd>
              </div>
            ) : null}
            <Field label={copy.method}>
              {payment.paymentMethodName ?? (payment.method ? PAYMENT_METHOD_LABELS[payment.method] : copy.methodFallback)}
            </Field>
            {payment.reference ? (
              <Field label={copy.reference}>
                <span className="font-mono">{payment.reference}</span>
              </Field>
            ) : null}
            {snapshot.cashChange ? (
              <ReceiptCashChange
                change={snapshot.cashChange}
                paidOn={payment.paidOn}
                narrow={narrow}
                voided={receipt.voided}
                money={money}
                civilDate={civilDate}
              />
            ) : null}
          </>
        )}
        <Field label={snapshot.productSale ? copy.soldOn : copy.paidOn}>
          <span className="tabular-nums">{civilDate(payment.paidOn)}</span>
        </Field>
        {snapshot.productSale ? (
          <SoldLines sale={snapshot.productSale} narrow={narrow} voided={receipt.voided} money={money} />
        ) : (
          <>
        <Field label={copy.concept}>
          {plan
            ? copy.planLabel(date(plan.createdAt), plan.optionLabel)
            : copy.openingLabel(
                snapshot.openingBalance ?? null,
                civilDate(snapshot.openingBalance?.asOfDate),
              )}
        </Field>
        <Field label={plan ? copy.balanceAfter : copy.openingBalanceAfter}>
          <span className="tabular-nums">
            {planBalance
              ? money(planBalance.balance, planBalance.currency)
              : copy.balanceUnavailable}
          </span>
        </Field>
          </>
        )}
        {cashier ? <Field label={copy.cashier}>{cashier.fullName}</Field> : null}
      </dl>

      <footer className="mt-8 border-t border-[#d1d5db] pt-4">
        <p className="text-xs text-[#4b5563]">{copy.signature}: ______________________</p>
        <p className="mt-3 text-xs font-medium">{snapshot.legalNotice}</p>
      </footer>
    </article>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-[#6b7280]">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

/** DX-579: lo vendido, con el nombre y el precio que tenía al venderlo. */
function SoldLines({
  sale,
  narrow,
  voided,
  money,
}: {
  sale: NonNullable<PaymentReceipt['snapshot']['productSale']>;
  narrow: boolean;
  voided: boolean;
  money: (amount: number, currency: string) => string;
}) {
  return (
    <div className={cn('min-w-0', !narrow && 'sm:col-span-2')} data-testid="receipt-products">
      <dt className="text-xs font-medium uppercase tracking-wide text-[#6b7280]">{copy.products}</dt>
      {sale.lines.map((line, index) => (
        <dd key={index} className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 break-words">
            {line.quantity} × {line.name}{' '}
            <span className="text-xs text-[#4b5563] tabular-nums">({money(line.unitPrice, sale.currency)})</span>
          </span>
          <span className={cn('shrink-0 tabular-nums', voided && 'line-through')}>{money(line.amount, sale.currency)}</span>
        </dd>
      ))}
    </div>
  );
}

/** DX-390: el total en la moneda del plan y cada forma de pago del cobro. */
function SplitFields({
  split,
  narrow,
  voided,
  money,
  civilDate,
  dateTime,
}: {
  split: NonNullable<PaymentReceipt['split']>;
  narrow: boolean;
  voided: boolean;
  /** DX-586: para la tasa usada de cada línea (fecha valor u hora de la cotización). */
  civilDate: (value: string) => string;
  dateTime: (value: string) => string;
  /** El formato de importes del recibo (con los textos de moneda de su foto). */
  money: (amount: number, currency: string) => string;
}) {
  return (
    <>
      <Field label={copy.splitTotal(split.total.currency)}>
        {split.total.amount !== null ? (
          <span className={cn('font-semibold tabular-nums', narrow ? 'text-base' : 'text-lg', voided && 'line-through')}>
            {money(split.total.amount, split.total.currency)}
          </span>
        ) : (
          <span className="text-xs text-[#4b5563]">{copy.splitTotalMissing}</span>
        )}
      </Field>
      <div data-testid="receipt-split-lines" className={cn('min-w-0', !narrow && 'sm:col-span-2')}>
        <dt className="text-xs font-medium uppercase tracking-wide text-[#6b7280]">{copy.splitLines}</dt>
        <dd>
          <ol className="mt-1 flex flex-col divide-y divide-[#e5e7eb] border-y border-[#e5e7eb]">
            {split.lines.map((line) => (
              <li key={line.paymentId} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5">
                <span className="min-w-0 break-words">
                  {line.paymentMethodName ?? (line.method ? PAYMENT_METHOD_LABELS[line.method] : copy.methodFallback)}
                  {line.reference ? (
                    <span className="font-mono text-xs text-[#4b5563]">
                      {' '}
                      · {copy.reference} {line.reference}
                    </span>
                  ) : null}
                </span>
                <span className={cn('text-right tabular-nums', voided && 'line-through')}>
                  <span className="font-semibold">{money(line.amount, line.currency)}</span>
                  {line.currency !== split.total.currency ? (
                    <span className="block text-xs text-[#4b5563]">
                      {line.equivalentAmount !== null
                        ? copy.splitEquivalent(money(line.equivalentAmount, split.total.currency))
                        : copy.splitWithoutRate}
                    </span>
                  ) : null}
                  {line.currency !== split.total.currency && line.exchangeRate?.rateUsed ? (
                    <span data-testid="receipt-split-rate" className="block text-xs text-[#4b5563]">
                      {rateUsedLabel(line.exchangeRate.rateUsed, { money, civilDate, dateTime })}
                    </span>
                  ) : null}
                </span>
                {line.adjustments?.length ? (
                  <AdjustmentList lines={line.adjustments} amount={line.amount} currency={line.currency} voided={voided} money={money} />
                ) : null}
              </li>
            ))}
          </ol>
        </dd>
      </div>
    </>
  );
}

/**
 * DX-570: recibido, aplicado y cada línea del vuelto con su medio, su
 * referencia, su equivalente y la tasa con su día (la congelada al emitir).
 */
function ReceiptCashChange({
  change,
  paidOn,
  narrow,
  voided,
  money,
  civilDate,
}: {
  change: NonNullable<PaymentReceipt['snapshot']['cashChange']>;
  paidOn: string;
  narrow: boolean;
  voided: boolean;
  money: (amount: number, currency: string) => string;
  civilDate: (value: string | null | undefined) => string;
}) {
  const row = (label: ReactNode, value: string, strong = false) => (
    <li className={cn('flex flex-wrap items-baseline justify-between gap-x-3', strong && 'font-semibold')}>
      <span className="min-w-0 break-words">{label}</span>
      <span className={cn('text-right tabular-nums', voided && 'line-through')}>{value}</span>
    </li>
  );
  return (
    <div data-testid="receipt-cash-change" className={cn('min-w-0', !narrow && 'sm:col-span-2')}>
      <dt className="text-xs font-medium uppercase tracking-wide text-[#6b7280]">{copy.cashChange}</dt>
      <dd>
        <ul className="mt-1 flex w-full flex-col gap-0.5 text-xs">
          {row(copy.tendered, money(change.tendered, change.currency), true)}
          {row(copy.applied, money(change.applied, change.currency))}
          {change.lines.map((line) => (
            <Fragment key={line.line}>
              {row(
                <>
                  {copy.changeLine} · {line.paymentMethodName}
                  {line.reference ? <span className="font-mono text-[#4b5563]"> · {copy.reference} {line.reference}</span> : null}
                  {line.rate ? (
                    <span className="block text-[#4b5563]">
                      {copy.changeRate(
                        ratePairLabel(
                          line.currency,
                          { currency: change.currency, fromPerBase: line.rate.fromPerBase, toPerBase: line.rate.toPerBase },
                          money,
                        ),
                        rateDayLabel(line.rate.date, paidOn, civilDate),
                      )}{' '}
                      · {copy.splitEquivalent(money(line.equivalentAmount, change.currency))}
                    </span>
                  ) : null}
                </>,
                `−${money(line.amount, line.currency)}`,
              )}
            </Fragment>
          ))}
          {change.remainderToCredit > 0
            ? row(copy.remainderToCredit, money(change.remainderToCredit, change.currency))
            : null}
        </ul>
      </dd>
    </div>
  );
}

/**
 * DX-516: los ajustes por medio de pago del abono, cada uno con su etiqueta,
 * su tipo, su base y su importe (el impuesto queda separado del precio), y lo
 * cobrado. El «Valor» de arriba es lo que se acreditó al plan.
 */
function ReceiptAdjustments({
  lines,
  amount,
  currency,
  narrow,
  voided,
  money,
}: {
  lines: PaymentAdjustmentLine[];
  amount: number;
  currency: string;
  narrow: boolean;
  voided: boolean;
  money: (amount: number, currency: string) => string;
}) {
  return (
    <div data-testid="receipt-adjustments" className={cn('min-w-0', !narrow && 'sm:col-span-2')}>
      <dt className="text-xs font-medium uppercase tracking-wide text-[#6b7280]">{copy.adjustments}</dt>
      <dd>
        <AdjustmentList lines={lines} amount={amount} currency={currency} voided={voided} money={money} />
      </dd>
    </div>
  );
}

function AdjustmentList({
  lines,
  amount,
  currency,
  voided,
  money,
}: {
  lines: PaymentAdjustmentLine[];
  amount: number;
  currency: string;
  voided: boolean;
  money: (amount: number, currency: string) => string;
}) {
  return (
    <ul className="mt-1 flex w-full flex-col gap-0.5 text-xs">
      {lines.map((line, index) => (
        <li key={`${line.label}-${index}`} className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className="min-w-0 break-words">
            {line.label}
            <span className="text-[#4b5563]">
              {' '}
              · {PAYMENT_ADJUSTMENT_TYPE_LABELS[line.type]} · {adjustmentBasisText(line, money)}
            </span>
          </span>
          <span className={cn('tabular-nums', voided && 'line-through')}>{signedAdjustmentAmount(line, money)}</span>
        </li>
      ))}
      <li className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-[#e5e7eb] pt-0.5 font-semibold">
        <span>{copy.collected}</span>
        <span className={cn('tabular-nums', voided && 'line-through')}>
          {money(collectedAmount(amount, lines), currency)}
        </span>
      </li>
    </ul>
  );
}
