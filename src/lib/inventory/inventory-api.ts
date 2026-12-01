import { apiFetch, apiFetchOrNull } from '@/lib/api/client';
import type { components, paths } from '@/lib/api/schema';

/**
 * `InventoryController` is fully `@ApiProperty()`-decorated on the backend
 * (`@ApiOkResponse`/`@ApiCreatedResponse` on every route), so the generated
 * `schema.d.ts` already carries the exact wire shape — no hand-typing needed
 * here, unlike `DentalCatalogItem` in `catalog-api.ts`.
 */
export type InventoryItem = components['schemas']['InventoryItemDto'];
export type CreateInventoryItemInput = components['schemas']['CreateInventoryItemDto'];
export type UpdateInventoryItemInput = components['schemas']['UpdateInventoryItemDto'];
export type InventoryMovement = components['schemas']['InventoryMovementDto'];
export type RecordMovementInput = components['schemas']['RecordInventoryMovementDto'];
export type InventoryMovementType = InventoryMovement['type'];

/** `GET /inventory/items` response envelope — same shape as `PatientsListResponse`. */
export type ListInventoryItemsResponse = components['schemas']['ListInventoryItemsResponseDto'];

export type ListInventoryItemsParams =
  paths['/api/v1/inventory/items']['get']['parameters']['query'];

/**
 * `GET /inventory/items` — a page of inventory items for the tenant, with
 * `stock`/`lowStock` computed server-side from the movement ledger (never
 * cache/derive these client-side). Tenant is resolved from the JWT, same
 * convention as `listCatalogItems`. Server-paginated + filterable, same
 * envelope/query-building shape as `listPatients`: empty/undefined params are
 * omitted from the query string rather than sent as `""`/`"undefined"`.
 */
export async function listInventoryItems(
  token: string,
  params: ListInventoryItemsParams = {},
): Promise<ListInventoryItemsResponse> {
  const search = new URLSearchParams();
  if (params?.query) search.set('query', params.query);
  if (params?.page !== undefined) search.set('page', String(params.page));
  if (params?.pageSize !== undefined) search.set('pageSize', String(params.pageSize));
  if (params?.lowStockOnly) search.set('lowStockOnly', String(params.lowStockOnly));
  const qs = search.toString();

  return apiFetch<ListInventoryItemsResponse>(`/inventory/items${qs ? `?${qs}` : ''}`, {
    token,
  });
}

/** `GET /inventory/items/:id` — item detail, including its `movements`. */
export async function getInventoryItem(token: string, id: string): Promise<InventoryItem> {
  return apiFetch<InventoryItem>(`/inventory/items/${id}`, { token });
}

/**
 * `POST /inventory/items` — creates an insumo. `minStock` always travels
 * (backend default is `0`); `sku`/`notes` are optional.
 */
export async function createInventoryItem(
  token: string,
  input: CreateInventoryItemInput,
): Promise<InventoryItem> {
  return apiFetch<InventoryItem>('/inventory/items', {
    method: 'POST',
    body: input,
    token,
  });
}

/** `PATCH /inventory/items/:id` — partial update (name/sku/unit/minStock/notes). */
export async function updateInventoryItem(
  token: string,
  id: string,
  patch: UpdateInventoryItemInput,
): Promise<InventoryItem> {
  return apiFetch<InventoryItem>(`/inventory/items/${id}`, {
    method: 'PATCH',
    body: patch,
    token,
  });
}

/**
 * `DELETE /inventory/items/:id` — soft-deletes the item (`deletedAt` set on
 * the backend). The route responds `200` with an EMPTY body (`content?:
 * never` in the generated schema), so this uses `apiFetchOrNull` — same
 * rationale as `removeItem` in `treatment-plans-api.ts` — instead of
 * `apiFetch`, which would throw trying to `res.json()` an empty response.
 */
export async function deleteInventoryItem(token: string, id: string): Promise<void> {
  await apiFetchOrNull<null>(`/inventory/items/${id}`, { method: 'DELETE', token });
}

/**
 * `POST /inventory/items/:id/movements` — records a stock movement (IN/OUT/
 * ADJUSTMENT); `stock`/`lowStock` on the item are recomputed from the ledger,
 * never sent here.
 */
export async function recordInventoryMovement(
  token: string,
  itemId: string,
  input: RecordMovementInput,
): Promise<InventoryMovement> {
  return apiFetch<InventoryMovement>(`/inventory/items/${itemId}/movements`, {
    method: 'POST',
    body: input,
    token,
  });
}

