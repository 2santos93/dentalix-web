'use client';
import * as React from 'react';
import { useEffect, useId, useState } from 'react';
import { Pencil, Plus, Power, PowerOff, ShieldCheck } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import type { ClinicLocation } from '@/lib/locations/locations-api';
import { parseDecimal } from '@/lib/sterilization/load-form';
import {
  BI_MAX_DAYS_DEFAULT,
  BI_MAX_DAYS_MAX,
  BI_MAX_DAYS_MIN,
  createSterilizer,
  getSterilizationSettings,
  listSterilizers,
  updateSterilizationSettings,
  updateSterilizer,
  type Sterilizer,
} from '@/lib/sterilization/sterilization-api';
import { notifyError, notifySuccess } from '@/components/errors/notify';
import { SectionError } from '@/components/errors/section-error';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { FormField } from '@/components/shared/form-field';
import { FormModal } from '@/components/shared/form-modal';
import { Button } from '@/components/ui/button';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusBadge } from '@/components/ui/status-badge';
import { SettingRow, SettingRows, SettingsSection } from '@/components/settings/settings-page';

export const sterilizersManagerCopy = {
  biSection: 'Indicador biológico',
  biSectionHint: 'El libro avisa cuando una sede pasa más días que estos sin un biológico negativo.',
  biRow: 'Frecuencia mínima',
  biRowHint:
    'Días como máximo entre dos indicadores biológicos negativos de una sede. Las cargas con implantables lo llevan siempre.',
  biValue: (n: number) => (n === 1 ? 'Cada día' : `Cada ${n} días`),
  change: 'Cambiar',
  biTitle: 'Frecuencia mínima del indicador biológico',
  biLabel: 'Días como máximo',
  biHint: `De ${BI_MAX_DAYS_MIN} a ${BI_MAX_DAYS_MAX} días. De fábrica, ${BI_MAX_DAYS_DEFAULT}.`,
  biInvalid: `Escribe un número de días de ${BI_MAX_DAYS_MIN} a ${BI_MAX_DAYS_MAX}.`,
  biSaved: 'Frecuencia del indicador biológico guardada.',
  biLoadError: 'No pudimos cargar la frecuencia del indicador biológico.',
  biSaveError: 'No pudimos guardar la frecuencia. Intenta de nuevo.',
  save: 'Guardar',
  listSection: 'Autoclaves',
  listSectionHint: 'Cada autoclave numera sus cargas (A1, A2…). El número del autoclave no cambia nunca.',
  location: 'Sede',
  add: 'Añadir autoclave',
  loadError: 'No pudimos cargar los autoclaves.',
  empty: 'Esta sede aún no tiene autoclaves',
  emptyHint: 'Añade el primero para empezar el libro de esterilización.',
  tableLabel: 'Autoclaves de la sede',
  colCode: 'Código',
  colName: 'Autoclave',
  colSerial: 'Nº de serie',
  colNext: 'Próxima carga',
  colStatus: 'Estado',
  active: 'Activo',
  inactive: 'Desactivado',
  actionsOf: (name: string) => `Acciones de ${name}`,
  edit: 'Editar',
  deactivate: 'Desactivar',
  reactivate: 'Reactivar',
  deactivated: (name: string) => `${name} desactivado: el libro conserva sus cargas.`,
  reactivated: (name: string) => `${name} reactivado.`,
  toggleError: 'No pudimos cambiar el autoclave. Intenta de nuevo.',
  // Formulario
  createTitle: 'Nuevo autoclave',
  editTitle: 'Editar autoclave',
  formDescription: 'Los datos de la placa del equipo. La sede y el número no cambian después.',
  name: 'Nombre',
  namePlaceholder: 'Autoclave 1',
  nameRequired: 'Escribe el nombre del autoclave.',
  brand: 'Marca (opcional)',
  model: 'Modelo (opcional)',
  serial: 'Nº de serie (opcional)',
  nextLoad: 'Número de la próxima carga',
  nextLoadHint: 'Si venías de una planilla de papel, sigue su numeración. Solo puede subir.',
  nextLoadInvalid: 'Escribe un número entero mayor que cero.',
  nextLoadLower: (n: number) => `No puede bajar de ${n}: un número de carga no se reutiliza.`,
  createSubmit: 'Añadir autoclave',
  editSubmit: 'Guardar cambios',
  saveError: 'No pudimos guardar el autoclave. Intenta de nuevo.',
  created: (name: string) => `${name} añadido.`,
  updated: (name: string) => `${name} guardado.`,
};
const copy = sterilizersManagerCopy;

