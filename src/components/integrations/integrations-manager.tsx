'use client';
import { useEffect, useState } from 'react';
import { Ban, KeyRound, Lock, Pause, Pencil, Play, Plus, Send, Trash2, Webhook } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import {
  WEBHOOK_EVENTS,
  eventLabel,
  isMfaRequired,
  listApiKeys,
  listWebhooks,
  removeWebhook,
  revokeApiKey,
  scopeLabel,
  updateWebhook,
  type ApiKey,
  type WebhookEndpoint,
} from '@/lib/integrations/integrations-api';
import type { ClinicLocation } from '@/lib/locations/locations-api';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { notifyError } from '@/components/errors/notify';
import { AsyncSection } from '@/components/shared/async-section';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { EmptyState } from '@/components/shared/empty-state';
import { SettingsSection } from '@/components/settings/settings-page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { ApiKeyFormModal } from './api-key-form-modal';
import { WebhookDeliveriesDialog } from './webhook-deliveries-dialog';
import { WebhookFormModal } from './webhook-form-modal';

export const integrationsCopy = {
  forbiddenTitle: 'Solo administración gestiona las integraciones',
  forbiddenHint: 'Pídeselo a quien administra la clínica.',
  keysTitle: 'Claves de lectura',
  keysHint: 'Dejan que otro programa consulte datos de la clínica, sin usuario ni contraseña y sin cambiar nada.',
  newKey: 'Nueva clave',
  keysError: 'No pudimos cargar las claves.',
  noKeys: 'No hay claves',
  noKeysHint: 'Crea una para conectar, por ejemplo, la contabilidad o la web de la clínica.',
  keysTable: 'Claves de lectura',
  colName: 'Nombre',
  colScopes: 'Puede leer',
  colLocations: 'Sedes',
  colLastUse: 'Último uso',
  colStatus: 'Estado',
  allLocations: 'Todas',
  neverUsed: 'Sin usar',
  lastUse: (when: string) => `Último uso: ${when}`,
  status: { ACTIVE: 'Activa', EXPIRED: 'Caducada', REVOKED: 'Revocada' } as const,
  expiresOn: (date: string) => `Caduca el ${date}`,
  revoke: 'Revocar',
  revokeTitle: (name: string) => `¿Revocar «${name}»?`,
  revokeHint: 'El programa que la usa se queda sin acceso en el acto. No se puede deshacer.',
  revoked: (name: string) => `Clave «${name}» revocada.`,
  revokeError: (name: string) => `No pudimos revocar «${name}».`,
  keyCreated: (name: string) => `Clave «${name}» creada.`,
  hooksTitle: 'Avisos a otros programas',
  hooksHint: 'Dentalix avisa a una dirección cuando cambia una cita o un cobro (webhooks).',
  newHook: 'Nuevo destino',
  hooksError: 'No pudimos cargar los destinos.',
  noHooks: 'No hay destinos',
  noHooksHint: 'Añade la dirección del programa que quieres que se entere de los cambios.',
  hooksTable: 'Destinos de avisos',
  colUrl: 'Dirección',
  colEvents: 'Avisa de',
  allEvents: 'Todo',
  active: 'Activo',
  paused: 'En pausa',
  deliveries: 'Ver entregas',
  edit: 'Editar',
  pause: 'Pausar',
  resume: 'Reanudar',
  remove: 'Quitar',
  removeTitle: (name: string) => `¿Quitar «${name}»?`,
  removeHint: 'Deja de recibir avisos y su secreto se borra. No se puede deshacer.',
  removed: (name: string) => `Destino «${name}» quitado.`,
  removeError: (name: string) => `No pudimos quitar «${name}».`,
  hookSaved: (name: string) => `Destino «${name}» guardado.`,
  toggleError: (name: string) => `No pudimos cambiar «${name}».`,
};
const copy = integrationsCopy;

const KEY_TONE = { ACTIVE: 'success', EXPIRED: 'warning', REVOKED: 'neutral' } as const;

/** Una lista que se carga al montar, con su reintento. */
function useLoaded<T>(load: (token: string) => Promise<T[]>, token: string, message: string) {
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      setLoading(true);
      try {
        const data = await load(token);
        if (cancelled) return;
        setRows(data);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(apiErrorMessage(err, message));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [load, token, message, reloadKey]);

  return { rows, setRows, loading, error, retry: () => setReloadKey((k) => k + 1) };
}

interface IntegrationsManagerProps {
  token: string;
  /** Solo ADMIN (la API exige el rol). */
  allowed: boolean;
  locations: ClinicLocation[];
}

