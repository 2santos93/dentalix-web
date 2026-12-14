'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import {
  updatePatient,
  type Patient,
  type UpdatePatientInput,
} from '@/lib/patients/patients-api';
import { FormModal } from '@/components/shared/form-modal';
import { FormField, fieldErrorId } from '@/components/shared/form-field';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { DateField } from '@/components/ui/date-field';
import {
  DOC_TYPES,
  docTypeOptionLabel,
  normalizeDocTypeLabel,
  type ClinicDocumentTypeNames,
} from '@/lib/patients/doc-type';
import { DocTypeLabelField, docTypeLabelFieldError } from './doc-type-label-field';
import { isEmailAddress } from '@/lib/format/email';
import { useDateLocale } from '@/components/ui/date-locale';
import { sedeTodayOrNull } from '@/lib/locations/use-sede-time-zone';
import { isWhatsappMobileError } from '@/lib/patients/communication-api';
import {
  acquisitionPayload,
  getPatientAcquisition,
  referredByNameTooLong,
  type AcquisitionDraft,
} from '@/lib/patients/patient-sources-api';
import { AcquisitionFields, acquisitionFieldsCopy, sourceKindOf, usePatientSources } from './acquisition-fields';

// Copy as constants (i18n-ready) — es first.
const copy = {
  title: 'Editar paciente',
  description: 'Corrige o completa los datos del paciente.',
  submit: 'Guardar',
  submitting: 'Guardando…',
  genericError: 'No pudimos guardar los cambios. Intenta de nuevo.',
  identification: 'Identificación',
  contact: 'Contacto',
  emergency: 'Emergencia',
  administrative: 'Administrativo',
  // DX-172.
  acquisition: 'Origen',
  referrerLoading: 'Cargando…',
  referrerUnknown: 'Paciente de la clínica',
  docType: 'Tipo de documento',
  sex: 'Sexo',
  firstNameMissing: 'Escribe el nombre del paciente.',
  lastNameMissing: 'Escribe el apellido del paciente.',
  emailInvalid: 'Revisa el correo electrónico: le falta algo (p. ej. nombre@dominio.com).',
};

const SEXES: { value: Patient['sex']; label: string }[] = [
  { value: 'M', label: 'Masculino' },
  { value: 'F', label: 'Femenino' },
  { value: 'OTHER', label: 'Otro' },
  { value: 'UNSPECIFIED', label: 'Sin especificar' },
];

/** Campos de texto editables. El consentimiento NO está: es un hecho fechado. */
/**
 * Columnas `NOT NULL`: un vaciado se OMITE, nunca viaja como `null`. El
 * backend hoy responde 400 si igual llegara (ver `@NotNullable()` en
 * `UpdatePatientDto`), y el formulario lo frena antes junto al campo —
 * pero el tipo es la primera de las tres barreras.
 */
type RequiredTextKey = 'firstName' | 'lastName';

/** Columnas nullable: vaciarlas manda `null`, que es lo que borra el dato. */
type NullableTextKey =
  | 'docNumber' | 'birthDate' | 'phone' | 'email' | 'address' | 'notes'
  | 'emergencyContactName' | 'emergencyContactRelationship'
  | 'emergencyContactPhone'
  | 'occupation' | 'maritalStatus' | 'physicianName'
  | 'physicianPhone';

type TextKey = RequiredTextKey | NullableTextKey;

interface TextFieldBase {
  label: string;
  type?: 'text' | 'date' | 'email' | 'tel';
}

/**
 * Unión discriminada por `required`: es lo que deja a TypeScript verificar la
 * regla de arriba en vez de confiar en un `if`. Sin esto, `buildPatch` tenía
 * que castear su resultado y el compilador no podía impedir que un `null`
 * saliera hacia una columna `NOT NULL`.
 */
type TextFieldSpec =
  | (TextFieldBase & { key: RequiredTextKey; required: true })
  | (TextFieldBase & { key: NullableTextKey; required?: false });

