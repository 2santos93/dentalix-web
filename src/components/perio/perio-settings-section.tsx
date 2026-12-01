'use client';
import * as React from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { apiErrorMessage } from '@/lib/api/error-message';
import { getPerioSettings, updatePerioSettings, type PerioSettings } from '@/lib/perio/perio-api';
import { EmptyState } from '@/components/shared/empty-state';
import { SectionError } from '@/components/errors/section-error';
import { FormField, fieldErrorId } from '@/components/shared/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { SaveBar, useSettingsDraft } from '@/components/settings/save-bar';
import { SettingRows, SettingsSection } from '@/components/settings/settings-page';

export const perioSettingsCopy = {
  section: 'Umbrales de sondaje',
  sectionHint:
    'Colorean el sondaje en la carta (ámbar en alerta, rojo si es severo) y cuentan los sitios de los índices. Se aplican también a los exámenes ya finalizados.',
  alert: 'Alerta desde (mm)',
  alertHint: 'Entre 2 y 10 mm. De fábrica, 4.',
  severe: 'Severo desde (mm)',
  severeHint: 'Entre 3 y 12 mm. De fábrica, 6.',
  alertInvalid: 'El umbral de alerta debe ser un entero entre 2 y 10 mm.',
  severeInvalid: 'El umbral severo debe ser un entero entre 3 y 12 mm.',
  order: 'El umbral de alerta debe ser menor que el severo.',
  loadError: 'No pudimos cargar los umbrales del periodontograma.',
  saveError: 'No pudimos guardar los umbrales.',
  saved: 'Umbrales guardados.',
  forbiddenTitle: 'Solo administración cambia los umbrales del periodontograma.',
  forbiddenHint: 'La carta y los índices usan los que tenga la clínica.',
};
const copy = perioSettingsCopy;

interface Draft {
  alert: string;
  severe: string;
}

function toDraft(s: PerioSettings): Draft {
  return { alert: String(s.pdAlertMm), severe: String(s.pdSevereMm) };
}

function parseMm(text: string): number | null {
  const t = text.trim();
  return /^\d{1,2}$/.test(t) ? Number(t) : null;
}

/** Validación de la pantalla, con los mismos rangos y mensajes que la API (DX-066). */
export function validatePerioThresholds(draft: Draft): {
  errors: Partial<Record<keyof Draft, string>>;
  value: PerioSettings | null;
} {
  const alert = parseMm(draft.alert);
  const severe = parseMm(draft.severe);
  const errors: Partial<Record<keyof Draft, string>> = {};
  if (alert === null || alert < 2 || alert > 10) errors.alert = copy.alertInvalid;
  if (severe === null || severe < 3 || severe > 12) errors.severe = copy.severeInvalid;
  if (!errors.alert && !errors.severe && alert !== null && severe !== null && alert >= severe) {
    errors.severe = copy.order;
  }
  if (Object.keys(errors).length > 0 || alert === null || severe === null) return { errors, value: null };
  return { errors, value: { pdAlertMm: alert, pdSevereMm: severe } };
}

const EMPTY: Draft = { alert: '', severe: '' };

/** Ajustes › Periodontograma (DX-066): umbrales de alerta y severo. Solo ADMIN. */
export function PerioSettingsSection({ token, allowed }: { token: string; allowed: boolean }) {
  const ids = useId();
  const [saved, setSaved] = useState<PerioSettings | null>(null);
  const savedDraft = useMemo(() => (saved ? toDraft(saved) : EMPTY), [saved]);
  const { draft, update, dirty, discard, commit } = useSettingsDraft(savedDraft);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [notice, setNotice] = useState('');
  const noticeRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    getPerioSettings(token)
      .then((s) => {
        if (cancelled) return;
        setSaved(s);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(apiErrorMessage(err, copy.loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [token, allowed, reloadKey]);

  if (!allowed) {
    return <EmptyState role="status" icon={<Lock aria-hidden />} title={copy.forbiddenTitle} description={copy.forbiddenHint} />;
  }
  if (loadError) {
    return (
      <SectionError
        description={loadError}
        onRetry={() => {
          setLoadError(null);
          setReloadKey((k) => k + 1);
        }}
      />
    );
  }
  if (!saved) {
    return (
      <div role="status" aria-label="Cargando" className="rounded-xl border border-border bg-surface p-4 sm:p-6">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="mt-4 h-10 w-40" />
      </div>
    );
  }
  const formId = `${ids}-form`;

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setNotice('');
    setSaveError(null);
    const { errors: found, value } = validatePerioThresholds(draft);
    setErrors(found);
    if (!value) return;
    setSaving(true);
    try {
      const next = await updatePerioSettings(token, value);
      commit(toDraft(next));
      setSaved(next);
      setNotice(copy.saved);
    } catch (err) {
      setSaveError(apiErrorMessage(err, copy.saveError));
    } finally {
      setSaving(false);
    }
  }

  const field = (key: keyof Draft, label: string, hint: string) => {
    const id = `${ids}-${key}`;
    const error = errors[key];
    return (
      <div className="px-4 py-3 sm:px-6 sm:py-4">
        <FormField htmlFor={id} label={label} hint={hint} error={error}>
          <Input
            id={id}
            inputMode="numeric"
            autoComplete="off"
            maxLength={2}
            className="t-data sm:max-w-32"
            value={draft[key]}
            disabled={saving}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? fieldErrorId(id) : undefined}
            onChange={(ev) => {
              update({ [key]: ev.target.value } as Partial<Draft>);
              setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
              setNotice('');
              setSaveError(null);
            }}
          />
        </FormField>
      </div>
    );
  };

  return (
    <SettingsSection title={copy.section} description={copy.sectionHint}>
      <form id={formId} onSubmit={(e) => void handleSave(e)} noValidate className="flex flex-col gap-4">
        <SettingRows>
          {field('alert', copy.alert, copy.alertHint)}
          {field('severe', copy.severe, copy.severeHint)}
        </SettingRows>
        <p
          ref={noticeRef}
          role="status"
          tabIndex={-1}
          className={cn(
            notice ? 'text-sm text-success-text' : 'sr-only',
            'rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-text',
          )}
        >
          {notice}
        </p>
        <SaveBar
          dirty={dirty}
          saving={saving}
          form={formId}
          savedFocusTo={noticeRef}
          error={saveError}
          onDiscard={() => {
            discard();
            setErrors({});
            setSaveError(null);
          }}
        />
      </form>
    </SettingsSection>
  );
}
