import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ConfirmationLinkPanel } from './confirmation-link-panel';
import { createConfirmationLink } from '../../lib/appointments/confirmations-api';
import { ApiError } from '../../lib/api/client';
import type { Appointment } from '../../lib/appointments/appointments-api';

jest.mock('../../lib/appointments/confirmations-api', () => ({
  createConfirmationLink: jest.fn(),
}));
jest.mock('../../lib/api/client', () => ({
  // La clase real: `apiErrorMessage` la reconoce con `instanceof`.
  ApiError: jest.requireActual('../../lib/api/api-error').ApiError,
}));

const create = createConfirmationLink as jest.Mock;
const FUTURE = new Date(Date.now() + 2 * 24 * 3600_000);

function appointment(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: 'appt-1',
    tenantId: 't1',
    patientId: 'p1',
    patientFirstName: 'Ana',
    patientLastName: 'Pérez',
    providerId: 'u1',
    start: FUTURE.toISOString(),
    end: new Date(FUTURE.getTime() + 30 * 60_000).toISOString(),
    status: 'SCHEDULED',
    reason: null,
    notes: null,
    createdById: null,
    locationId: 'loc-1',
    appointmentTypeId: null,
    appointmentType: null,
    confirmationSentAt: null,
    callbackRequestedAt: null,
    wantsEarlier: false,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

/** DX-565: el texto de wa.me lo compone la API (plantilla de la clínica o el de siempre). */
const WA_TEXT =
  'Hola Ana, te recordamos tu cita del martes, 20 de octubre a las 14:00 con Dra. Pérez en Sede Norte. ' +
  'Confírmala, cancélala o pide que te llamemos aquí: http://demo.localhost:3001/confirmar/tok_123';

function link(whatsappPhone: string | null = '584145550101', whatsappText: string | null = WA_TEXT) {
  return {
    url: 'http://demo.localhost:3001/confirmar/tok_123',
    expiresAt: FUTURE.toISOString(),
    whatsappPhone,
    whatsappText,
    appointment: {
      patientFirstName: 'Ana',
      start: '2026-10-20T14:00:00.000Z',
      end: '2026-10-20T14:30:00.000Z',
      providerName: 'Dra. Pérez',
      locationName: 'Sede Norte',
      locationAddress: null,
    },
  };
}

describe('ConfirmationLinkPanel', () => {
  const writeText = jest.fn();

  beforeEach(() => {
    create.mockReset();
    writeText.mockReset().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
  });

  it('genera el enlace y ofrece copiarlo y abrir WhatsApp con el mensaje prellenado', async () => {
    create.mockResolvedValueOnce(link());
    const onLinkCreated = jest.fn();

    render(<ConfirmationLinkPanel token="jwt" appointment={appointment()} onLinkCreated={onLinkCreated} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar confirmación' }));

    await waitFor(() => expect(create).toHaveBeenCalledWith('jwt', 'appt-1'));
    expect(await screen.findByLabelText('Enlace de confirmación')).toHaveValue(
      'http://demo.localhost:3001/confirmar/tok_123',
    );
    expect(onLinkCreated).toHaveBeenCalledTimes(1);

    const wa = screen.getByRole('link', { name: /abrir whatsapp/i });
    const href = wa.getAttribute('href') ?? '';
    expect(href.startsWith('https://wa.me/584145550101?text=')).toBe(true);
    // El texto de la API, tal cual: la web ya no lo compone.
    expect(href).toBe(`https://wa.me/584145550101?text=${encodeURIComponent(WA_TEXT)}`);
    expect(wa).toHaveAttribute('target', '_blank');
    expect(wa).toHaveAttribute('rel', expect.stringContaining('noopener'));

    fireEvent.click(screen.getByRole('button', { name: 'Copiar enlace' }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('http://demo.localhost:3001/confirmar/tok_123'),
    );
    expect(await screen.findByText('Enlace copiado')).toBeInTheDocument();
  });

  it('DX-290: con el enlace de anamnesis, el mensaje lo lleva y el panel lo avisa', async () => {
    const withAnamnesis = `${WA_TEXT} Antes de la cita, responde el cuestionario de salud: http://demo.localhost:3001/anamnesis/anam_tok`;
    create.mockResolvedValueOnce({
      ...link('584145550101', withAnamnesis),
      anamnesisUrl: 'http://demo.localhost:3001/anamnesis/anam_tok',
      anamnesisPending: false,
    });
    render(<ConfirmationLinkPanel token="jwt" appointment={appointment()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar confirmación' }));
    const wa = await screen.findByRole('link', { name: /Abrir WhatsApp/ });
    const text = decodeURIComponent((wa.getAttribute('href') ?? '').split('?text=')[1]);
    expect(text).toBe(withAnamnesis);
    expect(screen.getByTestId('confirmation-anamnesis-note')).toHaveTextContent('cuestionario de salud');
  });

  it('DX-290: con un enlace vivo de antes, el panel avisa de que no se envía otro', async () => {
    create.mockResolvedValueOnce({ ...link(), anamnesisUrl: null, anamnesisPending: true });
    render(<ConfirmationLinkPanel token="jwt" appointment={appointment()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar confirmación' }));
    expect(await screen.findByRole('link', { name: /Abrir WhatsApp/ })).toBeInTheDocument();
    expect(screen.getByTestId('confirmation-anamnesis-note')).toHaveTextContent('no se envía otro');
  });

  it('DX-290: sin enlace de anamnesis, sin aviso', async () => {
    create.mockResolvedValueOnce({ ...link(), anamnesisUrl: null, anamnesisPending: false });
    render(<ConfirmationLinkPanel token="jwt" appointment={appointment()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar confirmación' }));
    expect(await screen.findByRole('link', { name: /Abrir WhatsApp/ })).toBeInTheDocument();
    expect(screen.queryByTestId('confirmation-anamnesis-note')).not.toBeInTheDocument();
  });

  it('sin teléfono utilizable: "Abrir WhatsApp" deshabilitado con la explicación', async () => {
    create.mockResolvedValueOnce(link(null));
    render(<ConfirmationLinkPanel token="jwt" appointment={appointment()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar confirmación' }));

    const wa = await screen.findByRole('button', { name: /abrir whatsapp/i });
    expect(wa).toBeDisabled();
    expect(
      screen.getByText('El teléfono del paciente no sirve para WhatsApp: revísalo en su ficha o escríbelo con + y su prefijo. También puedes copiar el enlace.'),
    ).toBeInTheDocument();
    expect(wa).toHaveAttribute('aria-describedby');
    expect(screen.queryByRole('link', { name: /abrir whatsapp/i })).not.toBeInTheDocument();
    // Copiar sigue disponible.
    expect(screen.getByRole('button', { name: 'Copiar enlace' })).toBeEnabled();
  });

  it('DX-565: sin texto de la API (sede sin reloj): "Abrir WhatsApp" deshabilitado y copiar el enlace', async () => {
    create.mockResolvedValueOnce(link('584145550101', null));
    render(<ConfirmationLinkPanel token="jwt" appointment={appointment()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar confirmación' }));

    const wa = await screen.findByRole('button', { name: /abrir whatsapp/i });
    expect(wa).toBeDisabled();
    expect(screen.getByText(/el mensaje no puede decir la hora de la cita/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /abrir whatsapp/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copiar enlace' })).toBeEnabled();
  });

  describe('DX-565-quater: el wa.me va a quien da la regla de la API', () => {
    const MOM_TEXT =
      'Hola Sofía, te recordamos tu cita del martes, 20 de octubre a las 14:00 con Dra. Pérez en Sede Norte. ' +
      'Confírmala, cancélala o pide que te llamemos aquí: http://demo.localhost:3001/confirmar/tok_123';

    async function open(body: ReturnType<typeof link> & { whatsappRecipient: unknown }) {
      create.mockResolvedValueOnce(body);
      render(<ConfirmationLinkPanel token="jwt" appointment={appointment()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Enviar confirmación' }));
    }

    it('al paciente: el botón de siempre, sin texto auxiliar', async () => {
      await open({
        ...link(),
        whatsappRecipient: { recipientKind: 'PATIENT', name: 'Ana', missing: null },
      });
      const wa = await screen.findByRole('link', { name: /abrir whatsapp/i });
      expect(wa).not.toHaveAttribute('aria-describedby');
      expect(screen.queryByTestId('confirmation-whatsapp-recipient')).not.toBeInTheDocument();
    });

    it('al responsable: abre su móvil y lo dice, con el copy de «Contestar por WhatsApp»', async () => {
      await open({
        ...link('584241112233', MOM_TEXT),
        whatsappRecipient: { recipientKind: 'RESPONSIBLE', name: 'María', missing: null },
      });
      const wa = await screen.findByRole('link', { name: /abrir whatsapp/i });
      expect(wa.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/584241112233\?text=/);
      const hint = screen.getByTestId('confirmation-whatsapp-recipient');
      expect(hint).toHaveTextContent('El mensaje se abre en el WhatsApp de María, quien recibe los avisos del paciente.');
      expect(wa).toHaveAttribute('aria-describedby', hint.id);
    });

    it('responsable sin nombre: «quien recibe los avisos del paciente»', async () => {
      await open({
        ...link('584241112233', MOM_TEXT),
        whatsappRecipient: { recipientKind: 'RESPONSIBLE', name: null, missing: null },
      });
      expect(await screen.findByTestId('confirmation-whatsapp-recipient')).toHaveTextContent(
        'El mensaje se abre en el WhatsApp de quien recibe los avisos del paciente.',
      );
    });

    it('responsable sin móvil válido: sin wa.me, dice por qué y dónde arreglarlo; copiar sigue', async () => {
      await open({
        ...link(null, MOM_TEXT),
        whatsappRecipient: { recipientKind: 'RESPONSIBLE', name: 'Carmen', missing: 'RESPONSIBLE_NO_MOBILE' },
      });
      const wa = await screen.findByRole('button', { name: /abrir whatsapp/i });
      expect(wa).toBeDisabled();
      const why = screen.getByTestId('confirmation-whatsapp-unavailable');
      expect(why).toHaveTextContent(
        'Carmen, quien recibe los avisos del paciente, no tiene un móvil válido para abrir WhatsApp. Añádelo en la ficha del paciente, en Responsables. También puedes copiar el enlace.',
      );
      expect(wa).toHaveAttribute('aria-describedby', why.id);
      expect(screen.queryByTestId('confirmation-whatsapp-recipient')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Copiar enlace' })).toBeEnabled();
    });

    it('paciente sin teléfono (NO_MOBILE): la explicación de siempre', async () => {
      await open({
        ...link(null),
        whatsappRecipient: { recipientKind: 'PATIENT', name: 'Luis', missing: 'NO_MOBILE' },
      });
      expect(await screen.findByTestId('confirmation-whatsapp-unavailable')).toHaveTextContent(
        /^El teléfono del paciente no sirve para WhatsApp/,
      );
    });

    it('sin destinatario (la sede no tiene zona): falta el reloj de la sede', async () => {
      await open({ ...link(null, null), whatsappRecipient: null });
      expect(await screen.findByTestId('confirmation-whatsapp-unavailable')).toHaveTextContent(
        /el mensaje no puede decir la hora de la cita/,
      );
    });
  });

  it('si el portapapeles no está disponible, lo dice y deja el enlace seleccionado', async () => {
    create.mockResolvedValueOnce(link());
    writeText.mockRejectedValueOnce(new Error('denied'));
    render(<ConfirmationLinkPanel token="jwt" appointment={appointment()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar confirmación' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar enlace' }));
    expect(await screen.findByText(/cópialo a mano/i)).toBeInTheDocument();
  });

  it('error al generar: mensaje junto al botón, que sigue disponible', async () => {
    create.mockRejectedValueOnce(new ApiError(409, 'Solo se puede pedir confirmación de una cita agendada o confirmada'));
    render(<ConfirmationLinkPanel token="jwt" appointment={appointment()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar confirmación' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/solo se puede pedir confirmación/i);
    expect(screen.getByRole('button', { name: 'Enviar confirmación' })).toBeEnabled();
  });

  it.each([
    ['CANCELLED', /cancelada/i],
    ['COMPLETED', /completada/i],
  ] as const)('cita %s: botón deshabilitado con la razón', (status, reason) => {
    render(<ConfirmationLinkPanel token="jwt" appointment={appointment({ status })} />);
    expect(screen.getByRole('button', { name: 'Enviar confirmación' })).toBeDisabled();
    expect(screen.getByText(reason)).toBeInTheDocument();
  });

  it('cita que ya empezó: deshabilitado', () => {
    render(
      <ConfirmationLinkPanel
        token="jwt"
        appointment={appointment({ start: new Date(Date.now() - 60_000).toISOString() })}
      />,
    );
    expect(screen.getByRole('button', { name: 'Enviar confirmación' })).toBeDisabled();
    expect(screen.getByText(/ya empezó/i)).toBeInTheDocument();
  });

  it('muestra el estado actual: confirmación pendiente / pide llamada', () => {
    const { rerender } = render(
      <ConfirmationLinkPanel
        token="jwt"
        appointment={appointment({ confirmationSentAt: '2026-10-10T00:00:00.000Z' })}
      />,
    );
    expect(screen.getByText(/confirmación pendiente/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reenviar confirmación' })).toBeEnabled();

    rerender(
      <ConfirmationLinkPanel
        token="jwt"
        appointment={appointment({ callbackRequestedAt: '2026-10-10T00:00:00.000Z' })}
      />,
    );
    expect(screen.getByText(/pide llamada/i)).toBeInTheDocument();
  });
});
