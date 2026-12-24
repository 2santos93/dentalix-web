'use client';
import * as React from 'react';
import { useCatalogCurrency } from '@/lib/odontogram/use-catalog-currency';
import { useEffect, useRef, useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import {
  listInventoryItems,
  createInventoryItem,
  updateInventoryItem,
  deleteInventoryItem,
  recordInventoryMovementDetailed,
  listInventoryMovements,
  type InventoryItem,
  type InventoryMovement,
} from '@/lib/inventory/inventory-api';
import {
  buildMovementInput,
  EMPTY_MOVEMENT_DRAFT,
  inventoryErrorMessage,
  stockSemaphore,
  type MovementDraft,
} from '@/lib/inventory/inventory-rules';
import { useDebouncedValue } from '@/lib/hooks/use-debounced-value';
import { useLocationsState } from '@/lib/locations/use-locations-state';
import Link from 'next/link';
import { ArrowLeftRight, CalendarClock, History, Pencil, Plus, ShieldCheck, ShoppingCart, Trash2, Truck } from 'lucide-react';
import { getTokenRole } from '@/lib/auth/token-role';
import { STERILIZATION_HREF, canUseSterilization } from '@/lib/sterilization/sterilization-api';
import { Button, buttonVariants } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { StatusBadge } from '@/components/ui/status-badge';
import { Switch } from '@/components/ui/switch';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { FormModal } from '@/components/shared/form-modal';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { Pagination } from '@/components/shared/pagination';
import { PageHeader } from '@/components/shared/page-header';
import { ListToolbar, ResultCount } from '@/components/shared/list-toolbar';
import type { RowAction } from '@/components/shared/row-actions';
import { InventoryScopeMarker } from '@/components/inventory/inventory-scope-marker';
import { MOVEMENT_TYPE_LABELS, MOVEMENT_TYPE_VARIANT, signedQuantity } from '@/components/inventory/movement-format';
import {
  useInventoryAbilities,
  useInventoryCurrency,
  useItemLots,
  useLocationTodayResolver,
  useSuppliers,
} from '@/components/inventory/inventory-hooks';
import {
  buildCreateItemPayload,
  buildUpdateItemPayload,
  itemDraftFrom,
  ItemFormFields,
  savedSalePrice,
  type ItemDraft,
} from '@/components/inventory/inventory-item-form';
import { ConsumedLots, MovementFields } from '@/components/inventory/inventory-movement-form';
import { NextExpiryCell } from '@/components/inventory/inventory-expiry';
import { StockValuationSummary } from '@/components/inventory/inventory-valuation';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';

// Search box waits this long after the last keystroke before hitting the
// server — same value/rationale as `AppointmentForm`'s
// `PATIENT_SEARCH_DEBOUNCE_MS`.
const SEARCH_DEBOUNCE_MS = 300;

// Copy as constants (i18n-ready) — es first, matches the rest of the app's
// copy convention (catalog-view.tsx / staff-view.tsx) until next-intl wiring
// lands.
const copy = {
  // Título y descripción viven en la vista, no en `page.tsx`: la acción primaria
  // va dentro de la barra de la lista y el estado que la abre (`openCreate`) es
  // de aquí.
  title: 'Inventario',
  description:
    'Controla los insumos de tu clínica: stock actual, mínimos, lotes con su caducidad y movimientos.',
  readOnlyDescription:
    'Consulta los insumos de tu clínica: stock actual, mínimos y lotes con su caducidad. Solo lectura.',
  expiringLink: 'Caducan pronto',
  toOrderLink: 'Por pedir',
  suppliersLink: 'Proveedores',
  // DX-192: el libro de esterilización (personal clínico; recepción no).
  sterilizationLink: 'Esterilización',
  shortcutsLabel: 'Vistas del inventario',
  colExpiry: 'Caduca',
  movementDone: (name: string) => `Movimiento registrado en ${name}.`,
  dismiss: 'Cerrar aviso',
  countNoun: 'insumo',
  countNounPlural: 'insumos',
  addToggle: 'Agregar insumo',
  createTitle: 'Agregar insumo',
  formDescription:
    'Registra un insumo para controlar su stock. El stock actual se calcula a partir de los movimientos (entradas, salidas y ajustes).',
  submit: 'Crear',
  tableLabel: 'Inventario',
  // Sin "Intenta de nuevo." — alimenta AsyncSection -> SectionError, que trae su propio botón.
  genericLoadError: 'No pudimos cargar el inventario.',
  genericCreateError: 'No pudimos crear el insumo. Intenta de nuevo.',
  // Inventario vacío de verdad (sin insumos registrados) vs. una búsqueda/
  // filtro sin resultados — dos mensajes distintos, no uno solo (ver
  // `hasActiveFilters` en el componente).
  empty: 'Todavía no hay insumos registrados.',
  emptyHint: 'Agrega tu primer insumo para controlar el stock.',
  emptyFiltered: 'Ningún insumo coincide con tu búsqueda.',
  emptyFilteredHint: 'Prueba con otro término o quita el filtro de bajo mínimo.',
  searchLabel: 'Buscar insumos',
  searchPlaceholder: 'Buscar por nombre o SKU…',
  lowStockOnlyLabel: 'Solo bajo mínimo',
  colItem: 'Insumo',
  colSku: 'SKU',
  colUnit: 'Unidad',
  colStock: 'Stock / mínimo',
  colStatus: 'Estado',
  // «3 / 5»: lo que importa es la comparación, así que van juntos.
  stockOfMin: (stock: string, min: number) => `${stock} / ${min}`,
  stockAria: (stock: string, min: number) => `Stock ${stock}, mínimo ${min}`,
  unknownValue: '—',

  // Editar / eliminar insumo.
  editButtonLabel: 'Editar',
  editAction: (name: string) => `Editar ${name}`,
  editTitle: 'Editar insumo',
  editSubmit: 'Guardar',
  genericEditError: 'No pudimos actualizar el insumo. Intenta de nuevo.',
  deleteButtonLabel: 'Eliminar',
  deleteAction: (name: string) => `Eliminar ${name}`,
  deleteTitle: 'Eliminar insumo',
  deleteDescription: (name: string) =>
    `${name} dejará de aparecer en el inventario. Sus movimientos quedan registrados.`,
  deleteConfirm: 'Sí, eliminar',
  genericDeleteError: 'No pudimos eliminar el insumo. Intenta de nuevo.',

  // Movimientos (entrada/salida/ajuste).
  movementButtonLabel: 'Registrar movimiento',
  historyButtonLabel: 'Ver historial',
  movementAction: (name: string) => `Movimiento de ${name}`,
  historyAction: (name: string) => `Historial de ${name}`,
  movementTitle: 'Registrar movimiento',
  movementDescription:
    'El stock se recalcula a partir de todos los movimientos registrados para este insumo.',
  movementSubmit: 'Registrar',
  genericMovementError: 'No pudimos registrar el movimiento. Intenta de nuevo.',

  historyTitle: (name: string) => `Historial de movimientos — ${name}`,
  historyDescription: 'Todos los movimientos de entrada, salida y ajuste registrados para este insumo.',
  historyTableLabel: 'Movimientos',
  colMovementDate: 'Fecha',
  colMovementType: 'Tipo',
  colMovementQuantity: 'Cantidad',
  colMovementReason: 'Motivo',
  colMovementLot: 'Lote',
  movementLot: (n: string) => `Lote ${n}`,
  movementReasonFallback: '—',
  // Sin "Intenta de nuevo." — alimenta AsyncSection -> SectionError, que trae su propio botón.
  genericHistoryError: 'No pudimos cargar el historial.',
  emptyHistory: 'Este insumo todavía no tiene movimientos.',
};

// Diálogo de lectura a pantalla completa en el teléfono (el historial puede ser
// largo y una tarjeta flotante con 2rem de margen lo deja en medio scroll).
const PHONE_FULLSCREEN =
  'max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0';

/** Stock con su unidad de lectura: `undefined` (la API no lo calculó) es «—», nunca 0. */
function stockText(item: InventoryItem): string {
  return item.stock === undefined ? copy.unknownValue : String(item.stock);
}

interface InventoryViewProps {
  token: string;
}

/**
 * Inventory management screen — list of insumos with computed stock/lowStock
 * + a create modal. Mirrors `CatalogView`'s shape (list via `AsyncSection` +
 * `FormModal` + `refreshInPlace` after mutation): both are the same
 * "clinic-config list you manage" pattern.
 *
 * `stock`/`lowStock` always come from the API — they're derived server-side
 * from the movement ledger and never computed or cached here.
 */
export function InventoryView({ token }: InventoryViewProps) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // DX-354b: el movimiento no trae sede: las fechas del historial salen con la sede de la pantalla.
  const stamp = useSedeStamp(token);

  // Búsqueda, filtro de bajo mínimo y paginación: viven en estado del
  // componente (no en la URL, a propósito — ver el plan). `query` es lo que
  // se escribe; `debouncedQuery` (300ms) es lo que de verdad dispara la
  // petición, igual que `AppointmentForm`'s `debouncedPatientQuery`.
  // `total`/`pageSize` vuelven DEL servidor, igual que en `patients/page.tsx`
  // — nunca se asume el valor pedido.
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(0);
  // Filtros efectivamente usados en la última carga completada — separado de
  // `debouncedQuery`/`lowStockOnly` para que el mensaje de "sin resultados"
  // no cambie a mitad del debounce, antes de que la petición correspondiente
  // haya vuelto.
  const [activeFilters, setActiveFilters] = useState({ query: '', lowStockOnly: false });
  // Recuerda los filtros de la última petición DISPARADA (no completada) para
  // decidir, en el efecto de abajo, si un cambio de query/lowStockOnly debe
  // resetear la página a 1 antes de pedir — ver el comentario en el efecto.
  const lastRequestedFiltersRef = useRef({ query: debouncedQuery, lowStockOnly });
  const hasActiveFilters = activeFilters.query !== '' || activeFilters.lowStockOnly;

  // The create and edit flows share this same FormModal: `editingItem`
  // doubles as the "which insumo" AND the create/edit mode switch (`null` =
  // crear), same convention as `movementItem`/`historyItem` below — except
  // `showForm` stays a separate open flag because create mode needs the
  // modal open with `editingItem === null`.
  const [showForm, setShowForm] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [draft, setDraft] = useState<ItemDraft>(() => itemDraftFrom());
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Delete confirmation: `deletingItem` doubles as the ConfirmDialog's target
  // insumo AND its open flag, same convention as `movementItem`. `updatingId`
  // disables the in-flight row's controls, same as `staff-view.tsx`.
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [deletingItem, setDeletingItem] = useState<InventoryItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Movimientos (entrada/salida/ajuste): `movementItem` doubles as the
  // modal's target insumo AND its open flag — same "record !== null is open"
  // convention as `TreatmentPlansTab`'s `receiptPayment`.
  const [movementItem, setMovementItem] = useState<InventoryItem | null>(null);
  const [movementDraft, setMovementDraft] = useState<MovementDraft>(EMPTY_MOVEMENT_DRAFT);
  const [movementSubmitting, setMovementSubmitting] = useState(false);
  const [movementError, setMovementError] = useState<string | null>(null);
  // DX-078: tras registrar, qué lotes se tocaron (una salida FEFO puede repartirse).
  const [lastMovement, setLastMovement] = useState<{ name: string; unit: string; movements: InventoryMovement[] } | null>(
    null,
  );

  const abilities = useInventoryAbilities(token);
  // DX-579: la moneda del precio de venta, solo con el formulario abierto.
  const saleCurrency = useCatalogCurrency(token, showForm && abilities.canSeeCost);
  const locations = useLocationsState(token);
  const activeLocationId = locations.status === 'ready' ? locations.activeLocationId : null;
  const todayFor = useLocationTodayResolver(token);
  const suppliers = useSuppliers(token, showForm);
  const formCurrency = useInventoryCurrency(token, editingItem?.locationId);
  const movementCurrency = useInventoryCurrency(token, movementItem?.locationId);
  const movementLots = useItemLots(token, movementItem?.id ?? null, {
    enabled: movementItem !== null && movementItem.tracksLots && movementDraft.type !== 'IN',
  });

  // Historial de movimientos: `historyItem` doubles as the panel's target
  // insumo AND its open flag, same convention as `movementItem` above. Owns
  // its own loading/error state — a failure here must never break the main
  // table.
  const [historyItem, setHistoryItem] = useState<InventoryItem | null>(null);
  const [historyMovements, setHistoryMovements] = useState<InventoryMovement[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Params for the current filters at a given page — shared by the load
  // effect below and `refreshInPlace` (a mutation refetches the CURRENT page/
  // filters, not page 1 unconditionally).
  function buildListParams(forPage: number) {
    const trimmedQuery = debouncedQuery.trim();
    return {
      ...(trimmedQuery ? { query: trimmedQuery } : {}),
      page: forPage,
      ...(lowStockOnly ? { lowStockOnly: true as const } : {}),
    };
  }

  useEffect(() => {
    if (!token) return;

    // Typing or toggling the filter must reset to page 1. Doing that AND
    // fetching in the same effect run would fire two requests (once with the
    // stale page, once after the reset): instead, when the filters actually
    // changed since the last request and we're not already on page 1, reset
    // the page and bail without fetching — the resulting re-render (page 1)
    // reruns this effect, which then falls through to the real fetch below
    // with the filters already in sync. Exactly one request either way.
    const filtersChanged =
      lastRequestedFiltersRef.current.query !== debouncedQuery ||
      lastRequestedFiltersRef.current.lowStockOnly !== lowStockOnly;
    if (filtersChanged && page !== 1) {
      lastRequestedFiltersRef.current = { query: debouncedQuery, lowStockOnly };
      setPage(1);
      return;
    }
    lastRequestedFiltersRef.current = { query: debouncedQuery, lowStockOnly };

    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const data = await listInventoryItems(token, buildListParams(page));
        if (cancelled) return;
        setItems(data.items);
        setTotal(data.total);
        setPageSize(data.pageSize);
        // Snapshots the filters THIS response actually used — drives the
        // "no hay insumos" vs. "ningún insumo coincide" choice below without
        // flickering mid-debounce, before the matching response is back.
        setActiveFilters({ query: debouncedQuery.trim(), lowStockOnly });
        setLoadError(null);
      } catch (err) {
        if (cancelled) return;
        setLoadError(apiErrorMessage(err, copy.genericLoadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
    // `buildListParams` is intentionally excluded: it's a plain function
    // closing over `debouncedQuery`/`lowStockOnly`/`page`, all three already
    // listed below — adding it would just be the same values under a
    // different name, recreated fresh every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, debouncedQuery, lowStockOnly, page, reloadKey]);

  function refreshInPlace(): Promise<void> {
    if (!token) return Promise.resolve();
    return listInventoryItems(token, buildListParams(page))
      .then((data) => {
        setItems(data.items);
        setTotal(data.total);
        setPageSize(data.pageSize);
        setLoadError(null);
      })
      .catch((err) => {
        setLoadError(apiErrorMessage(err, copy.genericLoadError));
      });
  }

  function resetForm() {
    setDraft(itemDraftFrom());
  }

  function openCreate() {
    resetForm();
    setEditingItem(null);
    setFormError(null);
    setShowForm(true);
  }

  function openEdit(item: InventoryItem) {
    setDraft(itemDraftFrom(item));
    setEditingItem(item);
    setFormError(null);
    setShowForm(true);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    const options = { canSeeCost: abilities.canSeeCost, currency: formCurrency, saleCurrency: saleCurrency ?? null };
    // Vacíos: en el alta no viajan; en la edición viajan como `null` (un PATCH
    // que omite el campo lo dejaría como estaba).
    let save: () => Promise<unknown>;
    if (editingItem) {
      const built = buildUpdateItemPayload(draft, editingItem, options);
      if (!built.ok) return setFormError(built.error);
      save = () => updateInventoryItem(token, editingItem.id, built.payload);
    } else {
      const built = buildCreateItemPayload(draft, options);
      if (!built.ok) return setFormError(built.error);
      save = () => createInventoryItem(token, built.payload);
    }
    setSaving(true);
    try {
      await save();
      resetForm();
      setShowForm(false);
      setEditingItem(null);
      await refreshInPlace();
    } catch (err) {
      // El texto del servidor solo si ya viene en español (p. ej. el 409 de
      // nombre repetido); si no, el genérico de la pantalla.
      setFormError(
        inventoryErrorMessage(err, editingItem ? copy.genericEditError : copy.genericCreateError),
      );
    } finally {
      setSaving(false);
    }
  }

  function handleFormOpenChange(next: boolean) {
    setShowForm(next);
    if (!next) {
      setFormError(null);
      resetForm();
      setEditingItem(null);
    }
  }

  function openDelete(item: InventoryItem) {
    setDeleteError(null);
    setDeletingItem(item);
  }

  function handleDeleteOpenChange(next: boolean) {
    if (!next) {
      setDeletingItem(null);
      setDeleteError(null);
    }
  }

  async function handleDelete() {
    if (!deletingItem) return;
    setUpdatingId(deletingItem.id);
    setDeleteError(null);
    try {
      await deleteInventoryItem(token, deletingItem.id);
      setDeletingItem(null);
      await refreshInPlace();
    } catch (err) {
      // Movements have `onDelete: Restrict` at the DB level, so the backend
      // can reject the delete; its Spanish message is kept by apiErrorMessage.
      setDeleteError(apiErrorMessage(err, copy.genericDeleteError));
    } finally {
      setUpdatingId(null);
    }
  }

  function openMovement(item: InventoryItem) {
    setMovementDraft(EMPTY_MOVEMENT_DRAFT);
    setMovementError(null);
    setLastMovement(null);
    setMovementItem(item);
  }

  function handleMovementOpenChange(next: boolean) {
    if (!next) {
      setMovementItem(null);
      setMovementError(null);
    }
  }

  async function handleMovementSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMovementError(null);
    if (!movementItem) return;

    const built = buildMovementInput(movementDraft, {
      tracksLots: movementItem.tracksLots,
      canSeeCost: abilities.canSeeCost,
      currency: movementCurrency ?? '',
    });
    if (!built.ok) {
      setMovementError(built.error);
      return;
    }

    setMovementSubmitting(true);
    try {
      const recorded = await recordInventoryMovementDetailed(token, movementItem.id, built.input);
      setLastMovement({ name: movementItem.name, unit: movementItem.unit, movements: recorded.movements });
      setMovementItem(null);
      // Stock is recomputed server-side from the movement ledger — re-read
      // the list rather than adjusting any number locally, and await it
      // BEFORE clearing `movementSubmitting` (same "await the refresh before
      // re-enabling" pattern as `treatment-plans-tab.tsx`).
      await refreshInPlace();
    } catch (err) {
      // El mensaje del servidor en español (p. ej. stock insuficiente en una
      // salida) se conserva; el técnico se sustituye (apiErrorMessage).
      setMovementError(inventoryErrorMessage(err, copy.genericMovementError));
    } finally {
      setMovementSubmitting(false);
    }
  }

  function openHistory(item: InventoryItem) {
    setHistoryItem(item);
    setHistoryMovements([]);
    setHistoryError(null);
    setHistoryLoading(true);
    listInventoryMovements(token, item.id)
      .then((data) => {
        setHistoryMovements(data);
        setHistoryError(null);
      })
      .catch((err) => {
        setHistoryError(apiErrorMessage(err, copy.genericHistoryError));
      })
      .finally(() => setHistoryLoading(false));
  }

  function handleHistoryOpenChange(next: boolean) {
    if (!next) setHistoryItem(null);
  }

  // Teléfono: nombre y «3 / 5» en la línea 1; SKU · unidad · «Bajo stock» en la
  // 2 (la unidad en la línea 1 recortaba el nombre a la mitad).
  // Solo lo anómalo lleva chip: un «OK» verde en cada fila sana es ruido.
  const columns: DataListColumn<InventoryItem>[] = [
    { id: 'name', header: copy.colItem, mobile: 'primary', cell: (item) => item.name },
    {
      id: 'sku',
      header: copy.colSku,
      cell: (item) => (item.sku ? <span className="t-id text-muted">{item.sku}</span> : null),
      mobileCell: (item) => (item.sku ? <span className="t-id">{item.sku}</span> : null),
    },
    { id: 'unit', header: copy.colUnit, cell: (item) => item.unit, cellClassName: 'text-muted' },
    {
      id: 'expiry',
      header: copy.colExpiry,
      cell: (item) => (
        <NextExpiryCell
          nextExpiry={item.nextExpiry}
          today={todayFor(item.locationId)}
          civilDate={(day) => stamp.civilDate(day, item.locationId)}
        />
      ),
      mobileCell: (item) =>
        item.nextExpiry ? (
          <NextExpiryCell
            nextExpiry={item.nextExpiry}
            today={todayFor(item.locationId)}
            civilDate={(day) => stamp.civilDate(day, item.locationId)}
            compact
          />
        ) : null,
    },
    {
      id: 'stock',
      header: copy.colStock,
      numeric: true,
      mobile: 'trailing',
      cell: (item) => (
        <span aria-label={copy.stockAria(stockText(item), item.minStock)}>
          {copy.stockOfMin(stockText(item), item.minStock)}
        </span>
      ),
    },
    {
      id: 'status',
      header: copy.colStatus,
      // DX-078: semáforo completo (sin stock / bajo mínimo / suficiente). En el
      // teléfono solo lo anómalo lleva chip: un «Suficiente» en cada fila es ruido.
      cell: (item) => <StatusBadge kind="inventoryStock" status={stockSemaphore(item)} />,
      mobileCell: (item) => {
        const status = stockSemaphore(item);
        return status === 'OUT' || status === 'LOW' ? <StatusBadge kind="inventoryStock" status={status} /> : null;
      },
    },
  ];

  function rowActions(item: InventoryItem): RowAction[] {
    const updating = updatingId === item.id;
    // RECEPTION: solo lectura (la API le daría 403 al ajustar).
    if (!abilities.canWrite) {
      return [{ label: copy.historyButtonLabel, icon: <History />, disabled: updating, onSelect: () => openHistory(item) }];
    }
    return [
      { label: copy.movementButtonLabel, icon: <ArrowLeftRight />, disabled: updating, onSelect: () => openMovement(item) },
      { label: copy.historyButtonLabel, icon: <History />, disabled: updating, onSelect: () => openHistory(item) },
      { label: copy.editButtonLabel, icon: <Pencil />, disabled: updating, onSelect: () => openEdit(item) },
      {
        label: copy.deleteButtonLabel,
        icon: <Trash2 />,
        destructive: true,
        separatorBefore: true,
        disabled: updating,
        onSelect: () => openDelete(item),
      },
    ];
  }

  const movementColumns: DataListColumn<InventoryMovement>[] = [
    {
      id: 'date',
      header: copy.colMovementDate,
      mobile: 'meta',
      cellClassName: 'tabular-nums',
      // Texto plano (no un <span>): así la tabla puede decir «Sin dato» al lector cuando falta el formato.
      cell: (m) => stamp.dateTime(m.occurredAt),
      // DESIGN «Tables»: en el teléfono, sin formato la celda se omite en vez de decir «—».
      mobileCell: (m) => stamp.maybe.dateTime(m.occurredAt),
    },
    {
      id: 'type',
      header: copy.colMovementType,
      mobile: 'primary',
      cell: (m) => <Badge variant={MOVEMENT_TYPE_VARIANT[m.type]}>{MOVEMENT_TYPE_LABELS[m.type]}</Badge>,
    },
    { id: 'quantity', header: copy.colMovementQuantity, numeric: true, mobile: 'trailing', cell: (m) => signedQuantity(m) },
    {
      id: 'lot',
      header: copy.colMovementLot,
      cell: (m) => (m.lotNumber ? <span className="t-id">{m.lotNumber}</span> : null),
      mobileCell: (m) => (m.lotNumber ? copy.movementLot(m.lotNumber) : null),
    },
    {
      id: 'reason',
      header: copy.colMovementReason,
      cell: (m) => <span className="text-muted">{m.reason ?? copy.movementReasonFallback}</span>,
      mobileCell: (m) => m.reason ?? null,
    },
  ];

  return (
    <>
      <PageHeader
        title={copy.title}
        description={abilities.canWrite ? copy.description : copy.readOnlyDescription}
        meta={<InventoryScopeMarker token={token} />}
      />

      {/* DX-078: las vistas del inventario (las tres abren a quien lee el inventario)
          y, solo para ADMIN, el stock valorado por sede. */}
      <div className="-mt-2 mb-8 flex flex-col gap-6">
        <nav aria-label={copy.shortcutsLabel} className="flex flex-wrap gap-2">
          <Link href="/inventory/caducan-pronto" className={buttonVariants({ variant: 'secondary' })}>
            <CalendarClock aria-hidden /> {copy.expiringLink}
          </Link>
          <Link href="/inventory/por-pedir" className={buttonVariants({ variant: 'secondary' })}>
            <ShoppingCart aria-hidden /> {copy.toOrderLink}
          </Link>
          <Link href="/inventory/proveedores" className={buttonVariants({ variant: 'secondary' })}>
            <Truck aria-hidden /> {copy.suppliersLink}
          </Link>
          {canUseSterilization(getTokenRole(token)) ? (
            <Link href={STERILIZATION_HREF} className={buttonVariants({ variant: 'secondary' })}>
              <ShieldCheck aria-hidden /> {copy.sterilizationLink}
            </Link>
          ) : null}
        </nav>

        {abilities.canSeeCost && locations.status !== 'loading' ? (
          <StockValuationSummary token={token} scopeKey={activeLocationId ?? 'all'} />
        ) : null}
      </div>

      <FormModal
        open={showForm}
        onOpenChange={handleFormOpenChange}
        title={editingItem ? copy.editTitle : copy.createTitle}
        description={copy.formDescription}
        onSubmit={handleSubmit}
        submitLabel={editingItem ? copy.editSubmit : copy.submit}
        submitting={saving}
        error={formError}
        size="lg"
        touchTargets
      >
        <ItemFormFields
          idPrefix="inventory"
          draft={draft}
          onChange={setDraft}
          suppliers={suppliers}
          canSeeCost={abilities.canSeeCost}
          currency={formCurrency}
          saleCurrency={saleCurrency}
          savedPrice={savedSalePrice(editingItem)}
          money={stamp.money}
          currentStock={editingItem ? editingItem.stock : undefined}
        />
      </FormModal>

      {/* Un solo bloque apretado (12px) para filtrar → contar → leer: los tres
          pasos son el mismo gesto. La separación grande de la página es la que
          hay sobre él, contra la cabecera. */}
      <div className="flex flex-col gap-3">
        <ListToolbar
          searchLabel={copy.searchLabel}
          searchPlaceholder={copy.searchPlaceholder}
          value={query}
          onChange={setQuery}
          action={
            abilities.canWrite ? (
              <Button type="button" onClick={openCreate}>
                <Plus /> {copy.addToggle}
              </Button>
            ) : undefined
          }
        >
          {/* Filtro que se aplica al momento: un Switch, no una casilla suelta.
              La fila entera (etiqueta incluida) es el blanco; a 40px se alinea
              con el buscador. */}
          <Switch
            label={copy.lowStockOnlyLabel}
            checked={lowStockOnly}
            onChange={(e) => setLowStockOnly(e.target.checked)}
            className="items-center sm:h-10 sm:py-0 sm:pointer-coarse:h-11"
          />
        </ListToolbar>

        {lastMovement ? (
          <div className="flex flex-col gap-2">
            <p role="status" className="text-sm text-ink">
              {copy.movementDone(lastMovement.name)}
            </p>
            <ConsumedLots movements={lastMovement.movements} unit={lastMovement.unit} />
          </div>
        ) : null}

        {!loading && !loadError ? (
          <ResultCount
            total={total}
            noun={copy.countNoun}
            nounPlural={copy.countNounPlural}
          />
        ) : null}

        <AsyncSection
          loading={loading}
          error={loadError}
          onRetry={() => setReloadKey((k) => k + 1)}
          isEmpty={items.length === 0}
          emptyTitle={hasActiveFilters ? copy.emptyFiltered : copy.empty}
          emptyDescription={hasActiveFilters ? copy.emptyFilteredHint : copy.emptyHint}
          skeleton={<TableSkeleton rows={4} />}
        >
          <DataList
            label={copy.tableLabel}
            rows={items}
            columns={columns}
            getRowKey={(item) => item.id}
            getRowHref={(item) => `/inventory/${item.id}`}
            rowActions={rowActions}
            getRowLabel={(item) => item.name}
          />
        </AsyncSection>

        <Pagination
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={setPage}
          disabled={loading}
        />
      </div>

      <FormModal
        open={movementItem !== null}
        onOpenChange={handleMovementOpenChange}
        title={copy.movementTitle}
        description={copy.movementDescription}
        onSubmit={handleMovementSubmit}
        submitLabel={copy.movementSubmit}
        submitting={movementSubmitting}
        error={movementError}
        touchTargets
      >
        {movementItem ? (
          <MovementFields
            idPrefix="movement"
            draft={movementDraft}
            onChange={setMovementDraft}
            tracksLots={movementItem.tracksLots}
            canSeeCost={abilities.canSeeCost}
            currency={movementCurrency}
            unit={movementItem.unit}
            lots={movementLots}
            today={todayFor(movementItem.locationId)}
            civilDate={(day) => stamp.civilDate(day, movementItem.locationId)}
            money={stamp.money}
          />
        ) : null}
      </FormModal>

      <Dialog open={historyItem !== null} onOpenChange={handleHistoryOpenChange}>
        <DialogContent className={`max-w-2xl content-start ${PHONE_FULLSCREEN}`}>
          <DialogHeader>
            <DialogTitle>{historyItem ? copy.historyTitle(historyItem.name) : copy.historyTitle('')}</DialogTitle>
            <DialogDescription>{copy.historyDescription}</DialogDescription>
          </DialogHeader>
          <SedeStampNote stamp={stamp} />
          <AsyncSection
            loading={historyLoading}
            error={historyError}
            onRetry={() => {
              if (historyItem) openHistory(historyItem);
            }}
            isEmpty={historyMovements.length === 0}
            emptyTitle={copy.emptyHistory}
            skeleton={<TableSkeleton rows={3} />}
          >
            <DataList
              label={copy.historyTableLabel}
              rows={historyMovements}
              columns={movementColumns}
              getRowKey={(movement) => movement.id}
            />
          </AsyncSection>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deletingItem !== null}
        onOpenChange={handleDeleteOpenChange}
        title={copy.deleteTitle}
        description={deletingItem ? copy.deleteDescription(deletingItem.name) : undefined}
        confirmLabel={copy.deleteConfirm}
        confirming={deletingItem !== null && updatingId === deletingItem.id}
        error={deleteError}
        onConfirm={handleDelete}
      />
    </>
  );
}
