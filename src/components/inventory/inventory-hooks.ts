'use client';
import { useEffect, useState } from 'react';
import { getTokenRole } from '@/lib/auth/token-role';
import { apiErrorMessage } from '@/lib/api/error-message';
import { useLocationsState } from '@/lib/locations/use-locations-state';
import { sedeToday } from '@/lib/locations/use-sede-time-zone';
import {
  listInventoryLots,
  listSuppliers,
  type InventoryLot,
  type InventorySupplier,
} from '@/lib/inventory/inventory-api';
import { inventoryAbilities, type InventoryAbilities } from '@/lib/inventory/inventory-rules';

/** DX-078: qué puede hacer la sesión en el inventario (solo decide qué se PINTA). */
export function useInventoryAbilities(token: string): InventoryAbilities {
  return inventoryAbilities(getTokenRole(token));
}

/**
 * La moneda en que se escribe el coste de un insumo: la de su sede, o la de la
 * sede activa en un alta. En la vista «Todas las sedes» con una sola moneda en
 * la clínica, esa. `null` mientras cargan las sedes o si no se puede saber.
 */
export function useInventoryCurrency(token: string, locationId: string | null | undefined): string | null {
  const state = useLocationsState(token);
  if (state.status !== 'ready') return null;
  const id = locationId ?? state.activeLocationId;
  if (id) return state.locations.find((l) => l.id === id)?.currency ?? null;
  const currencies = [...new Set(state.locations.map((l) => l.currency).filter((c): c is string => !!c))];
  return currencies.length === 1 ? currencies[0] : null;
}

export type SuppliersState =
  | { status: 'loading' }
  | { status: 'error'; message: string; retry: () => void }
  | { status: 'ready'; suppliers: InventorySupplier[] };

const suppliersCopy = { error: 'No pudimos cargar los proveedores.' };

/** Los proveedores de la clínica para el selector del insumo (solo si `enabled`). */
export function useSuppliers(token: string, enabled: boolean): SuppliersState {
  const [state, setState] = useState<SuppliersState>({ status: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setState({ status: 'loading' });
    listSuppliers(token)
      .then((suppliers) => {
        if (!cancelled) setState({ status: 'ready', suppliers });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setState({
            status: 'error',
            message: apiErrorMessage(err, suppliersCopy.error),
            retry: () => setReloadKey((k) => k + 1),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, enabled, reloadKey]);
  return state;
}

/**
 * El día civil de hoy en la sede de cada insumo (`YYYY-MM-DD`), para marcar un
 * lote caducado (su caducidad es anterior a hoy en SU sede). Devuelve `null`
 * mientras cargan las sedes o si la sede no tiene zona horaria.
 */
export function useLocationTodayResolver(token: string): (locationId: string | null | undefined) => string | null {
  const state = useLocationsState(token);
  return (locationId) => {
    if (state.status !== 'ready') return null;
    const id = locationId ?? state.activeLocationId;
    const zone = (id ? state.locations.find((l) => l.id === id) : state.locations[0])?.timeZone ?? null;
    return zone ? sedeToday(zone) : null;
  };
}

/** `useLocationTodayResolver` para una sola sede. */
export function useLocationToday(token: string, locationId: string | null | undefined): string | null {
  return useLocationTodayResolver(token)(locationId);
}

export type LotsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; lots: InventoryLot[] };

/** Los lotes de un insumo (con existencias, o todos con `includeEmpty`). */
export function useItemLots(
  token: string,
  itemId: string | null,
  options: { enabled: boolean; includeEmpty?: boolean; reloadKey?: number },
): LotsState & { reload: () => void } {
  const [state, setState] = useState<LotsState>({ status: 'idle' });
  const [ownKey, setOwnKey] = useState(0);
  const { enabled, includeEmpty = false, reloadKey = 0 } = options;
  useEffect(() => {
    if (!enabled || !itemId) {
      setState({ status: 'idle' });
      return;
    }
    let cancelled = false;
    setState({ status: 'loading' });
    listInventoryLots(token, itemId, { includeEmpty })
      .then((lots) => {
        if (!cancelled) setState({ status: 'ready', lots });
      })
      .catch((err: unknown) => {
        if (!cancelled) setState({ status: 'error', message: apiErrorMessage(err, lotsCopy.error) });
      });
    return () => {
      cancelled = true;
    };
  }, [token, itemId, enabled, includeEmpty, reloadKey, ownKey]);
  return { ...state, reload: () => setOwnKey((k) => k + 1) };
}

const lotsCopy = { error: 'No pudimos cargar los lotes.' };
