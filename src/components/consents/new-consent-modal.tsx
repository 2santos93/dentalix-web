'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { ApiError } from '@/lib/api/client';
import { apiErrorMessage } from '@/lib/api/error-message';
import {
  CONSENT_PROFESSIONAL_NOT_ELIGIBLE,
  consentProfessionalNotEligibleCopy,
  listConsentTemplates,
  previewPatientConsent,
  signPatientConsent,
  type ConsentPreview,
  type ConsentSignerType,
  type ConsentTemplate,
  type PatientConsent,
  type PreviewPatientConsentInput,
} from '@/lib/consents/consents-api';
import { getSignatureRequestOptions } from '@/lib/signature-requests/signature-requests-api';
import { expectedProceduresWarning } from '@/lib/consents/expected-procedures';
import { planOptionLabel, type SignaturePlanOption } from '@/lib/signature-requests/plan-option-label';
import { useSedeStamp, type SedeStamp } from '@/lib/locations/sede-stamp';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import {
  RELATIONSHIPS,
  RELATIONSHIP_LABELS,
  consentGuardian,
  getPatientResponsibles,
  partyDocument,
  type PatientResponsibles,
  type ResponsibleRelationship,
} from '@/lib/patients/responsible-parties-api';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Callout } from '@/components/ui/callout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { FormField } from '@/components/shared/form-field';
import { SignaturePad } from '@/components/shared/signature-pad';
import { FieldError } from '@/components/errors/field-error';
import { InlineError } from '@/components/errors/inline-error';
import { SectionError } from '@/components/errors/section-error';
import { NativeSelect } from '@/components/ui/native-select';
import { RadioGroup, RadioOption } from '@/components/ui/radio-group';
import { cn } from '@/lib/utils';

const copy = {
  title: 'Nuevo consentimiento',
  steps: ['Plantilla', 'Vista previa', 'Firmas'] as const,
  stepOf: (n: number, total: number) => `Paso ${n} de ${total}`,
  stepsLabel: 'Pasos',
  chooseDescription: 'Elige la plantilla, el plan de tratamiento si aplica y quién firma.',
  previewDescription: 'Lee el documento con el paciente antes de firmar.',
  signDescription: 'El paciente (o su tutor) y el profesional firman en la pantalla.',
  templateLabel: 'Plantilla',
  templatePlaceholder: 'Elige una plantilla',
  templatesError: 'Plantillas no disponibles',
  noTemplates:
    'No hay plantillas activas. Un administrador puede crearlas en Ajustes › Consentimientos.',
  planLabel: 'Plan de tratamiento (opcional)',
  planNone: 'Sin plan asociado',
  planHint: 'Rellena {{tratamiento}} con los procedimientos del plan.',
  plansError: 'Planes no disponibles',
  noPlans: 'Este paciente no tiene planes de tratamiento.',
  plansLoading: 'Cargando planes',
  // DX-354b / DX-421: estado, día de creación (en la zona y el formato de la sede de la pantalla),
  // los primeros procedimientos y el total en la moneda del plan, con el formato de la sede.
  planOption: (plan: SignaturePlanOption, stamp: Pick<SedeStamp, 'date' | 'money'>) =>
    planOptionLabel(plan, { date: (iso) => stamp.date(iso), amount: (amount, currency) => stamp.money(amount, currency) }),
  previewRegion: 'Texto del consentimiento',
  previewError: 'No pudimos preparar la vista previa.',
  signerLegend: '¿Quién firma?',
  signerPatient: 'El paciente',
  signerGuardian: 'Un tutor o representante',
  guardianName: 'Nombre del tutor',
  guardianDocument: 'Documento del tutor',
  // DX-060: el documento identifica al tutor y su relación con el paciente.
  guardianRelationship: 'Relación con el paciente',
  guardianRelationshipPlaceholder: 'Elige la relación',
  guardianClauseHint: 'El documento dirá quién firma en nombre del paciente y su relación con él.',
  patientSignature: 'Firma del paciente',
  guardianSignature: 'Firma del tutor',
  professionalSignature: (name: string) => `Firma del profesional · ${name}`,
  signatureHint: 'Firma con el dedo, el lápiz o el ratón.',
  immutableNote: 'Al firmar, el documento queda guardado tal cual y no se puede editar ni borrar.',
  cancel: 'Cancelar',
  back: 'Atrás',
  next: 'Continuar',
  sign: 'Firmar',
  genericSignError: 'No pudimos guardar el consentimiento. Intenta de nuevo.',
  // DX-203: el tutor sale del responsable del paciente.
  prefilled: (name: string) => `Datos de ${name}, su responsable en la ficha. Corrígelos si firma otra persona.`,
  minorWarning: (age: number) =>
    `El paciente es menor de ${age} años: lo habitual es que firme su responsable.`,
};

