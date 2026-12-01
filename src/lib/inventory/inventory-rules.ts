import type { ClinicRole } from '@/lib/me/me-api';
import { ApiError } from '@/lib/api/api-error';
import { apiErrorMessage } from '@/lib/api/error-message';
import { parseMoneyInput } from '@/lib/format/money';
import type {
  InventoryItem,
  InventoryMovementType,
  InventoryStockStatus,
  RecordMovementInput,
} from './inventory-api';

/**
 * DX-078: reglas de pantalla del inventario con lotes. Ninguna sustituye a la
 * API (que vuelve a validar todo); sirven para no hacer un viaje que ya se sabe
 * que acaba en 400 y para pintar lo mismo en la lista, la ficha y las pruebas.
 */

// ── Roles ──────────────────────────────────────────────────────────────────

/**
 * Qué puede hacer cada rol en el inventario (copia de la API, DX-078 §1):
 * - leer: ADMIN, ASSISTANT y RECEPTION (esta, en solo lectura);
 * - escribir (insumos, movimientos y proveedores): ADMIN y ASSISTANT;
 * - ver y escribir costes, y la valoración: solo ADMIN.
 * `null` (rol ilegible) no puede nada: la pantalla se pinta en lectura.
 */
export interface InventoryAbilities {
  canRead: boolean;
  canWrite: boolean;
  canSeeCost: boolean;
}

export function inventoryAbilities(role: ClinicRole | null): InventoryAbilities {
  return {
    canRead: role === 'ADMIN' || role === 'ASSISTANT' || role === 'RECEPTION',
    canWrite: role === 'ADMIN' || role === 'ASSISTANT',
    canSeeCost: role === 'ADMIN',
  };
}

// ── Semáforo ───────────────────────────────────────────────────────────────

/**
 * El semáforo del insumo: `stockStatus` de la API (sin stock / bajo mínimo /
 * suficiente). Si no viene (una respuesta sin stock calculado), se deriva del
 * stock con la misma regla (≤ 0, ≤ mínimo, si no OK); sin stock, `UNKNOWN`.
 */
export type StockSemaphore = InventoryStockStatus | 'UNKNOWN';

export function stockSemaphore(item: Pick<InventoryItem, 'stockStatus' | 'stock' | 'minStock'>): StockSemaphore {
  if (item.stockStatus) return item.stockStatus;
  if (item.stock === undefined) return 'UNKNOWN';
  if (item.stock <= 0) return 'OUT';
  if (item.stock <= item.minStock) return 'LOW';
  return 'OK';
}

// ── Caducidad ──────────────────────────────────────────────────────────────

/** Cuándo caduca, en palabras, con los días civiles de la sede que da la API. */
export function expiryWhen(daysToExpiry: number): string {
  if (daysToExpiry < 0) {
    const late = Math.abs(daysToExpiry);
    return late === 1 ? 'Caducó ayer' : `Caducó hace ${late} días`;
  }
  if (daysToExpiry === 0) return 'Caduca hoy';
  if (daysToExpiry === 1) return 'Caduca mañana';
  return `Caduca en ${daysToExpiry} días`;
}

