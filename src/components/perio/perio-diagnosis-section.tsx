'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { PencilLine } from 'lucide-react';
import { getPerioDiagnosis, type PerioDiagnosis, type PerioDiagnosisVersion } from '@/lib/perio/perio-diagnosis-api';
import { diagnosisText, followsSuggestion, suggestionText } from '@/lib/perio/perio-diagnosis';
import { perioErrorMessage } from '@/lib/perio/perio-api';
import type { SedePainters } from '@/lib/locations/sede-stamp';
import { AsyncSection, SectionSkeleton } from '@/components/shared/async-section';
import { Disclosure } from '@/components/shared/disclosure';
import { SectionHeader } from '@/components/ui/section-header';
import { Button } from '@/components/ui/button';
import { PerioDiagnosisForm } from './perio-diagnosis-form';
import { PerioDiagnosisReasons } from './perio-diagnosis-reasons';

const copy = {
  heading: 'Diagnóstico',
  support:
    'La sugerencia aplica la clasificación de periodontitis de 2018 a este examen. Es una ayuda: el diagnóstico es el que tú confirmas.',
  loadError: 'No pudimos cargar el diagnóstico.',
  confirmed: (name: string, when: string) => `Confirmado por ${name} el ${when}`,
  amended: (name: string, when: string) => `Cambiado por ${name} el ${when}`,
  reason: (text: string) => `Motivo: ${text}`,
  differs: (text: string) => `Se sugirió otra cosa: ${text}.`,
  why: 'Por qué se sugirió',
  change: 'Cambiar con una adenda',
  saved: 'Diagnóstico confirmado.',
  addendumSaved: 'Adenda guardada.',
  history: 'Versiones anteriores',
};

interface PerioDiagnosisSectionProps {
  token: string;
  patientId: string;
  examId: string;
  stamp: SedePainters;
}

function VersionSummary({ version, stamp }: { version: PerioDiagnosisVersion; stamp: SedePainters }) {
  const line = version.version === 1 ? copy.confirmed : copy.amended;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="text-base font-semibold text-ink">{diagnosisText(version)}</p>
      <p className="text-sm text-muted">{line(version.authorName, stamp.dateTime(version.createdAt))}</p>
      {version.reason ? (
        <p className="max-w-[68ch] text-sm text-ink [overflow-wrap:anywhere]">{copy.reason(version.reason)}</p>
      ) : null}
      {followsSuggestion(version) ? null : (
        <p className="text-sm text-muted">{copy.differs(suggestionText(version.suggestion))}</p>
      )}
    </div>
  );
}

/**
 * Bloque «Diagnóstico» de un examen FINAL (DX-573): el confirmado, con sus
 * versiones, o el formulario para confirmarlo. Cambiar uno confirmado añade
 * una adenda: lo anterior queda a la vista.
 */
export function PerioDiagnosisSection({ token, patientId, examId, stamp }: PerioDiagnosisSectionProps) {
  const [data, setData] = useState<PerioDiagnosis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const headingRef = React.useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let cancelled = false;
    getPerioDiagnosis(token, patientId, examId)
      .then((loaded) => {
        if (cancelled) return;
        setData(loaded);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(perioErrorMessage(err, copy.loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [token, patientId, examId, reloadKey]);

  function reload() {
    setData(null);
    setError(null);
    setEditing(false);
    setNotice(null);
    setReloadKey((k) => k + 1);
  }

  const current = data?.current ?? null;
  return (
    <section
      aria-labelledby={`perio-diagnosis-${examId}`}
      className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4"
    >
      <SectionHeader
        as="h3"
        title={copy.heading}
        titleId={`perio-diagnosis-${examId}`}
        titleFocusable
        titleRef={headingRef}
        description={copy.support}
        actions={
          current && !editing ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setEditing(true);
                setNotice(null);
              }}
              className="w-full sm:w-auto"
            >
              <PencilLine aria-hidden />
              {copy.change}
            </Button>
          ) : null
        }
      />
      <p role="status" className={notice ? 'text-sm text-success-text' : 'sr-only'}>
        {notice}
      </p>
      <AsyncSection loading={!data && !error} error={error} onRetry={reload} skeleton={<SectionSkeleton />}>
        {data ? (
          <div className="flex flex-col gap-4">
            {current ? <VersionSummary version={current} stamp={stamp} /> : null}
            {current && !editing ? (
              <Disclosure summary={copy.why}>
                <PerioDiagnosisReasons suggestion={current.suggestion} stamp={stamp} />
              </Disclosure>
            ) : null}
            {!current || editing ? (
              <PerioDiagnosisForm
                key={current?.version ?? 0}
                token={token}
                patientId={patientId}
                data={data}
                stamp={stamp}
                onSaved={(saved) => {
                  setData(saved);
                  setEditing(false);
                  setNotice(current ? copy.addendumSaved : copy.saved);
                  headingRef.current?.focus();
                }}
                onReload={reload}
                onCancel={
                  current
                    ? () => {
                        setEditing(false);
                        headingRef.current?.focus();
                      }
                    : null
                }
              />
            ) : null}
            {data.history.length > 0 ? (
              <Disclosure summary={copy.history} meta={data.history.length}>
                <ol className="flex flex-col gap-3">
                  {data.history.map((v) => (
                    <li key={v.id} className="border-t border-border-subtle pt-3 first:border-0 first:pt-0">
                      <VersionSummary version={v} stamp={stamp} />
                    </li>
                  ))}
                </ol>
              </Disclosure>
            ) : null}
          </div>
        ) : null}
      </AsyncSection>
    </section>
  );
}
