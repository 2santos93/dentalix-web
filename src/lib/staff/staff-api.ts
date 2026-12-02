import { apiFetch, apiFetchOrNull } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';

// `ClinicRole` isn't exposed as its own named schema component (it only shows
// up inline wherever a DTO references it) — re-declare the literal union here
// mirroring `dentalix-api`'s Prisma `ClinicRole` enum, same convention as
// `src/lib/appointments/staff-api.ts`. Keep in sync if it changes.
export type ClinicRole = 'DENTIST' | 'ASSISTANT' | 'RECEPTION' | 'ADMIN';

type StaffMemberDto = components['schemas']['StaffMemberDto'];

/**
 * Fila de `GET /staff` (`StaffMemberDto`). El DTO marca `locationIds` como
 * opcional porque el `PATCH` no lo devuelve, pero `GET /staff` lo manda
 * siempre (DX-089): `null` = todas las sedes (y siempre `null` en un ADMIN).
 * `professionalLicense` y `professionalSpecialty` solo llegan en el perfil y en
 * el `PATCH`.
 */
export type StaffMember = Omit<
  StaffMemberDto,
  'professionalLicense' | 'professionalSpecialty' | 'locationIds'
> & {
  locationIds: string[] | null;
};

export interface UpdateStaffInput {
  /**
   * SEC-015: nombre visible SOLO en esta clínica; `null` lo borra y vuelve a
   * verse el de su cuenta. El nombre de la cuenta solo lo cambia su dueño en
   * «Mi cuenta» (`PATCH /me`); la API ya no lo toca desde aquí.
   */
  displayName?: string | null;
  role?: ClinicRole;
  /** Nº de registro profesional (DX-013); `''` lo borra. */
  professionalLicense?: string;
  /** Especialidad del profesional, que la receta imprime bajo su nombre (DX-324); `''` la borra. */
  professionalSpecialty?: string;
}

export async function listStaff(token: string): Promise<StaffMember[]> {
  return apiFetch<StaffMember[]>('/staff', {
    token,
  });
}

/**
 * `PATCH /staff/:userId` — update `displayName` (SEC-015, solo esta clínica),
 * `role`, `professionalLicense` and/or `professionalSpecialty`. La respuesta
 * trae `fullName` ya efectivo (el visible o, si no hay, el de la cuenta).
 */
export async function updateStaff(
  token: string,
  userId: string,
  patch: UpdateStaffInput,
): Promise<StaffMemberDto> {
  return apiFetch<StaffMemberDto>(`/staff/${userId}`, {
    method: 'PATCH',
    body: patch,
    token,
  });
}

/**
 * `DELETE /staff/:userId` — soft-deactivates the staff member. The backend
 * returns `204` with an EMPTY body on success, which `apiFetch`'s
 * `res.json()` would throw on (same situation as `GET
 * /patients/:id/medical-history`, see `client.ts`'s `apiFetchOrNull` doc
 * comment) — use `apiFetchOrNull` and discard the (always-null) result.
 * Returns 409 if you try to deactivate the last admin or yourself; that
 * throws `ApiError` same as any other non-ok response, and the caller
 * shows it in Spanish via `apiErrorMessage` (with a 409 override).
 */
export async function deactivateStaff(token: string, userId: string): Promise<void> {
  await apiFetchOrNull<null>(`/staff/${userId}`, {
    method: 'DELETE',
    token,
  });
}

// ---------------------------------------------------------------------------
// Directorio: la pantalla de gestión de Personal
// ---------------------------------------------------------------------------

/**
 * `GET /staff` sigue devolviendo la lista COMPLETA sin paginar porque alimenta
 * selectores (profesional de una cita, filtro de la agenda, dashboard). El
 * directorio de abajo es lo contrario: una página filtrada que mezcla miembros
 * e invitaciones para la pantalla de gestión. Son dos necesidades distintas y
 * por eso son dos endpoints.
 */
export type StaffDirectoryStatus = 'ACTIVE' | 'INACTIVE' | 'PENDING';

export interface StaffDirectoryEntry {
  /** `MEMBER` tiene perfil que abrir; `INVITATION` solo se reenvía o revoca. */
  kind: 'MEMBER' | 'INVITATION';
  /** `userId` si es MEMBER, id de la invitación si no. Léelo junto a `kind`. */
  id: string;
  fullName: string;
  email: string;
  role: ClinicRole;
  status: StaffDirectoryStatus;
  /** Caducidad del enlace; `null` en los miembros. */
  expiresAt: string | null;
  /**
   * Estado del último email con el enlace (DX-088): `PENDING` (por enviar o
   * saliendo), `SENT`, `FAILED`; `null` en los miembros o si nunca se encoló.
   */
  emailDelivery: InvitationEmailDelivery | null;
}

/** Estado del email de una invitación, tal como lo genera el contrato. */
export type InvitationEmailDelivery = NonNullable<
  components['schemas']['StaffDirectoryEntryDto']['emailDelivery']
>;

export interface StaffDirectoryPage {
  items: StaffDirectoryEntry[];
  total: number;
  page: number;
  pageSize: number;
}

export interface StaffDirectoryFilters {
  page?: number;
  pageSize?: number;
  search?: string;
  role?: ClinicRole;
  status?: StaffDirectoryStatus;
}