/** Días civiles entre `today` y `expiresOn` (los dos `YYYY-MM-DD`). */
export function daysBetweenCivil(today: string, expiresOn: string): number {
  const a = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  const b = Date.UTC(+expiresOn.slice(0, 4), +expiresOn.slice(5, 7) - 1, +expiresOn.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/** Un lote está caducado si su caducidad es ANTERIOR a hoy (el que caduca hoy aún vale). */
export function isExpired(expiresOn: string, today: string): boolean {
  return expiresOn < today;
}

// ── Validación del movimiento (mismo texto que la API) ─────────────────────

export const lotRuleCopy = {
  lotRequired:
    'Este insumo controla lotes: indica el número de lote y la fecha de caducidad de la entrada.',
  noLots: 'Este insumo no controla lotes: no indiques lote ni caducidad.',
  expiryFormat: 'La fecha de caducidad debe ser AAAA-MM-DD.',
  expiryInvalid: 'La fecha de caducidad no es válida (AAAA-MM-DD).',
  lotNumberTooLong: 'El número de lote no puede pasar de 60 caracteres.',
  adjustmentLot: 'Este insumo controla lotes: indica el lote del ajuste.',
  quantityPositive: 'La cantidad debe ser mayor que 0 para entradas y salidas.',
  quantityNonZero: 'La cantidad del ajuste no puede ser 0.',
  quantityRequired: 'Ingresa una cantidad válida.',
};

/** ¿Es `value` un día civil real con forma `YYYY-MM-DD`? */
function validCivilDate(value: string): boolean {
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export interface MovementDraft {
  type: InventoryMovementType;
  quantity: string;
  reason: string;
  /** Entrada con lotes. */
  lotNumber: string;
  /** Entrada con lotes (`YYYY-MM-DD`). */
  expiresOn: string;
  /** Salida (opcional: vacío = FEFO) o ajuste (obligatorio) con lotes. */
  lotId: string;
  /** Solo entradas y solo ADMIN. */
  unitCost: string;
}

export const EMPTY_MOVEMENT_DRAFT: MovementDraft = {
  type: 'IN',
  quantity: '',
  reason: '',
  lotNumber: '',
  expiresOn: '',
  lotId: '',
  unitCost: '',
};

/**
 * Valida el borrador y construye el cuerpo de `POST …/movements`, o devuelve
 * el error (el mismo texto que daría la API). Solo viajan los campos que el
 * tipo y el insumo admiten: así un lote escrito y luego cambiado a «Salida» no
 * provoca un 400 por un campo que ya no se ve.
 */
export function buildMovementInput(
  draft: MovementDraft,
  options: { tracksLots: boolean; canSeeCost: boolean; currency: string },
): { ok: true; input: RecordMovementInput } | { ok: false; error: string } {
  const qtyText = draft.quantity.trim();
  const quantity = Number(qtyText);
  if (qtyText === '' || Number.isNaN(quantity)) return { ok: false, error: lotRuleCopy.quantityRequired };
  if (draft.type === 'ADJUSTMENT' ? quantity === 0 : quantity <= 0) {
    return {
      ok: false,
      error: draft.type === 'ADJUSTMENT' ? lotRuleCopy.quantityNonZero : lotRuleCopy.quantityPositive,
    };
  }

  const input: RecordMovementInput = { type: draft.type, quantity };
  const reason = draft.reason.trim();
  if (reason) input.reason = reason;

  if (options.tracksLots) {
    if (draft.type === 'IN') {
      const lotNumber = draft.lotNumber.trim();
      const expiresOn = draft.expiresOn.trim();
      if (!lotNumber || !expiresOn) return { ok: false, error: lotRuleCopy.lotRequired };
      if (lotNumber.length > 60) return { ok: false, error: lotRuleCopy.lotNumberTooLong };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) return { ok: false, error: lotRuleCopy.expiryFormat };
      if (!validCivilDate(expiresOn)) return { ok: false, error: lotRuleCopy.expiryInvalid };
      input.lotNumber = lotNumber;
      input.expiresOn = expiresOn;
    } else if (draft.type === 'OUT') {
      if (draft.lotId) input.lotId = draft.lotId;
    } else {
      if (!draft.lotId) return { ok: false, error: lotRuleCopy.adjustmentLot };
      input.lotId = draft.lotId;
    }
  }

  if (draft.type === 'IN' && options.canSeeCost && draft.unitCost.trim() !== '') {
    // El coste es dinero: se lee como cualquier importe (DESIGN «Money Fields»).
    const cost = parseMoneyInput(draft.unitCost, options.currency);
    if (!cost.ok) return { ok: false, error: cost.message };
    input.unitCost = cost.value;
  }
  return { ok: true, input };
}

// ── Errores por código ─────────────────────────────────────────────────────

/**
 * Los códigos estables de la API del inventario (DX-078) con su texto en
 * español. La API ya responde en español; el texto propio solo entra si el del
 * servidor no llega (respuesta sin cuerpo o en otro idioma) y añade el paso
 * siguiente cuando hace falta.
 */
export const INVENTORY_ERROR_COPY: Record<string, string> = {
  INVENTORY_LOTS_INSUFFICIENT:
    'No hay stock suficiente en los lotes vigentes. Los lotes caducados se retiran eligiendo el lote.',
  INVENTORY_LOT_INSUFFICIENT: 'El lote elegido no tiene tantas unidades: la salida lo dejaría en negativo.',
  INVENTORY_LOT_EXPIRY_MISMATCH: 'Ese número de lote ya está registrado con otra caducidad.',
  INVENTORY_LOT_COST_MISMATCH: 'Ese número de lote ya está registrado con otro coste unitario.',
  INVENTORY_TRACKS_LOTS_STOCK: 'Solo se puede activar o desactivar el control por lotes con el stock a 0.',
  INVENTORY_SUPPLIER_IN_USE: 'El proveedor es el habitual de algún insumo: cámbialo antes de borrarlo.',
  INVENTORY_SUPPLIER_NAME_TAKEN: 'Ya existe un proveedor con ese nombre.',
  LOCATION_TIMEZONE_REQUIRED:
    'La sede no tiene zona horaria configurada: sin ella no se sabe qué lotes están caducados.',
};

/** El texto de un fallo del inventario: el del servidor si es español, o el del código, o el de la pantalla. */
export function inventoryErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.code && INVENTORY_ERROR_COPY[err.code]) {
    return apiErrorMessage(err, { fallback, byStatus: { [err.status]: INVENTORY_ERROR_COPY[err.code] } });
  }
  return apiErrorMessage(err, fallback);
}

// ── «Por pedir» ────────────────────────────────────────────────────────────

/**
 * La cantidad sugerida (copia de la regla de la API, para explicarla en la
 * pantalla y probarla): hasta el máximo si lo hay, o hasta dos mínimos si no;
 * un stock negativo cuenta como 0.
 */
export function suggestedQuantity(stock: number, minStock: number, maxStock: number | null): number {
  const target = maxStock ?? minStock * 2;
  return Math.max(0, target - Math.max(stock, 0));
}
