'use client';
import * as React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { FieldError } from '@/components/errors/field-error';
import { InlineError } from '@/components/errors/inline-error';
import { notifySuccess } from '@/components/errors/notify';
import { useAcceptedPaymentCurrencies } from '@/components/exchange/exchange-header-context';
import { PatientSearchField, type PickedPatient } from '@/components/patients/patient-search-field';
import {
  CashChangeFields,
  cashChangeBody,
  isCashMethod,
  useCashChange,
  useCashChangeComputed,
} from '@/components/payments/cash-change-fields';
import { PaymentAdjustmentsPreview } from '@/components/payments/payment-adjustments-preview';
import {
  PaymentMethodSelect,
  PaymentReferenceFields,
  comparableReference,
  paymentMethodFieldsCopy,
  usePaymentMethodFields,
} from '@/components/payments/payment-method-fields';
import { PaymentProofField, paymentProofFieldCopy } from '@/components/payments/payment-proof-field';
import { SplitLineFields, lineAmount, splitPaymentCopy, splitTotalOf, useSplitLines } from '@/components/payments/split-payment-lines';
import { useExchangeRates } from '@/components/payments/use-exchange-rates';
import { CurrencySelect } from '@/components/shared/currency-select';
import { FormField } from '@/components/shared/form-field';
import { FormModal } from '@/components/shared/form-modal';
import { useSingleFileUpload } from '@/components/shared/single-file-field';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api/api-error';
import { apiErrorMessage } from '@/lib/api/error-message';
import type { SingleFileUploadRequest } from '@/lib/files/upload-single-file';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { readyTimeZone, sedeToday, useSedeTimeZone } from '@/lib/locations/use-sede-time-zone';
import { amountCents, centsToAmount } from '@/lib/money/round';
import { CASH_CHANGE_REMAINDER } from '@/lib/payments/cash-change';
import { quoteFromRates, ratePairLabel } from '@/lib/payments/payment-rate';
import { PAYMENT_PROOF_REJECTED, PAYMENT_PROOF_RULES, requestPaymentProofUpload } from '@/lib/payments/payment-proof-api';
import { SPLIT_MAX_LINES } from '@/lib/payments/payments-api';
import {
  SALE_PRODUCT_CHANGED,
  SALE_STOCK_INSUFFICIENT,
  recordProductSale,
  type RecordProductSaleInput,
  type SellableProduct,
} from '@/lib/product-sales/product-sales-api';
import { addToCart, amountToCollect, cartQuantity, cartTotal, type CartLine } from '@/lib/product-sales/sale';
import { useCurrencyRoundingDigits } from '@/lib/reference/currency-rounding-digits';
import { ProductPicker } from './product-picker';

export const sellProductsCopy = {
  title: 'Vender producto',
  description: 'Cobra, emite el recibo y descuenta las existencias en un solo paso.',
  submit: 'Cobrar y vender',
  cart: 'Productos de la venta',
  quantity: (name: string) => `Cantidad de ${name}`,
  remove: (name: string) => `Quitar ${name}`,
  each: (price: string) => `${price} cada uno`,
  left: (n: number) => (n > 0 ? `Quedan ${n}` : 'Sin existencias'),
  quantityError: 'Escribe una cantidad entera de 1 a 9999.',
  empty: 'Añade al menos un producto.',
  otherCurrency: 'Este producto tiene el precio en otra moneda: véndelo aparte.',
  patient: 'Paciente (opcional)',
  forPatient: (name: string) => `Venta a ${name}. No cuenta como abono de su deuda.`,
  total: 'Total de la venta',
  toCollect: 'A cobrar',
  rate: (pair: string) => `Con ${pair}`,
  rateLoading: 'Consultando la tasa de cambio…',
  rateError: 'Tasa no disponible',
  rateMissing: (currency: string) => `No hay tasa de hoy para ${currency}: regístrala o cobra en otra moneda.`,
  covered: 'Las otras formas de pago ya cubren la venta: baja su importe o quítalas.',
  currency: 'Moneda del cobro',
  method: 'Medio de pago',
  invalidAmount: 'Escribe un importe mayor que 0.',
  splitProof: 'Este medio exige comprobante: cobra la venta con una sola forma de pago.',
  proofFailed: 'El comprobante no se subió. Vuelve a intentarlo o quítalo.',
  proofRejected: 'El comprobante no es un JPG, PNG, WebP o PDF válido. Elige otro.',
  confirmStock: 'Vender aunque no queden existencias',
  confirmStockHint: 'El inventario quedará en negativo hasta que registres la entrada.',
  sold: (total: string, receipt: string | null) => `Venta de ${total} registrada${receipt ? ` · recibo ${receipt}` : ''}.`,
  error: 'No pudimos registrar la venta.',
};
const copy = sellProductsCopy;

