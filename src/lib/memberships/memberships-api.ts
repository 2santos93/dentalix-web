import { apiFetch, apiFetchText } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import type { ClinicRole } from '@/lib/me/me-api';

// DX-206: planes de la clínica para pacientes (socios). No son un seguro.
type Schemas = components['schemas'];

export type MembershipPlan = Schemas['MembershipPlanDto'];
export type MembershipPlanInput = Schemas['SaveMembershipPlanDto'];
export type MembershipInterval = Schemas['MembershipInterval'];
export type PatientMembership = Schemas['PatientMembershipDto'];
export type MembershipCharge = Schemas['PatientMembershipChargeDto'];
export type MembershipReport = Schemas['MembershipReportDto'];
export type MembershipReportRow = MembershipReport['rows'][number];

/** Límites que también valida la API. */
export const PLAN_NAME_MAX = 80;
export const PLAN_BENEFITS_MAX = 50;
export const PLAN_QUANTITY_MAX = 99;
export const PLAN_TERM_MAX = 60;
export const PLAN_GRACE_MAX = 90;
export const MEMBERSHIP_REASON_MIN = 3;
export const MEMBERSHIP_REASON_MAX = 500;

/** Define los planes, anula cuotas y da bajas anticipadas (como la API). */
export function canManageMembershipPlans(role: ClinicRole | null): boolean {
  return role === 'ADMIN';
}

/** Da de alta y de baja a los pacientes (como la API). */
export function canEnrollMembers(role: ClinicRole | null): boolean {
  return role === 'ADMIN' || role === 'RECEPTION';
}

/** El alta que cuenta hoy: la que no ha terminado. */
export function currentMembership(memberships: readonly PatientMembership[] | null): PatientMembership | null {
  return memberships?.find((m) => m.status !== 'ENDED') ?? null;
}

const id = encodeURIComponent;
const ofPatient = (patientId: string) => `/patients/${id(patientId)}/memberships`;

export function listMembershipPlans(token: string, options: { includeInactive?: boolean } = {}): Promise<MembershipPlan[]> {
  return apiFetch<MembershipPlan[]>(`/membership-plans${options.includeInactive ? '?includeInactive=true' : ''}`, { token });
}

export function createMembershipPlan(token: string, body: MembershipPlanInput): Promise<MembershipPlan> {
  return apiFetch<MembershipPlan>('/membership-plans', { method: 'POST', body, token });
}

export function saveMembershipPlan(token: string, planId: string, body: MembershipPlanInput): Promise<MembershipPlan> {
  return apiFetch<MembershipPlan>(`/membership-plans/${id(planId)}`, { method: 'PUT', body, token });
}

export function listPatientMemberships(token: string, patientId: string): Promise<PatientMembership[]> {
  return apiFetch<PatientMembership[]>(ofPatient(patientId), { token });
}

export function enrollPatient(token: string, patientId: string, planId: string): Promise<PatientMembership> {
  return apiFetch<PatientMembership>(ofPatient(patientId), { method: 'POST', body: { planId }, token });
}

export function endMembership(
  token: string,
  patientId: string,
  membershipId: string,
  body: Schemas['EndPatientMembershipDto'],
): Promise<PatientMembership> {
  return apiFetch<PatientMembership>(`${ofPatient(patientId)}/${id(membershipId)}/end`, { method: 'POST', body, token });
}

export function voidMembershipCharge(
  token: string,
  patientId: string,
  membershipId: string,
  chargeId: string,
  reason: string,
): Promise<PatientMembership> {
  return apiFetch<PatientMembership>(
    `${ofPatient(patientId)}/${id(membershipId)}/charges/${id(chargeId)}/void`,
    { method: 'POST', body: { reason }, token },
  );
}

export function getMembershipReport(token: string, month: string): Promise<MembershipReport> {
  return apiFetch<MembershipReport>(`/reports/memberships?month=${id(month)}`, { token });
}

export function downloadMembershipReportCsv(token: string, month: string): Promise<string> {
  return apiFetchText(`/reports/memberships.csv?month=${id(month)}`, { token });
}
