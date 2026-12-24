'use client';
import * as React from 'react';
import { useId, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { moneyInputCopy, moneyInputText, parseDecimalInput, parseMoneyInput } from '@/lib/format/money';
import {
  PLAN_BENEFITS_MAX,
  PLAN_GRACE_MAX,
  PLAN_NAME_MAX,
  PLAN_QUANTITY_MAX,
  PLAN_TERM_MAX,
  createMembershipPlan,
  saveMembershipPlan,
  type MembershipInterval,
  type MembershipPlan,
} from '@/lib/memberships/memberships-api';
import { InlineError } from '@/components/errors/inline-error';
import { CatalogProceduresField, type ChosenProcedure } from '@/components/shared/catalog-procedures-field';
import { CurrencySelect } from '@/components/shared/currency-select';
import { FormField } from '@/components/shared/form-field';
import { FormModal } from '@/components/shared/form-modal';
import { MoneyInput } from '@/components/shared/money-input';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { INTERVAL_LABELS } from './plan-terms';

export const planFormCopy = {
  createTitle: 'Nuevo plan',
  editTitle: 'Editar plan',
  description: 'Los cambios valen para las altas nuevas. Cada socio conserva las condiciones con las que entró.',
  name: 'Nombre',
  namePlaceholder: 'Por ejemplo, Sonrisa al día',
  interval: 'Se cobra',
  currency: 'Moneda',
  currencyPlaceholder: 'Elige una moneda',
  fee: 'Cuota',
  signupFee: 'Cuota de alta',
  signupHint: 'Opcional. Se cobra una vez.',
  locked: 'Este plan ya tiene socios: la cuota, la moneda y la periodicidad no cambian. Para otras condiciones, crea otro plan.',
  percent: 'Descuento general (%)',
  percentHint: 'En todo lo que no está incluido. No se suma a un convenio: se aplica el mejor precio.',
  term: 'Permanencia mínima (meses)',
  termHint: 'Con 0, se puede dar de baja cuando quiera.',
  grace: 'Días de gracia',
  graceHint: 'Los que pasan desde que vence una cuota hasta que cuenta como en mora.',
  benefits: 'Incluido cada año',
  benefitsHint: 'Sale gratis en el presupuesto hasta gastar la cantidad. Se renueva en el aniversario del alta.',
  quantity: (name: string) => `Cantidad al año de ${name}`,
  active: 'Admite socios nuevos',
  activeHint: 'Desactivado, quienes ya son socios siguen igual.',
  create: 'Crear plan',
  save: 'Guardar cambios',
  invalidName: 'Escribe el nombre del plan.',
  invalidCurrency: 'Elige la moneda del plan.',
  invalidPercent: 'Escribe un porcentaje entre 0 y 100.',
  invalidWhole: (max: number) => `Escribe un número entero entre 0 y ${max}.`,
  invalidQuantity: `Escribe en cada prestación una cantidad entre 1 y ${PLAN_QUANTITY_MAX}.`,
  tooMany: `Elige ${PLAN_BENEFITS_MAX} prestaciones como mucho.`,
  genericError: 'No pudimos guardar el plan. Intenta de nuevo.',
};
const copy = planFormCopy;

type Field = 'name' | 'currency' | 'fee' | 'signupFee' | 'percent' | 'term' | 'grace' | 'benefits';

/** Un entero escrito, entre `min` y `max`; `null` si no vale. */
function whole(text: string, min: number, max: number): number | null {
  if (!/^\d{1,3}$/.test(text.trim())) return null;
  const value = Number(text);
  return value >= min && value <= max ? value : null;
}

interface MembershipPlanFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  /** Sin plan: alta. */
  plan: MembershipPlan | null;
  /** La moneda que se propone en un plan nuevo. */
  defaultCurrency: string;
  money: (amount: number, currency: string) => string;
  onSaved: (plan: MembershipPlan) => void;
}