interface SellProductsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  /** Desde la ficha: la venta es para este paciente. */
  patient?: PickedPatient;
  /** Tras vender, con el abono del recibo. */
  onSold: (paymentId: string) => void;
}

/**
 * «Vender producto» (DX-579), en la Caja y en la ficha: productos, paciente
 * opcional y cobro con las mismas piezas que un abono. La primera forma de
 * pago cubre lo que falta: su importe se calcula solo, también en otra moneda;
 * las que se añaden dicen el suyo. Quien lo abre lo monta con una `key` nueva
 * cada vez: empieza vacío y con una clave de idempotencia propia.
 */
export function SellProductsModal({ open, onOpenChange, token, patient: fixedPatient, onSold }: SellProductsModalProps) {
  const stamp = useSedeStamp(token);
  const money = stamp.money;
  const zone = useSedeTimeZone(token);
  const timeZone = readyTimeZone(zone);
  const today = timeZone ? sedeToday(timeZone) : '';
  const acceptedCurrencies = useAcceptedPaymentCurrencies();

  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartError, setCartError] = useState<string | null>(null);
  const [badLine, setBadLine] = useState<string | null>(null);
  const [patient, setPatient] = useState<PickedPatient | null>(fixedPatient ?? null);
  const [chosenCurrency, setChosenCurrency] = useState('');
  const [payError, setPayError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stockWarning, setStockWarning] = useState<string | null>(null);
  const [confirmStock, setConfirmStock] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const methodFields = usePaymentMethodFields(token, open);
  const split = useSplitLines(methodFields.methods);
  const cash = useCashChange();
  const requestProofTicket = useCallback(
    (request: SingleFileUploadRequest) => requestPaymentProofUpload(token, request),
    [token],
  );
  const proofUpload = useSingleFileUpload(PAYMENT_PROOF_RULES, requestProofTicket);
  const [proofError, setProofError] = useState<string | null>(null);

  // La misma clave mientras la venta sea la misma; otra si cambia algo (la API
  // respondería 422 a la misma clave con otro contenido).
  const idempotency = useRef<{ key: string; sent: string | null }>({ key: '', sent: null });
  function keyFor(shape: string): string {
    const current = idempotency.current;
    if (!current.key || (current.sent !== null && current.sent !== shape)) current.key = crypto.randomUUID();
    current.sent = shape;
    return current.key;
  }

  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    if (pendingFocus.current === null) return;
    document.getElementById(pendingFocus.current)?.focus();
    pendingFocus.current = null;
  });
  function focusField(id: string) {
    const el = document.getElementById(id);
    if (el) el.focus();
    else pendingFocus.current = id;
  }

  const saleCurrency = cart[0]?.product.salePriceCurrency ?? '';
  const total = cartTotal(cart);
  const currency = chosenCurrency || saleCurrency;
  const isSplit = split.lines.length > 0;
  const lineCurrency = (code: string) => code || saleCurrency;
  const currencies = [saleCurrency, currency, ...split.lines.map((l) => lineCurrency(l.currency))].filter(Boolean);
  const converts = saleCurrency !== '' && currencies.some((code) => code !== saleCurrency);
  const rates = useExchangeRates(token, today, open && converts, currencies);
  const digits = useCurrencyRoundingDigits(token, currency, open && converts);

  // Lo que cobra la primera forma de pago: el total menos las demás.
  const others = splitTotalOf(
    split.lines.map((l) => ({
      amount: lineAmount(l.amount, lineCurrency(l.currency)),
      currency: lineCurrency(l.currency),
    })),
    saleCurrency,
    rates,
  );
  const rest = others.status === 'ready' ? centsToAmount(amountCents(total) - amountCents(others.total)) : null;
  const quote =
    currency !== saleCurrency && rates.status === 'ready' ? quoteFromRates(rates.rates, saleCurrency, currency) : null;
  const ownQuote =
    currency !== saleCurrency && rates.status === 'ready' ? quoteFromRates(rates.rates, currency, saleCurrency) : null;
  const amount =
    saleCurrency === '' || rest === null || rest <= 0
      ? null
      : currency === saleCurrency
        ? rest
        : quote && digits !== null
          ? amountToCollect(rest, quote, digits)
          : null;

  const cashActive = !isSplit && isCashMethod(methodFields.selected);
  const cashComputed = useCashChangeComputed(cash, {
    token,
    active: open && cashActive,
    method: methodFields.selected,
    amount,
    currency,
    date: today,
  });

  const proofPolicy = methodFields.selected?.proofPolicy ?? 'NONE';
  const proofShown = !isSplit && proofPolicy !== 'NONE';
  const clearProof = proofUpload.clear;
  useEffect(() => {
    if (!proofShown) clearProof();
  }, [proofShown, clearProof]);

  /** Cualquier cambio de los productos retira el aviso de existencias. */
  function changeCart(next: CartLine[]) {
    setCart(next);
    setCartError(null);
    setBadLine(null);
    setPayError(null);
    setStockWarning(null);
    setConfirmStock(false);
  }

  function pick(product: SellableProduct): string | null {
    const next = addToCart(cart, product);
    if (!next) return copy.otherCurrency;
    changeCart(next);
    return null;
  }

  /** La forma de pago 2.ª en adelante, o `null` con el error junto a su campo. */
  function splitBody(): RecordProductSaleInput['payments'] | null {
    const lines: RecordProductSaleInput['payments'] = [];
    for (const [index, line] of split.lines.entries()) {
      const code = lineCurrency(line.currency);
      const value = lineAmount(line.amount, code);
      if (value === null) {
        split.patch(line.key, { amountError: copy.invalidAmount });
        focusField(`rp-line-${index + 2}-amount`);
        return null;
      }
      const fields = split.fields(line);
      if (!fields.validate({ requireMethod: true })) return null;
      lines.push({ amount: value, currency: code, paymentMethodId: fields.paymentMethodId, ...fields.body() });
    }
    const all = [methodFields, ...split.lines.map((l) => split.fields(l))];
    const seen = new Set<string>();
    for (const fields of all) {
      if (isSplit && fields.selected?.proofPolicy === 'REQUIRED') {
        fields.markMethod(copy.splitProof);
        return null;
      }
      const reference = comparableReference(fields.reference);
      if (!fields.selected || reference === null) continue;
      const pair = `${fields.selected.id}|${reference}`;
      if (seen.has(pair)) {
        fields.markReference(splitPaymentCopy.sameReference);
        return null;
      }
      seen.add(pair);
    }
    return lines;
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setPayError(null);
    if (cart.length === 0) {
      setCartError(copy.empty);
      focusField('sale-product');
      return;
    }
    const lines: RecordProductSaleInput['lines'] = [];
    for (const line of cart) {
      const quantity = cartQuantity(line.quantity);
      if (quantity === null) {
        setBadLine(line.product.id);
        focusField(`sale-quantity-${line.product.id}`);
        return;
      }
      lines.push({ itemId: line.product.id, quantity });
    }
    if (stockWarning && !confirmStock) {
      focusField('sale-confirm-stock');
      return;
    }
    if (rest !== null && rest <= 0) {
      setPayError(copy.covered);
      focusField('rp-line-2-amount');
      return;
    }
    if (!methodFields.validate({ requireMethod: true })) return;
    const extra = splitBody();
    if (extra === null) return;
    // Sin tasa (o aún cargando) no se sabe cuánto cobrar: se dice bajo el total.
    if (amount === null) {
      focusField('sale-currency');
      return;
    }
    if (proofShown) {
      const missing = proofUpload.busy
        ? paymentProofFieldCopy.waiting
        : proofUpload.state.status === 'error' && proofUpload.state.file
          ? copy.proofFailed
          : proofPolicy === 'REQUIRED' && !proofUpload.uploadId
            ? paymentProofFieldCopy.missing
            : null;
      if (missing) {
        setProofError(missing);
        document.getElementById('sale-proof-group')?.querySelector<HTMLElement>('button')?.focus();
        return;
      }
    }
    setProofError(null);
    let change = {};
    if (cashActive) {
      const result = cashChangeBody(cash, cashComputed, methodFields.methods.methods, money, currency, 'sale', false);
      if ('focus' in result) {
        focusField(result.focus);
        return;
      }
      change = result.body;
    }
    const proofUploadId = proofShown ? proofUpload.uploadId : undefined;
    const body: RecordProductSaleInput = {
      ...(patient ? { patientId: patient.id } : {}),
      lines,
      payments: [
        {
          amount,
          currency,
          paymentMethodId: methodFields.paymentMethodId,
          ...methodFields.body(),
          ...(proofUploadId ? { proofUploadId } : {}),
        },
        ...extra,
      ],
      ...change,
    };
    // Ni la confirmación de existencias ni el motivo de una referencia repetida
    // cambian la venta: el reintento tras esos avisos lleva la misma clave.
    const key = keyFor(
      JSON.stringify({ ...body, payments: body.payments.map((p) => ({ ...p, duplicateReferenceReason: undefined })) }),
    );
    setSubmitting(true);
    try {
      const sale = await recordProductSale(
        token,
        { ...body, ...(stockWarning && confirmStock ? { confirmNegativeStock: true } : {}) },
        key,
      );
      notifySuccess(copy.sold(money(total, saleCurrency), sale.receiptNumber));
      onSold(sale.id);
    } catch (err) {
      handleFailure(err);
    } finally {
      setSubmitting(false);
    }
  }

  function handleFailure(err: unknown) {
    if (err instanceof ApiError) {
      if (err.code === SALE_STOCK_INSUFFICIENT && err.canOverride) {
        setStockWarning(apiErrorMessage(err, { fallback: copy.error }));
        pendingFocus.current = 'sale-confirm-stock';
        return;
      }
      if (err.code === SALE_STOCK_INSUFFICIENT || err.code === SALE_PRODUCT_CHANGED) {
        setCartError(apiErrorMessage(err, { fallback: copy.error }));
        focusField('sale-product');
        return;
      }
      if (err.line !== null && err.line > 0) {
        const line = split.lines[err.line - 1];
        if (line && split.fields(line).catchDuplicate(err)) return;
      }
      if (err.code === CASH_CHANGE_REMAINDER) {
        cash.setConfirmError(apiErrorMessage(err, { fallback: copy.error }));
        return;
      }
      if (err.code === PAYMENT_PROOF_REJECTED) {
        proofUpload.clear();
        setProofError(copy.proofRejected);
        return;
      }
    }
    if (methodFields.catchDuplicate(err)) return;
    setError(apiErrorMessage(err, { fallback: copy.error }));
  }

  const duplicate = methodFields.duplicate || split.lines.some((l) => l.method.duplicate);
  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={copy.title}
      description={copy.description}
      onSubmit={handleSubmit}
      submitLabel={duplicate ? paymentMethodFieldsCopy.duplicateSubmit : copy.submit}
      submitting={submitting}
      submitDisabled={proofUpload.busy}
      error={error}
      size="lg"
      touchTargets
    >
      <ProductPicker id="sale-product" token={token} onPick={pick} money={money} disabled={submitting} error={cartError} />

      {cart.length > 0 ? (
        <ul aria-label={copy.cart} className="divide-y divide-border-subtle rounded-lg border border-border">
          {cart.map((line) => (
            <CartRow
              key={line.product.id}
              line={line}
              money={money}
              disabled={submitting}
              invalid={badLine === line.product.id}
              onQuantity={(quantity) =>
                changeCart(cart.map((l) => (l.product.id === line.product.id ? { ...l, quantity } : l)))
              }
              onRemove={() => {
                changeCart(cart.filter((l) => l.product.id !== line.product.id));
                focusField('sale-product');
              }}
            />
          ))}
        </ul>
      ) : null}

      {stockWarning ? (
        // `group`, no `status`: lleva una casilla.
        <Callout tone="warning" role="group">
          <div className="flex flex-col gap-2">
            <p>{stockWarning}</p>
            <Checkbox
              id="sale-confirm-stock"
              checked={confirmStock}
              disabled={submitting}
              onChange={(e) => setConfirmStock(e.target.checked)}
              label={copy.confirmStock}
            />
            <p className="t-caption text-muted">{copy.confirmStockHint}</p>
          </div>
        </Callout>
      ) : null}

      {fixedPatient ? (
        <p className="text-sm text-muted">{copy.forPatient(fixedPatient.fullName)}</p>
      ) : (
        <PatientSearchField id="sale-patient" label={copy.patient} token={token} value={patient} onChange={setPatient} />
      )}

      {saleCurrency ? (
        <>
          <dl
            data-testid="sale-total"
            className="flex flex-col gap-1 rounded-lg border border-border bg-surface-sunken px-3 py-2"
          >
            <div className="flex items-baseline justify-between gap-3">
              <dt className="t-label text-ink">{copy.total}</dt>
              <dd className="t-title tabular-nums text-ink">{money(total, saleCurrency)}</dd>
            </div>
          </dl>

          <div className="grid gap-4 sm:grid-cols-2">
            <PaymentMethodSelect fields={methodFields} id="sale-method" label={copy.method} disabled={submitting} />
            <FormField htmlFor="sale-currency" label={copy.currency}>
              <CurrencySelect
                id="sale-currency"
                token={token}
                only={acceptedCurrencies}
                value={currency}
                onChange={setChosenCurrency}
                disabled={submitting}
              />
            </FormField>
          </div>

          {converts || isSplit ? (
            <div data-testid="sale-collect" aria-live="polite" className="flex flex-col gap-1 text-sm">
              {rates.status === 'error' ? (
                <FieldError label={copy.rateError} onRetry={rates.retry} className="h-10 max-sm:h-11" />
              ) : converts && (rates.status === 'loading' || rates.status === 'idle') ? (
                <p className="flex items-center gap-2 text-muted">
                  <Loader2 aria-hidden className="size-4 animate-spin" />
                  {copy.rateLoading}
                </p>
              ) : others.status === 'unavailable' || (currency !== saleCurrency && quote === null) ? (
                <InlineError>
                  {copy.rateMissing(
                    currency !== saleCurrency ? currency : currencies.find((code) => code !== saleCurrency) ?? '',
                  )}
                </InlineError>
              ) : amount !== null ? (
                <p className="flex items-baseline justify-between gap-3">
                  <span className="text-muted">
                    {isSplit ? `${splitPaymentCopy.lineTitle(1)}: ${copy.toCollect.toLowerCase()}` : copy.toCollect}
                    {ownQuote ? <span className="t-caption block">{copy.rate(ratePairLabel(currency, ownQuote, money))}</span> : null}
                  </span>
                  <span className="font-semibold tabular-nums text-ink">{money(amount, currency)}</span>
                </p>
              ) : null}
            </div>
          ) : null}

          <PaymentReferenceFields fields={methodFields} idPrefix="sale" disabled={submitting} />
          {proofShown ? (
            <PaymentProofField
              id="sale-proof"
              policy={proofPolicy}
              upload={proofUpload}
              error={proofUpload.state.status === 'idle' || proofUpload.state.status === 'error' ? proofError : null}
              disabled={submitting}
              fmt={stamp.fmt}
            />
          ) : null}
          <PaymentAdjustmentsPreview
            id="sale-adjustments"
            token={token}
            method={methodFields.selected}
            amount={amount}
            currency={currency}
            money={money}
            planNote={false}
          />
          {cashActive ? (
            <CashChangeFields
              cash={cash}
              computed={cashComputed}
              methods={methodFields.methods.methods}
              currency={currency}
              token={token}
              money={money}
              disabled={submitting}
              idPrefix="sale"
              allowCredit={false}
            />
          ) : null}

          {split.lines.map((line, index) => (
            <SplitLineFields
              key={line.key}
              line={line}
              index={index + 1}
              fields={split.fields(line)}
              token={token}
              defaultCurrency={saleCurrency}
              money={money}
              disabled={submitting}
              onPatch={(next) => {
                split.patch(line.key, next);
                setPayError(null);
              }}
              onRemove={() => {
                split.remove(line.key);
                setPayError(null);
                pendingFocus.current = 'sale-add-line';
              }}
            />
          ))}
          {payError ? <InlineError>{payError}</InlineError> : null}
          {split.lines.length + 1 < SPLIT_MAX_LINES ? (
            <Button
              id="sale-add-line"
              type="button"
              variant="secondary"
              disabled={submitting}
              className="w-full sm:w-auto sm:self-start"
              onClick={() => {
                split.add();
                pendingFocus.current = `rp-line-${split.lines.length + 2}-amount`;
              }}
            >
              <Plus aria-hidden />
              {splitPaymentCopy.addLine}
            </Button>
          ) : (
            <p className="t-caption text-muted">{splitPaymentCopy.maxLines(SPLIT_MAX_LINES)}</p>
          )}
        </>
      ) : null}
    </FormModal>
  );
}

