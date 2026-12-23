'use client';
import * as React from 'react';
import { useEffect, useId, useMemo, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import {
  getImplantCatalog,
  IMPLANT_KIND_LABELS,
  IMPLANT_KINDS,
  IMPLANT_LOADING_LABELS,
  IMPLANT_LOADING_PROTOCOLS,
  registerImplant,
  type ImplantCatalogEntry,
  type ImplantKind,
  type ImplantLoadingProtocol,
  type PatientImplant,
} from '@/lib/implants/implants-api';
import { FormModal } from '@/components/shared/form-modal';
import { FormField } from '@/components/shared/form-field';
import { DateField } from '@/components/ui/date-field';
import { SedeConfigError } from '@/components/locations/sede-config-error';
import { readyTimeZone, sedeToday, useSedeTimeZone } from '@/lib/locations/use-sede-time-zone';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';

const copy = {
  title: 'Registrar implante',
  description:
    'Copia los datos de la etiqueta del envase. Una vez guardado no se edita: si hay un error, se anula con motivo y se registra de nuevo.',
  tooth: 'Diente (FDI)',
  toothHint: 'Por ejemplo 36. Permanentes 11–48 o temporales 51–85.',
  kind: 'Tipo de componente',
  manufacturer: 'Fabricante',
  system: 'Marca o sistema',
  reference: 'Referencia (REF)',
  lot: 'Lote',
  udi: 'UDI (opcional)',
  diameter: 'Diámetro (mm)',
  length: 'Longitud (mm)',
  torque: 'Torque de inserción (Ncm, opcional)',
  protocol: 'Carga prevista (opcional)',
  protocolUnset: 'Sin indicar',
  invalidTorque: 'El torque se escribe en Ncm, solo con números (por ejemplo 35).',
  sanitaryRegistration: 'Registro sanitario o certificación del producto',
  placedOn: 'Fecha de colocación',
  notes: 'Notas (opcional)',
  planItemNote: 'Se registra contra el ítem del plan desde el que lo abriste.',
  submit: 'Registrar implante',
  genericError: 'No pudimos registrar el implante. Intenta de nuevo.',
  requiredMissing: 'Completa diente, fabricante, referencia y lote.',
  invalidSize: 'El diámetro y la longitud se escriben en mm, solo con números (por ejemplo 4,1).',
};

interface RegisterImplantModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  patientId: string;
  /** Diente con el que abrir (acceso directo desde el odontograma o el plan). */
  initialTooth?: string | null;
  /** Ítem del plan que se ejecuta (acceso directo desde el plan). */
  treatmentPlanItemId?: string | null;
  onRegistered: (implant: PatientImplant) => void;
}

