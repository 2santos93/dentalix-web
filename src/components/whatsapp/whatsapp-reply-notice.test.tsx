import { render, screen } from '@testing-library/react';
import { WhatsappReplyNotice } from './whatsapp-reply-notice';
import { getWhatsappReplyContact, resolveWhatsappReply } from '@/lib/whatsapp/whatsapp-api';
import { notifyError } from '@/components/errors/notify';
import { ApiError } from '@/lib/api/client';
import type { Appointment } from '@/lib/appointments/appointments-api';
import { setupUser } from '@/lib/test/user';

jest.mock('../../lib/whatsapp/whatsapp-api', () => ({
  ...jest.requireActual('../../lib/whatsapp/whatsapp-api'),
  resolveWhatsappReply: jest.fn(),
  getWhatsappReplyContact: jest.fn(),
}));
jest.mock('../../components/errors/notify', () => ({ notifyError: jest.fn() }));

const appointment = {
  id: 'appt-1',
  patientId: 'pat-1',
  status: 'SCHEDULED',
  whatsappReplyAt: '2026-12-02T14:00:00.000Z',
  whatsappReplyText: 'Llego 10 minutos tarde',
} as unknown as Appointment;

describe('WhatsappReplyNotice · «Atendida» (DX-126-bis)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getWhatsappReplyContact as jest.Mock).mockResolvedValue({
      recipientKind: 'PATIENT',
      name: 'Ana',
      phoneE164: '+584141234567',
      missing: null,
    });
  });

  it('«Atendida» quita el aviso y pide releer la cita', async () => {
    (resolveWhatsappReply as jest.Mock).mockResolvedValue(undefined);
    const onResolved = jest.fn();
    const user = setupUser();
    render(<WhatsappReplyNotice token="t" appointment={appointment} onResolved={onResolved} />);
    expect(await screen.findByText('«Llego 10 minutos tarde»')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Marcar como atendida la respuesta por WhatsApp' }));
    expect(resolveWhatsappReply).toHaveBeenCalledWith('t', 'appt-1');
    expect(onResolved).toHaveBeenCalled();
    expect(screen.queryByTestId('whatsapp-reply-notice')).not.toBeInTheDocument();
  });

  it('si falla, el aviso sigue y un toast ofrece reintentar', async () => {
    (resolveWhatsappReply as jest.Mock).mockRejectedValue(new ApiError(500, 'x'));
    const user = setupUser();
    render(<WhatsappReplyNotice token="t" appointment={appointment} />);
    await user.click(await screen.findByRole('button', { name: 'Marcar como atendida la respuesta por WhatsApp' }));
    expect(notifyError).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ onRetry: expect.any(Function) as unknown }),
    );
    expect(screen.getByTestId('whatsapp-reply-notice')).toBeInTheDocument();
  });
});

describe('WhatsappReplyNotice · móvil del enlace wa.me (DX-126-ter)', () => {
  const contact = getWhatsappReplyContact as jest.Mock;
  beforeEach(() => jest.clearAllMocks());

  it('el adulto: abre su móvil, sin texto de a quién', async () => {
    contact.mockResolvedValue({ recipientKind: 'PATIENT', name: 'Ana', phoneE164: '+584141234567', missing: null });
    render(<WhatsappReplyNotice token="t" appointment={appointment} />);
    const link = await screen.findByRole('link', { name: /Contestar por WhatsApp/ });
    expect(link).toHaveAttribute('href', 'https://wa.me/584141234567');
    expect(contact).toHaveBeenCalledWith('t', 'appt-1');
    expect(screen.queryByTestId('whatsapp-reply-contact')).not.toBeInTheDocument();
  });

  it('el menor: abre el móvil del responsable de avisos y lo dice', async () => {
    contact.mockResolvedValue({ recipientKind: 'RESPONSIBLE', name: 'María', phoneE164: '+584249876543', missing: null });
    render(<WhatsappReplyNotice token="t" appointment={appointment} />);
    const link = await screen.findByRole('link', { name: /Contestar por WhatsApp/ });
    expect(link).toHaveAttribute('href', 'https://wa.me/584249876543');
    expect(screen.getByTestId('whatsapp-reply-contact')).toHaveTextContent(
      'Se contesta a María, quien recibe los avisos del paciente.',
    );
  });

  it('el responsable sin móvil válido: sin enlace y el motivo', async () => {
    contact.mockResolvedValue({
      recipientKind: 'RESPONSIBLE',
      name: 'Carmen',
      phoneE164: null,
      missing: 'RESPONSIBLE_NO_MOBILE',
    });
    render(<WhatsappReplyNotice token="t" appointment={appointment} />);
    expect(await screen.findByTestId('whatsapp-reply-contact')).toHaveTextContent(
      'Carmen, quien recibe los avisos del paciente, no tiene un móvil válido',
    );
    expect(screen.queryByRole('link', { name: /Contestar por WhatsApp/ })).not.toBeInTheDocument();
  });

  it('el paciente sin móvil válido: sin enlace y el motivo', async () => {
    contact.mockResolvedValue({ recipientKind: 'PATIENT', name: 'Ana', phoneE164: null, missing: 'NO_MOBILE' });
    render(<WhatsappReplyNotice token="t" appointment={appointment} />);
    expect(await screen.findByTestId('whatsapp-reply-contact')).toHaveTextContent(
      'El paciente no tiene un móvil válido para abrir WhatsApp.',
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('si no carga: el botón cae y en su sitio queda el reintento (escalón 2)', async () => {
    contact
      .mockRejectedValueOnce(new ApiError(500, 'x'))
      .mockResolvedValueOnce({ recipientKind: 'PATIENT', name: 'Ana', phoneE164: '+584141234567', missing: null });
    const user = setupUser();
    render(<WhatsappReplyNotice token="t" appointment={appointment} />);
    expect(await screen.findByText('Móvil no disponible')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('link', { name: /Contestar por WhatsApp/ })).toBeInTheDocument();
    expect(contact).toHaveBeenCalledTimes(2);
  });
});
