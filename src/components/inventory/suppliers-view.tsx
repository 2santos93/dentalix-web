'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2, Truck } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import {
  createSupplier,
  deleteSupplier,
  listSuppliers,
  updateSupplier,
  type InventorySupplier,
} from '@/lib/inventory/inventory-api';
import { inventoryErrorMessage } from '@/lib/inventory/inventory-rules';
import { PageHeader } from '@/components/shared/page-header';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { FormField } from '@/components/shared/form-field';
import { FormModal } from '@/components/shared/form-modal';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { ListToolbar, ResultCount } from '@/components/shared/list-toolbar';
import type { RowAction } from '@/components/shared/row-actions';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useInventoryAbilities } from './inventory-hooks';

export const suppliersCopy = {
  title: 'Proveedores',
  description: 'A quién le compras los insumos. Son de toda la clínica: los ven todas las sedes.',
  readOnlyDescription: 'A quién le compra la clínica los insumos. Solo lectura.',
  back: 'Inventario',
  add: 'Agregar proveedor',
  createTitle: 'Agregar proveedor',
  editTitle: 'Editar proveedor',
  formDescription: 'El contacto y las notas solo se ven en el inventario; nunca salen en la auditoría.',
  nameLabel: 'Nombre',
  namePlaceholder: 'Distribuidora Dental Andina',
  nameRequired: 'El nombre del proveedor es obligatorio.',
  contactLabel: 'Contacto (opcional)',
  contactPlaceholder: 'Persona, teléfono o correo: Carla Méndez · ventas@distribuidora.example',
  notesLabel: 'Notas (opcional)',
  create: 'Crear',
  save: 'Guardar',
  edit: 'Editar',
  delete: 'Eliminar',
  deleteTitle: 'Eliminar proveedor',
  deleteDescription: (name: string) =>
    `${name} dejará de aparecer en la lista. Si es el proveedor habitual de algún insumo, cámbialo antes.`,
  deleteConfirm: 'Sí, eliminar',
  loadError: 'No pudimos cargar los proveedores.',
  saveError: 'No pudimos guardar el proveedor. Intenta de nuevo.',
  deleteError: 'No pudimos eliminar el proveedor. Intenta de nuevo.',
  emptyTitle: 'Todavía no hay proveedores.',
  emptyHint: 'Agrega a quién le compras para agrupar «Por pedir» por proveedor.',
  emptyFiltered: 'Ningún proveedor coincide con tu búsqueda.',
  emptyReadOnly: 'La administración todavía no registró proveedores.',
  tableLabel: 'Proveedores',
  colName: 'Nombre',
  colContact: 'Contacto',
  colNotes: 'Notas',
  noun: 'proveedor',
  nounPlural: 'proveedores',
  searchLabel: 'Buscar proveedores',
  searchPlaceholder: 'Buscar por nombre o contacto…',
};
const copy = suppliersCopy;

interface Draft {
  name: string;
  contact: string;
  notes: string;
}
const EMPTY: Draft = { name: '', contact: '', notes: '' };

/**
 * Proveedores del inventario (DX-078): alta, edición y baja (blanda) para ADMIN
 * y la asistente; recepción solo lee. Nombre único sin distinguir mayúsculas
 * (409 en español de la API); no se borra el habitual de un insumo (409).
 */
