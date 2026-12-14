import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MessageTemplatesSettings, groupMessages, withTemplate } from './message-templates-settings';
import { messageEditorCopy as copy } from './message-template-editor';
import {
  listMessageTemplates,
  previewMessageTemplate,
  resetMessageTemplate,
  saveMessageTemplate,
  sendMessageTemplateTest,
  type MessageTemplates,
} from '@/lib/message-templates/message-templates-api';
import { ApiError } from '@/lib/api/api-error';
import { setupUser } from '@/lib/test/user';

jest.mock('../../lib/message-templates/message-templates-api', () => ({
  ...jest.requireActual('../../lib/message-templates/message-templates-api'),
  listMessageTemplates: jest.fn(),
  previewMessageTemplate: jest.fn(),
  saveMessageTemplate: jest.fn(),
  resetMessageTemplate: jest.fn(),
  sendMessageTemplateTest: jest.fn(),
}));

const REMINDER_DEFAULT_ES = {
  subject: 'Recordatorio de tu cita en {clinica}',
  body: 'Te recordamos tu cita en {clinica}.\n\nFecha y hora: {fecha} a las {hora}',
};

const VARIABLES = [
  { name: 'paciente', description: 'El nombre de pila del paciente.', sample: 'Ana' },
  { name: 'clinica', description: 'El nombre de la clínica.', sample: 'Clínica Sonrisas' },
  { name: 'fecha', description: 'El día de la cita.', sample: 'martes, 20 de octubre' },
  { name: 'hora', description: 'La hora de la cita.', sample: '9:30 a. m.' },
] as const;

function catalog(): MessageTemplates {
  return {
    languages: ['es', 'en'],
    syntaxHelp: SYNTAX_HELP,
    messages: [
      {
        key: 'appointment-reminder',
        title: 'Recordatorio de cita',
        group: 'APPOINTMENTS',
        description: 'El email automático antes de la cita.',
        guardianUsesDefault: true,
        channels: [
          {
            channel: 'EMAIL',
            variables: [...VARIABLES],
            required: [],
            subjectMaxLength: 150,
            bodyMaxLength: 2000,
            languages: [
              { language: 'es', offered: true, default: REMINDER_DEFAULT_ES, custom: null },
              {
                language: 'en',
                offered: true,
                default: { subject: 'Reminder of your appointment at {clinica}', body: 'This is a reminder.' },
                custom: null,
              },
            ],
          },
        ],
        guardian: null,
      },
      {
        key: 'appointment-confirmation',
        title: 'Confirmación de cita por WhatsApp',
        group: 'APPOINTMENTS',
        description: 'El mensaje de «Abrir WhatsApp» del detalle de la cita.',
        guardianUsesDefault: false,
        channels: [
          {
            channel: 'WHATSAPP',
            variables: [...VARIABLES, { name: 'enlace', description: 'El enlace para confirmar.', sample: 'https://example.com/dentalix/vista-previa' }],
            required: ['enlace'],
            subjectMaxLength: null,
            bodyMaxLength: 1000,
            languages: [
              {
                language: 'es',
                offered: true,
                default: { subject: null, body: 'Hola {paciente}, confirma aquí: {enlace}' },
                custom: null,
              },
            ],
          },
        ],
        guardian: null,
      },
    ],
  };
}

const GUARDIAN_DEFAULT_ES = {
  subject: 'Recordatorio de la cita de {paciente} en {clinica}',
  body: 'Te recordamos la cita de {paciente} en {clinica}.',
};

/** DX-565-bis: el recordatorio con su versión para el responsable de un menor. */
function catalogWithGuardian(): MessageTemplates {
  const base = catalog();
  const reminder = base.messages[0];
  base.messages[0] = {
    ...reminder,
    guardianUsesDefault: false,
    guardian: {
      key: 'appointment-reminder-guardian',
      title: 'Recordatorio de cita (responsable de un menor)',
      description: 'El recordatorio de la cita de un menor.',
      channels: [
        {
          ...reminder.channels[0],
          variables: [
            { name: 'paciente', description: 'Nombre de pila del menor (el paciente).', sample: 'Ana' },
            { name: 'responsable', description: 'Quien responde por el menor.', sample: 'Carlos' },
          ],
          languages: [{ language: 'es', offered: true, default: GUARDIAN_DEFAULT_ES, custom: null }],
        },
      ],
    },
  };
  return base;
}

