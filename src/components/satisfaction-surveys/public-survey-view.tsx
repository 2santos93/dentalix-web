'use client';
import * as React from 'react';
import { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, LinkIcon, TimerOff } from 'lucide-react';
import { ApiError } from '@/lib/api/client';
import {
  answerPublicSurvey,
  getPublicSurvey,
  SURVEY_LIMITS,
  type PublicSurvey,
} from '@/lib/satisfaction-surveys/satisfaction-surveys-api';
import { PublicNotice as Notice } from '@/components/shared/public-page';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { SectionError } from '@/components/errors/section-error';
import { InlineError } from '@/components/errors/inline-error';
import { ClinicBrand } from '@/components/brand/clinic-brand';
import { cn } from '@/lib/utils';

/**
 * Textos de la página. Los avisos de carga, enlace no válido y caducado van
 * en español (aún no se sabe el idioma del paciente); el resto, en el idioma
 * con que salió el mensaje (`language` de la API).
 */
export const publicSurveyCopy = {
  loading: 'Cargando la encuesta…',
  loadError: 'No pudimos cargar la encuesta. Revisa tu conexión.',
  invalidTitle: 'Enlace no válido',
  invalidMessage:
    'No encontramos esta encuesta. Revisa que el enlace esté completo o pide a la clínica que te lo envíe de nuevo.',
  expiredTitle: 'Esta encuesta ya cerró',
  expiredMessage: 'El enlace valía 7 días. Gracias de todos modos: si quieres contarnos algo, llama a la clínica.',
  fallbackClinic: 'Tu clínica',
  es: {
    visit: (date: string) => `Tu visita del ${date}`,
    question: '¿Qué probabilidad hay de que recomiendes la clínica a un amigo o familiar?',
    scaleLow: '0 · Nada probable',
    scaleHigh: '10 · Muy probable',
    scoreLabel: (n: number) => `${n} de 10`,
    comment: '¿Quieres contarnos algo más? (opcional)',
    commentHint: (max: number) => `Hasta ${max} caracteres. Lo lee la clínica.`,
    submit: 'Enviar respuesta',
    sending: 'Enviando…',
    pickScore: 'Elige una nota del 0 al 10.',
    sendError: 'No pudimos enviar tu respuesta. Revisa tu conexión e inténtalo otra vez.',
    thanksTitle: '¡Gracias por responder!',
    thanksMessage: 'Tu opinión nos ayuda a mejorar.',
    reviewLead: 'Si quieres, también puedes dejar una reseña pública:',
    reviewCta: 'Dejar una reseña',
  },
  en: {
    visit: (date: string) => `Your visit on ${date}`,
    question: 'How likely are you to recommend the clinic to a friend or family member?',
    scaleLow: '0 · Not at all likely',
    scaleHigh: '10 · Extremely likely',
    scoreLabel: (n: number) => `${n} out of 10`,
    comment: 'Anything else you would like to tell us? (optional)',
    commentHint: (max: number) => `Up to ${max} characters. The clinic will read it.`,
    submit: 'Send answer',
    sending: 'Sending…',
    pickScore: 'Choose a score from 0 to 10.',
    sendError: 'We could not send your answer. Check your connection and try again.',
    thanksTitle: 'Thank you for your answer!',
    thanksMessage: 'Your feedback helps us improve.',
    reviewLead: 'If you like, you can also leave a public review:',
    reviewCta: 'Leave a review',
  },
};

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'invalid' }
  | { kind: 'expired' }
  | { kind: 'ready'; data: PublicSurvey };

const SCORES = Array.from({ length: 11 }, (_, i) => i);

/**
 * El enlace de reseña, igual para cualquier nota (DX-171: sin filtrar por nota).
 * En la misma pestaña: la encuesta ya está respondida y no hay nada que perder.
 */
function ReviewLink({ url, t }: { url: string; t: (typeof publicSurveyCopy)['es'] }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">{t.reviewLead}</p>
      <Button asChild variant="secondary" className="self-start">
        <a href={url} rel="noopener noreferrer" data-testid="survey-review-link">
          <ExternalLink aria-hidden />
          {t.reviewCta}
        </a>
      </Button>
    </div>
  );
}

/**
 * Página pública `/s/[token]` (DX-171): el paciente puntúa su visita del 0 al
 * 10 y deja, si quiere, un comentario. Solo enseña el nombre de la clínica y
 * la fecha de la visita: nada clínico. Tras responder (y solo entonces) ofrece
 * el enlace de reseña de la sede, el mismo para cualquier nota. El enlace vale
 * una vez y caduca a los 7 días. Móvil primero: una columna.
 */