/** `GET /staff/directory` — página del directorio unificado. */
export async function listStaffDirectory(
  token: string,
  filters: StaffDirectoryFilters = {},
): Promise<StaffDirectoryPage> {
  const qs = new URLSearchParams();
  if (filters.page) qs.set('page', String(filters.page));
  if (filters.pageSize) qs.set('pageSize', String(filters.pageSize));
  // Se omiten los vacíos en vez de mandarlos: `search=` haría que el backend
  // trate "sin búsqueda" como una búsqueda de cadena vacía.
  if (filters.search) qs.set('search', filters.search);
  if (filters.role) qs.set('role', filters.role);
  if (filters.status) qs.set('status', filters.status);
  const query = qs.toString();
  return apiFetch<StaffDirectoryPage>(`/staff/directory${query ? `?${query}` : ''}`, {
    token,
  });
}

export interface StaffMemberDetail extends StaffMember {
  status: 'ACTIVE' | 'INACTIVE';
  /**
   * SEC-015: nombre visible que fijó el ADMIN de esta clínica; `null` = se ve
   * el de la cuenta. `fullName` ya es el efectivo. Opcional: una API anterior
   * no lo trae.
   */
  displayName?: string | null;
  /** SEC-015: nombre de la cuenta, al que se vuelve si se borra el visible. */
  accountName?: string;
  /** Nº de registro profesional que exige la receta (DX-013). */
  professionalLicense?: string | null;
  /** Especialidad del profesional (DX-324); `null` = sin especialidad. */
  professionalSpecialty?: string | null;
  /**
   * DX-048: hasta cuándo no puede iniciar sesión por intentos fallidos (ISO);
   * `null` = sin bloqueo.
   */
  loginBlockedUntil: components['schemas']['StaffMemberDetailDto']['loginBlockedUntil'];
  /**
   * DX-090: permisos extra concedidos sobre su rol. Opcional: una API anterior
   * no lo trae; ausente cuenta como ninguno.
   */
  extraPermissions?: components['schemas']['StaffMemberDetailDto']['extraPermissions'];
}

/**
 * `GET /staff/:userId` — perfil del miembro. Devuelve también a los
 * desactivados (con `status: 'INACTIVE'`), porque su perfil es justo desde
 * donde se les reactiva.
 */
export async function getStaffMember(
  token: string,
  userId: string,
): Promise<StaffMemberDetail> {
  return apiFetch<StaffMemberDetail>(`/staff/${userId}`, { token });
}

/** `POST /staff/:userId/reactivate` — devuelve el acceso a un desactivado. */
export async function reactivateStaff(
  token: string,
  userId: string,
): Promise<StaffMember> {
  return apiFetch<StaffMember>(`/staff/${userId}/reactivate`, {
    method: 'POST',
    token,
  });
}

/**
 * `POST /staff/:userId/login-unlock` (DX-048, solo ADMIN) — quita la espera
 * por intentos fallidos y los fallos acumulados. 204 sin cuerpo; idempotente.
 */
export async function unlockStaffLogin(token: string, userId: string): Promise<void> {
  await apiFetchOrNull<null>(`/staff/${userId}/login-unlock`, {
    method: 'POST',
    token,
  });
}

// ---------------------------------------------------------------------------
// Sedes permitidas del miembro (DX-089, solo ADMIN)
// ---------------------------------------------------------------------------

/** `all: true` = todas las sedes (entonces `locationIds` llega vacío). */
export type StaffLocations = components['schemas']['StaffLocationsDto'];

/** `GET /staff/:userId/locations` — sedes en las que puede trabajar el miembro. */
export async function getStaffLocations(token: string, userId: string): Promise<StaffLocations> {
  return apiFetch<StaffLocations>(`/staff/${userId}/locations`, { token });
}

/**
 * `PUT /staff/:userId/locations` — reemplaza sus sedes; `[]` = todas. 409 si
 * el miembro es ADMIN; 400 si alguna sede no es de la clínica. El cambio se
 * aplica cuando el miembro renueva su sesión (como mucho 15 minutos).
 */
export async function replaceStaffLocations(
  token: string,
  userId: string,
  locationIds: string[],
): Promise<StaffLocations> {
  return apiFetch<StaffLocations>(`/staff/${userId}/locations`, {
    method: 'PUT',
    body: { locationIds },
    token,
  });
}

// ---------------------------------------------------------------------------
// Permisos extra del miembro (DX-090, solo ADMIN)
// ---------------------------------------------------------------------------

/** Respuesta de `PUT /staff/:userId/permissions`: los concedidos y los efectivos. */
export type StaffPermissions = components['schemas']['StaffPermissionsDto'];

/**
 * `PUT /staff/:userId/permissions` — sustituye la lista COMPLETA de permisos
 * extra (`[]` = ninguno). 403 sobre los propios, 409 si el miembro es ADMIN,
 * 404 si no es miembro activo. Rige en la siguiente petición del miembro.
 */
export async function replaceStaffPermissions(
  token: string,
  userId: string,
  permissions: components['schemas']['ExtraPermission'][],
): Promise<StaffPermissions> {
  return apiFetch<StaffPermissions>(`/staff/${userId}/permissions`, {
    method: 'PUT',
    body: { permissions },
    token,
  });
}