const GROUPS: { title: string; fields: TextFieldSpec[] }[] = [
  {
    title: copy.identification,
    fields: [
      { key: 'firstName', label: 'Nombre', required: true },
      { key: 'lastName', label: 'Apellido', required: true },
      { key: 'docNumber', label: 'Número de documento' },
      { key: 'birthDate', label: 'Fecha de nacimiento', type: 'date' },
    ],
  },
  {
    title: copy.contact,
    fields: [
      { key: 'phone', label: 'Teléfono', type: 'tel' },
      { key: 'email', label: 'Correo electrónico', type: 'email' },
      { key: 'address', label: 'Dirección' },
      { key: 'notes', label: 'Notas' },
    ],
  },
  {
    title: copy.emergency,
    fields: [
      { key: 'emergencyContactName', label: 'Contacto de emergencia' },
      { key: 'emergencyContactRelationship', label: 'Parentesco' },
      { key: 'emergencyContactPhone', label: 'Teléfono de emergencia', type: 'tel' },
    ],
  },
  {
    title: copy.administrative,
    fields: [
      { key: 'occupation', label: 'Ocupación' },
      { key: 'maritalStatus', label: 'Estado civil' },
      { key: 'physicianName', label: 'Médico tratante' },
      { key: 'physicianPhone', label: 'Teléfono del médico', type: 'tel' },
    ],
  },
];

type TextState = Record<TextKey, string>;

/** `birthDate` llega ISO completo y el `DateField` quiere YYYY-MM-DD. */
function textStateFrom(patient: Patient): TextState {
  const state = {} as TextState;
  for (const group of GROUPS) {
    for (const f of group.fields) {
      const raw = patient[f.key];
      state[f.key] =
        f.type === 'date' && raw ? String(raw).slice(0, 10) : ((raw as string | null) ?? '');
    }
  }
  return state;
}

interface PatientEditModalProps {
  open: boolean;
  patient: Patient;
  token: string;
  onOpenChange: (open: boolean) => void;
  onSaved: (patient: Patient) => void;
  /**
   * Nombres locales de la clínica para las opciones del tipo. Los pide la
   * página de la ficha una vez (el modal está siempre montado); `{}` = genéricos.
   */
  docTypeNames?: ClinicDocumentTypeNames;
}

/** DX-172: la captación guardada (el nombre del referente llega aparte). */
function acquisitionFrom(patient: Patient): AcquisitionDraft {
  return {
    sourceId: patient.sourceId ?? null,
    referredBy: patient.referredByPatientId ? { id: patient.referredByPatientId, fullName: '' } : null,
    referredByName: patient.referredByName ?? '',
  };
}

/** Tipo con el que se siembra el select: el de la ficha. */
function seededDocType(patient: Patient): Patient['docType'] {
  return patient.docType;
}

/**
 * Edición del paciente sobre `PATCH /patients/:id`. NO reusa `PatientForm`:
 * ese es de alta (llama a `createPatient` y cubre sólo los 12 básicos).
 * Es el primer lugar de la app donde se pueden cargar los administrativos.
 */
