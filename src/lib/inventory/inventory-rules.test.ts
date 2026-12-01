import { ApiError } from '@/lib/api/api-error';
import {
  buildMovementInput,
  daysBetweenCivil,
  EMPTY_MOVEMENT_DRAFT,
  expiryWhen,
  inventoryAbilities,
  inventoryErrorMessage,
  isExpired,
  lotRuleCopy,
  stockSemaphore,
  suggestedQuantity,
  type MovementDraft,
} from './inventory-rules';

const draft = (over: Partial<MovementDraft>): MovementDraft => ({ ...EMPTY_MOVEMENT_DRAFT, ...over });
const LOTS = { tracksLots: true, canSeeCost: false, currency: 'USD' };
const NO_LOTS = { tracksLots: false, canSeeCost: false, currency: 'USD' };

describe('semáforo del insumo (DX-078)', () => {
  it('usa el stockStatus de la API cuando viene', () => {
    expect(stockSemaphore({ stockStatus: 'OUT', stock: 5, minStock: 1 })).toBe('OUT');
    expect(stockSemaphore({ stockStatus: 'LOW', stock: 5, minStock: 1 })).toBe('LOW');
    expect(stockSemaphore({ stockStatus: 'OK', stock: 0, minStock: 1 })).toBe('OK');
  });

  it('sin stockStatus lo deriva igual que la API: ≤ 0 sin stock, ≤ mínimo bajo, si no suficiente', () => {
    expect(stockSemaphore({ stock: 0, minStock: 5 })).toBe('OUT');
    expect(stockSemaphore({ stock: -2, minStock: 5 })).toBe('OUT');
    expect(stockSemaphore({ stock: 5, minStock: 5 })).toBe('LOW');
    expect(stockSemaphore({ stock: 5.5, minStock: 5 })).toBe('OK');
    expect(stockSemaphore({ minStock: 5 })).toBe('UNKNOWN');
  });
});

describe('validación del movimiento con lotes (mismo texto que la API)', () => {
  it('una entrada de un insumo con lotes exige número de lote y caducidad', () => {
    expect(buildMovementInput(draft({ quantity: '10' }), LOTS)).toEqual({ ok: false, error: lotRuleCopy.lotRequired });
    expect(buildMovementInput(draft({ quantity: '10', lotNumber: 'LD-2411' }), LOTS)).toEqual({
      ok: false,
      error: 'Este insumo controla lotes: indica el número de lote y la fecha de caducidad de la entrada.',
    });
    expect(buildMovementInput(draft({ quantity: '10', expiresOn: '2027-06-30' }), LOTS).ok).toBe(false);
  });

  it('rechaza una caducidad imposible o con otra forma, con el texto de la API', () => {
    expect(buildMovementInput(draft({ quantity: '1', lotNumber: 'A', expiresOn: '2027-02-30' }), LOTS)).toEqual({
      ok: false,
      error: 'La fecha de caducidad no es válida (AAAA-MM-DD).',
    });
    expect(buildMovementInput(draft({ quantity: '1', lotNumber: 'A', expiresOn: '30/06/2027' }), LOTS)).toEqual({
      ok: false,
      error: 'La fecha de caducidad debe ser AAAA-MM-DD.',
    });
  });

  it('una entrada válida lleva el lote y la caducidad, y nunca un lotId', () => {
    const out = buildMovementInput(
      draft({ quantity: '10', lotNumber: ' LD-2411 ', expiresOn: '2027-06-30', lotId: 'viejo', reason: 'Compra' }),
      LOTS,
    );
    expect(out).toEqual({
      ok: true,
      input: { type: 'IN', quantity: 10, reason: 'Compra', lotNumber: 'LD-2411', expiresOn: '2027-06-30' },
    });
  });

  it('en un insumo sin lotes no pide ni envía lote ni caducidad', () => {
    expect(buildMovementInput(draft({ quantity: '3', lotNumber: 'X', expiresOn: '2027-01-01' }), NO_LOTS)).toEqual({
      ok: true,
      input: { type: 'IN', quantity: 3 },
    });
  });

  it('una salida sin lote va por FEFO (sin lotId); con lote elegido, lo envía', () => {
    expect(buildMovementInput(draft({ type: 'OUT', quantity: '9' }), LOTS)).toEqual({
      ok: true,
      input: { type: 'OUT', quantity: 9 },
    });
    expect(buildMovementInput(draft({ type: 'OUT', quantity: '12', lotId: 'lot-1', lotNumber: 'X' }), LOTS)).toEqual({
      ok: true,
      input: { type: 'OUT', quantity: 12, lotId: 'lot-1' },
    });
  });

  it('un ajuste de un insumo con lotes exige el lote', () => {
    expect(buildMovementInput(draft({ type: 'ADJUSTMENT', quantity: '-2' }), LOTS)).toEqual({
      ok: false,
      error: 'Este insumo controla lotes: indica el lote del ajuste.',
    });
  });

  it('cantidades: > 0 en entradas y salidas, ≠ 0 en ajustes', () => {
    expect(buildMovementInput(draft({ quantity: '0' }), NO_LOTS)).toEqual({ ok: false, error: lotRuleCopy.quantityPositive });
    expect(buildMovementInput(draft({ type: 'ADJUSTMENT', quantity: '0' }), NO_LOTS)).toEqual({
      ok: false,
      error: lotRuleCopy.quantityNonZero,
    });
    expect(buildMovementInput(draft({ quantity: '' }), NO_LOTS)).toEqual({ ok: false, error: lotRuleCopy.quantityRequired });
  });

  it('el coste unitario solo viaja en entradas y solo si la sesión ve costes (ADMIN)', () => {
    const base = draft({ quantity: '10', lotNumber: 'LD-1', expiresOn: '2027-06-30', unitCost: '0,85' });
    expect(buildMovementInput(base, { ...LOTS, canSeeCost: true })).toEqual({
      ok: true,
      input: { type: 'IN', quantity: 10, lotNumber: 'LD-1', expiresOn: '2027-06-30', unitCost: 0.85 },
    });
    expect(buildMovementInput(base, LOTS)).toEqual({
      ok: true,
      input: { type: 'IN', quantity: 10, lotNumber: 'LD-1', expiresOn: '2027-06-30' },
    });
    expect(buildMovementInput({ ...base, type: 'OUT' }, { ...LOTS, canSeeCost: true })).toEqual({
      ok: true,
      input: { type: 'OUT', quantity: 10 },
    });
    expect(buildMovementInput({ ...base, unitCost: '1.50.0' }, { ...LOTS, canSeeCost: true }).ok).toBe(false);
  });
});

