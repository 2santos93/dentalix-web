'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/error-message';
import { NO_SEDE_FORMAT } from '@/lib/format/sede-number';
import type { SedeClock } from '@/lib/locations/sede-clock';
import { whatsAppUrl } from '@/lib/appointments/confirmation-message';
import {
  getAppointmentSurvey,
  sendSurveyWhatsApp,
  SURVEY_SKIP_LABELS,
  type AppointmentSurvey,
} from '@/lib/satisfaction-surveys/satisfaction-surveys-api';
import { SectionError } from '@/components/errors/section-error';
import { InlineError } from '@/components/errors/inline-error';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

export const appointmentSurveyCopy = {
  heading: 'Encuesta de satisfacción',
  loading: 'Cargando la encuesta',
  loadError: 'No pudimos cargar la encuesta de la cita.',
  none: 'Aún no ha salido. Sale sola unas horas después de la visita, si la sede la tiene activa.',
  sentEmail: (to: string, at: string) => `Enviada por email a ${to} · ${at}`,
  sentWhatsApp: (to: string, at: string) => `Enviada por WhatsApp a ${to} · ${at}`,
  pending: (to: string) => `Lista para enviar por WhatsApp a ${to}.`,
  pendingHint: 'Se abre WhatsApp con el mensaje ya escrito; solo tienes que enviarlo.',
  send: 'Enviar por WhatsApp',
  sending: 'Abriendo WhatsApp…',
  resend: 'Abrir WhatsApp otra vez',
  opened: 'Se abrió WhatsApp con el mensaje de la encuesta.',
  blocked: 'El navegador no dejó abrir WhatsApp.',
  openLink: 'Abrir WhatsApp',
  sendError: 'No pudimos preparar el mensaje de WhatsApp.',
  skipped: (reason: string) => `No salió: ${reason}`,
  answered: 'El paciente ya respondió. La nota la ve administración en Reportes › Satisfacción.',
  notAnswered: (until: string) => `Sin responder todavía · el enlace vale hasta el ${until}`,
};

const copy = appointmentSurveyCopy;

/** Día, mes y hora con el reloj de la sede de la cita; «—» sin él. */
function shortDateTime(iso: string | null, clock: SedeClock | null): string {
  if (!iso) return '';
  if (!clock) return NO_SEDE_FORMAT;
  const instant = new Date(iso);
  return `${clock.fmt.dayMonth(instant, clock.timeZone)} ${clock.fmt.time(instant, clock.timeZone)}`;
}

interface AppointmentSurveyPanelProps {
  token: string;
  appointmentId: string;
  /** Reloj de la sede de la cita (DX-378). */
  clock: SedeClock | null;
}

/**
 * Bloque del detalle de una cita atendida (DX-171): si la encuesta salió, por
 * qué canal y a quién (enmascarado), o por qué no salió. Si el canal del
 * paciente es WhatsApp, recepción la envía con un toque (wa.me con el texto
 * ya escrito); la primera vez queda marcada como enviada. Nunca enseña la nota
 * ni el comentario: eso es de administración.
 */
export function AppointmentSurveyPanel({ token, appointmentId, clock }: AppointmentSurveyPanelProps) {
  const ids = useId();
  const [data, setData] = useState<AppointmentSurvey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'error'; message: string; href?: string } | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getAppointmentSurvey(token, appointmentId)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(apiErrorMessage(err, copy.loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [token, appointmentId, reloadKey]);

  async function sendWhatsApp() {
    if (busyRef.current) return;
    busyRef.current = true;
    // La pestaña se abre en el clic (si no, el navegador la bloquea) y se
    // lleva a wa.me cuando la API devuelve el texto.
    const win = window.open('', '_blank');
    if (win) win.opener = null;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await sendSurveyWhatsApp(token, appointmentId);
      const href = whatsAppUrl(res.whatsappPhone, res.whatsappText);
      setData(res);
      if (win) {
        win.location.href = href;
        setFeedback({ tone: 'info', message: copy.opened });
      } else {
        setFeedback({ tone: 'info', message: copy.blocked, href });
      }
    } catch (err) {
      win?.close();
      setFeedback({ tone: 'error', message: apiErrorMessage(err, copy.sendError) });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function body() {
    if (error) {
      return (
        <SectionError
          description={error}
          onRetry={() => {
            setError(null);
            setData(null);
            setReloadKey((k) => k + 1);
          }}
          className="py-6"
        />
      );
    }
    if (!data) {
      return (
        <div role="status" aria-label={copy.loading} className="flex flex-col gap-2">
          <Skeleton className="h-5 w-2/3" />
        </div>
      );
    }
    const to = data.recipientMasked ?? '';
    const at = shortDateTime(data.sentAt, clock);
    const lines: string[] = [];
    if (data.status === 'NONE') lines.push(copy.none);
    if (data.status === 'SKIPPED') lines.push(copy.skipped(data.reason ? SURVEY_SKIP_LABELS[data.reason] : '—'));
    if (data.status === 'SENT') {
      lines.push(data.channel === 'WHATSAPP' ? copy.sentWhatsApp(to, at) : copy.sentEmail(to, at));
      lines.push(data.answered ? copy.answered : copy.notAnswered(shortDateTime(data.expiresAt, clock)));
    }
    if (data.status === 'PENDING_WHATSAPP') lines.push(copy.pending(to));
    const canSend =
      data.status === 'PENDING_WHATSAPP' || (data.status === 'SENT' && data.channel === 'WHATSAPP' && !data.answered);
    return (
      <>
        {lines.map((line) => (
          <p key={line} className="text-sm text-ink tabular-nums">
            {line}
          </p>
        ))}
        {data.status === 'PENDING_WHATSAPP' ? <p className="text-xs text-muted">{copy.pendingHint}</p> : null}
        {canSend ? (
          <Button
            type="button"
            variant={data.status === 'PENDING_WHATSAPP' ? 'default' : 'secondary'}
            size="sm"
            loading={busy}
            onClick={() => void sendWhatsApp()}
            className="self-start"
            data-testid="survey-whatsapp"
          >
            <MessageCircle aria-hidden />
            {busy ? copy.sending : data.status === 'PENDING_WHATSAPP' ? copy.send : copy.resend}
          </Button>
        ) : null}
        <div role="status" aria-live="polite">
          {feedback?.tone === 'info' ? (
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
              {feedback.message}
              {feedback.href ? (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  onClick={() => window.open(feedback.href, '_blank', 'noopener,noreferrer')}
                >
                  {copy.openLink}
                </Button>
              ) : null}
            </p>
          ) : null}
        </div>
        {feedback?.tone === 'error' ? <InlineError>{feedback.message}</InlineError> : null}
      </>
    );
  }

  return (
    <section
      aria-labelledby={`${ids}-heading`}
      data-testid="appointment-survey"
      className="flex flex-col gap-2 border-t border-border-subtle pt-4"
    >
      <h3 id={`${ids}-heading`} className="text-sm font-semibold text-ink">
        {copy.heading}
      </h3>
      {body()}
    </section>
  );
}
