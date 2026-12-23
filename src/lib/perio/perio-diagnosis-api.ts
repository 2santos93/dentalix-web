import { apiFetch } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';

/** Diagnóstico periodontal asistido (DX-573) de un examen FINAL. */
export type PerioDiagnosis = components['schemas']['PerioDiagnosisDto'];
export type PerioDiagnosisVersion = components['schemas']['PerioDiagnosisVersionDto'];
export type PerioDiagnosisInputs = components['schemas']['PerioDiagnosisInputsDto'];
export type PerioDiagnosisSuggestion = components['schemas']['PerioDiagnosisSuggestionDto'];
export type PerioDiagnosisAnamnesis = components['schemas']['PerioDiagnosisAnamnesisDto'];
export type ConfirmPerioDiagnosisInput = components['schemas']['ConfirmPerioDiagnosisDto'];

/** Los mismos topes que la API. */
export const PERIO_ADDENDUM_REASON_MIN = 10;
export const PERIO_ADDENDUM_REASON_MAX = 500;
export const BONE_LOSS_PERCENT_MAX = 100;
export const TEETH_LOST_MAX = 32;

function diagnosisPath(patientId: string, examId: string): string {
  return `/patients/${encodeURIComponent(patientId)}/perio-exams/${encodeURIComponent(examId)}/diagnosis`;
}

/** `GET .../diagnosis` — el confirmado (si lo hay) y la sugerencia. */
export async function getPerioDiagnosis(token: string, patientId: string, examId: string): Promise<PerioDiagnosis> {
  return apiFetch<PerioDiagnosis>(diagnosisPath(patientId, examId), { token });
}

/** `POST .../diagnosis/suggestion` — la sugerencia con esos datos; no guarda nada. */
export async function suggestPerioDiagnosis(
  token: string,
  patientId: string,
  examId: string,
  inputs: PerioDiagnosisInputs,
): Promise<PerioDiagnosis> {
  return apiFetch<PerioDiagnosis>(`${diagnosisPath(patientId, examId)}/suggestion`, {
    method: 'POST',
    body: { inputs },
    token,
  });
}

/** `POST .../diagnosis` — confirma, o cambia con una adenda. 409 si otra persona guardó antes. */
export async function confirmPerioDiagnosis(
  token: string,
  patientId: string,
  examId: string,
  input: ConfirmPerioDiagnosisInput,
): Promise<PerioDiagnosis> {
  return apiFetch<PerioDiagnosis>(diagnosisPath(patientId, examId), { method: 'POST', body: input, token });
}
