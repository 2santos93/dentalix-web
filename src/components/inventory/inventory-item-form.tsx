'use client';
import * as React from 'react';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { FormField } from '@/components/shared/form-field';
import { MoneyInput } from '@/components/shared/money-input';
import { InlineError } from '@/components/errors/inline-error';
import { Button } from '@/components/ui/button';
import { moneyInputText, parseMoneyInput } from '@/lib/format/money';
import type {
  CreateInventoryItemInput,
  InventoryItem,
  UpdateInventoryItemInput,
} from '@/lib/inventory/inventory-api';
import type { SuppliersState } from './inventory-hooks';

export const itemFormCopy = {
  nameLabel: 'Nombre',
  unitLabel: 'Unidad',
  unitPlaceholder: 'caja, cartucho, ml',
  skuLabel: 'SKU',
  minStockLabel: 'Stock mínimo',
  maxStockLabel: 'Stock máximo (opcional)',
  maxStockHint: 'Con máximo, «Por pedir» sugiere completar hasta él; sin máximo, hasta dos veces el mínimo.',
  supplierLabel: 'Proveedor habitual',
  supplierNone: 'Sin proveedor',
  suppliersLoading: 'Cargando proveedores…',
  suppliersRetry: 'Reintentar',
  unitCostLabel: 'Coste de referencia por unidad',
  unitCostHint: 'Solo lo ve la administración. Valora el stock y estima «Por pedir».',
  unitCostNoCurrency: 'La sede no tiene moneda configurada: no se puede registrar el coste.',
  tracksLotsLabel: 'Controla lotes y caducidad',
  tracksLotsDescription: 'Cada entrada pide número de lote y fecha de caducidad; las salidas descuentan primero el lote que caduca antes.',
  tracksLotsLocked: 'Solo se puede cambiar con el stock a 0.',
  sellableLabel: 'Se vende en el mostrador',
  sellableDescription: 'Aparece en «Vender producto» de la Caja y de la ficha. Un lector de códigos de barras lo encuentra por su SKU.',
  salePriceLabel: 'Precio de venta por unidad',
  saleNoCurrency: 'Elige la moneda del catálogo en Ajustes para poder poner precio.',
  salePriceOtherCurrency: (price: string, currency: string) => `El precio actual es ${price}. Si lo cambias, quedará en ${currency}.`,
  salePriceMissing: 'Para venderlo, indica su precio de venta.',
  notesLabel: 'Notas',
  maxBelowMin: 'El stock máximo no puede ser menor que el stock mínimo.',
  invalidNumber: 'Escribe un número de 0 o más.',
};
const copy = itemFormCopy;

export interface ItemDraft {
  name: string;
  unit: string;
  sku: string;
  minStock: string;
  maxStock: string;
  supplierId: string;
  unitCost: string;
  tracksLots: boolean;
  sellable: boolean;
  salePrice: string;
  notes: string;
}

export function itemDraftFrom(item?: InventoryItem | null): ItemDraft {
  if (!item) {
    return {
      name: '',
      unit: '',
      sku: '',
      minStock: '',
      maxStock: '',
      supplierId: '',
      unitCost: '',
      tracksLots: false,
      sellable: false,
      salePrice: '',
      notes: '',
    };
  }
  return {
    name: item.name,
    unit: item.unit,
    sku: item.sku ?? '',
    minStock: String(item.minStock),
    maxStock: item.maxStock === null ? '' : String(item.maxStock),
    supplierId: item.supplierId ?? '',
    unitCost: item.unitCost === undefined || item.unitCost === null ? '' : moneyInputText(item.unitCost),
    tracksLots: item.tracksLots,
    sellable: item.sellable,
    salePrice: item.salePrice === null ? '' : moneyInputText(item.salePrice),
    notes: item.notes ?? '',
  };
}

type Built<T> = { ok: true; payload: T } | { ok: false; error: string };

interface BuildOptions {
  canSeeCost: boolean;
  currency: string | null;
  /** DX-579: la moneda del catálogo, la del precio de venta. */
  saleCurrency: string | null;
}

