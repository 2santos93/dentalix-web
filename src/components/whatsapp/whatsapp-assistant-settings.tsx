'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { Bot } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { describeWorkingWeekdays } from '@/lib/locations/location-calendar';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { weekdayName, type RegionalFormat } from '@/lib/format/regional-format';
import { NO_SEDE_FORMAT } from '@/lib/format/sede-number';
import { getOnlineBookingSettings } from '@/lib/online-booking/online-booking-api';
import {
  ASSISTANT_OPTIONS,
  ASSISTANT_OPTION_LABELS,
  assistantClock,
  listWhatsappAssistants,
  type WhatsappAssistantSettings,
} from '@/lib/whatsapp/whatsapp-api';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { SettingsSection } from '@/components/settings/settings-page';
import { Badge } from '@/components/ui/badge';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { WhatsappAssistantModal } from './whatsapp-assistant-modal';

const copy = {
  title: 'Asistente de WhatsApp',
  description:
    'Contesta solo a quien escribe al número de la clínica: confirma o cambia su cita, le da una nueva o lo pasa a recepción.',
  loadError: 'No pudimos cargar el asistente de WhatsApp.',
  label: 'Asistente de WhatsApp por sede',
  colLocation: 'Sede',
  colStatus: 'Estado',
  colOptions: 'Qué ofrece',
  colAttention: 'Recepción atiende',
  on: 'Activo',
  off: 'Desactivado',
  onlyReception: 'Solo hablar con recepción',
  configurePrefix: 'Configurar el asistente de ',
  empty: 'Todavía no hay sedes.',
  saved: (name: string, on: boolean) => (on ? `Asistente activado en ${name}.` : `Asistente desactivado en ${name}.`),
};

/** «Lunes a viernes, 9:00 a. m. – 6:00 p. m.», con el reloj de la sede. */
function attentionLabel(row: WhatsappAssistantSettings, fmt: RegionalFormat | null): string {
  const days = describeWorkingWeekdays(row.attentionDays, { weekdayName });
  if (!fmt) return `${days}, ${NO_SEDE_FORMAT}`;
  return `${days}, ${assistantClock(row.attentionFromMinute, fmt)} – ${assistantClock(row.attentionUntilMinute, fmt)}`;
}

/** DX-575: Ajustes › Recordatorios, el asistente de cada sede (solo ADMIN). */
export function WhatsappAssistantSettingsSection({
  token,
  channelConfigured,
}: {
  token: string;
  channelConfigured: boolean;
}) {
  const [rows, setRows] = useState<WhatsappAssistantSettings[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [online, setOnline] = useState<boolean | null>(null);
  const [editing, setEditing] = useState<WhatsappAssistantSettings | null>(null);
  const [modalKey, setModalKey] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const stamp = useSedeStamp(
    token,
    rows.map((r) => r.locationId),
  );

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const data = await listWhatsappAssistants(token);
        if (cancelled) return;
        setRows(data);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(apiErrorMessage(err, copy.loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, reloadKey]);

  // Solo sirve para avisar en «Pedir una cita»: si falla, no se avisa.
  useEffect(() => {
    let cancelled = false;
    getOnlineBookingSettings(token)
      .then((s) => {
        if (!cancelled) setOnline(s.enabled);
      })
      .catch(() => {
        if (!cancelled) setOnline(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const columns: DataListColumn<WhatsappAssistantSettings>[] = [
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
      id: 'options',
      header: copy.colOptions,
      mobile: 'meta',
      cell: (row) =>
        ASSISTANT_OPTIONS.filter((o) => row.options.includes(o))
          .map((o) => ASSISTANT_OPTION_LABELS[o])
          .join(', ') || copy.onlyReception,
    },
    {
      id: 'attention',
      header: copy.colAttention,
      mobile: 'meta',
      cellClassName: 'tabular-nums',
      cell: (row) => attentionLabel(row, stamp.fmtOf(row.locationId)),
    },
  ];

  return (
    <SettingsSection title={copy.title} description={copy.description}>
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <AsyncSection
        loading={loading}
        error={error}
        onRetry={() => setReloadKey((k) => k + 1)}
        isEmpty={rows.length === 0}
        emptyTitle={copy.empty}
        emptyIcon={<Bot aria-hidden />}
        skeleton={<TableSkeleton rows={2} />}
      >
        <DataList
          label={copy.label}
          rows={rows}
          columns={columns}
          getRowKey={(row) => row.locationId}
          onRowClick={(row) => {
            setModalKey((k) => k + 1);
            setEditing(row);
          }}
        />
      </AsyncSection>
      {editing && (
        <WhatsappAssistantModal
          key={`assistant-${modalKey}`}
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          token={token}
          settings={editing}
          channelConfigured={channelConfigured}
          onlineBookingEnabled={online}
          onSaved={(saved) => {
            setRows((prev) => prev.map((r) => (r.locationId === saved.locationId ? saved : r)));
            setAnnouncement(copy.saved(saved.locationName, saved.enabled));
          }}
        />
      )}
    </SettingsSection>
  );
}
