'use client';
import * as React from 'react';
import { useEffect, useId, useMemo, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { listCurrencies, type Currency } from '@/lib/reference/currencies-api';
import { moneyInputText, parseMoneyInput } from '@/lib/format/money';
import { moneyWithCode } from '@/lib/format/sede-number';
import type { RegionalFormat } from '@/lib/format/regional-format';
import { monthOptions } from '@/lib/reports/recovered-slots-api';
import {
  getAcquisitionSpends,
  saveAcquisitionSpends,
  type AcquisitionSpendItem,
  type AcquisitionSpendLine,
} from '@/lib/reports/acquisition-return-api';
import { AsyncSection } from '@/components/shared/async-section';
import { CurrencySelect } from '@/components/shared/currency-select';
import { FormField, fieldErrorId } from '@/components/shared/form-field';
import { FormModal } from '@/components/shared/form-modal';
import { MoneyInput } from '@/components/shared/money-input';
import { NativeSelect } from '@/components/ui/native-select';

/** Meses que ofrece el selector: los del informe más largo. */
const MONTHS = 25;

export const acquisitionSpendCopy = {
  title: 'Anotar inversión en captación',
  description: 'Lo que gastó la clínica en cada fuente durante el mes. Deja vacío lo que no tuvo inversión.',
  month: 'Mes',
  location: 'Para',
  clinic: 'Toda la clínica',
  inactive: '(desactivada)',
  locked: 'Guarda o cancela los cambios para pasar a otro mes o sede.',
  currencyOf: (source: string) => `Moneda de ${source}`,
  loadError: 'No pudimos cargar la inversión de ese mes.',
  saveError: 'No pudimos guardar la inversión. Intenta de nuevo.',
  noChanges: 'No hay cambios que guardar.',
  submit: 'Guardar inversión',
};

interface Draft {
  item: AcquisitionSpendItem;
  text: string;
  currency: string;
  error: string | null;
}

const isDirty = (d: Draft, initial: Draft) =>
  d.text.trim() !== initial.text || (d.text.trim() !== '' && d.currency !== initial.currency);

interface AcquisitionSpendModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  /** Mes AAAA-MM y sede con los que abre: los del informe. */
  initialMonth: string;
  initialLocationId?: string;
  locations: readonly { id: string; name: string; isActive: boolean }[];
  today: string;
  fmt: RegionalFormat;
  onSaved: () => void;
}

/** Alta y edición de la inversión de un mes, una línea por fuente (DX-557). */
export function AcquisitionSpendModal({
  open,
  onOpenChange,
  token,
  initialMonth,
  initialLocationId,
  locations,
  today,
  fmt,
  onSaved,
}: AcquisitionSpendModalProps) {
  const c = acquisitionSpendCopy;
  const id = useId();
  const [month, setMonth] = useState(initialMonth);
  const [locationId, setLocationId] = useState(initialLocationId ?? '');
  const [initial, setInitial] = useState<Draft[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Una sola petición de monedas para todas las líneas; si falla, se puede repetir.
  const currencies = useMemo(() => {
    let pending: Promise<Currency[]> | null = null;
    return () =>
      (pending ??= listCurrencies(token).catch((err: unknown) => {
        pending = null;
        throw err;
      }));
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await getAcquisitionSpends(token, month, locationId || undefined);
        if (cancelled) return;
        const next = res.items.map((item): Draft => ({
          item,
          text: item.amount ? moneyInputText(item.amount) : '',
          currency: item.currency ?? res.currency,
          error: null,
        }));
        setInitial(next);
        setDrafts(next);
        setLoadError(null);
      } catch (err) {
        if (!cancelled) setLoadError(apiErrorMessage(err, c.loadError));
      }
      if (!cancelled) setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, month, locationId, reloadKey, c.loadError]);

  const months = monthOptions(today, MONTHS);
  // El informe puede ser de un mes más antiguo (o futuro) que los del selector.
  if (!months.some((m) => m.value === month)) months.push({ value: month, label: month });

  const changed = drafts.filter((d, i) => isDirty(d, initial[i]));
  const locked = submitting || changed.length > 0;

  function edit(index: number, patch: Partial<Draft>) {
    setError(null);
    setDrafts((list) => list.map((d, i) => (i === index ? { ...d, ...patch, error: null } : d)));
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (changed.length === 0) {
      setError(c.noChanges);
      return;
    }
    const items: AcquisitionSpendLine[] = [];
    const checked = drafts.map((d) => {
      if (!changed.includes(d)) return d;
      // Vaciar un importe guardado es quitarlo: 0 = sin inversión.
      const parsed = d.text.trim() === '' ? ({ ok: true, value: 0 } as const) : parseMoneyInput(d.text, d.currency);
      if (!parsed.ok) return { ...d, error: parsed.message };
      items.push({ sourceId: d.item.sourceId, amount: parsed.value, currency: d.currency });
      return d;
    });
    if (checked.some((d) => d.error)) {
      setDrafts(checked);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await saveAcquisitionSpends(token, { month, locationId: locationId || undefined, items });
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, c.saveError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={c.title}
      description={c.description}
      onSubmit={handleSubmit}
      submitLabel={c.submit}
      submitting={submitting}
      submitDisabled={loading}
      hideSubmit={Boolean(loadError)}
      error={error}
      touchTargets
      ownValidation
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField htmlFor={`${id}-month`} label={c.month}>
          <NativeSelect
            id={`${id}-month`}
            value={month}
            disabled={locked}
            aria-describedby={`${id}-locked`}
            onChange={(e) => setMonth(e.target.value)}
          >
            {months.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField htmlFor={`${id}-location`} label={c.location}>
          <NativeSelect
            id={`${id}-location`}
            value={locationId}
            disabled={locked}
            aria-describedby={`${id}-locked`}
            onChange={(e) => setLocationId(e.target.value)}
          >
            <option value="">{c.clinic}</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.isActive ? l.name : `${l.name} ${c.inactive}`}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </div>
      <p id={`${id}-locked`} aria-live="polite" className="min-h-4 text-xs text-muted">
        {changed.length > 0 ? c.locked : null}
      </p>
      <AsyncSection loading={loading} error={loadError} onRetry={() => setReloadKey((k) => k + 1)}>
        <div className="flex flex-col gap-2">
          {drafts.map((d, i) => {
            const field = `${id}-${d.item.sourceId}`;
            const name = d.item.isActive ? d.item.name : `${d.item.name} ${c.inactive}`;
            return (
              <FormField key={d.item.sourceId} htmlFor={field} label={name} error={d.error}>
                <div className="grid grid-cols-2 items-start gap-3">
                  <MoneyInput
                    id={field}
                    value={d.text}
                    currency={d.currency}
                    money={(amount, code) => moneyWithCode(amount, code, fmt)}
                    disabled={submitting}
                    onValueChange={(text) => edit(i, { text })}
                    aria-invalid={d.error ? true : undefined}
                    aria-describedby={d.error ? fieldErrorId(field) : undefined}
                  />
                  <CurrencySelect
                    id={`${field}-currency`}
                    loader={currencies}
                    ariaLabel={c.currencyOf(d.item.name)}
                    value={d.currency}
                    disabled={submitting}
                    onChange={(currency) => edit(i, { currency })}
                  />
                </div>
              </FormField>
            );
          })}
        </div>
      </AsyncSection>
    </FormModal>
  );
}