describe('«Por pedir»: cantidad sugerida', () => {
  it('con máximo completa hasta él', () => {
    expect(suggestedQuantity(9, 10, 40)).toBe(31);
  });
  it('sin máximo completa hasta dos mínimos (no pide siempre dos mínimos)', () => {
    expect(suggestedQuantity(3, 5, null)).toBe(7);
    expect(suggestedQuantity(5, 5, null)).toBe(5);
  });
  it('un stock negativo cuenta como 0 y nunca sugiere menos de 0', () => {
    expect(suggestedQuantity(-4, 5, null)).toBe(10);
    expect(suggestedQuantity(50, 5, 20)).toBe(0);
  });
});

describe('visibilidad por rol', () => {
  it('ADMIN lee, escribe y ve costes; la asistente escribe sin costes', () => {
    expect(inventoryAbilities('ADMIN')).toEqual({ canRead: true, canWrite: true, canSeeCost: true });
    expect(inventoryAbilities('ASSISTANT')).toEqual({ canRead: true, canWrite: true, canSeeCost: false });
  });
  it('recepción, solo lectura y sin costes; el odontólogo y un rol ilegible, nada', () => {
    expect(inventoryAbilities('RECEPTION')).toEqual({ canRead: true, canWrite: false, canSeeCost: false });
    expect(inventoryAbilities('DENTIST')).toEqual({ canRead: false, canWrite: false, canSeeCost: false });
    expect(inventoryAbilities(null)).toEqual({ canRead: false, canWrite: false, canSeeCost: false });
  });
});

describe('caducidad', () => {
  it('cuenta días civiles y marca caducado solo lo anterior a hoy', () => {
    expect(daysBetweenCivil('2026-12-01', '2026-12-21')).toBe(20);
    expect(daysBetweenCivil('2026-12-01', '2026-11-16')).toBe(-15);
    expect(isExpired('2026-11-30', '2026-12-01')).toBe(true);
    expect(isExpired('2026-12-01', '2026-12-01')).toBe(false);
  });
  it('lo dice en palabras', () => {
    expect(expiryWhen(-15)).toBe('Caducó hace 15 días');
    expect(expiryWhen(-1)).toBe('Caducó ayer');
    expect(expiryWhen(0)).toBe('Caduca hoy');
    expect(expiryWhen(1)).toBe('Caduca mañana');
    expect(expiryWhen(20)).toBe('Caduca en 20 días');
  });
});

describe('errores por código', () => {
  const err = (status: number, code: string, message?: string) =>
    new ApiError(status, message ?? 'Conflict', { code, messages: message ? [message] : [] });

  it('enseña el texto en español del servidor', () => {
    const msg =
      'No hay stock suficiente en los lotes vigentes: quedan 3 unidad. Los lotes caducados se retiran eligiendo el lote.';
    expect(inventoryErrorMessage(err(409, 'INVENTORY_LOTS_INSUFFICIENT', msg), 'x')).toBe(msg);
  });

  it('sin texto del servidor, el del código', () => {
    expect(inventoryErrorMessage(err(409, 'INVENTORY_LOT_INSUFFICIENT'), 'x')).toBe(
      'El lote elegido no tiene tantas unidades: la salida lo dejaría en negativo.',
    );
    expect(inventoryErrorMessage(err(409, 'INVENTORY_SUPPLIER_NAME_TAKEN'), 'x')).toBe(
      'Ya existe un proveedor con ese nombre.',
    );
  });
});