/** Alta y edición de un plan de la clínica (DX-206). El padre lo monta con una `key` por apertura. */
export function MembershipPlanFormModal({
  open,
  onOpenChange,
  token,
  plan,
  defaultCurrency,
  money,
  onSaved,
}: MembershipPlanFormModalProps) {
  const ids = useId();
  const [name, setName] = useState(plan?.name ?? '');
  const [interval, setInterval] = useState<MembershipInterval>(plan?.interval ?? 'MONTHLY');
  const [currency, setCurrency] = useState(plan?.currency ?? defaultCurrency);
  const [fee, setFee] = useState(plan ? moneyInputText(plan.fee) : '');
  const [signupFee, setSignupFee] = useState(plan && plan.signupFee > 0 ? moneyInputText(plan.signupFee) : '');
  const [percent, setPercent] = useState(plan ? moneyInputText(plan.discountPercent) : '');
  const [term, setTerm] = useState(String(plan?.minimumTermMonths ?? 0));
  const [grace, setGrace] = useState(String(plan?.graceDays ?? 5));
  const [active, setActive] = useState(plan?.active ?? true);
  const [chosen, setChosen] = useState<string[]>(plan?.benefits.map((b) => b.catalogItemId) ?? []);
  const [quantities, setQuantities] = useState<Record<string, string>>(
    Object.fromEntries(plan?.benefits.map((b) => [b.catalogItemId, String(b.quantityPerYear)]) ?? []),
  );
  const [labels, setLabels] = useState<Record<string, string>>(
    Object.fromEntries(plan?.benefits.map((b) => [b.catalogItemId, b.label]) ?? []),
  );
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const locked = plan?.hasMembers ?? false;
  const [current] = useState<ChosenProcedure[]>(
    () => plan?.benefits.map((b) => ({ catalogItemId: b.catalogItemId, code: '', name: b.label })) ?? [],
  );

  const field = (key: Field) => `${ids}-${key}`;
  const clear = (key: Field) => setErrors((prev) => ({ ...prev, [key]: undefined }));

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    const found: Partial<Record<Field, string>> = {};
    const feeRead = parseMoneyInput(fee, currency);
    const signupRead = signupFee.trim() === '' ? { ok: true as const, value: 0 } : parseMoneyInput(signupFee, currency);
    const percentRead = percent.trim() === '' ? { ok: true as const, value: 0 } : parseDecimalInput(percent, 2);
    const months = whole(term, 0, PLAN_TERM_MAX);
    const days = whole(grace, 0, PLAN_GRACE_MAX);
    const benefits = chosen.map((catalogItemId) => ({
      catalogItemId,
      quantityPerYear: whole(quantities[catalogItemId] ?? '1', 1, PLAN_QUANTITY_MAX) ?? 0,
    }));
    if (name.trim() === '') found.name = copy.invalidName;
    if (!currency) found.currency = copy.invalidCurrency;
    if (!feeRead.ok) found.fee = feeRead.message;
    else if (feeRead.value <= 0) found.fee = moneyInputCopy.positive;
    if (!signupRead.ok) found.signupFee = signupRead.message;
    if (!percentRead.ok || percentRead.value < 0 || percentRead.value > 100) found.percent = copy.invalidPercent;
    if (months === null) found.term = copy.invalidWhole(PLAN_TERM_MAX);
    if (days === null) found.grace = copy.invalidWhole(PLAN_GRACE_MAX);
    if (benefits.length > PLAN_BENEFITS_MAX) found.benefits = copy.tooMany;
    else if (benefits.some((b) => b.quantityPerYear === 0)) found.benefits = copy.invalidQuantity;
    setErrors(found);
    const first = (Object.keys(found) as Field[])[0];
    if (first || !feeRead.ok || !signupRead.ok || !percentRead.ok || months === null || days === null) {
      document.getElementById(field(first))?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const input = {
        name: name.trim(),
        currency,
        interval,
        fee: feeRead.value,
        signupFee: signupRead.value,
        minimumTermMonths: months,
        discountPercent: percentRead.value,
        graceDays: days,
        active,
        benefits,
      };
      onSaved(plan ? await saveMembershipPlan(token, plan.id, input) : await createMembershipPlan(token, input));
      onOpenChange(false);
    } catch (err) {
      setFormError(apiErrorMessage(err, copy.genericError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={plan ? copy.editTitle : copy.createTitle}
      description={plan ? copy.description : undefined}
      onSubmit={handleSubmit}
      submitLabel={plan ? copy.save : copy.create}
      submitting={submitting}
      error={formError}
      size="lg"
      touchTargets
      ownValidation
    >
      <FormField htmlFor={field('name')} label={copy.name} error={errors.name}>
        <Input
          id={field('name')}
          value={name}
          maxLength={PLAN_NAME_MAX}
          placeholder={copy.namePlaceholder}
          onChange={(e) => {
            setName(e.target.value);
            clear('name');
          }}
        />
      </FormField>

      {locked ? <p className="t-caption text-muted">{copy.locked}</p> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField htmlFor={field('fee')} label={copy.fee} error={errors.fee}>
          <MoneyInput
            id={field('fee')}
            value={fee}
            currency={currency}
            money={money}
            requirePositive
            disabled={locked}
            onValueChange={(text) => {
              setFee(text);
              clear('fee');
            }}
          />
        </FormField>
        <FormField htmlFor={`${ids}-interval`} label={copy.interval}>
          <NativeSelect
            id={`${ids}-interval`}
            value={interval}
            disabled={locked}
            onChange={(e) => setInterval(e.target.value as MembershipInterval)}
          >
            {(Object.keys(INTERVAL_LABELS) as MembershipInterval[]).map((value) => (
              <option key={value} value={value}>
                {INTERVAL_LABELS[value]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField htmlFor={field('currency')} label={copy.currency} error={errors.currency}>
          <CurrencySelect
            id={field('currency')}
            token={token}
            value={currency}
            disabled={locked}
            placeholder={currency ? undefined : copy.currencyPlaceholder}
            onChange={(code) => {
              setCurrency(code);
              clear('currency');
            }}
          />
        </FormField>
        <FormField htmlFor={field('signupFee')} label={copy.signupFee} hint={copy.signupHint} error={errors.signupFee}>
          <MoneyInput
            id={field('signupFee')}
            value={signupFee}
            currency={currency}
            money={money}
            onValueChange={(text) => {
              setSignupFee(text);
              clear('signupFee');
            }}
          />
        </FormField>
      </div>

      <FormField htmlFor={field('percent')} label={copy.percent} hint={copy.percentHint} error={errors.percent}>
        <Input
          id={field('percent')}
          inputMode="decimal"
          autoComplete="off"
          value={percent}
          placeholder="0"
          className="sm:max-w-40"
          onChange={(e) => {
            setPercent(e.target.value);
            clear('percent');
          }}
        />
      </FormField>

      <CatalogProceduresField
        id={field('benefits')}
        legend={copy.benefits}
        hint={copy.benefitsHint}
        token={token}
        current={current}
        value={chosen}
        onChange={(next, names) => {
          setChosen(next);
          setLabels((prev) => ({ ...prev, ...names }));
          clear('benefits');
        }}
      />
      {chosen.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {chosen.map((itemId) => {
            const label = labels[itemId] ?? '';
            return (
              <li key={itemId} className="flex items-center justify-between gap-3">
                <span className="min-w-0 break-words text-sm text-ink">{label}</span>
                <Input
                  aria-label={copy.quantity(label)}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={2}
                  className="w-16 shrink-0 text-right tabular-nums"
                  value={quantities[itemId] ?? '1'}
                  onChange={(e) => {
                    setQuantities((prev) => ({ ...prev, [itemId]: e.target.value }));
                    clear('benefits');
                  }}
                />
              </li>
            );
          })}
        </ul>
      ) : null}
      {errors.benefits ? <InlineError>{errors.benefits}</InlineError> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField htmlFor={field('term')} label={copy.term} hint={copy.termHint} error={errors.term}>
          <Input
            id={field('term')}
            inputMode="numeric"
            autoComplete="off"
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              clear('term');
            }}
          />
        </FormField>
        <FormField htmlFor={field('grace')} label={copy.grace} hint={copy.graceHint} error={errors.grace}>
          <Input
            id={field('grace')}
            inputMode="numeric"
            autoComplete="off"
            value={grace}
            onChange={(e) => {
              setGrace(e.target.value);
              clear('grace');
            }}
          />
        </FormField>
      </div>

      <Checkbox
        id={`${ids}-active`}
        label={copy.active}
        description={copy.activeHint}
        checked={active}
        onChange={(e) => setActive(e.target.checked)}
      />
    </FormModal>
  );
}
