'use client';
import dynamic from 'next/dynamic';
import * as React from 'react';
import { useState } from 'react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { announceRecallChanged, getPatientRecalls, listRecallTypes } from '@/lib/recall/recall-api';
import { recallUpdatesNotice } from '@/lib/recall/recall-notice';
import { recallRows, recallTypeOptions, type RecallRow } from '@/lib/recall/recall-types';
import { notifyError } from '@/components/errors/notify';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';

const RecallIntervalDialog = dynamic(
  () => import('@/components/recall/recall-interval-dialog').then((m) => m.RecallIntervalDialog),
  { ssr: false },
);

const copy = {
  offer: 'Hito guardado. ¿Programas el próximo control del paciente?',
  schedule: 'Programar control',
  dismiss: 'Ahora no',
  saved: 'Control programado.',
  inactive: 'La clínica no tiene activo el recall de control. Actívalo en Ajustes › Recall.',
  loadError: 'No pudimos abrir el recall de control.',
};

/**
 * Tras una carga o un control (DX-296): el próximo control se agenda con el
 * recall de control que ya existe, contando desde el día del hito; recepción
 * lo verá en su lista cuando venza.
 */
export function ImplantControlOffer({
  token,
  patientId,
  occurredOn,
  onDismiss,
}: {
  token: string;
  patientId: string;
  /** Día del hito: desde ahí cuenta el próximo control. */
  occurredOn: string;
  onDismiss: () => void;
}) {
  const [row, setRow] = useState<RecallRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function open() {
    setBusy(true);
    try {
      const [types, data] = await Promise.all([listRecallTypes(token), getPatientRecalls(token, patientId)]);
      const control = recallRows(recallTypeOptions(types), data.recalls).find((r) => r.type.systemKey === 'CHECKUP');
      if (control) setRow(control);
      else setMessage(copy.inactive);
    } catch (err) {
      notifyError(apiErrorMessage(err, { fallback: copy.loadError }), { onRetry: () => void open() });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Callout
        tone="success"
        role="status"
        action={
          message === null ? (
            <>
              <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void open()}>
                {copy.schedule}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={onDismiss}>
                {copy.dismiss}
              </Button>
            </>
          ) : null
        }
      >
        {message ?? copy.offer}
      </Callout>
      {row ? (
        <RecallIntervalDialog
          open
          onOpenChange={(next) => {
            if (!next) setRow(null);
          }}
          token={token}
          patientId={patientId}
          typeRef={row.type.ref}
          typeName={row.type.name}
          defaultIntervalMonths={row.type.defaultIntervalMonths}
          recall={row.recall}
          suggestedDoneAt={occurredOn}
          onSaved={(saved) => {
            announceRecallChanged(patientId);
            const excluded = recallUpdatesNotice(saved.recallUpdates, null);
            setMessage(excluded ? `${copy.saved} ${excluded}.` : copy.saved);
          }}
        />
      ) : null}
    </>
  );
}