/** Vacío → `undefined`; texto que no es un número → `null` (no se envía). */
function parseNumber(text: string): number | undefined | null {
  const normalized = text.trim().replace(',', '.');
  if (normalized === '') return undefined;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

function textOrUndefined(text: string): string | undefined {
  return text.trim() === '' ? undefined : text.trim();
}

/**
 * Formulario «Registrar implante» (DX-191). El autocompletar de fabricantes y
 * sistemas sale de lo que la clínica ya registró; si no carga, los campos
 * siguen siendo de texto libre (las sugerencias son una ayuda, no un dato).
 * Los errores de validación del servidor (en español) se muestran arriba.
 */
export function RegisterImplantModal({
  open,
  onOpenChange,
  token,
  patientId,
  initialTooth,
  treatmentPlanItemId,
  onRegistered,
}: RegisterImplantModalProps) {
  const ids = useId();
  const [tooth, setTooth] = useState(initialTooth ?? '');
  const [kind, setKind] = useState<ImplantKind>('IMPLANT');
  const [manufacturer, setManufacturer] = useState('');
  const [system, setSystem] = useState('');
  const [reference, setReference] = useState('');
  const [lot, setLot] = useState('');
  const [udi, setUdi] = useState('');
  const [diameter, setDiameter] = useState('');
  const [length, setLength] = useState('');
  const [torque, setTorque] = useState('');
  const [protocol, setProtocol] = useState<ImplantLoadingProtocol | ''>('');
  const [sanitaryRegistration, setSanitaryRegistration] = useState('');
  // DX-354b (E9): «hoy» es el de la sede de la pantalla, no el del navegador. `null` = sin tocar: se muestra y se envía el de la sede.
  const zone = useSedeTimeZone(token);
  const timeZone = readyTimeZone(zone);
  const today = timeZone ? sedeToday(timeZone) : null;
  const [pickedOn, setPickedOn] = useState<string | null>(null);
  const placedOn = pickedOn ?? today ?? '';
  const [notes, setNotes] = useState('');
  const [catalog, setCatalog] = useState<ImplantCatalogEntry[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    getImplantCatalog(token)
      .then((entries) => {
        if (!cancelled) setCatalog(entries);
      })
      // Sin sugerencias el formulario funciona igual: no hay nada que reintentar.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, token]);

  const systems = useMemo(
    () =>
      catalog.find((c) => c.manufacturer.toLowerCase() === manufacturer.trim().toLowerCase())
        ?.systems ?? [],
    [catalog, manufacturer],
  );

  const missingRequired =
    tooth.trim() === '' || manufacturer.trim() === '' || reference.trim() === '' || lot.trim() === '';

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (missingRequired) {
      setError(copy.requiredMissing);
      return;
    }
    // Una medida mal escrita no se descarta en silencio: es la ficha del
    // implante que se busca cuando el fabricante retira un lote.
    const diameterMm = parseNumber(diameter);
    const lengthMm = parseNumber(length);
    if (diameterMm === null || lengthMm === null) {
      setError(copy.invalidSize);
      return;
    }
    // El torque y la carga son del implante: en un pilar o un injerto no se piden ni se envían.
    const isImplant = kind === 'IMPLANT';
    const insertionTorqueNcm = isImplant ? parseNumber(torque) : undefined;
    if (insertionTorqueNcm === null) {
      setError(copy.invalidTorque);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await registerImplant(token, patientId, {
        toothNumber: tooth.trim(),
        kind,
        manufacturer: manufacturer.trim(),
        system: textOrUndefined(system),
        reference: reference.trim(),
        lot: lot.trim(),
        udi: textOrUndefined(udi),
        diameterMm,
        lengthMm,
        insertionTorqueNcm,
        loadingProtocol: isImplant && protocol !== '' ? protocol : undefined,
        sanitaryRegistration: textOrUndefined(sanitaryRegistration),
        notes: textOrUndefined(notes),
        placedOn,
        treatmentPlanItemId: treatmentPlanItemId ?? undefined,
      });
      onOpenChange(false);
      onRegistered(created);
    } catch (err) {
      setError(apiErrorMessage(err, copy.genericError));
    } finally {
      setSubmitting(false);
    }
  }

  const id = (name: string) => `${ids}-${name}`;

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={copy.title}
      description={copy.description}
      onSubmit={handleSubmit}
      submitLabel={copy.submit}
      submitting={submitting}
      submitDisabled={placedOn === ''}
      error={error}
      size="lg"
    >
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <FormField htmlFor={id('tooth')} label={copy.tooth} hint={copy.toothHint}>
          <Input
            id={id('tooth')}
            inputMode="numeric"
            autoComplete="off"
            maxLength={2}
            required
            value={tooth}
            onChange={(e) => setTooth(e.target.value)}
            className="t-data"
          />
        </FormField>
        <FormField htmlFor={id('kind')} label={copy.kind}>
          <NativeSelect
            id={id('kind')}
            value={kind}
            onChange={(e) => setKind(e.target.value as ImplantKind)}
          >
            {IMPLANT_KINDS.map((value) => (
              <option key={value} value={value}>
                {IMPLANT_KIND_LABELS[value]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField htmlFor={id('manufacturer')} label={copy.manufacturer}>
          <Input
            id={id('manufacturer')}
            list={id('manufacturers')}
            autoComplete="off"
            maxLength={120}
            required
            value={manufacturer}
            onChange={(e) => setManufacturer(e.target.value)}
          />
          <datalist id={id('manufacturers')}>
            {catalog.map((c) => (
              <option key={c.manufacturer} value={c.manufacturer} />
            ))}
          </datalist>
        </FormField>
        <FormField htmlFor={id('system')} label={copy.system}>
          <Input
            id={id('system')}
            list={id('systems')}
            autoComplete="off"
            maxLength={120}
            value={system}
            onChange={(e) => setSystem(e.target.value)}
          />
          <datalist id={id('systems')}>
            {systems.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </FormField>
        <FormField htmlFor={id('reference')} label={copy.reference}>
          <Input
            id={id('reference')}
            autoComplete="off"
            maxLength={80}
            required
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            className="t-data"
          />
        </FormField>
        <FormField htmlFor={id('lot')} label={copy.lot}>
          <Input
            id={id('lot')}
            autoComplete="off"
            maxLength={80}
            required
            value={lot}
            onChange={(e) => setLot(e.target.value)}
            className="t-data"
          />
        </FormField>
        <FormField htmlFor={id('diameter')} label={copy.diameter}>
          <Input
            id={id('diameter')}
            inputMode="decimal"
            autoComplete="off"
            value={diameter}
            onChange={(e) => setDiameter(e.target.value)}
            className="t-data"
          />
        </FormField>
        <FormField htmlFor={id('length')} label={copy.length}>
          <Input
            id={id('length')}
            inputMode="decimal"
            autoComplete="off"
            value={length}
            onChange={(e) => setLength(e.target.value)}
            className="t-data"
          />
        </FormField>
        {kind === 'IMPLANT' ? (
          <>
            <FormField htmlFor={id('torque')} label={copy.torque}>
              <Input
                id={id('torque')}
                inputMode="decimal"
                autoComplete="off"
                value={torque}
                onChange={(e) => setTorque(e.target.value)}
                className="t-data"
              />
            </FormField>
            <FormField htmlFor={id('protocol')} label={copy.protocol}>
              <NativeSelect
                id={id('protocol')}
                value={protocol}
                onChange={(e) => setProtocol(e.target.value as ImplantLoadingProtocol | '')}
              >
                <option value="">{copy.protocolUnset}</option>
                {IMPLANT_LOADING_PROTOCOLS.map((value) => (
                  <option key={value} value={value}>
                    {IMPLANT_LOADING_LABELS[value]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </>
        ) : null}
        <FormField htmlFor={id('sanitary')} label={copy.sanitaryRegistration}>
          <Input
            id={id('sanitary')}
            autoComplete="off"
            maxLength={80}
            value={sanitaryRegistration}
            onChange={(e) => setSanitaryRegistration(e.target.value)}
          />
        </FormField>
        <FormField htmlFor={id('placed-on')} label={copy.placedOn}>
          {zone.status === 'error' ? (
            // Sin la zona de la sede no hay «hoy» con el que topar la fecha: el campo se sustituye por su error (escalón 2).
            <SedeConfigError kind="timeZone" variant="field" retryId={id('placed-on')} onRetry={zone.retry} />
          ) : (
            <DateField
              id={id('placed-on')}
              max={today ?? undefined}
              required
              disabled={today === null}
              value={placedOn || null}
              onChange={(value) => setPickedOn(value ?? '')}
            />
          )}
        </FormField>
        <FormField htmlFor={id('udi')} label={copy.udi} className="sm:col-span-2">
          <Input
            id={id('udi')}
            autoComplete="off"
            maxLength={255}
            value={udi}
            onChange={(e) => setUdi(e.target.value)}
            className="t-data"
          />
        </FormField>
        <FormField htmlFor={id('notes')} label={copy.notes} className="sm:col-span-2">
          <Textarea
            id={id('notes')}
            rows={2}
            autoGrow
            maxLength={1000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </FormField>
      </div>
      {treatmentPlanItemId ? <p className="t-caption text-muted">{copy.planItemNote}</p> : null}
    </FormModal>
  );
}