/** Ajustes › Integraciones (DX-578): claves de la API y destinos de avisos. */
export function IntegrationsManager({ token, allowed, locations }: IntegrationsManagerProps) {
  const [announcement, setAnnouncement] = useState('');
  if (!allowed) {
    return <EmptyState role="status" icon={<Lock aria-hidden />} title={copy.forbiddenTitle} description={copy.forbiddenHint} />;
  }
  return (
    <div className="flex flex-col gap-10">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <ApiKeysSection token={token} locations={locations} announce={setAnnouncement} />
      <WebhooksSection token={token} announce={setAnnouncement} />
    </div>
  );
}

function ApiKeysSection({
  token,
  locations,
  announce,
}: {
  token: string;
  locations: ClinicLocation[];
  announce: (text: string) => void;
}) {
  const { rows, setRows, loading, error, retry } = useLoaded(listApiKeys, token, copy.keysError);
  const [modal, setModal] = useState({ open: false, key: 0 });
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const [pending, setPending] = useState(false);
  const stamp = useSedeStamp(token);
  const openModal = () => setModal((m) => ({ open: true, key: m.key + 1 }));

  async function confirmRevoke() {
    if (!revoking) return;
    const target = revoking;
    setRevoking(null);
    setPending(true);
    try {
      const saved = await revokeApiKey(token, target.id);
      setRows((prev) => prev.map((k) => (k.id === saved.id ? saved : k)));
      announce(copy.revoked(saved.name));
    } catch {
      notifyError(copy.revokeError(target.name), { onRetry: () => setRevoking(target) });
    } finally {
      setPending(false);
    }
  }

  const sedes = (k: ApiKey) => (k.allLocations ? copy.allLocations : k.locations.map((l) => l.name).join(', '));
  const columns: DataListColumn<ApiKey>[] = [
    {
      id: 'name',
      header: copy.colName,
      mobile: 'primary',
      cell: (k) => (
        <span className="flex min-w-0 flex-col">
          <span className="font-medium">{k.name}</span>
          <span className="font-mono text-xs text-muted">{k.prefix}…</span>
        </span>
      ),
      mobileCell: (k) => k.name,
    },
    {
      id: 'scopes',
      header: copy.colScopes,
      cell: (k) => k.scopes.map(scopeLabel).join(', '),
      mobileCell: (k) => `${k.prefix}… · ${k.scopes.map(scopeLabel).join(', ')}`,
    },
    ...(locations.length > 1 ? [{ id: 'locations', header: copy.colLocations, cell: sedes }] : []),
    {
      id: 'lastUse',
      header: copy.colLastUse,
      cell: (k) => (
        <span className="text-muted tabular-nums">{k.lastUsedAt ? stamp.dateTime(k.lastUsedAt) : copy.neverUsed}</span>
      ),
      mobileCell: (k) => (k.lastUsedAt ? copy.lastUse(stamp.dateTime(k.lastUsedAt)) : copy.neverUsed),
    },
    {
      id: 'status',
      header: copy.colStatus,
      mobile: 'trailing',
      cell: (k) => (
        <span className="flex flex-col items-start gap-1">
          <Badge variant={KEY_TONE[k.status]} dot>
            {copy.status[k.status]}
          </Badge>
          {k.status === 'ACTIVE' && k.expiresAt ? (
            <span className="text-xs text-muted tabular-nums">{copy.expiresOn(stamp.date(k.expiresAt))}</span>
          ) : null}
        </span>
      ),
    },
  ];

  const newKey = (
    <Button type="button" onClick={openModal}>
      <Plus aria-hidden /> {copy.newKey}
    </Button>
  );
  return (
    <SettingsSection title={copy.keysTitle} description={copy.keysHint} actions={rows.length > 0 ? newKey : undefined}>
      <AsyncSection
        loading={loading}
        error={error}
        onRetry={retry}
        isEmpty={rows.length === 0}
        emptyTitle={copy.noKeys}
        emptyDescription={copy.noKeysHint}
        emptyIcon={<KeyRound aria-hidden />}
        emptyAction={newKey}
      >
        <DataList
          label={copy.keysTable}
          rows={rows}
          columns={columns}
          getRowKey={(k) => k.id}
          getRowLabel={(k) => k.name}
          rowActions={(k) =>
            k.status === 'REVOKED'
              ? []
              : [{ label: copy.revoke, icon: <Ban />, onSelect: () => setRevoking(k), destructive: true, disabled: pending }]
          }
        />
      </AsyncSection>
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
        title={revoking ? copy.revokeTitle(revoking.name) : ''}
        description={copy.revokeHint}
        confirmLabel={copy.revoke}
        onConfirm={() => void confirmRevoke()}
        destructive
      />
      <ApiKeyFormModal
        key={modal.key}
        open={modal.open}
        onOpenChange={(open) => setModal((m) => ({ ...m, open }))}
        token={token}
        locations={locations}
        onCreated={(key) => {
          setRows((prev) => [key, ...prev]);
          announce(copy.keyCreated(key.name));
        }}
      />
    </SettingsSection>
  );
}