/** Lee los campos numéricos y el coste; el error, con el texto de la API cuando lo hay. */
function readCommon(draft: ItemDraft, options: BuildOptions) {
  const minStock = draft.minStock.trim() === '' ? 0 : Number(draft.minStock);
  if (Number.isNaN(minStock) || minStock < 0) return { ok: false as const, error: copy.invalidNumber };
  let maxStock: number | null = null;
  if (draft.maxStock.trim() !== '') {
    maxStock = Number(draft.maxStock);
    if (Number.isNaN(maxStock) || maxStock < 0) return { ok: false as const, error: copy.invalidNumber };
    if (maxStock < minStock) return { ok: false as const, error: copy.maxBelowMin };
  }
  let unitCost: number | null = null;
  if (options.canSeeCost && options.currency && draft.unitCost.trim() !== '') {
    const parsed = parseMoneyInput(draft.unitCost, options.currency);
    if (!parsed.ok) return { ok: false as const, error: parsed.message };
    unitCost = parsed.value;
  }
  // DX-579: el precio lo pone la administración, como el coste.
  let salePrice: number | null = null;
  if (options.canSeeCost && draft.sellable) {
    if (!options.saleCurrency) return { ok: false as const, error: copy.saleNoCurrency };
    if (draft.salePrice.trim() === '') return { ok: false as const, error: copy.salePriceMissing };
    const parsed = parseMoneyInput(draft.salePrice, options.saleCurrency);
    if (!parsed.ok) return { ok: false as const, error: parsed.message };
    if (parsed.value <= 0) return { ok: false as const, error: copy.salePriceMissing };
    salePrice = parsed.value;
  }
  return { ok: true as const, minStock, maxStock, unitCost, salePrice };
}

/** Cuerpo del alta: lo vacío no viaja; el coste, solo si la sesión es ADMIN. */
export function buildCreateItemPayload(draft: ItemDraft, options: BuildOptions): Built<CreateInventoryItemInput> {
  const common = readCommon(draft, options);
  if (!common.ok) return common;
  const sku = draft.sku.trim();
  const notes = draft.notes.trim();
  return {
    ok: true,
    payload: {
      name: draft.name.trim(),
      unit: draft.unit.trim(),
      minStock: common.minStock,
      tracksLots: draft.tracksLots,
      ...(sku ? { sku } : {}),
      ...(notes ? { notes } : {}),
      ...(common.maxStock !== null ? { maxStock: common.maxStock } : {}),
      ...(draft.supplierId ? { supplierId: draft.supplierId } : {}),
      ...(options.canSeeCost && common.unitCost !== null ? { unitCost: common.unitCost } : {}),
      ...(common.salePrice !== null ? { sellable: true, salePrice: common.salePrice } : {}),
    },
  };
}

/**
 * Cuerpo de la edición: un campo vaciado viaja como `null` (en un PATCH,
 * omitirlo lo dejaría como estaba). El coste solo viaja siendo ADMIN (si no,
 * 403) y «controla lotes» solo si cambió (cambiarlo exige stock 0).
 */
export function buildUpdateItemPayload(
  draft: ItemDraft,
  item: InventoryItem,
  options: BuildOptions,
): Built<UpdateInventoryItemInput> {
  const common = readCommon(draft, options);
  if (!common.ok) return common;
  const payload: UpdateInventoryItemInput = {
    name: draft.name.trim(),
    unit: draft.unit.trim(),
    minStock: common.minStock,
    sku: draft.sku.trim() || null,
    notes: draft.notes.trim() || null,
    maxStock: common.maxStock,
    supplierId: draft.supplierId || null,
  };
  if (options.canSeeCost && options.currency) payload.unitCost = common.unitCost;
  if (draft.tracksLots !== item.tracksLots) payload.tracksLots = draft.tracksLots;
  // DX-579: solo lo que cambia: reenviar el precio lo pasaría a la moneda de hoy.
  if (options.canSeeCost && draft.sellable !== item.sellable) payload.sellable = draft.sellable;
  if (common.salePrice !== null && common.salePrice !== item.salePrice) payload.salePrice = common.salePrice;
  return { ok: true, payload };
}

/** DX-579: el precio guardado de un artículo, con su moneda. */
export function savedSalePrice(item: InventoryItem | null | undefined): { amount: number; currency: string } | null {
  return item?.salePrice != null && item.salePriceCurrency
    ? { amount: item.salePrice, currency: item.salePriceCurrency }
    : null;
}

interface ItemFormFieldsProps {
  idPrefix: string;
  draft: ItemDraft;
  onChange: (next: ItemDraft) => void;
  suppliers: SuppliersState;
  canSeeCost: boolean;
  currency: string | null;
  /** DX-579: la moneda del catálogo; `undefined` mientras carga. */
  saleCurrency: string | null | undefined;
  /** DX-579: en la edición, el precio guardado (puede estar en otra moneda). */
  savedPrice?: { amount: number; currency: string } | null;
  money: (amount: number, currency: string) => string;
  /** En la edición: el stock actual (cambiar «controla lotes» exige 0). */
  currentStock?: number;
}