export function PatientEditModal({
  open,
  patient,
  token,
  onOpenChange,
  onSaved,
  docTypeNames = {},
}: PatientEditModalProps) {
  const [text, setText] = useState<TextState>(() => textStateFrom(patient));
  const [docType, setDocType] = useState<Patient['docType']>(() => seededDocType(patient));
  const [docTypeLabel, setDocTypeLabel] = useState(patient.docTypeLabel ?? '');
  const [docTypeLabelError, setDocTypeLabelError] = useState<string | null>(null);
  const docTypeLabelRef = React.useRef<HTMLInputElement>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  // Nombre y apellido no se vacían: el formulario lo dice junto al campo (el
  // modal no deja que el `required` nativo se adelante, ver FormModal).
  const [nameErrors, setNameErrors] = useState<Partial<Record<RequiredTextKey, string>>>({});
  const emailRef = React.useRef<HTMLInputElement>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const phoneRef = React.useRef<HTMLInputElement>(null);
  const [sex, setSex] = useState<Patient['sex']>(patient.sex);
  // DX-336-bis: la edad junto a la fecha de nacimiento se cuenta con el «hoy» de la zona de la sede (la del
  // proveedor de fechas de la app); sin ella, sin edad: nunca el día del navegador.
  const ageToday = sedeTodayOrNull(useDateLocale().timeZone ?? null);
  // DX-172: «¿Cómo nos conoció?». El catálogo y el nombre del referente se
  // piden al abrir (el modal está siempre montado en la ficha).
  const patientSources = usePatientSources(token, open);
  const [acquisition, setAcquisition] = useState<AcquisitionDraft>(() => acquisitionFrom(patient));
  const [referrerName, setReferrerName] = useState<{ id: string; fullName: string | null } | null>(null);
  const [referredByNameError, setReferredByNameError] = useState<string | null>(null);
  const referredByNameRef = React.useRef<HTMLInputElement>(null);
  const storedReferrerId = patient.referredByPatientId ?? null;
  useEffect(() => {
    if (!open || !storedReferrerId) return;
    let alive = true;
    getPatientAcquisition(token, patient.id).then(
      (a) => {
        if (alive) setReferrerName({ id: storedReferrerId, fullName: a.referredByPatient?.fullName ?? null });
      },
      () => {
        if (alive) setReferrerName({ id: storedReferrerId, fullName: null });
      },
    );
    return () => {
      alive = false;
    };
  }, [open, token, patient.id, storedReferrerId]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seededPatient, setSeededPatient] = useState(patient);
  // Recuerda si `open` era true en el render anterior, para detectar la
  // transición false→true (reabrir) sin un efecto — mismo patrón de React
  // que `seededPatient` ("store information from previous renders").
  const [wasOpen, setWasOpen] = useState(open);

  // Re-sembrar al cambiar de paciente (reabrir con otro, o con el mismo tras
  // guardar) o al reabrir el modal con el mismo paciente — así una edición
  // cancelada (Cancelar cierra pero no desmonta este componente) no
  // sobrevive a un cierre. Se ajusta durante el render — no en un efecto —
  // siguiendo el patrón de React para "adjust state when a prop changes";
  // un `useEffect` aquí dispara `react-hooks/set-state-in-effect`.
  if (patient !== seededPatient || (open && !wasOpen)) {
    setSeededPatient(patient);
    setText(textStateFrom(patient));
    setDocType(seededDocType(patient));
    setDocTypeLabel(patient.docTypeLabel ?? '');
    setDocTypeLabelError(null);
    setEmailError(null);
    setPhoneError(null);
    setSex(patient.sex);
    setAcquisition(acquisitionFrom(patient));
    setReferredByNameError(null);
    setError(null);
  }
  if (open !== wasOpen) {
    setWasOpen(open);
  }

  /**
   * Sólo viaja lo que cambió respecto a `seededPatient`: sin diff, cada
   * guardado reescribía los 20 campos con el snapshot cargado al abrir la
   * página, así que el segundo de dos editores en paralelo revertía en
   * silencio los campos que el primero acababa de corregir (y bumpeaba
   * `updatedAt` aunque no hubiera cambios reales).
   *
   * - sin cambios → se omite
   * - cambiado a un valor → se manda el valor
   * - vaciado → se manda `null`, excepto para `birthDate` y los campos
   *   `required` (`firstName`/`lastName`: `NOT NULL` en el schema), que se
   *   omiten en vez de "borrarse" — ver el comentario en `TextFieldSpec`.
   */
  /**
   * Sólo viaja lo que cambió: omitido = no se toca, con valor = se escribe,
   * vaciado = `null` (borra el dato). Ya no hace falta castear el resultado:
   * `UpdatePatientDto` declara qué campos aceptan `null`, así que el
   * compilador rechaza mandarlo a una columna `NOT NULL`.
   */
  function buildPatch(): UpdatePatientInput {
    const seededText = textStateFrom(seededPatient);
    const patch: UpdatePatientInput = {};
    if (docType !== seededDocType(seededPatient)) patch.docType = docType;
    // R7: viaja solo si cambió; vaciada = null (borra la etiqueta).
    const label = normalizeDocTypeLabel(docTypeLabel);
    if (label !== (seededPatient.docTypeLabel ?? null)) patch.docTypeLabel = label;
    if (sex !== seededPatient.sex) patch.sex = sex;
    // DX-172: si cambió algo de la captación, viajan los tres campos (lo que
    // no encaja con el tipo de la fuente, a null).
    const acquired = acquisitionPayload(acquisition, sourceKindOf(patientSources, acquisition.sourceId));
    const stored = {
      sourceId: seededPatient.sourceId ?? null,
      referredByPatientId: seededPatient.referredByPatientId ?? null,
      referredByName: seededPatient.referredByName ?? null,
    };
    if (
      acquired.sourceId !== stored.sourceId ||
      acquired.referredByPatientId !== stored.referredByPatientId ||
      acquired.referredByName !== stored.referredByName
    ) {
      Object.assign(patch, acquired);
    }
    for (const group of GROUPS) {
      for (const f of group.fields) {
        const value = text[f.key].trim();
        if (value === seededText[f.key]) continue;
        if (f.required) {
          if (value) patch[f.key] = value;
        } else {
          patch[f.key] = value || null;
        }
      }
    }
    return patch;
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setPhoneError(null);
    const missing: Partial<Record<RequiredTextKey, string>> = {};
    if (!text.firstName.trim()) missing.firstName = copy.firstNameMissing;
    if (!text.lastName.trim()) missing.lastName = copy.lastNameMissing;
    setNameErrors(missing);
    const firstMissing = (['firstName', 'lastName'] as const).find((k) => missing[k]);
    if (firstMissing) {
      document.getElementById(`pe-${firstMissing}`)?.focus();
      return;
    }
    // La regla de `@IsEmail()` de la API (el navegador acepta «ana@x»). Solo
    // si cambió: un email guardado no viaja y no hay que frenar por él.
    const email = text.email.trim();
    const emailChanged = email !== textStateFrom(seededPatient).email;
    if (emailChanged && email && !isEmailAddress(email)) {
      setEmailError(copy.emailInvalid);
      emailRef.current?.focus();
      return;
    }
    if (
      sourceKindOf(patientSources, acquisition.sourceId) === 'EXTERNAL_PROFESSIONAL' &&
      referredByNameTooLong(acquisition.referredByName)
    ) {
      setReferredByNameError(acquisitionFieldsCopy.nameTooLong);
      referredByNameRef.current?.focus();
      return;
    }
    const labelError = docTypeLabelFieldError(docTypeLabel);
    if (labelError) {
      setDocTypeLabelError(labelError);
      docTypeLabelRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      const saved = await updatePatient(token, patient.id, buildPatch());
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      const text = apiErrorMessage(err, copy.genericError);
      // Con WhatsApp como canal el teléfono tiene que leerse como móvil: el
      // mensaje dice cómo escribirlo, así que va junto a «Teléfono».
      if (isWhatsappMobileError(err)) {
        setPhoneError(text);
        phoneRef.current?.focus();
      } else {
        setError(text);
      }
    } finally {
      setSaving(false);
    }
  }

  /** El referente guardado se siembra sin nombre: se completa al llegar `GET …/acquisition`. */
  function referrerShown(referredBy: AcquisitionDraft['referredBy']): AcquisitionDraft['referredBy'] {
    if (!referredBy || referredBy.fullName) return referredBy;
    if (referrerName?.id !== referredBy.id) return { ...referredBy, fullName: copy.referrerLoading };
    return { ...referredBy, fullName: referrerName.fullName ?? copy.referrerUnknown };
  }

  function textField(f: TextFieldSpec) {
    const id = `pe-${f.key}`;
    const error =
      f.key === 'email'
        ? emailError
        : f.key === 'phone'
          ? phoneError
          : f.key === 'firstName' || f.key === 'lastName'
            ? (nameErrors[f.key] ?? null)
            : null;
    if (f.type === 'date') {
      return (
        <FormField key={f.key} htmlFor={id} label={f.label}>
          <DateField
            id={id}
            value={text[f.key] || null}
            onChange={(value) => setText((prev) => ({ ...prev, [f.key]: value ?? '' }))}
            ageToday={f.key === 'birthDate' ? ageToday : undefined}
          />
        </FormField>
      );
    }
    return (
      <FormField key={f.key} htmlFor={id} label={f.label} error={error}>
        <Input
          ref={f.key === 'email' ? emailRef : f.key === 'phone' ? phoneRef : undefined}
          id={id}
          type={f.type ?? 'text'}
          value={text[f.key]}
          required={f.required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? fieldErrorId(id) : undefined}
          onChange={(e) => {
            setText((prev) => ({ ...prev, [f.key]: e.target.value }));
            if (f.key === 'email') setEmailError(null);
            if (f.key === 'phone') setPhoneError(null);
            if (f.key === 'firstName' || f.key === 'lastName') setNameErrors((prev) => ({ ...prev, [f.key]: undefined }));
          }}
        />
      </FormField>
    );
  }

  return (
    <FormModal
      open={open}
      onOpenChange={onOpenChange}
      title={copy.title}
      description={copy.description}
      onSubmit={handleSubmit}
      ownValidation
      submitLabel={saving ? copy.submitting : copy.submit}
      submitting={saving}
      error={error}
      size="lg"
    >
      <div className="flex flex-col gap-6">
        {GROUPS.map((group) => (
          <section key={group.title} className="flex flex-col gap-3">
            <h3 className="t-label text-muted">{group.title}</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              {group.title === copy.identification ? (
                <>
                  {group.fields.filter((f) => f.key === 'firstName' || f.key === 'lastName').map(textField)}
                  {/* El tipo junto a su número, y su nombre libre debajo (R7). */}
                  <FormField htmlFor="pe-doc-type" label={copy.docType}>
                    <NativeSelect
                      id="pe-doc-type"
                      value={docType}
                      onChange={(e) => {
                        const next = e.target.value as Patient['docType'];
                        setDocType(next);
                        // La etiqueta de un tipo no vale para otro (R7); volver
                        // al tipo guardado recupera la suya, no la borra.
                        setDocTypeLabel(
                          next === seededDocType(seededPatient) ? (seededPatient.docTypeLabel ?? '') : '',
                        );
                        setDocTypeLabelError(null);
                      }}
                    >
                      {DOC_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {docTypeOptionLabel(t, docTypeNames)}
                        </option>
                      ))}
                    </NativeSelect>
                  </FormField>
                  {group.fields.filter((f) => f.key === 'docNumber').map(textField)}
                  <DocTypeLabelField
                    id="pe-docTypeLabel"
                    inputRef={docTypeLabelRef}
                    value={docTypeLabel}
                    onChange={(value) => {
                      setDocTypeLabel(value);
                      setDocTypeLabelError(null);
                    }}
                    error={docTypeLabelError}
                    className="sm:col-span-2"
                  />
                  {group.fields.filter((f) => f.key === 'birthDate').map(textField)}
                  <FormField htmlFor="pe-sex" label={copy.sex}>
                    <NativeSelect
                      id="pe-sex"
                      value={sex}
                      onChange={(e) => setSex(e.target.value as Patient['sex'])}
                    >
                      {SEXES.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </FormField>
                </>
              ) : (
                group.fields.map(textField)
              )}
            </div>
          </section>
        ))}
        <section className="flex flex-col gap-3">
          <h3 className="t-label text-muted">{copy.acquisition}</h3>
          <AcquisitionFields
            idPrefix="pe"
            token={token}
            sources={patientSources}
            value={{ ...acquisition, referredBy: referrerShown(acquisition.referredBy) }}
            onChange={(next) => {
              // El mismo referente sigue sin nombre propio (lo pone `referrerShown`).
              const same = next.referredBy && next.referredBy.id === acquisition.referredBy?.id;
              setAcquisition(same ? { ...next, referredBy: acquisition.referredBy } : next);
              setReferredByNameError(null);
            }}
            storedSourceId={seededPatient.sourceId ?? null}
            patientId={patient.id}
            nameError={referredByNameError}
            nameRef={referredByNameRef}
          />
        </section>
      </div>
    </FormModal>
  );
}