function WebhooksSection({ token, announce }: { token: string; announce: (text: string) => void }) {
  const { rows, setRows, loading, error, retry } = useLoaded(listWebhooks, token, copy.hooksError);
  const [modal, setModal] = useState<{ open: boolean; key: number; endpoint: WebhookEndpoint | null }>({
    open: false,
    key: 0,
    endpoint: null,
  });
  const [removing, setRemoving] = useState<WebhookEndpoint | null>(null);
  const [showing, setShowing] = useState<WebhookEndpoint | null>(null);
  const [pending, setPending] = useState(false);
  const stamp = useSedeStamp(token);
  const openModal = (endpoint: WebhookEndpoint | null) => setModal((m) => ({ open: true, key: m.key + 1, endpoint }));

  function upsert(saved: WebhookEndpoint) {
    setRows((prev) =>
      prev.some((w) => w.id === saved.id) ? prev.map((w) => (w.id === saved.id ? saved : w)) : [...prev, saved],
    );
    announce(copy.hookSaved(saved.name));
  }

  async function toggle(endpoint: WebhookEndpoint) {
    setPending(true);
    try {
      upsert(await updateWebhook(token, endpoint.id, { active: !endpoint.active }));
    } catch (err) {
      // Sin segundo factor, reintentar no sirve: el mensaje de la API dice qué hacer.
      if (isMfaRequired(err)) notifyError(apiErrorMessage(err, copy.toggleError(endpoint.name)));
      else notifyError(copy.toggleError(endpoint.name), { onRetry: () => void toggle(endpoint) });
    } finally {
      setPending(false);
    }
  }

  async function confirmRemove() {
    if (!removing) return;
    const target = removing;
    setRemoving(null);
    setPending(true);
    try {
      await removeWebhook(token, target.id);
      setRows((prev) => prev.filter((w) => w.id !== target.id));
      announce(copy.removed(target.name));
    } catch {
      notifyError(copy.removeError(target.name), { onRetry: () => setRemoving(target) });
    } finally {
      setPending(false);
    }
  }

  const columns: DataListColumn<WebhookEndpoint>[] = [
    {
      id: 'name',
      header: copy.colName,
      mobile: 'primary',
      cell: (w) => <span className="font-medium">{w.name}</span>,
    },
    { id: 'url', header: copy.colUrl, cell: (w) => <span className="break-all text-muted">{w.url}</span> },
    {
      id: 'events',
      header: copy.colEvents,
      cell: (w) => (w.events.length === WEBHOOK_EVENTS.length ? copy.allEvents : w.events.map(eventLabel).join(', ')),
    },
    {
      id: 'status',
      header: copy.colStatus,
      mobile: 'trailing',
      cell: (w) => (
        <Badge variant={w.active ? 'success' : 'neutral'} dot>
          {w.active ? copy.active : copy.paused}
        </Badge>
      ),
    },
  ];

  const newHook = (
    <Button type="button" variant="secondary" onClick={() => openModal(null)}>
      <Plus aria-hidden /> {copy.newHook}
    </Button>
  );
  return (
    <SettingsSection title={copy.hooksTitle} description={copy.hooksHint} actions={rows.length > 0 ? newHook : undefined}>
      <AsyncSection
        loading={loading}
        error={error}
        onRetry={retry}
        isEmpty={rows.length === 0}
        emptyTitle={copy.noHooks}
        emptyDescription={copy.noHooksHint}
        emptyIcon={<Webhook aria-hidden />}
        emptyAction={newHook}
      >
        <DataList
          label={copy.hooksTable}
          rows={rows}
          columns={columns}
          getRowKey={(w) => w.id}
          getRowLabel={(w) => w.name}
          rowActions={(w) => [
            { label: copy.deliveries, icon: <Send />, onSelect: () => setShowing(w) },
            { label: copy.edit, icon: <Pencil />, onSelect: () => openModal(w) },
            {
              label: w.active ? copy.pause : copy.resume,
              icon: w.active ? <Pause /> : <Play />,
              onSelect: () => void toggle(w),
              disabled: pending,
            },
            {
              label: copy.remove,
              icon: <Trash2 />,
              onSelect: () => setRemoving(w),
              destructive: true,
              disabled: pending,
              separatorBefore: true,
            },
          ]}
        />
      </AsyncSection>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={removing ? copy.removeTitle(removing.name) : ''}
        description={copy.removeHint}
        confirmLabel={copy.remove}
        onConfirm={() => void confirmRemove()}
        destructive
      />
      <WebhookFormModal
        key={modal.key}
        open={modal.open}
        onOpenChange={(open) => setModal((m) => ({ ...m, open }))}
        token={token}
        endpoint={modal.endpoint}
        onSaved={upsert}
      />
      {showing ? (
        <WebhookDeliveriesDialog token={token} endpoint={showing} stamp={stamp} onClose={() => setShowing(null)} />
      ) : null}
    </SettingsSection>
  );
}
