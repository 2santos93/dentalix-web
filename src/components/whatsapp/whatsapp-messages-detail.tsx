'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import {
  getWhatsappMessages,
  pageCount,
  type WhatsappMessage,
  type WhatsappMessagePage,
} from '@/lib/whatsapp/whatsapp-api';
import { AsyncSection, TableSkeleton } from '@/components/shared/async-section';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import { Button } from '@/components/ui/button';
import { DataList, type DataListColumn } from '@/components/ui/data-list';
import { StatusBadge } from '@/components/ui/status-badge';

const copy = {
  label: (sede: string) => `Mensajes de WhatsApp de ${sede}`,
  loadError: 'No pudimos cargar los mensajes de esta sede.',
  empty: 'Aún no hay mensajes este mes en esta sede',
  emptyHint: 'Cada recordatorio por WhatsApp, enviado o no, aparecerá aquí con su estado.',
  colDate: 'Fecha',
  colAppointment: 'Cita',
  colPhone: 'Teléfono',
  colStatus: 'Estado',
  colReason: 'Motivo',
  appointmentAt: (when: string) => `Cita: ${when}`,
  noPatient: 'Cita retirada',
  responsible: 'al responsable',
  noReason: '—',
  previous: 'Anteriores',
  next: 'Siguientes',
  page: (page: number, pages: number) => `Página ${page} de ${pages}`,
};

/**
 * DX-126-bis: el detalle del panel «Mensajes»: cada recordatorio por WhatsApp
 * del mes de UNA sede (más reciente primero, 20 por página) con su fecha, la
 * cita, el teléfono enmascarado, el estado y el motivo en español. Las fechas
 * con el reloj de esa sede. Estados vacío, skeleton y error (escalón 1, con
 * «Reintentar»); en el teléfono, tarjetas de DataList.
 */
export function WhatsappMessagesDetail({
  token,
  locationId,
  locationName,
}: {
  token: string;
  locationId: string;
  locationName: string;
}) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<WhatsappMessagePage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const stamp = useSedeStamp(token, [locationId]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await getWhatsappMessages(token, locationId, page);
        if (cancelled) return;
        setData(res);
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
  }, [token, locationId, page, reloadKey]);

  const columns: DataListColumn<WhatsappMessage>[] = [
    {
      id: 'date',
      header: copy.colDate,
      mobile: 'meta',
      cellClassName: 'tabular-nums whitespace-nowrap',
      cell: (m) => stamp.dateTime(m.createdAt, locationId),
      mobileCell: (m) => stamp.maybe.dateTime(m.createdAt, locationId),
    },
    {
      id: 'appointment',
      header: copy.colAppointment,
      mobile: 'primary',
      cell: (m) => (
        <span className="flex flex-col">
          <span className="break-words font-medium text-ink">{m.patientName ?? copy.noPatient}</span>
          {m.appointmentStart ? (
            <span className="text-sm tabular-nums text-muted">
              {copy.appointmentAt(stamp.dateTime(m.appointmentStart, locationId))}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: 'phone',
      header: copy.colPhone,
      mobile: 'meta',
      cellClassName: 'tabular-nums',
      cell: (m) =>
        m.recipientKind === 'RESPONSIBLE' ? `${m.recipientMasked} · ${copy.responsible}` : m.recipientMasked,
    },
    {
      id: 'status',
      header: copy.colStatus,
      mobile: 'trailing',
      cell: (m) => <StatusBadge kind="whatsappMessage" status={m.status} />,
    },
    {
      id: 'reason',
      header: copy.colReason,
      mobile: 'meta',
      cellClassName: 'break-words',
      cell: (m) => m.reason ?? copy.noReason,
      mobileCell: (m) => m.reason,
    },
  ];

  const pages = data ? pageCount(data.total, data.pageSize) : 1;

  return (
    <div className="flex flex-col gap-3" data-testid={`whatsapp-messages-${locationId}`}>
      <SedeStampNote stamp={stamp} />
      <AsyncSection
        loading={loading && data === null}
        error={error}
        onRetry={() => setReloadKey((k) => k + 1)}
        isEmpty={data !== null && data.total === 0}
        emptyTitle={copy.empty}
        emptyDescription={copy.emptyHint}
        emptyIcon={<MessageCircle aria-hidden />}
        skeleton={<TableSkeleton rows={3} />}
      >
        {data && (
          <>
            <DataList label={copy.label(locationName)} rows={data.items} columns={columns} getRowKey={(m) => m.id} />
            {pages > 1 && (
              <nav className="flex flex-wrap items-center justify-between gap-2" aria-label={copy.label(locationName)}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {copy.previous}
                </Button>
                <span className="text-sm tabular-nums text-muted" aria-live="polite">
                  {copy.page(page, pages)}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page >= pages || loading}
                  onClick={() => setPage((p) => Math.min(pages, p + 1))}
                >
                  {copy.next}
                </Button>
              </nav>
            )}
          </>
        )}
      </AsyncSection>
    </div>
  );
}