const SYNTAX_HELP =
  'Las variables van entre llaves, como {paciente}. Un tramo entre corchetes, como «[ con {profesional}]», sale solo si sus variables tienen valor.';

const EMAIL_PREVIEW = {
  channel: 'EMAIL' as const,
  subject: 'Recordatorio de tu cita en Clínica Sonrisas',
  html: '<html><body><p>Te recordamos tu cita</p></body></html>',
  text: 'Te recordamos tu cita',
};

async function openReminder() {
  render(<MessageTemplatesSettings token="tok" />);
  const user = setupUser();
  await user.click(await screen.findByRole('button', { name: 'Editar «Recordatorio de cita»' }));
  const dialog = await screen.findByRole('dialog', { name: 'Recordatorio de cita' });
  return { user, dialog };
}

describe('Ajustes › Mensajes (DX-565)', () => {
  beforeEach(() => {
    jest.mocked(listMessageTemplates).mockReset().mockResolvedValue(catalog());
    jest.mocked(previewMessageTemplate).mockReset().mockResolvedValue(EMAIL_PREVIEW);
    jest.mocked(saveMessageTemplate).mockReset();
    jest.mocked(resetMessageTemplate).mockReset();
    jest.mocked(sendMessageTemplateTest).mockReset();
  });

  it('lista cada mensaje con sus canales y el estado por idioma', async () => {
    render(<MessageTemplatesSettings token="tok" />);
    const reminder = await screen.findByTestId('message-status-appointment-reminder');
    expect(reminder).toHaveTextContent('Email');
    expect(within(reminder).getAllByText('Por defecto')).toHaveLength(2);
    expect(reminder).toHaveTextContent(/Español/);
    expect(reminder).toHaveTextContent(/English|Inglés/);
    expect(screen.getByTestId('message-status-appointment-confirmation')).toHaveTextContent('WhatsApp');
  });

  it('si no carga: error de sección con «Reintentar» que vuelve a pedir', async () => {
    jest.mocked(listMessageTemplates).mockRejectedValueOnce(new ApiError(503, 'x'));
    render(<MessageTemplatesSettings token="tok" />);
    const user = setupUser();
    await user.click(await screen.findByRole('button', { name: /Reintentar/ }));
    expect(await screen.findByRole('button', { name: 'Editar «Recordatorio de cita»' })).toBeInTheDocument();
    expect(listMessageTemplates).toHaveBeenCalledTimes(2);
  });

  it('el editor: pestañas por idioma, asunto y cuerpo con contador, avisos de lo fijo y vista previa de la API', async () => {
    const { dialog } = await openReminder();
    expect(within(dialog).getByRole('tab', { name: /Español/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByRole('tab', { name: /English|Inglés/ })).toBeInTheDocument();
    expect(within(dialog).getByLabelText(copy.subject)).toHaveValue(REMINDER_DEFAULT_ES.subject);
    expect(within(dialog).getByLabelText(copy.body)).toHaveValue(REMINDER_DEFAULT_ES.body);
    expect(within(dialog).getByText(copy.counter(36, 150))).toBeInTheDocument();
    expect(within(dialog).getByText(copy.emailFixed)).toBeInTheDocument();
    // DX-565: el aviso del menor sale del dato de la API, y la ayuda de la sintaxis es la suya.
    expect(within(dialog).getByText(copy.guardian)).toBeInTheDocument();
    expect(within(dialog).getByText(SYNTAX_HELP)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(copy.body)).toHaveAccessibleDescription(expect.stringContaining(SYNTAX_HELP));
    expect(within(dialog).getByTestId('message-template-status')).toHaveTextContent('Por defecto');
    // Sin cambios, Guardar espera.
    expect(within(dialog).getByRole('button', { name: 'Guardar' })).toBeDisabled();

    expect(await within(dialog).findByTitle(copy.previewFrame)).toHaveAttribute('sandbox', '');
    expect(within(dialog).getByTestId('message-preview-subject')).toHaveTextContent(EMAIL_PREVIEW.subject);
    expect(previewMessageTemplate).toHaveBeenCalledWith(
      'tok',
      { key: 'appointment-reminder', channel: 'EMAIL', language: 'es' },
      REMINDER_DEFAULT_ES,
    );
  });

  it('un chip inserta la variable donde estaba el cursor y la vista previa se pide con el borrador', async () => {
    const { user, dialog } = await openReminder();
    const body = within(dialog).getByLabelText(copy.body) as HTMLTextAreaElement;
    fireEvent.change(body, { target: { value: 'Hola . Nos vemos.' } });
    body.setSelectionRange(5, 5);
    fireEvent.select(body);
    const chip = within(dialog).getByRole('button', { name: 'Insertar {paciente}' });
    expect(chip).toHaveAccessibleDescription('El nombre de pila del paciente.');
    await user.click(chip);
    expect(body).toHaveValue('Hola {paciente}. Nos vemos.');
    await waitFor(() =>
      expect(previewMessageTemplate).toHaveBeenLastCalledWith('tok', expect.anything(), {
        subject: REMINDER_DEFAULT_ES.subject,
        body: 'Hola {paciente}. Nos vemos.',
      }),
    );
    expect(within(dialog).getByRole('tab', { name: /Español.*sin guardar/ })).toBeInTheDocument();
  });

  it('guardar: «Personalizado» en el editor y en la lista', async () => {
    jest.mocked(saveMessageTemplate).mockImplementation(async (_token, target, draft) => ({
      ...target,
      offered: true,
      default: REMINDER_DEFAULT_ES,
      custom: { subject: draft.subject, body: draft.body, updatedAt: '2026-11-19T12:00:00.000Z', updatedByName: 'Laura Gómez', invalid: null },
    }));
    const { user, dialog } = await openReminder();
    await user.clear(within(dialog).getByLabelText(copy.subject));
    await user.type(within(dialog).getByLabelText(copy.subject), 'Tu cita en {{clinica}');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(saveMessageTemplate).toHaveBeenCalledWith(
      'tok',
      { key: 'appointment-reminder', channel: 'EMAIL', language: 'es' },
      { subject: 'Tu cita en {clinica}', body: REMINDER_DEFAULT_ES.body },
    );
    expect(await within(dialog).findByText(copy.saved)).toBeInTheDocument();
    expect(within(dialog).getByTestId('message-template-status')).toHaveTextContent('Personalizado');
    expect(within(dialog).getByText(copy.savedBy('Laura Gómez'))).toBeInTheDocument();
    expect(within(screen.getByTestId('message-status-appointment-reminder')).getByText('Personalizado')).toBeInTheDocument();
  });

  it('un 400 de la API va junto al campo que indica y no guarda', async () => {
    jest.mocked(saveMessageTemplate).mockRejectedValue(
      new ApiError(400, '{importe} no se puede usar en el recordatorio: los mensajes al paciente no llevan importes ni datos clínicos.', {
        code: 'MESSAGE_TEMPLATE_INVALID',
        field: 'body',
      }),
    );
    const { user, dialog } = await openReminder();
    const body = within(dialog).getByLabelText(copy.body);
    fireEvent.change(body, { target: { value: 'Debes {importe}' } });
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialog).findByText(/\{importe\} no se puede usar en el recordatorio/)).toBeInTheDocument();
    expect(body).toHaveAttribute('aria-invalid', 'true');
    expect(body).toHaveAccessibleDescription(expect.stringContaining('no se puede usar en el recordatorio'));
    expect(within(dialog).getByTestId('message-template-status')).toHaveTextContent('Por defecto');
  });

  it('la vista previa también señala el campo inválido mientras se escribe', async () => {
    jest.mocked(previewMessageTemplate).mockRejectedValue(
      new ApiError(400, 'La variable {importe} no existe.', { code: 'MESSAGE_TEMPLATE_INVALID', field: 'subject' }),
    );
    const { dialog } = await openReminder();
    expect(await within(dialog).findByText('La variable {importe} no existe.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(copy.subject)).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByText(copy.previewInvalid)).toBeInTheDocument();
  });

  it('«Enviarme una prueba» manda el borrador y dice a qué correo; el 429 bloquea con su texto', async () => {
    jest.mocked(sendMessageTemplateTest).mockResolvedValueOnce({ sentTo: 'ma***@sonrisas.com.ve' });
    const { user, dialog } = await openReminder();
    const button = within(dialog).getByRole('button', { name: copy.test });
    await user.click(button);
    expect(sendMessageTemplateTest).toHaveBeenCalledWith(
      'tok',
      { key: 'appointment-reminder', channel: 'EMAIL', language: 'es' },
      REMINDER_DEFAULT_ES,
    );
    expect(await within(dialog).findByText(copy.testSent('ma***@sonrisas.com.ve'))).toBeInTheDocument();

    jest.mocked(sendMessageTemplateTest).mockRejectedValueOnce(
      new ApiError(429, 'Ya te enviamos una prueba hace un momento. Espera 5 minutos para pedir otra.', {
        retryAfterSeconds: 300,
      }),
    );
    await user.click(button);
    expect(await within(dialog).findByText(/Espera 5 minutos para pedir otra/)).toBeInTheDocument();
    expect(button).toBeDisabled();
  });

  it('«Enviarme una prueba» con el correo sin confirmar: lo pide', async () => {
    jest.mocked(sendMessageTemplateTest).mockRejectedValueOnce(
      new ApiError(409, 'x', { code: 'EMAIL_NOT_VERIFIED' }),
    );
    const { user, dialog } = await openReminder();
    await user.click(within(dialog).getByRole('button', { name: copy.test }));
    expect(await within(dialog).findByText(/Confirma tu correo antes de pedir una prueba/)).toBeInTheDocument();
  });

  it('un texto guardado que ya no es válido: «No válido» en la lista y en el editor, con el motivo', async () => {
    const stale = catalog();
    stale.messages[0].channels[0].languages[0].custom = {
      subject: 'Tu cita',
      body: 'Hola {nombre}',
      updatedAt: '2026-11-19T12:00:00.000Z',
      updatedByName: 'Laura Gómez',
      invalid: 'La variable {nombre} no existe.',
    };
    jest.mocked(listMessageTemplates).mockResolvedValue(stale);
    const { dialog } = await openReminder();
    expect(within(screen.getByTestId('message-status-appointment-reminder')).getByText('No válido')).toBeInTheDocument();
    expect(within(screen.getByTestId('message-status-appointment-reminder')).queryByText('Personalizado')).not.toBeInTheDocument();
    expect(within(dialog).getByTestId('message-template-status')).toHaveTextContent('No válido');
    expect(within(dialog).getByTestId('message-template-invalid')).toHaveTextContent(
      'Este texto ya no es válido: La variable {nombre} no existe. Se está usando el texto por defecto.',
    );
    // Se puede restablecer: el texto guardado sigue ahí.
    expect(within(dialog).getByRole('button', { name: copy.reset })).toBeEnabled();
  });

  it('«Restablecer» pide confirmación y vuelve a «Por defecto»', async () => {
    const saved = catalog();
    saved.messages[0].channels[0].languages[0].custom = {
      subject: 'Tu cita',
      body: 'Hola {paciente}',
      updatedAt: '2026-11-19T12:00:00.000Z',
      updatedByName: null,
      invalid: null,
    };
    jest.mocked(listMessageTemplates).mockResolvedValue(saved);
    jest.mocked(resetMessageTemplate).mockResolvedValue({
      key: 'appointment-reminder',
      channel: 'EMAIL',
      language: 'es',
      offered: true,
      default: REMINDER_DEFAULT_ES,
      custom: null,
    });
    const { user, dialog } = await openReminder();
    expect(within(dialog).getByTestId('message-template-status')).toHaveTextContent('Personalizado');
    expect(within(dialog).getByLabelText(copy.body)).toHaveValue('Hola {paciente}');
    await user.click(within(dialog).getByRole('button', { name: copy.reset }));
    const confirm = await screen.findByRole('dialog', { name: copy.resetTitle });
    await user.click(within(confirm).getByRole('button', { name: copy.resetConfirm }));
    expect(resetMessageTemplate).toHaveBeenCalledWith('tok', { key: 'appointment-reminder', channel: 'EMAIL', language: 'es' });
    await waitFor(() => expect(within(dialog).getByTestId('message-template-status')).toHaveTextContent('Por defecto'));
    expect(within(dialog).getByLabelText(copy.body)).toHaveValue(REMINDER_DEFAULT_ES.body);
  });

  it('WhatsApp: sin asunto ni prueba, {enlace} obligatoria y la vista previa como burbuja de texto', async () => {
    jest.mocked(previewMessageTemplate).mockResolvedValue({
      channel: 'WHATSAPP',
      subject: null,
      html: null,
      text: 'Hola Ana, confirma aquí: https://example.com/dentalix/vista-previa',
    });
    render(<MessageTemplatesSettings token="tok" />);
    const user = setupUser();
    await user.click(await screen.findByRole('button', { name: 'Editar «Confirmación de cita por WhatsApp»' }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirmación de cita por WhatsApp' });
    expect(within(dialog).queryByLabelText(copy.subject)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: copy.test })).not.toBeInTheDocument();
    expect(within(dialog).getByText(copy.whatsappFixed(true))).toBeInTheDocument();
    expect(within(dialog).getByText(copy.confirmationExtras)).toBeInTheDocument();
    expect(within(dialog).queryByText(copy.guardian)).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Insertar {enlace}' })).toHaveAccessibleDescription(
      'El enlace para confirmar. (obligatoria)',
    );
    expect(await within(dialog).findByTestId('message-preview-text')).toHaveTextContent(
      'Hola Ana, confirma aquí: https://example.com/dentalix/vista-previa',
    );
    // Un solo idioma: sin pestañas.
    expect(within(dialog).queryByRole('tab')).not.toBeInTheDocument();
  });
});

describe('Ajustes › Mensajes: cerrar con cambios sin guardar (DX-565)', () => {
  beforeEach(() => {
    jest.mocked(listMessageTemplates).mockReset().mockResolvedValue(catalog());
    jest.mocked(previewMessageTemplate).mockReset().mockResolvedValue(EMAIL_PREVIEW);
  });

  it('sin cambios, Cancelar cierra directamente', async () => {
    const { user, dialog } = await openReminder();
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Recordatorio de cita' })).not.toBeInTheDocument());
    expect(screen.queryByRole('dialog', { name: copy.discardTitle })).not.toBeInTheDocument();
  });

  it('con cambios, Escape pregunta; «Seguir editando» (o Escape) conserva el borrador; «Descartar y cerrar» cierra', async () => {
    const { user, dialog } = await openReminder();
    const body = within(dialog).getByLabelText(copy.body);
    fireEvent.change(body, { target: { value: 'Hola {paciente}' } });

    await user.keyboard('{Escape}');
    let confirm = await screen.findByRole('dialog', { name: copy.discardTitle });
    await user.click(within(confirm).getByRole('button', { name: copy.discardCancel }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: copy.discardTitle })).not.toBeInTheDocument());
    expect(within(dialog).getByLabelText(copy.body)).toHaveValue('Hola {paciente}');

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    confirm = await screen.findByRole('dialog', { name: copy.discardTitle });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: copy.discardTitle })).not.toBeInTheDocument());
    expect(screen.getByRole('dialog', { name: 'Recordatorio de cita' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    confirm = await screen.findByRole('dialog', { name: copy.discardTitle });
    await user.click(within(confirm).getByRole('button', { name: copy.discardConfirm }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Recordatorio de cita' })).not.toBeInTheDocument());
  });

  it('un borrador en otra pestaña de idioma también cuenta', async () => {
    const { user, dialog } = await openReminder();
    await user.click(within(dialog).getByRole('tab', { name: /English|Inglés/ }));
    fireEvent.change(await within(dialog).findByLabelText(copy.body), { target: { value: 'Hi {paciente}' } });
    await user.click(within(dialog).getByRole('tab', { name: /Español/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(await screen.findByRole('dialog', { name: copy.discardTitle })).toBeInTheDocument();
  });
});

describe('DX-565-bis: la versión para el responsable de un menor', () => {
  beforeEach(() => {
    jest.mocked(listMessageTemplates).mockReset().mockResolvedValue(catalogWithGuardian());
    jest.mocked(previewMessageTemplate).mockReset().mockResolvedValue(EMAIL_PREVIEW);
    jest.mocked(saveMessageTemplate).mockReset();
  });

  it('la lista enseña también su estado, y el editor una pestaña por destinatario', async () => {
    jest.mocked(saveMessageTemplate).mockImplementation(async (_token, target, draft) => ({
      ...target,
      offered: true,
      default: GUARDIAN_DEFAULT_ES,
      custom: { subject: draft.subject, body: draft.body, updatedAt: '2026-11-19T12:00:00.000Z', updatedByName: 'Laura Gómez', invalid: null },
    }));
    const { user, dialog } = await openReminder();
    const guardianStatus = screen.getByTestId('message-status-appointment-reminder-guardian');
    expect(guardianStatus).toHaveTextContent('Al responsable de un menor');
    expect(within(guardianStatus).getByText('Por defecto')).toBeInTheDocument();

    expect(within(dialog).getByRole('tab', { name: copy.audience.PATIENT })).toHaveAttribute('aria-selected', 'true');
    // Con versión propia, ya no se dice que al responsable le llega el de por defecto.
    expect(within(dialog).queryByText(copy.guardian)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('tab', { name: copy.audience.GUARDIAN }));
    const panel = within(dialog).getByRole('tabpanel', { name: copy.audience.GUARDIAN });
    expect(within(panel).getByLabelText(copy.subject)).toHaveValue(GUARDIAN_DEFAULT_ES.subject);
    expect(within(panel).getByText(copy.guardianVariant)).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Insertar {responsable}' })).toHaveAccessibleDescription(
      'Quien responde por el menor.',
    );
    await waitFor(() =>
      expect(previewMessageTemplate).toHaveBeenLastCalledWith(
        'tok',
        { key: 'appointment-reminder-guardian', channel: 'EMAIL', language: 'es' },
        GUARDIAN_DEFAULT_ES,
      ),
    );

    fireEvent.change(within(panel).getByLabelText(copy.body), { target: { value: 'Hola {responsable}.' } });
    expect(within(dialog).getByRole('tab', { name: /responsable de un menor.*sin guardar/ })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(saveMessageTemplate).toHaveBeenCalledWith(
      'tok',
      { key: 'appointment-reminder-guardian', channel: 'EMAIL', language: 'es' },
      { subject: GUARDIAN_DEFAULT_ES.subject, body: 'Hola {responsable}.' },
    );
    await waitFor(() =>
      expect(
        within(screen.getByTestId('message-status-appointment-reminder-guardian')).getByText('Personalizado'),
      ).toBeInTheDocument(),
    );
    // La del paciente sigue igual.
    expect(
      within(screen.getByTestId('message-status-appointment-reminder')).getAllByText('Por defecto').length,
    ).toBeGreaterThan(0);
  });

  it('un borrador en la pestaña del responsable cuenta para «Descartar los cambios»', async () => {
    const { user, dialog } = await openReminder();
    await user.click(within(dialog).getByRole('tab', { name: copy.audience.GUARDIAN }));
    const panel = within(dialog).getByRole('tabpanel', { name: copy.audience.GUARDIAN });
    fireEvent.change(within(panel).getByLabelText(copy.body), { target: { value: 'Otro.' } });
    await user.click(within(dialog).getByRole('tab', { name: copy.audience.PATIENT }));
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(await screen.findByRole('dialog', { name: copy.discardTitle })).toBeInTheDocument();
  });
});

/** DX-565-quater: la confirmación por WhatsApp con su versión para el responsable. */
function catalogWithConfirmationGuardian(): MessageTemplates {
  const base = catalog();
  const confirmation = base.messages[1];
  base.messages[1] = {
    ...confirmation,
    guardian: {
      key: 'appointment-confirmation-guardian',
      title: 'Confirmación de cita por WhatsApp (responsable de un menor)',
      description: 'El wa.me de la confirmación de la cita de un menor, en el móvil de quien recibe sus avisos.',
      channels: [
        {
          ...confirmation.channels[0],
          variables: [
            ...confirmation.channels[0].variables,
            { name: 'responsable', description: 'Quien responde por el menor.', sample: 'Carlos' },
          ],
        },
      ],
    },
  };
  return base;
}

describe('DX-565-quater: la confirmación por WhatsApp al responsable', () => {
  beforeEach(() => {
    jest.mocked(listMessageTemplates).mockReset().mockResolvedValue(catalogWithConfirmationGuardian());
    jest.mocked(previewMessageTemplate).mockReset().mockResolvedValue({
      channel: 'WHATSAPP',
      subject: null,
      html: null,
      text: 'Hola Ana, confirma aquí: https://example.com/dentalix/vista-previa',
    });
    jest.mocked(saveMessageTemplate).mockReset();
  });

  it('la lista enseña su estado y el editor su pestaña, con los añadidos de la confirmación y la nota del responsable', async () => {
    render(<MessageTemplatesSettings token="tok" />);
    const user = setupUser();
    const status = await screen.findByTestId('message-status-appointment-confirmation-guardian');
    expect(status).toHaveTextContent('Al responsable de un menor');
    expect(within(status).getByText('Por defecto')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Editar «Confirmación de cita por WhatsApp»' }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirmación de cita por WhatsApp' });
    await user.click(within(dialog).getByRole('tab', { name: copy.audience.GUARDIAN }));
    const panel = within(dialog).getByRole('tabpanel', { name: copy.audience.GUARDIAN });
    expect(within(panel).getByText(copy.confirmationExtras)).toBeInTheDocument();
    expect(within(panel).getByText(copy.guardianVariant)).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Insertar {responsable}' })).toBeInTheDocument();
    await waitFor(() =>
      expect(previewMessageTemplate).toHaveBeenLastCalledWith(
        'tok',
        { key: 'appointment-confirmation-guardian', channel: 'WHATSAPP', language: 'es' },
        expect.objectContaining({ body: 'Hola {paciente}, confirma aquí: {enlace}' }),
      ),
    );
  });
});

describe('withTemplate', () => {
  it('DX-565-bis: la clave del responsable actualiza su versión y no la del paciente', () => {
    const base = catalogWithGuardian();
    const next = withTemplate(base, {
      key: 'appointment-reminder-guardian',
      channel: 'EMAIL',
      language: 'es',
      offered: true,
      default: GUARDIAN_DEFAULT_ES,
      custom: { subject: 'x', body: 'y', updatedAt: '2026-11-19T12:00:00.000Z', updatedByName: null, invalid: null },
    });
    expect(next.messages[0].guardian!.channels[0].languages[0].custom).toMatchObject({ subject: 'x' });
    expect(next.messages[0].channels).toBe(base.messages[0].channels);
  });

  it('sustituye solo la combinación guardada y quita un idioma retirado ya restablecido', () => {
    const base = catalog();
    base.messages[0].channels[0].languages[1] = {
      ...base.messages[0].channels[0].languages[1],
      offered: false,
      custom: { subject: 'x', body: 'y', updatedAt: '2026-11-19T12:00:00.000Z', updatedByName: null, invalid: null },
    };
    const next = withTemplate(base, {
      key: 'appointment-reminder',
      channel: 'EMAIL',
      language: 'en',
      offered: false,
      default: base.messages[0].channels[0].languages[1].default,
      custom: null,
    });
    expect(next.messages[0].channels[0].languages.map((l) => l.language)).toEqual(['es']);
    expect(next.messages[1]).toBe(base.messages[1]);
  });
});

/** DX-565-ter: el enlace de pago (wa.me y email), en su grupo. */
function catalogWithPayment(): MessageTemplates {
  const base = catalog();
  const confirmation = base.messages[1];
  base.messages.push({
    ...confirmation,
    key: 'payment-link',
    title: 'Enlace de pago',
    group: 'PAYMENTS',
    description: 'Los datos para pagar que se envían al paciente.',
  });
  return base;
}

describe('DX-565-ter: los mensajes por grupo', () => {
  beforeEach(() => {
    jest.mocked(listMessageTemplates).mockReset().mockResolvedValue(catalogWithPayment());
    jest.mocked(previewMessageTemplate).mockReset().mockResolvedValue(EMAIL_PREVIEW);
  });

  it('cada grupo con su título y sus mensajes debajo, en el orden de la API', async () => {
    render(<MessageTemplatesSettings token="tok" />);
    const appointments = await screen.findByRole('region', { name: 'Citas' });
    const payments = screen.getByRole('region', { name: 'Presupuestos y pagos' });
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Citas',
      'Presupuestos y pagos',
    ]);
    expect(within(appointments).getByRole('button', { name: 'Editar «Recordatorio de cita»' })).toBeInTheDocument();
    expect(
      within(appointments).getByRole('button', { name: 'Editar «Confirmación de cita por WhatsApp»' }),
    ).toBeInTheDocument();
    expect(within(payments).getByRole('button', { name: 'Editar «Enlace de pago»' })).toBeInTheDocument();
    expect(within(payments).queryByText('Recordatorio de cita')).toBeNull();
  });

  it('la serie: {fechas} obligatoria con su nota en el editor (la lista ya no es fija)', async () => {
    const base = catalogWithPayment();
    base.messages[0] = {
      ...base.messages[0],
      key: 'appointment-series',
      title: 'Aviso de una serie de citas',
      channels: [
        {
          ...base.messages[0].channels[0],
          variables: [
            ...VARIABLES,
            { name: 'fechas', description: 'La lista numerada de las citas.', sample: '1. martes 20 de octubre' },
          ],
          required: ['fechas'],
        },
      ],
    };
    jest.mocked(listMessageTemplates).mockResolvedValue(base);
    render(<MessageTemplatesSettings token="tok" />);
    const user = setupUser();
    await user.click(await screen.findByRole('button', { name: 'Editar «Aviso de una serie de citas»' }));
    const dialog = await screen.findByRole('dialog', { name: 'Aviso de una serie de citas' });
    expect(within(dialog).getByText(copy.datesList)).toBeInTheDocument();
    expect(within(dialog).getByText(copy.emailFixed)).not.toHaveTextContent('lista de fechas');
  });

  it('groupMessages junta los seguidos del mismo grupo sin reordenar', () => {
    const [a, b, c] = catalogWithPayment().messages;
    expect(groupMessages([a, b, c]).map((g) => [g.group, g.messages.map((m) => m.key)])).toEqual([
      ['APPOINTMENTS', ['appointment-reminder', 'appointment-confirmation']],
      ['PAYMENTS', ['payment-link']],
    ]);
    expect(groupMessages([])).toEqual([]);
  });
});
