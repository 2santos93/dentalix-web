import { render, screen } from '@testing-library/react';
import { WhatsappReplyNotice } from './whatsapp-reply-notice';
import { resolveWhatsappReply } from '@/lib/whatsapp/whatsapp-api';
import { getPatient } from '@/lib/patients/patients-api';
import { notifyError } from '@/components/errors/notify';
import { ApiError } from '@/lib/api/client';
import type { Appointment } from '@/lib/appointments/appointments-api';
import { setupUser } from '@/lib/test/user';

jest.mock('../../lib/whatsapp/whatsapp-api', () => ({
  ...jest.requireActual('../../lib/whatsapp/whatsapp-api'),
  resolveWhatsappReply: jest.fn(),
}));
jest.mock('../../lib/patients/patients-api', () => ({ getPatient: jest.fn() }));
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
    (getPatient as jest.Mock).mockResolvedValue({ phoneInternational: '+58 414-1234567' });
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