function CartRow({
  line,
  money,
  disabled,
  invalid,
  onQuantity,
  onRemove,
}: {
  line: CartLine;
  money: (amount: number, currency: string) => string;
  disabled: boolean;
  invalid: boolean;
  onQuantity: (text: string) => void;
  onRemove: () => void;
}) {
  const { product } = line;
  const quantity = cartQuantity(line.quantity);
  const short = quantity !== null && quantity > product.available;
  const inputId = `sale-quantity-${product.id}`;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
      <div className="min-w-0 flex-1 max-sm:basis-full">
        <p className="truncate text-sm font-medium text-ink">{product.name}</p>
        <p className="t-caption text-muted tabular-nums">{copy.each(money(product.salePrice, product.salePriceCurrency))}</p>
      </div>
      <Input
        id={inputId}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        value={line.quantity}
        disabled={disabled}
        onChange={(e) => onQuantity(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        aria-label={copy.quantity(product.name)}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={invalid || short ? `${inputId}-note` : undefined}
        className="w-16 text-center tabular-nums max-sm:h-11"
      />
      <span className="min-w-20 text-right text-sm max-sm:flex-1 font-medium tabular-nums text-ink">
        {quantity === null ? '—' : money(centsToAmount(amountCents(product.salePrice) * quantity), product.salePriceCurrency)}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled}
        onClick={onRemove}
        aria-label={copy.remove(product.name)}
        className="text-muted hover:text-ink max-sm:min-h-11 max-sm:min-w-11"
      >
        <Trash2 aria-hidden />
      </Button>
      {invalid || short ? (
        <p id={`${inputId}-note`} className={invalid ? 'basis-full text-xs text-danger-text' : 'basis-full text-xs text-warning-text'}>
          {invalid ? copy.quantityError : copy.left(product.available)}
        </p>
      ) : null}
    </li>
  );
}