/** DX-421: el 400 de profesional no elegible, con su texto; el resto, el de siempre. */
function consentErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.code === CONSENT_PROFESSIONAL_NOT_ELIGIBLE) {
    return consentProfessionalNotEligibleCopy.inClinic;
  }
  return apiErrorMessage(err, fallback);
}

type GuardianPrefill = { name: string; document: string; relationship: ResponsibleRelationship };

/** Nombre, documento y relación del responsable que firmaría como tutor, o null. */
function guardianPrefill(data: PatientResponsibles | null): GuardianPrefill | null {
  const party = data ? consentGuardian(data.parties) : null;
  if (!party) return null;
  return { name: party.fullName, document: partyDocument(party) ?? '', relationship: party.relationship };
}

type Step = 0 | 1 | 2;

interface NewConsentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string;
  patientId: string;
  /** Recibe el consentimiento recién firmado (el modal ya se cerró). */
  onSigned: (consent: PatientConsent) => void;
}

/**
 * «Nuevo consentimiento» (DX-006) en tres pasos dentro del modal: plantilla
 * (+ plan opcional y quién firma) → vista previa con las variables ya
 * resueltas por la API → firmas. DX-060: quién firma va en el primer paso
 * porque cambia el texto: con un tutor, la API abre el documento con la
 * cláusula de representación (nombre, documento y relación con el paciente). Desde la ficha son cuatro acciones: abrir, continuar, continuar,
 * firmar. «Firmar» queda deshabilitado mientras falte una firma (o los datos
 * del tutor); la API vuelve a exigirlo (400).
 *
 * Lo que se firma es exactamente lo que se previsualizó: la firma manda la
 * versión de la plantilla y el instante de la vista previa (`previewedAt`, que
 * fija la fecha del texto, DX-058). Si alguien editó la plantilla entretanto o
 * la vista previa caducó, la API responde 409 y el modal vuelve a la vista
 * previa con el texto nuevo.
 *
 * El padre lo monta con una `key` nueva en cada apertura, así que el estado
 * (incluidas las firmas) nunca sobrevive de un paciente a otro.
 */
