'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { leadListLabel } from '@/lib/reminders/reminders-api';
import {
  getWhatsappChannel,
  listWhatsappLocations,
  removeWhatsappChannel,
  type LocationWhatsappSettings,
  type WhatsappChannel,
} from '@/lib/whatsapp/whatsapp-api';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { SettingRow, SettingRows, SettingsSection } from '@/components/settings/settings-page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { Skeleton } from '@/components/ui/skeleton';
import { WhatsappAssistantSettingsSection } from './whatsapp-assistant-settings';
import { WhatsappChannelModal } from './whatsapp-channel-modal';
import { WhatsappLocationModal } from './whatsapp-location-modal';
import { WhatsappMessagesPanel } from './whatsapp-messages-panel';

const copy = {
  channelTitle: 'WhatsApp Business',
  channelDescription:
    'Recordatorios automáticos con botones Confirmar, Cancelar y Llamarme. Sin canal, todo sigue por email o wa.me.',
  channelLoadError: 'No pudimos cargar el canal de WhatsApp.',
  status: 'Estado',
  configured: 'Configurado',
  notConfigured: 'Sin configurar',
  notConfiguredHint: 'Conecta el número de la clínica en Meta y guarda aquí sus datos.',
  number: 'Número',
  template: 'Plantilla',
  templateLanguageAuto: 'idioma de cada sede',
  token: 'Token de acceso',
  tokenValue: (last4: string | null) => (last4 ? `•••• ${last4}` : '••••'),
  rate: 'Tarifa por mensaje',
  rateValue: (own: string | null, platform: string | null) =>
    own ? `${own} USD` : platform ? `${platform} USD (de la plataforma)` : 'Sin tarifa: no se estima el coste',
  problemTitle: 'El canal de WhatsApp está mal configurado',
  problemCount: (n: number) =>
    n === 1
      ? '1 recordatorio no salió en los últimos 7 días por esto. Revisa el token o la plantilla en Meta y pulsa «Cambiar».'
      : `${n} recordatorios no salieron en los últimos 7 días por esto. Revisa el token o la plantilla en Meta y pulsa «Cambiar».`,
  configure: 'Configurar canal',
  change: 'Cambiar',
  remove: 'Quitar canal',
  removeTitle: '¿Quitar el canal de WhatsApp?',
  removeDescription:
    'Se borran las credenciales y dejan de salir los recordatorios por WhatsApp en todas las sedes. Los ya enviados siguen en el panel.',
  removeError: 'No pudimos quitar el canal. Intenta de nuevo.',
  locationsTitle: 'WhatsApp por sede',
  locationsDescription: 'Solo a pacientes con WhatsApp como canal, su consentimiento y un móvil válido.',
  locationsLoadError: 'No pudimos cargar las sedes.',
  locationsLabel: 'WhatsApp por sede',
  colLocation: 'Sede',
  colStatus: 'Estado',
  colLeads: 'Cuándo se envían',
  colCap: 'Tope mensual',
  on: 'Activo',
  off: 'Desactivado',
  noCap: 'Sin tope',
  cap: (n: number) => `${n} al mes`,
  configurePrefix: 'Configurar WhatsApp de ',
  empty: 'Todavía no hay sedes.',
  saved: (name: string, on: boolean) => (on ? `WhatsApp activado en ${name}.` : `WhatsApp desactivado en ${name}.`),
};

/**
 * DX-126: Ajustes › Recordatorios, parte de WhatsApp (solo ADMIN): el canal
 * de la clínica, el WhatsApp de cada sede y el panel «Mensajes» del mes.
 */