export function PublicSurveyView({ linkToken }: { linkToken: string }) {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);
  const [score, setScore] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const ids = React.useId();
  const questionId = `${ids}-question`;
  const commentId = `${ids}-comment`;
  const errorId = `${ids}-error`;

  useEffect(() => {
    let cancelled = false;
    getPublicSurvey(linkToken)
      .then((data) => {
        if (!cancelled) setState({ kind: 'ready', data });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) setState({ kind: 'invalid' });
        else if (err instanceof ApiError && err.status === 410) setState({ kind: 'expired' });
        else setState({ kind: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [linkToken, reloadKey]);

  const c = publicSurveyCopy;
  const data = state.kind === 'ready' ? state.data : null;
  const t = data?.language === 'en' ? c.en : c.es;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!data) return;
    if (score === null) {
      setFormError(t.pickScore);
      return;
    }
    setSending(true);
    setFormError(null);
    try {
      const text = comment.trim();
      const res = await answerPublicSurvey(linkToken, { score, comment: text ? text : null });
      setState({ kind: 'ready', data: { ...data, answered: true, reviewUrl: res.reviewUrl } });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // Ya estaba respondida (otra pestaña): se recarga y se ven las gracias.
        setReloadKey((k) => k + 1);
      } else if (err instanceof ApiError && err.status === 410) {
        setState({ kind: 'expired' });
      } else if (err instanceof ApiError && err.status === 404) {
        setState({ kind: 'invalid' });
      } else {
        setFormError(t.sendError);
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 py-8">
        {state.kind === 'loading' && (
          <div role="status" className="flex flex-col gap-4">
            <span className="sr-only">{c.loading}</span>
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-64 w-full rounded-xl" />
          </div>
        )}

        {state.kind === 'error' && (
          <SectionError
            description={c.loadError}
            onRetry={() => {
              setState({ kind: 'loading' });
              setReloadKey((k) => k + 1);
            }}
          />
        )}

        {state.kind === 'invalid' && (
          <Notice headingLevel={1} icon={LinkIcon} title={c.invalidTitle} message={c.invalidMessage} />
        )}

        {state.kind === 'expired' && (
          <Notice headingLevel={1} icon={TimerOff} title={c.expiredTitle} message={c.expiredMessage} />
        )}

        {data && (
          <>
            <div className="flex flex-col gap-1">
              <ClinicBrand variant="public" name={data.clinicName || c.fallbackClinic} logoUrl={null} />
              <p className="text-sm text-muted" data-testid="survey-visit-date">
                {t.visit(data.visitDateLabel)}
              </p>
            </div>

            {data.answered ? (
              <section
                aria-labelledby={`${ids}-thanks`}
                className="flex flex-col gap-4 rounded-xl border border-border bg-surface px-4 py-6"
              >
                <div className="flex items-start gap-3">
                  <CheckCircle2 aria-hidden className="mt-0.5 size-6 shrink-0 text-success-text" />
                  <div className="flex flex-col gap-1">
                    <h2 id={`${ids}-thanks`} className="text-lg font-semibold text-ink">
                      {t.thanksTitle}
                    </h2>
                    <p className="text-sm text-muted">{t.thanksMessage}</p>
                  </div>
                </div>
                {data.reviewUrl ? <ReviewLink url={data.reviewUrl} t={t} /> : null}
              </section>
            ) : (
              <form
                onSubmit={(e) => void submit(e)}
                noValidate
                className="flex flex-col gap-5 rounded-xl border border-border bg-surface px-4 py-5"
              >
                <div
                  role="group"
                  aria-labelledby={questionId}
                  aria-describedby={formError && score === null ? errorId : undefined}
                  className="flex flex-col gap-3"
                >
                  <h2 id={questionId} className="text-base font-semibold text-ink">
                    {t.question}
                  </h2>
                  <div className="grid grid-cols-6 gap-2 min-[480px]:grid-cols-11 min-[480px]:gap-1.5">
                    {SCORES.map((n) => {
                      const selected = score === n;
                      return (
                        <button
                          key={n}
                          type="button"
                          aria-pressed={selected}
                          aria-label={t.scoreLabel(n)}
                          data-testid={`survey-score-${n}`}
                          onClick={() => {
                            setScore(n);
                            setFormError(null);
                          }}
                          className={cn(
                            'flex min-h-11 items-center justify-center rounded-lg border text-base font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-text',
                            selected
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-surface text-ink hover:bg-surface-sunken',
                          )}
                        >
                          {n}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex justify-between gap-3 text-xs text-muted">
                    <span>{t.scaleLow}</span>
                    <span className="text-right">{t.scaleHigh}</span>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor={commentId} className="text-sm font-medium text-ink">
                    {t.comment}
                  </label>
                  <Textarea
                    id={commentId}
                    value={comment}
                    maxLength={SURVEY_LIMITS.commentMax}
                    onChange={(e) => setComment(e.target.value)}
                    aria-describedby={`${commentId}-hint`}
                    rows={3}
                  />
                  <p id={`${commentId}-hint`} className="text-xs text-muted">
                    {t.commentHint(SURVEY_LIMITS.commentMax)}
                  </p>
                </div>

                {formError ? <InlineError id={errorId}>{formError}</InlineError> : null}

                <Button
                  type="submit"
                  loading={sending}
                  className="self-stretch sm:self-start"
                  data-testid="survey-submit"
                >
                  {sending ? t.sending : t.submit}
                </Button>
              </form>
            )}
          </>
        )}
      </main>
    </div>
  );
}