export function NewConsentModal({
  open,
  onOpenChange,
  token,
  patientId,
  onSigned,
}: NewConsentModalProps) {
  const [step, setStep] = useState<Step>(0);
  const stamp = useSedeStamp(token);

  const [templates, setTemplates] = useState<ConsentTemplate[] | null>(null);
  const [templatesFailed, setTemplatesFailed] = useState(false);
  const [templatesKey, setTemplatesKey] = useState(0);
  const [plans, setPlans] = useState<SignaturePlanOption[] | null>(null);
  const [plansFailed, setPlansFailed] = useState(false);
  const [plansKey, setPlansKey] = useState(0);
  const [templateId, setTemplateId] = useState('');
  const [planId, setPlanId] = useState('');

  const [preview, setPreview] = useState<ConsentPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState(0);

  const [signerType, setSignerType] = useState<ConsentSignerType>('PATIENT');
  const [guardianName, setGuardianName] = useState('');
  const [guardianDocument, setGuardianDocument] = useState('');
  const [guardianRelationship, setGuardianRelationship] = useState<ResponsibleRelationship | ''>('');
  const [patientSignature, setPatientSignature] = useState<string | null>(null);
  const [professionalSignature, setProfessionalSignature] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [responsibles, setResponsibles] = useState<PatientResponsibles | null>(null);
  const prefill = guardianPrefill(responsibles);
  const minor = responsibles?.minor ?? false;

  // DX-203: responsables del paciente para precargar al tutor. Sin ellos (o si
  // falla), el formulario sigue igual: se escribe a mano.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    getPatientResponsibles(token, patientId)
      .then((data) => {
        if (cancelled) return;
        setResponsibles(data);
        const guardian = guardianPrefill(data);
        if (data.minor) setSignerType('GUARDIAN');
        if (guardian) {
          setGuardianName((v) => v || guardian.name);
          setGuardianDocument((v) => v || guardian.document);
          setGuardianRelationship((v) => v || guardian.relationship);
        }
      })
      .catch(() => {
        /* sin precarga: se escribe a mano */
      });
    return () => {
      cancelled = true;
    };
  }, [open, token, patientId]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listConsentTemplates(token, { active: true })
      .then((data) => {
        if (cancelled) return;
        setTemplates(data);
        setTemplatesFailed(false);
      })
      .catch(() => {
        if (!cancelled) setTemplatesFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, token, templatesKey]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // DX-421: los planes salen de `…/signature-requests/options` (abierto a los
    // cuatro roles): sin cancelar y con procedimientos y total para la etiqueta.
    getSignatureRequestOptions(token, patientId)
      .then((data) => {
        if (cancelled) return;
        setPlans(data.plans.filter((p) => p.status !== 'CANCELLED'));
        setPlansFailed(false);
      })
      .catch(() => {
        if (!cancelled) setPlansFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, token, patientId, plansKey]);

  // Lo que firma el tutor (recortado), igual en la vista previa y en la firma.
  const guardianFields =
    signerType === 'GUARDIAN'
      ? {
          guardianName: guardianName.trim(),
          guardianDocument: guardianDocument.trim(),
          ...(guardianRelationship ? { guardianRelationship } : {}),
        }
      : null;

  // La petición se fija al entrar en la vista previa (goToPreview): la firma
  // manda luego los mismos datos, así que lo firmado es lo que se leyó.
  const [previewRequest, setPreviewRequest] = useState<PreviewPatientConsentInput | null>(null);

  useEffect(() => {
    if (step !== 1 || !previewRequest) return;
    let cancelled = false;
    previewPatientConsent(token, patientId, previewRequest)
      .then((data) => {
        if (cancelled) return;
        setPreview(data);
        setPreviewError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setPreviewError(consentErrorMessage(err, copy.previewError));
      });
    return () => {
      cancelled = true;
    };
  }, [step, token, patientId, previewRequest, previewKey]);

  function goToPreview() {
    setPreviewRequest({
      templateId,
      ...(planId ? { treatmentPlanId: planId } : {}),
      signerType,
      ...(guardianFields ?? {}),
    });
    setPreview(null);
    setPreviewError(null);
    setPreviewKey((k) => k + 1);
    setStep(1);
  }

  // DX-421-bis: la plantilla elegida, si espera procedimientos que el plan no trae.
  const mismatch = plans?.find((p) => p.id === planId)?.mismatchedTemplateIds.includes(templateId)
    ? templates?.find((t) => t.id === templateId)
    : undefined;

  const guardianOk =
    signerType === 'PATIENT' ||
    (guardianName.trim() !== '' && guardianDocument.trim() !== '' && guardianRelationship !== '');
  const canSign = !!preview && !!patientSignature && !!professionalSignature && guardianOk;

  async function sign() {
    if (!preview || !patientSignature || !professionalSignature) return;
    setSubmitting(true);
    setError(null);
    try {
      const consent = await signPatientConsent(token, patientId, {
        templateId: preview.templateId,
        templateVersion: preview.templateVersion,
        // DX-058: fija {{fecha}} a la de la vista previa (lo firmado = lo leído).
        previewedAt: preview.previewedAt,
        ...(planId ? { treatmentPlanId: planId } : {}),
        signerType,
        ...(guardianFields ?? {}),
        patientSignature,
        professionalSignature,
      });
      onOpenChange(false);
      onSigned(consent);
    } catch (err) {
      const message = consentErrorMessage(err, copy.genericSignError);
      setError(message);
      // La plantilla cambió: el paciente tiene que leer el texto nuevo.
      if (err instanceof ApiError && err.status === 409) {
        setPatientSignature(null);
        setProfessionalSignature(null);
        goToPreview();
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (step === 0) {
      if (templateId && guardianOk) goToPreview();
      return;
    }
    if (step === 1) {
      if (preview) {
        setError(null);
        setStep(2);
      }
      return;
    }
    void sign();
  }

  const primaryLabel = step === 2 ? copy.sign : copy.next;
  const primaryDisabled =
    step === 0 ? !templateId || !guardianOk : step === 1 ? !preview : !canSign;
  const description = [copy.chooseDescription, copy.previewDescription, copy.signDescription][step];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Se firma en la pantalla (tableta o teléfono): a pantalla completa bajo `sm`. */}
      <DialogContent fullScreenOnMobile className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>
            <span className="font-medium text-ink">{copy.stepOf(step + 1, 3)}</span> ·{' '}
            {description}
          </DialogDescription>
          <ol aria-label={copy.stepsLabel} className="mt-1 flex gap-2 text-xs">
            {copy.steps.map((label, index) => (
              <li
                key={label}
                aria-current={index === step ? 'step' : undefined}
                className={cn(
                  'flex-1 border-t-2 pt-1',
                  index <= step ? 'border-primary text-ink' : 'border-border text-muted',
                )}
              >
                {label}
              </li>
            ))}
          </ol>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-w-0 flex-col gap-4">
          {error ? <InlineError variant="summary">{error}</InlineError> : null}

          {step === 0 ? (
            <>
              <FormField htmlFor="consent-template" label={copy.templateLabel}>
                {templatesFailed ? (
                  <FieldError
                    label={copy.templatesError}
                    onRetry={() => setTemplatesKey((k) => k + 1)}
                    className="h-10 w-full"
                  />
                ) : templates === null ? (
                  <Skeleton className="h-10 w-full" />
                ) : templates.length === 0 ? (
                  <p role="status" className="text-sm text-muted">
                    {copy.noTemplates}
                  </p>
                ) : (
                  <NativeSelect
                    id="consent-template"
                    value={templateId}
                    onChange={(e) => setTemplateId(e.target.value)}
                    required
                  >
                    <option value="" disabled>
                      {copy.templatePlaceholder}
                    </option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </FormField>
              <FormField
                htmlFor="consent-plan"
                label={copy.planLabel}
                hint={plans !== null && plans.length === 0 ? copy.noPlans : copy.planHint}
              >
                {plansFailed ? (
                  <FieldError
                    label={copy.plansError}
                    onRetry={() => setPlansKey((k) => k + 1)}
                    className="h-10 w-full"
                  />
                ) : plans === null ? (
                  <Skeleton role="status" aria-label={copy.plansLoading} className="h-10 w-full" />
                ) : (
                  <NativeSelect
                    id="consent-plan"
                    value={planId}
                    onChange={(e) => setPlanId(e.target.value)}
                  >
                    <option value="">{copy.planNone}</option>
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {copy.planOption(p, stamp)}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </FormField>
              {mismatch ? (
                <Callout tone="warning" role="status" className="py-2">
                  {expectedProceduresWarning(mismatch.procedures.map((p) => p.name))}
                </Callout>
              ) : null}
              <RadioGroup
                id="consent-signer"
                name="signerType"
                legend={copy.signerLegend}
                value={signerType}
                onValueChange={(next) => {
                  const value = next as typeof signerType;
                  // Las firmas son del paso 3 y se descartan al volver aquí.
                  setSignerType(value);
                  if (value === 'GUARDIAN' && prefill) {
                    setGuardianName((v) => v || prefill.name);
                    setGuardianDocument((v) => v || prefill.document);
                    setGuardianRelationship((v) => v || prefill.relationship);
                  }
                }}
                optionsClassName="gap-1 sm:flex-row sm:gap-6"
              >
                <RadioOption value="PATIENT" label={copy.signerPatient} />
                <RadioOption value="GUARDIAN" label={copy.signerGuardian} />
              </RadioGroup>
              {minor && signerType === 'PATIENT' && responsibles ? (
                <Callout tone="warning" role="status">
                  {copy.minorWarning(responsibles.majorityAge)}
                </Callout>
              ) : null}
              {signerType === 'GUARDIAN' && prefill && guardianName === prefill.name ? (
                <p className="text-xs text-muted">{copy.prefilled(prefill.name)}</p>
              ) : null}
              {signerType === 'GUARDIAN' ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField htmlFor="guardian-name" label={copy.guardianName}>
                    <Input
                      id="guardian-name"
                      value={guardianName}
                      onChange={(e) => setGuardianName(e.target.value)}
                      maxLength={200}
                      autoComplete="off"
                      required
                    />
                  </FormField>
                  <FormField htmlFor="guardian-document" label={copy.guardianDocument}>
                    <Input
                      id="guardian-document"
                      value={guardianDocument}
                      onChange={(e) => setGuardianDocument(e.target.value)}
                      maxLength={60}
                      autoComplete="off"
                      required
                    />
                  </FormField>
                  <FormField
                    htmlFor="guardian-relationship"
                    label={copy.guardianRelationship}
                    hint={copy.guardianClauseHint}
                    className="sm:col-span-2"
                  >
                    <NativeSelect
                      id="guardian-relationship"
                      value={guardianRelationship}
                      onChange={(e) => setGuardianRelationship(e.target.value as ResponsibleRelationship)}
                      required
                    >
                      <option value="" disabled>
                        {copy.guardianRelationshipPlaceholder}
                      </option>
                      {RELATIONSHIPS.map((r) => (
                        <option key={r} value={r}>
                          {RELATIONSHIP_LABELS[r]}
                        </option>
                      ))}
                    </NativeSelect>
                  </FormField>
                </div>
              ) : null}
              <SedeStampNote stamp={stamp} />
            </>
          ) : null}

          {step === 1 ? (
            previewError ? (
              <SectionError
                description={previewError}
                onRetry={() => {
                  setPreviewError(null);
                  setPreviewKey((k) => k + 1);
                }}
              />
            ) : preview ? (
              <section
                aria-label={copy.previewRegion}
                tabIndex={0}
                className="max-h-[50dvh] overflow-y-auto rounded-lg border border-border bg-surface p-4 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-text"
              >
                <h3 className="t-title">{preview.title}</h3>
                <p className="mt-3 whitespace-pre-line text-sm leading-relaxed">{preview.body}</p>
              </section>
            ) : (
              <div role="status" aria-label="Cargando vista previa" className="flex flex-col gap-2">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-24 w-full" />
              </div>
            )
          ) : null}

          {step === 2 && preview ? (
            <>
              <SignaturePad
                key={signerType}
                label={signerType === 'GUARDIAN' ? copy.guardianSignature : copy.patientSignature}
                hint={copy.signatureHint}
                onChange={setPatientSignature}
                disabled={submitting}
              />
              <SignaturePad
                label={copy.professionalSignature(preview.professionalName)}
                hint={copy.signatureHint}
                onChange={setProfessionalSignature}
                disabled={submitting}
              />
              <p className="text-xs text-muted">{copy.immutableNote}</p>
            </>
          ) : null}

          <DialogFooter>
            {step === 0 ? (
              <DialogClose asChild>
                <Button type="button" variant="secondary" disabled={submitting}>
                  {copy.cancel}
                </Button>
              </DialogClose>
            ) : (
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={() => {
                  setError(null);
                  // Las firmas se descartan al salir del paso: el lienzo se
                  // desmonta y una firma invisible nunca debe poder enviarse.
                  setPatientSignature(null);
                  setProfessionalSignature(null);
                  setStep((s) => (s - 1) as Step);
                }}
              >
                {copy.back}
              </Button>
            )}
            <Button type="submit" loading={submitting} disabled={primaryDisabled}>
              {primaryLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
