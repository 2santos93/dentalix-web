'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { PackageCheck } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { useSedeStamp } from '@/lib/locations/sede-stamp';
import { sedeDateLabel } from '@/lib/clinical/medical-alerts';
import { listPackageUses, packageUseLabel, type PackageUse } from '@/lib/sterilization/sterilization-api';
import { AsyncSection } from '@/components/shared/async-section';
import { SedeStampNote } from '@/components/locations/sede-stamp-note';
import { cn } from '@/lib/utils';

export const patientPackageUsesCopy = {
  heading: 'Paquetes esterilizados usados',
  loadError: 'No pudimos cargar los paquetes usados.',
  empty: 'No hay paquetes anotados en sus citas',
  emptyHint: 'Se anotan desde el detalle de la cita, en «Paquetes usados».',
  visit: (date: string) => `Cita del ${date}`,
  listLabel: 'Paquetes esterilizados usados en las citas del paciente',
};
const copy = patientPackageUsesCopy;

/**
 * DX-192: en la historia clínica del paciente, qué paquetes esterilizados se
 * usaron en cada cita («Paquete de la carga 125 (14/12, liberada)»), la cita
 * más reciente primero. El estado es el ACTUAL de la carga: si un biológico
 * positivo posterior la rechazó, se lee aquí. La API audita la consulta.
 */
export function PatientPackageUses({ token, patientId }: { token: string; patientId: string }) {
  const [uses, setUses] = useState<PackageUse[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const stamp = useSedeStamp(token);

  useEffect(() => {
    let cancelled = false;
    listPackageUses(token, { patientId })
      .then((items) => {
        if (cancelled) return;
        setUses(items);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(apiErrorMessage(err, copy.loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [token, patientId, reloadKey]);

  // El paquete no trae su sede, sí su zona: se pinta con el formato de la sede
  // de la pantalla y la zona de la carga (DESIGN «Dates and times»).
  const fmt = stamp.fmt;
  const dayOf = (u: PackageUse) => (fmt ? fmt.dayMonth(new Date(u.loadStartedAt), u.timeZone) : null);

  return (
    <section className="flex flex-col gap-3" aria-labelledby="patient-package-uses-heading">
      <h2 id="patient-package-uses-heading" className="t-title text-ink">
        {copy.heading}
      </h2>
      <SedeStampNote stamp={stamp} />
      <AsyncSection
        loading={uses === null && !error}
        error={error}
        onRetry={() => {
          setError(null);
          setReloadKey((k) => k + 1);
        }}
        isEmpty={(uses ?? []).length === 0}
        emptyTitle={copy.empty}
        emptyDescription={copy.emptyHint}
        emptyIcon={<PackageCheck aria-hidden />}
      >
        <ul
          className="flex flex-col divide-y divide-border-subtle rounded-lg border border-border bg-surface"
          aria-label={copy.listLabel}
        >
          {(uses ?? []).map((u) => (
            <li key={u.id} className="flex flex-col gap-0.5 px-4 py-3 text-sm">
              <span className={cn('text-ink tabular-nums', u.loadStatus === 'REJECTED' && 'text-danger-text')}>
                {packageUseLabel(u, dayOf(u))}
              </span>
              <span className="t-caption text-muted tabular-nums break-words">
                {[copy.visit(sedeDateLabel(u.appointmentStart, u.timeZone, fmt)), u.code, u.packageDescription]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      </AsyncSection>
    </section>
  );
}