/**
 * Ajustes › Esterilización (DX-192, solo ADMIN): la frecuencia mínima del
 * indicador biológico (de la clínica) y los autoclaves de cada sede (alta,
 * edición, desactivar y reactivar; nunca se borran: el libro los conserva).
 */
export function SterilizersManager({
  token,
  locations,
  initialLocationId,
}: {
  token: string;
  locations: readonly ClinicLocation[];
  initialLocationId: string | null;
}) {
  return (
    <div className="flex flex-col gap-10">
      <BiFrequencySection token={token} />
      <SterilizersSection token={token} locations={locations} initialLocationId={initialLocationId} />
    </div>
  );
}

function BiFrequencySection({ token }: { token: string }) {
  const fieldId = useId();
  const [days, setDays] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getSterilizationSettings(token)
      .then((s) => {
        if (cancelled) return;
        setDays(s.biologicalIndicatorMaxDays);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token, reloadKey]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = parseDecimal(text, 0);
    if (value === null || value < BI_MAX_DAYS_MIN || value > BI_MAX_DAYS_MAX) {
      setFieldError(copy.biInvalid);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await updateSterilizationSettings(token, value);
      setDays(saved.biologicalIndicatorMaxDays);
      setEditing(false);
      notifySuccess(copy.biSaved);
    } catch (err) {
      setError(apiErrorMessage(err, { fallback: copy.biSaveError }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection title={copy.biSection} description={copy.biSectionHint}>
      {failed ? (
        <SectionError description={copy.biLoadError} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : (
        <SettingRows>
          <SettingRow
            label={copy.biRow}
            description={copy.biRowHint}
            value={days === null ? <Skeleton className="h-5 w-24" /> : copy.biValue(days)}
            isDefault={days === BI_MAX_DAYS_DEFAULT}
            action={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={days === null}
                onClick={() => {
                  setText(String(days ?? BI_MAX_DAYS_DEFAULT));
                  setFieldError(null);
                  setError(null);
                  setEditing(true);
                }}
              >
                {copy.change}
              </Button>
            }
          />
        </SettingRows>
      )}
      <FormModal
        open={editing}
        onOpenChange={setEditing}
        title={copy.biTitle}
        onSubmit={(e) => void submit(e)}
        submitLabel={copy.save}
        submitting={saving}
        error={error}
        touchTargets
        ownValidation
        fullScreenOnMobile={false}
      >
        <FormField htmlFor={fieldId} label={copy.biLabel} hint={copy.biHint} error={fieldError}>
          <Input
            id={fieldId}
            inputMode="numeric"
            value={text}
            aria-invalid={fieldError ? true : undefined}
            onChange={(e) => {
              setText(e.target.value);
              if (fieldError) setFieldError(null);
            }}
          />
        </FormField>
      </FormModal>
    </SettingsSection>
  );
}

function SterilizersSection({
  token,
  locations,
  initialLocationId,
}: {
  token: string;
  locations: readonly ClinicLocation[];
  initialLocationId: string | null;
}) {
  const activeLocations = locations.filter((l) => l.isActive);
  const [locationId, setLocationId] = useState(initialLocationId ?? activeLocations[0]?.id ?? '');
  const [items, setItems] = useState<Sterilizer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [form, setForm] = useState<{ sterilizer: Sterilizer | null } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!locationId) return;
    let cancelled = false;
    listSterilizers(token, { locationId, includeInactive: true })
      .then((list) => {
        if (cancelled) return;
        setItems(list);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(apiErrorMessage(err, copy.loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [token, locationId, reloadKey]);

  async function toggle(s: Sterilizer) {
    setBusyId(s.id);
    try {
      const next = await updateSterilizer(token, s.id, { active: !s.active });
      setItems((list) => (list ? list.map((x) => (x.id === next.id ? next : x)) : list));
      notifySuccess(next.active ? copy.reactivated(next.name) : copy.deactivated(next.name));
    } catch (err) {
      notifyError(apiErrorMessage(err, copy.toggleError), { onRetry: () => void toggle(s) });
    } finally {
      setBusyId(null);
    }
  }

  const columns: DataListColumn<Sterilizer>[] = [
    {
      id: 'code',
      header: copy.colCode,
      mobile: 'meta',
      cell: (s) => <span className="t-id">{s.codePrefix}</span>,
      mobileCell: (s) => s.codePrefix,
    },
    {
      id: 'name',
      header: copy.colName,
      mobile: 'primary',
      cell: (s) => (
        <span className="flex min-w-0 flex-col">
          <span className="break-words">{s.name}</span>
          {s.brand || s.model ? (
            <span className="t-caption text-muted break-words">{[s.brand, s.model].filter(Boolean).join(' · ')}</span>
          ) : null}
        </span>
      ),
      mobileCell: (s) => s.name,
    },
    {
      id: 'serial',
      header: copy.colSerial,
      showFrom: 'md',
      cell: (s) => (s.serialNumber ? <span className="t-id">{s.serialNumber}</span> : null),
      mobileCell: (s) => s.serialNumber,
    },
    {
      id: 'next',
      header: copy.colNext,
      numeric: true,
      cell: (s) => s.nextLoadNumber,
      mobileCell: (s) => `${copy.colNext}: ${s.nextLoadNumber}`,
    },
    {
      id: 'status',
      header: copy.colStatus,
      mobile: 'trailing',
      cell: (s) => (
        <StatusBadge kind="equipment" status={s.active ? 'ACTIVE' : 'RETIRED'}>
          {s.active ? copy.active : copy.inactive}
        </StatusBadge>
      ),
    },
  ];

  return (
    <SettingsSection
      title={copy.listSection}
      description={copy.listSectionHint}
      actions={
        <Button type="button" disabled={!locationId} onClick={() => setForm({ sterilizer: null })}>
          <Plus aria-hidden />
          {copy.add}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {activeLocations.length > 1 ? (
          <NativeSelect
            aria-label={copy.location}
            value={locationId}
            onChange={(e) => {
              setItems(null);
              setError(null);
              setLocationId(e.target.value);
            }}
            className="sm:w-64"
          >
            {activeLocations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </NativeSelect>
        ) : null}
        <AsyncSection
          loading={items === null && !error}
          error={error}
          onRetry={() => {
            setError(null);
            setReloadKey((k) => k + 1);
          }}
          isEmpty={(items ?? []).length === 0}
          emptyTitle={copy.empty}
          emptyDescription={copy.emptyHint}
          emptyIcon={<ShieldCheck aria-hidden />}
          skeleton={<TableSkeleton rows={2} />}
        >
          <DataList
            label={copy.tableLabel}
            rows={items ?? []}
            columns={columns}
            getRowKey={(s) => s.id}
            getRowLabel={(s) => s.name}
            onRowClick={(s) => setForm({ sterilizer: s })}
            rowActions={(s) => [
              {
                label: copy.edit,
                icon: <Pencil />,
                disabled: busyId === s.id,
                onSelect: () => setForm({ sterilizer: s }),
              },
              {
                label: s.active ? copy.deactivate : copy.reactivate,
                icon: s.active ? <PowerOff /> : <Power />,
                separatorBefore: true,
                disabled: busyId === s.id,
                onSelect: () => void toggle(s),
              },
            ]}
          />
        </AsyncSection>
      </div>
      <SterilizerFormModal
        open={form !== null}
        onOpenChange={(open) => {
          if (!open) setForm(null);
        }}
        token={token}
        sterilizer={form?.sterilizer ?? null}
        locationId={locationId}
        onSaved={(saved, created) => {
          setItems((list) => {
            if (!list) return list;
            return created ? [...list, saved] : list.map((x) => (x.id === saved.id ? saved : x));
          });
          notifySuccess(created ? copy.created(saved.name) : copy.updated(saved.name));
        }}
      />
    </SettingsSection>
  );
}

function SterilizerFormModal({
  open,
  onOpenChange,
  token,
  sterilizer,
  locationId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  sterilizer: Sterilizer | null;
  locationId: string;
  onSaved: (sterilizer: Sterilizer, created: boolean) => void;
}) {
  const baseId = useId();
  const id = (n: string) => `${baseId}-${n}`;
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [serial, setSerial] = useState('');
  const [nextLoad, setNextLoad] = useState('1');
  const [errors, setErrors] = useState<{ name?: string; nextLoad?: string }>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setName(sterilizer?.name ?? '');
      setBrand(sterilizer?.brand ?? '');
      setModel(sterilizer?.model ?? '');
      setSerial(sterilizer?.serialNumber ?? '');
      setNextLoad(String(sterilizer?.nextLoadNumber ?? 1));
      setErrors({});
      setError(null);
    }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const next: { name?: string; nextLoad?: string } = {};
    if (!name.trim()) next.name = copy.nameRequired;
    const n = parseDecimal(nextLoad, 0);
    if (n === null || n < 1) next.nextLoad = copy.nextLoadInvalid;
    else if (sterilizer && n < sterilizer.nextLoadNumber) next.nextLoad = copy.nextLoadLower(sterilizer.nextLoadNumber);
    setErrors(next);
    if (next.name || next.nextLoad || n === null) return;
    const fields = {
      name: name.trim(),
      brand: brand.trim() || null,
      model: model.trim() || null,
      serialNumber: serial.trim() || null,
    };
    setSaving(true);
    setError(null);
    try {
      if (sterilizer) {
        const changed = n !== sterilizer.nextLoadNumber ? { ...fields, nextLoadNumber: n } : fields;
        onSaved(await updateSterilizer(token, sterilizer.id, changed), false);
      } else {
        onSaved(await createSterilizer(token, { ...fields, locationId, nextLoadNumber: n }), true);
      }
      onOpenChange(false);
    } catch (err) {
      setError(apiErrorMessage(err, { fallback: copy.saveError }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={sterilizer ? copy.editTitle : copy.createTitle}
      description={copy.formDescription}
      onSubmit={(e) => void submit(e)}
      submitLabel={sterilizer ? copy.editSubmit : copy.createSubmit}
      submitting={saving}
      error={error}
      touchTargets
      ownValidation
    >
      <FormField htmlFor={id('name')} label={copy.name} error={errors.name}>
        <Input
          id={id('name')}
          value={name}
          maxLength={120}
          placeholder={copy.namePlaceholder}
          aria-invalid={errors.name ? true : undefined}
          onChange={(e) => {
            setName(e.target.value);
            if (errors.name) setErrors((x) => ({ ...x, name: undefined }));
          }}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField htmlFor={id('brand')} label={copy.brand}>
          <Input id={id('brand')} value={brand} maxLength={80} onChange={(e) => setBrand(e.target.value)} />
        </FormField>
        <FormField htmlFor={id('model')} label={copy.model}>
          <Input id={id('model')} value={model} maxLength={80} onChange={(e) => setModel(e.target.value)} />
        </FormField>
      </div>
      <FormField htmlFor={id('serial')} label={copy.serial}>
        <Input id={id('serial')} value={serial} maxLength={80} onChange={(e) => setSerial(e.target.value)} />
      </FormField>
      <FormField htmlFor={id('next')} label={copy.nextLoad} hint={copy.nextLoadHint} error={errors.nextLoad}>
        <Input
          id={id('next')}
          inputMode="numeric"
          value={nextLoad}
          aria-invalid={errors.nextLoad ? true : undefined}
          onChange={(e) => {
            setNextLoad(e.target.value);
            if (errors.nextLoad) setErrors((x) => ({ ...x, nextLoad: undefined }));
          }}
        />
      </FormField>
    </FormModal>
  );
}