export function SuppliersView({ token }: { token: string }) {
  const abilities = useInventoryAbilities(token);
  const [suppliers, setSuppliers] = useState<InventorySupplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<InventorySupplier | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleting, setDeleting] = useState<InventorySupplier | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      setLoading(true);
      try {
        const res = await listSuppliers(token);
        if (cancelled) return;
        setSuppliers(res);
        setLoadError(null);
      } catch (err) {
        if (!cancelled) setLoadError(apiErrorMessage(err, copy.loadError));
      }
      finally {
        if (!cancelled) setLoading(false);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [token, reloadKey]);

  async function refresh() {
    try {
      setSuppliers(await listSuppliers(token));
      setLoadError(null);
    } catch (err) {
      setLoadError(apiErrorMessage(err, copy.loadError));
    }
  }

  function openCreate() {
    setEditing(null);
    setDraft(EMPTY);
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(s: InventorySupplier) {
    setEditing(s);
    setDraft({ name: s.name, contact: s.contact ?? '', notes: s.notes ?? '' });
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    const name = draft.name.trim();
    if (!name) {
      setFormError(copy.nameRequired);
      return;
    }
    const contact = draft.contact.trim();
    const notes = draft.notes.trim();
    setSaving(true);
    try {
      if (editing) {
        await updateSupplier(token, editing.id, { name, contact: contact || null, notes: notes || null });
      } else {
        await createSupplier(token, { name, ...(contact ? { contact } : {}), ...(notes ? { notes } : {}) });
      }
      setFormOpen(false);
      await refresh();
    } catch (err) {
      setFormError(inventoryErrorMessage(err, copy.saveError));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    setDeletingBusy(true);
    setDeleteError(null);
    try {
      await deleteSupplier(token, deleting.id);
      setDeleting(null);
      await refresh();
    } catch (err) {
      setDeleteError(inventoryErrorMessage(err, copy.deleteError));
    } finally {
      setDeletingBusy(false);
    }
  }

  const needle = query.trim().toLocaleLowerCase('es');
  const visible = needle
    ? suppliers.filter((s) => `${s.name} ${s.contact ?? ''}`.toLocaleLowerCase('es').includes(needle))
    : suppliers;

  const columns: DataListColumn<InventorySupplier>[] = [
    { id: 'name', header: copy.colName, mobile: 'primary', cell: (s) => s.name },
    {
      id: 'contact',
      header: copy.colContact,
      cell: (s) => <span className="break-words">{s.contact ?? '—'}</span>,
      mobileCell: (s) => s.contact,
    },
    {
      id: 'notes',
      header: copy.colNotes,
      cell: (s) => <span className="break-words text-muted">{s.notes ?? '—'}</span>,
      mobileCell: (s) => s.notes,
      showFrom: 'lg',
    },
  ];

  const rowActions = abilities.canWrite
    ? (s: InventorySupplier): RowAction[] => [
        { label: copy.edit, icon: <Pencil />, onSelect: () => openEdit(s) },
        {
          label: copy.delete,
          icon: <Trash2 />,
          destructive: true,
          separatorBefore: true,
          onSelect: () => {
            setDeleteError(null);
            setDeleting(s);
          },
        },
      ]
    : undefined;

  return (
    <>
      <PageHeader
        title={copy.title}
        description={abilities.canWrite ? copy.description : copy.readOnlyDescription}
        back={{ href: '/inventory', label: copy.back }}
      />
      <div className="flex flex-col gap-3">
        <ListToolbar
          searchLabel={copy.searchLabel}
          searchPlaceholder={copy.searchPlaceholder}
          value={query}
          onChange={setQuery}
          action={
            abilities.canWrite ? (
              <Button type="button" onClick={openCreate}>
                <Plus /> {copy.add}
              </Button>
            ) : undefined
          }
        />
        {!loading && !loadError ? <ResultCount total={visible.length} noun={copy.noun} nounPlural={copy.nounPlural} /> : null}
        <AsyncSection
          loading={loading}
          error={loadError}
          onRetry={() => setReloadKey((k) => k + 1)}
          isEmpty={visible.length === 0}
          emptyTitle={needle ? copy.emptyFiltered : copy.emptyTitle}
          emptyDescription={needle ? undefined : abilities.canWrite ? copy.emptyHint : copy.emptyReadOnly}
          emptyIcon={<Truck aria-hidden />}
          skeleton={<TableSkeleton rows={3} />}
        >
          <DataList
            label={copy.tableLabel}
            rows={visible}
            columns={columns}
            getRowKey={(s) => s.id}
            rowActions={rowActions}
            getRowLabel={(s) => s.name}
          />
        </AsyncSection>
      </div>

      <FormModal
        open={formOpen}
        onOpenChange={(next) => {
          if (!saving) setFormOpen(next);
        }}
        title={editing ? copy.editTitle : copy.createTitle}
        description={copy.formDescription}
        onSubmit={handleSubmit}
        submitLabel={editing ? copy.save : copy.create}
        submitting={saving}
        error={formError}
        touchTargets
      >
        <FormField htmlFor="supplier-name" label={copy.nameLabel}>
          <Input
            id="supplier-name"
            type="text"
            required
            maxLength={120}
            placeholder={copy.namePlaceholder}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </FormField>
        <FormField htmlFor="supplier-contact" label={copy.contactLabel}>
          <Input
            id="supplier-contact"
            type="text"
            maxLength={300}
            placeholder={copy.contactPlaceholder}
            value={draft.contact}
            onChange={(e) => setDraft({ ...draft, contact: e.target.value })}
          />
        </FormField>
        <FormField htmlFor="supplier-notes" label={copy.notesLabel}>
          <Textarea
            id="supplier-notes"
            rows={3}
            autoGrow
            maxLength={5000}
            value={draft.notes}
            onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
          />
        </FormField>
      </FormModal>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => {
          if (!next && !deletingBusy) {
            setDeleting(null);
            setDeleteError(null);
          }
        }}
        title={copy.deleteTitle}
        description={deleting ? copy.deleteDescription(deleting.name) : undefined}
        confirmLabel={copy.deleteConfirm}
        confirming={deletingBusy}
        error={deleteError}
        onConfirm={handleDelete}
      />
    </>
  );
}