/** Los campos del insumo (alta y edición, en la lista y en la ficha). */
export function ItemFormFields({
  idPrefix,
  draft,
  onChange,
  suppliers,
  canSeeCost,
  currency,
  saleCurrency,
  savedPrice = null,
  money,
  currentStock,
}: ItemFormFieldsProps) {
  const set = <K extends keyof ItemDraft>(key: K, value: ItemDraft[K]) => onChange({ ...draft, [key]: value });
  const id = (name: string) => `${idPrefix}-${name}`;
  const tracksLotsLocked = currentStock !== undefined && currentStock !== 0;

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField htmlFor={id('name')} label={copy.nameLabel}>
          <Input id={id('name')} type="text" required value={draft.name} onChange={(e) => set('name', e.target.value)} />
        </FormField>
        <FormField htmlFor={id('unit')} label={copy.unitLabel}>
          <Input
            id={id('unit')}
            type="text"
            required
            placeholder={copy.unitPlaceholder}
            value={draft.unit}
            onChange={(e) => set('unit', e.target.value)}
          />
        </FormField>
        <FormField htmlFor={id('sku')} label={copy.skuLabel}>
          <Input id={id('sku')} type="text" value={draft.sku} onChange={(e) => set('sku', e.target.value)} />
        </FormField>
        <FormField htmlFor={id('supplier')} label={copy.supplierLabel}>
          {suppliers.status === 'error' ? (
            <div className="flex flex-col items-start gap-2">
              <InlineError>{suppliers.message}</InlineError>
              <Button type="button" variant="secondary" size="sm" onClick={suppliers.retry}>
                {copy.suppliersRetry}
              </Button>
            </div>
          ) : (
            <NativeSelect
              id={id('supplier')}
              value={draft.supplierId}
              disabled={suppliers.status !== 'ready'}
              onChange={(e) => set('supplierId', e.target.value)}
            >
              <option value="">{suppliers.status === 'ready' ? copy.supplierNone : copy.suppliersLoading}</option>
              {suppliers.status === 'ready'
                ? suppliers.suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))
                : null}
            </NativeSelect>
          )}
        </FormField>
        <FormField htmlFor={id('min-stock')} label={copy.minStockLabel}>
          <Input
            id={id('min-stock')}
            type="number"
            inputMode="decimal"
            min={0}
            step="0.001"
            required
            value={draft.minStock}
            onChange={(e) => set('minStock', e.target.value)}
          />
        </FormField>
        <FormField htmlFor={id('max-stock')} label={copy.maxStockLabel} hint={copy.maxStockHint}>
          <Input
            id={id('max-stock')}
            type="number"
            inputMode="decimal"
            min={0}
            step="0.001"
            value={draft.maxStock}
            onChange={(e) => set('maxStock', e.target.value)}
          />
        </FormField>
      </div>

      {canSeeCost ? (
        <FormField
          htmlFor={id('unit-cost')}
          label={currency ? `${copy.unitCostLabel} (${currency})` : copy.unitCostLabel}
          hint={currency ? copy.unitCostHint : copy.unitCostNoCurrency}
        >
          <MoneyInput
            id={id('unit-cost')}
            value={draft.unitCost}
            onValueChange={(text) => set('unitCost', text)}
            currency={currency ?? ''}
            disabled={!currency}
            money={money}
          />
        </FormField>
      ) : null}

      <Switch
        id={id('tracks-lots')}
        label={copy.tracksLotsLabel}
        description={tracksLotsLocked ? `${copy.tracksLotsDescription} ${copy.tracksLotsLocked}` : copy.tracksLotsDescription}
        checked={draft.tracksLots}
        disabled={tracksLotsLocked}
        onChange={(e) => set('tracksLots', e.target.checked)}
      />

      {canSeeCost ? (
        <>
          <Switch
            id={id('sellable')}
            label={copy.sellableLabel}
            description={saleCurrency === null ? copy.saleNoCurrency : copy.sellableDescription}
            checked={draft.sellable}
            disabled={!saleCurrency && !draft.sellable}
            onChange={(e) => set('sellable', e.target.checked)}
          />
          {draft.sellable ? (
            <FormField
              htmlFor={id('sale-price')}
              label={saleCurrency ? `${copy.salePriceLabel} (${saleCurrency})` : copy.salePriceLabel}
              hint={
                savedPrice && saleCurrency && savedPrice.currency !== saleCurrency
                  ? copy.salePriceOtherCurrency(money(savedPrice.amount, savedPrice.currency), saleCurrency)
                  : undefined
              }
            >
              <MoneyInput
                id={id('sale-price')}
                value={draft.salePrice}
                onValueChange={(text) => set('salePrice', text)}
                currency={saleCurrency ?? ''}
                requirePositive
                disabled={!saleCurrency}
                money={money}
              />
            </FormField>
          ) : null}
        </>
      ) : null}

      <FormField htmlFor={id('notes')} label={copy.notesLabel}>
        <Textarea id={id('notes')} rows={3} autoGrow value={draft.notes} onChange={(e) => set('notes', e.target.value)} />
      </FormField>
    </>
  );
}
