import { hasAnyMessage, monthLabel, pageCount } from './whatsapp-api';
import { confirmationIndicator } from '@/lib/appointments/confirmation-message';
import { waDigits } from '@/components/whatsapp/whatsapp-reply-notice';
import { parseLeadList } from '@/components/whatsapp/whatsapp-location-modal';
import type { Appointment } from '@/lib/appointments/appointments-api';

describe('WhatsApp en la web (DX-126)', () => {
  it('el panel está vacío solo sin ningún mensaje', () => {
    const base = { sent: 0, failed: 0, capped: 0, skipped: 0, pending: 0 };
    expect(hasAnyMessage([base as never])).toBe(false);
    expect(hasAnyMessage([{ ...base, capped: 1 } as never])).toBe(true);
    // DX-126-bis: un no enviado por la revisión (responsable sin móvil) cuenta.
    expect(hasAnyMessage([{ ...base, skipped: 1 } as never])).toBe(true);
  });

  it('DX-126-bis: páginas del detalle, al menos 1', () => {
    expect(pageCount(0, 20)).toBe(1);
    expect(pageCount(20, 20)).toBe(1);
    expect(pageCount(21, 20)).toBe(2);
  });

  it('el mes en palabras', () => {
    expect(monthLabel('2026-12')).toBe('diciembre de 2026');
  });

  it('antelaciones escritas: de mayor a menor, sin repetir, hasta 3', () => {
    expect(parseLeadList('2, 48', true)).toEqual([48, 2]);
    expect(parseLeadList('', true)).toMatch(/al menos una/);
    expect(parseLeadList('', false)).toEqual([]);
    expect(parseLeadList('2, 2', true)).toMatch(/sin repetir/);
    expect(parseLeadList('200', true)).toMatch(/168/);
  });

  it('wa.me con los dígitos del número internacional', () => {
    expect(waDigits('+58 414-1234567')).toBe('584141234567');
    expect(waDigits(null)).toBeNull();
  });

  it('«Respondió por WhatsApp» también en una cita confirmada; «Pide llamada» manda en una agendada', () => {
    const appt = (over: Partial<Appointment>) =>
      ({
        status: 'SCHEDULED',
        callbackRequestedAt: null,
        confirmationSentAt: null,
        whatsappReplyAt: null,
        ...over,
      }) as Appointment;
    expect(confirmationIndicator(appt({ whatsappReplyAt: '2026-12-01T10:00:00Z' }))).toBe('whatsapp');
    expect(confirmationIndicator(appt({ status: 'CONFIRMED', whatsappReplyAt: '2026-12-01T10:00:00Z' }))).toBe(
      'whatsapp',
    );
    expect(
      confirmationIndicator(
        appt({ whatsappReplyAt: '2026-12-01T10:00:00Z', callbackRequestedAt: '2026-12-01T10:00:00Z' }),
      ),
    ).toBe('callback');
    expect(confirmationIndicator(appt({ status: 'CANCELLED', whatsappReplyAt: '2026-12-01T10:00:00Z' }))).toBeNull();
  });
});
