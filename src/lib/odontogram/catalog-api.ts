import { apiFetch } from '@/lib/api/client';
import type { ClinicRole } from '@/lib/me/me-api';

/** Crear, editar y desactivar ítems: solo ADMIN (`CATALOG_WRITE_ROLES` en la API). */
export function canWriteCatalog(role: ClinicRole | null): boolean {
  return role === 'ADMIN';
}

/**
 * `GET /catalog/items` returns a plain TS interface on the backend
 * (`DentalCatalogItem`), not a class decorated with `@ApiProperty()` — same
 * situation as `ToothRecord`/`ToothGroup` in `odontogram-api.ts` — so the
 * generated `schema.d.ts` has no body shape for this route. Hand-written to
 * mirror `dentalix-api`'s
 * `src/modules/dental-catalog/domain/entities/dental-catalog-item.entity.ts` —
 * keep in sync if that changes.
 *
 * Like `odontogram-api.ts`, this deliberately does NOT take a `tenant`
 * param: `DentalCatalogController` uses the same `TenantContextInterceptor`
 * as the odontogram/medical-history/clinical-entries controllers, which
 * derives the tenant from the authenticated JWT, not from a client-supplied
 * header — there is no client tenantId to pass here.
 */
export interface DentalCatalogItem {
  id: string;
  tenantId: string;
  code: string;
  category: string | null;
  kind: 'DIAGNOSIS' | 'PROCEDURE';
  labelEs: string;
  labelEn: string | null;
  labelPt: string | null;
  color: string;
  defaultPrice: number | null;
  /** DX-105: false = la prestación no admite descuentos (ni de convenio ni discrecionales). */
  allowDiscount?: boolean;
  /** DX-566: al marcarlo hecho se crea un control postoperatorio (solo procedimientos). */
  requiresPostOpCheck?: boolean;
  /** DX-566: días hábiles de la sede entre el procedimiento y la llamada (1–30). */
  postOpCheckAfterDays?: number;
  /** DX-283-bis: minutos que suele tomar (múltiplo de 5, 5–480); null = sin duración. */
  durationMinutes?: number | null;
  /** DX-217: meses de garantía (0–120); null o 0 = sin garantía. */
  warrantyMonths?: number | null;
  /** DX-217: condiciones de la garantía (≤ 600); null = sin texto. */
  warrantyConditions?: string | null;
  /**
   * DX-560: descripción para el paciente por idioma (español primero, luego
   * alfabético). Vacía = sin descripción (el paciente lee el nombre del catálogo).
   */
  patientDescription?: PatientDescriptionEntry[];
  /**
   * DX-502-ter: moneda de `defaultPrice` (la del catálogo de la clínica), `null` si no se
   * sabe. La traen las lecturas de `GET /catalog/items`; no las altas ni las ediciones.
   */
  catalogCurrency?: string | null;
  /**
   * DX-455: plantilla de evolución ligada al procedimiento, aunque esté
   * desactivada (es lo que edita el catálogo). La API la manda siempre; es
   * opcional aquí para no obligar a cada fixture a llevarla.
   */
  clinicalNoteTemplateId?: string | null;
  /**
   * DX-455: la misma, pero solo si está ACTIVA (si no, `null`): la que se
   * sugiere al marcar hecho un ítem del plan con este procedimiento.
   */
  suggestedClinicalNoteTemplateId?: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ListCatalogItemsOptions {
  kind?: 'DIAGNOSIS' | 'PROCEDURE';
  activeOnly?: boolean;
}

export async function listCatalogItems(
  token: string,
  options: ListCatalogItemsOptions = {},
): Promise<DentalCatalogItem[]> {
  const params = new URLSearchParams();
  if (options.kind) params.set('kind', options.kind);
  if (options.activeOnly !== undefined) params.set('activeOnly', String(options.activeOnly));
  const qs = params.toString();
  return apiFetch<DentalCatalogItem[]>(`/catalog/items${qs ? `?${qs}` : ''}`, { token });
}

export interface ListCatalogDirectoryOptions extends ListCatalogItemsOptions {
  /** Texto libre: código, etiqueta o categoría. */
  query?: string;
  page?: number;
  pageSize?: number;
}

export interface CatalogDirectoryPage {
  items: DentalCatalogItem[];
  /** Total que casa con los filtros, no el del catálogo entero. */
  total: number;
  page: number;
  /** El que aplicó el servidor, que acota lo pedido — léelo de aquí, no lo asumas. */
  pageSize: number;
  /**
   * DX-502-ter: moneda del catálogo de la clínica (la fijada en Ajustes o, sin ella, la común
   * de las sedes activas); `null` si no se sabe. Llega aunque la página venga vacía.
   */
  catalogCurrency?: string | null;
}

/**
 * `GET /catalog/items/directory` — UNA página del catálogo, con búsqueda.
 *
 * Es el endpoint de la pantalla de gestión. `listCatalogItems` (arriba) sigue
 * siendo el de los selectores del odontograma y del plan de tratamiento, que
 * necesitan el catálogo completo: si esos pasaran por aquí verían solo los 20
 * primeros procedimientos y nadie lo notaría hasta echar en falta uno.
 *
 * Los parámetros vacíos se omiten de la query en vez de enviarse como `""`,
 * misma convención que `listPatients`/`listInventoryItems`.
 */
export async function listCatalogDirectory(
  token: string,
  options: ListCatalogDirectoryOptions = {},
): Promise<CatalogDirectoryPage> {
  const params = new URLSearchParams();
  if (options.query) params.set('query', options.query);
  if (options.kind) params.set('kind', options.kind);
  if (options.activeOnly !== undefined) params.set('activeOnly', String(options.activeOnly));
  if (options.page !== undefined) params.set('page', String(options.page));
  if (options.pageSize !== undefined) params.set('pageSize', String(options.pageSize));
  const qs = params.toString();
  return apiFetch<CatalogDirectoryPage>(`/catalog/items/directory${qs ? `?${qs}` : ''}`, {
    token,
  });
}

/**
 * `POST /catalog/items` — mirrors the backend `CreateCatalogItemDto`
 * (`dentalix-api/src/modules/dental-catalog/presentation/dto/create-catalog-item.dto.ts`):
 * `code`/`kind`/`labelEs`/`color` are required, the rest optional. `tenantId`
 * is NOT sent — the backend derives it from the JWT (same convention as
 * `listCatalogItems` above / `createPatient`). Guarded by `CATALOG_WRITE_ROLES`
 * (ADMIN) on the backend.
 */
/** DX-560: un idioma de la descripción para el paciente. */
export interface PatientDescriptionEntry {
  language: string;
  text: string;
}

export interface CreateCatalogItemInput {
  code: string;
  kind: 'DIAGNOSIS' | 'PROCEDURE';
  labelEs: string;
  color: string;
  category?: string;
  labelEn?: string;
  labelPt?: string;
  defaultPrice?: number;
  /** DX-105: por defecto true. */
  allowDiscount?: boolean;
  /** DX-566: solo procedimientos (400 en un diagnóstico). */
  requiresPostOpCheck?: boolean;
  /** DX-566: 1–30 días hábiles; por defecto 1. */
  postOpCheckAfterDays?: number;
  /** DX-283-bis: minutos (múltiplo de 5, 5–480); `null` la quita; ausente, no cambia. */
  durationMinutes?: number | null;
  /** DX-217: meses de garantía (0–120); null o 0 = sin garantía. */
  warrantyMonths?: number | null;
  /** DX-217: condiciones de la garantía (≤ 600); null = sin texto. */
  warrantyConditions?: string | null;
  active?: boolean;
  /** DX-455: `null` la desliga; ausente, no cambia. Solo procedimientos. */
  clinicalNoteTemplateId?: string | null;
  /** DX-560: la lista ENTERA (un idioma que no viene se quita); ausente, no cambia. */
  patientDescription?: PatientDescriptionEntry[];
}

export async function createCatalogItem(
  token: string,
  input: CreateCatalogItemInput,
): Promise<DentalCatalogItem> {
  return apiFetch<DentalCatalogItem>('/catalog/items', {
    method: 'POST',
    body: input,
    token,
  });
}

/**
 * `PATCH /catalog/items/:id` — mirrors the backend `UpdateCatalogItemDto`
 * (partial: every field optional). Used to edit an item and to activate /
 * deactivate it (`{ active }`). Deactivating is the "soft delete" (there is no
 * DELETE endpoint): it hides the item from the pickers but keeps the history in
 * `ToothRecord` / treatment-plan items that reference it. Guarded by
 * `CATALOG_WRITE_ROLES` (ADMIN) on the backend.
 */
export interface UpdateCatalogItemInput {
  code?: string;
  kind?: 'DIAGNOSIS' | 'PROCEDURE';
  labelEs?: string;
  color?: string;
  category?: string;
  labelEn?: string;
  labelPt?: string;
  defaultPrice?: number;
  allowDiscount?: boolean;
  requiresPostOpCheck?: boolean;
  postOpCheckAfterDays?: number;
  durationMinutes?: number | null;
  /** DX-217: meses de garantía (0–120); null o 0 = sin garantía. */
  warrantyMonths?: number | null;
  /** DX-217: condiciones de la garantía (≤ 600); null = sin texto. */
  warrantyConditions?: string | null;
  active?: boolean;
  clinicalNoteTemplateId?: string | null;
  patientDescription?: PatientDescriptionEntry[];
}

export async function updateCatalogItem(
  token: string,
  id: string,
  patch: UpdateCatalogItemInput,
): Promise<DentalCatalogItem> {
  return apiFetch<DentalCatalogItem>(`/catalog/items/${id}`, {
    method: 'PATCH',
    body: patch,
    token,
  });
}