/** `GET /inventory/items/:id/movements` — the item's full movement ledger. */
export async function listInventoryMovements(
  token: string,
  itemId: string,
): Promise<InventoryMovement[]> {
  return apiFetch<InventoryMovement[]>(`/inventory/items/${itemId}/movements`, { token });
}

// ── DX-078: lotes, caducidad, proveedores, «Por pedir» y valoración ─────────

export type InventoryLot = components['schemas']['InventoryLotDto'];
export type InventoryStockStatus = NonNullable<InventoryItem['stockStatus']>;
export type NextExpiry = components['schemas']['NextExpiryDto'];
export type RecordedInventoryMovement = components['schemas']['RecordedInventoryMovementDto'];
export type ExpiringLot = components['schemas']['ExpiringLotDto'];
export type ExpiringLotsResponse = components['schemas']['ExpiringLotsResponseDto'];
export type ToOrderResponse = components['schemas']['ToOrderResponseDto'];
export type ToOrderGroup = components['schemas']['ToOrderGroupDto'];
export type ToOrderLine = components['schemas']['ToOrderLineDto'];
export type StockValuation = components['schemas']['StockValuationResponseDto'];
export type LocationValuation = components['schemas']['LocationValuationDto'];
export type InventorySupplier = components['schemas']['InventorySupplierDto'];
export type CreateInventorySupplierInput = components['schemas']['CreateInventorySupplierDto'];
export type UpdateInventorySupplierInput = components['schemas']['UpdateInventorySupplierDto'];

/** Días por defecto de «Caducan pronto» (los mismos que la API). */
export const EXPIRING_DEFAULT_DAYS = 30;
/** Tope de `days` en `GET /inventory/expiring`. */
export const EXPIRING_MAX_DAYS = 365;

/**
 * `POST /inventory/items/:id/movements` con la respuesta completa (DX-078): una
 * salida FEFO puede repartirse entre varios lotes y `movements` trae todos los
 * movimientos creados, en orden de consumo.
 */
export async function recordInventoryMovementDetailed(
  token: string,
  itemId: string,
  input: RecordMovementInput,
): Promise<RecordedInventoryMovement> {
  return apiFetch<RecordedInventoryMovement>(`/inventory/items/${itemId}/movements`, {
    method: 'POST',
    body: input,
    token,
  });
}

/**
 * `GET /inventory/items/:id/lots` — los lotes del insumo por caducidad. Por
 * defecto solo los que tienen existencias; con `includeEmpty`, también los agotados.
 */
export async function listInventoryLots(
  token: string,
  itemId: string,
  options: { includeEmpty?: boolean } = {},
): Promise<InventoryLot[]> {
  const qs = options.includeEmpty ? '?includeEmpty=true' : '';
  return apiFetch<InventoryLot[]>(`/inventory/items/${itemId}/lots${qs}`, { token });
}

/** `GET /inventory/expiring?days=N` — lotes caducados o que caducan en ≤ N días. */
export async function listExpiringLots(
  token: string,
  days: number = EXPIRING_DEFAULT_DAYS,
): Promise<ExpiringLotsResponse> {
  return apiFetch<ExpiringLotsResponse>(`/inventory/expiring?days=${days}`, { token });
}

/** `GET /inventory/to-order` — insumos bajo mínimo, agrupados por proveedor. */
export async function getToOrder(token: string): Promise<ToOrderResponse> {
  return apiFetch<ToOrderResponse>('/inventory/to-order', { token });
}

/** `GET /inventory/valuation` — stock valorado por sede (solo ADMIN). */
export async function getStockValuation(token: string): Promise<StockValuation> {
  return apiFetch<StockValuation>('/inventory/valuation', { token });
}

/** `GET /inventory/suppliers` — proveedores vivos de la clínica, por nombre. */
export async function listSuppliers(token: string): Promise<InventorySupplier[]> {
  return apiFetch<InventorySupplier[]>('/inventory/suppliers', { token });
}

export async function createSupplier(
  token: string,
  input: CreateInventorySupplierInput,
): Promise<InventorySupplier> {
  return apiFetch<InventorySupplier>('/inventory/suppliers', { method: 'POST', body: input, token });
}

export async function updateSupplier(
  token: string,
  id: string,
  patch: UpdateInventorySupplierInput,
): Promise<InventorySupplier> {
  return apiFetch<InventorySupplier>(`/inventory/suppliers/${id}`, { method: 'PATCH', body: patch, token });
}

/** `DELETE /inventory/suppliers/:id` — borrado blando (409 si es el habitual de algún insumo). */
export async function deleteSupplier(token: string, id: string): Promise<void> {
  await apiFetchOrNull<null>(`/inventory/suppliers/${id}`, { method: 'DELETE', token });
}