export function WhatsappRemindersSettings({ token }: { token: string }) {
  const [channel, setChannel] = useState<WhatsappChannel | null>(null);
  const [channelError, setChannelError] = useState<string | null>(null);
  const [channelKey, setChannelKey] = useState(0);
  const [rows, setRows] = useState<LocationWhatsappSettings[]>([]);
  const [rowsLoading, setRowsLoading] = useState(true);
  const [rowsError, setRowsError] = useState<string | null>(null);
  const [rowsKey, setRowsKey] = useState(0);
  const [editingChannel, setEditingChannel] = useState(false);
  const [editing, setEditing] = useState<LocationWhatsappSettings | null>(null);
  const [modalKey, setModalKey] = useState(0);
  const [removing, setRemoving] = useState(false);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    let cancelled = false;
    getWhatsappChannel(token)
      .then((c) => {
        if (cancelled) return;
        setChannel(c);
        setChannelError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setChannelError(apiErrorMessage(err, copy.channelLoadError));
      });
    return () => {
      cancelled = true;
    };
  }, [token, channelKey]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setRowsLoading(true);
      try {
        const data = await listWhatsappLocations(token);
        if (cancelled) return;
        setRows(data);
        setRowsError(null);
      } catch (err) {
        if (!cancelled) setRowsError(apiErrorMessage(err, copy.locationsLoadError));
      } finally {
        if (!cancelled) setRowsLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, rowsKey]);

  async function confirmRemove() {
    setRemoveBusy(true);
    setRemoveError(null);
    try {
      await removeWhatsappChannel(token);
      setRemoving(false);
      setChannelKey((k) => k + 1);
    } catch (err) {
      setRemoveError(apiErrorMessage(err, copy.removeError));
    } finally {
      setRemoveBusy(false);
    }
  }

  const configured = channel?.configured === true;

  const columns: DataListColumn<LocationWhatsappSettings>[] = [
    {
      id: 'location',
      header: copy.colLocation,
      mobile: 'primary',
      cell: (row) => (
        <>
          <span className="sr-only">{copy.configurePrefix}</span>
          <span className="break-words font-medium">{row.locationName}</span>
        </>
      ),
    },
    {
      id: 'status',
      header: copy.colStatus,
      mobile: 'trailing',
      cell: (row) => <Badge variant={row.enabled ? 'success' : 'neutral'}>{row.enabled ? copy.on : copy.off}</Badge>,
    },
    {
      id: 'leads',
      header: copy.colLeads,
      mobile: 'meta',
      cellClassName: 'tabular-nums',
      cell: (row) => leadListLabel(row.leadHours),
    },
    {
      id: 'cap',
      header: copy.colCap,
      mobile: 'meta',
      cellClassName: 'tabular-nums',
      cell: (row) => (row.monthlyCap === null ? copy.noCap : copy.cap(row.monthlyCap)),
    },
  ];

  return (
    <div className="flex flex-col gap-10">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <SettingsSection title={copy.channelTitle} description={copy.channelDescription}>
        <AsyncSection
          loading={channel === null && channelError === null}
          error={channelError}
          onRetry={() => {
            setChannelError(null);
            setChannelKey((k) => k + 1);
          }}
          skeleton={<Skeleton className="h-40 w-full rounded-xl" />}
        >
          {channel && configured && channel.configProblem && (
            // DX-126-bis: fallos permanentes recientes de credenciales o
            // plantilla (los de un número de paciente no cuentan).
            <Callout tone="danger" title={copy.problemTitle} className="mb-4">
              <p className="break-words">{channel.configProblem.reason}</p>
              <p>{copy.problemCount(channel.configProblem.count)}</p>
            </Callout>
          )}
          {channel && (
            <SettingRows>
              <SettingRow
                label={copy.status}
                description={configured ? undefined : copy.notConfiguredHint}
                action={
                  <div className="flex flex-wrap gap-2">
                    {configured && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => setRemoving(true)}>
                        {copy.remove}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant={configured ? 'secondary' : 'default'}
                      size="sm"
                      onClick={() => {
                        setModalKey((k) => k + 1);
                        setEditingChannel(true);
                      }}
                    >
                      {configured ? copy.change : copy.configure}
                    </Button>
                  </div>
                }
                value={
                  <Badge variant={configured ? 'success' : 'neutral'}>
                    {configured ? copy.configured : copy.notConfigured}
                  </Badge>
                }
              />
              {configured && (
                <>
                  <SettingRow label={copy.number} value={channel.displayPhone ?? channel.phoneNumberId} />
                  <SettingRow
                    label={copy.template}
                    value={`${channel.templateName} · ${channel.templateLanguage ?? copy.templateLanguageAuto}`}
                  />
                  <SettingRow label={copy.token} value={copy.tokenValue(channel.accessTokenLast4)} />
                  <SettingRow
                    label={copy.rate}
                    value={copy.rateValue(channel.utilityRateUsd, channel.platformUtilityRateUsd)}
                  />
                </>
              )}
            </SettingRows>
          )}
        </AsyncSection>
      </SettingsSection>

      <SettingsSection title={copy.locationsTitle} description={copy.locationsDescription}>
        <AsyncSection
          loading={rowsLoading}
          error={rowsError}
          onRetry={() => setRowsKey((k) => k + 1)}
          isEmpty={rows.length === 0}
          emptyTitle={copy.empty}
          emptyIcon={<MessageCircle aria-hidden />}
          skeleton={<TableSkeleton rows={2} />}
        >
          <DataList
            label={copy.locationsLabel}
            rows={rows}
            columns={columns}
            getRowKey={(row) => row.locationId}
            onRowClick={(row) => {
              setModalKey((k) => k + 1);
              setEditing(row);
            }}
          />
        </AsyncSection>
      </SettingsSection>

      <WhatsappAssistantSettingsSection token={token} channelConfigured={configured} />

      <WhatsappMessagesPanel token={token} />

      {editingChannel && channel && (
        <WhatsappChannelModal
          key={`channel-${modalKey}`}
          open
          onOpenChange={(open) => {
            if (!open) setEditingChannel(false);
          }}
          token={token}
          channel={channel}
          onSaved={setChannel}
        />
      )}
      {editing && (
        <WhatsappLocationModal
          key={`location-${modalKey}`}
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          token={token}
          settings={editing}
          channelConfigured={configured}
          onSaved={(saved) => {
            setRows((prev) => prev.map((r) => (r.locationId === saved.locationId ? saved : r)));
            setAnnouncement(copy.saved(saved.locationName, saved.enabled));
          }}
        />
      )}
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={copy.removeTitle}
        description={copy.removeDescription}
        confirmLabel={copy.remove}
        onConfirm={() => void confirmRemove()}
        confirming={removeBusy}
        error={removeError}
      />
    </div>
  );
}
