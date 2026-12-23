import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { SendToSignModal } from './send-to-sign-modal';
import { ApiError } from '@/lib/api/api-error';
import {
  createSignatureRequest,
  getSignatureRequestOptions,
  type SignatureRequestCreated,
  type SignatureRequestOptions,
} from '@/lib/signature-requests/signature-requests-api';
import { setupUser } from '@/lib/test/user';
import { caracasSede, testAgendaClock } from '@/lib/test/sede-clock';
import { moneyWithCode } from '@/lib/format/sede-number';

jest.mock('../../lib/signature-requests/signature-requests-api', () => ({
  ...jest.requireActual('../../lib/signature-requests/signature-requests-api'),
  getSignatureRequestOptions: jest.fn(),
  createSignatureRequest: jest.fn(),
}));

const mockedOptions = getSignatureRequestOptions as jest.MockedFunction<typeof getSignatureRequestOptions>;
const mockedCreate = createSignatureRequest as jest.MockedFunction<typeof createSignatureRequest>;

// Sede de Caracas en 12 h: «ya lo firmó el …» sale en su zona y su formato.
const CLOCK = testAgendaClock([caracasSede()]);

function options(overrides: Partial<SignatureRequestOptions> = {}): SignatureRequestOptions {
  return {
    templates: [
      {
        id: 'tpl-1',
        title: 'Consentimiento informado — Exodoncia',
        version: 2,
        usesTreatment: true,
        expectedProcedures: [],
        lastCompletedAt: null,
      },
    ],
    professionals: [
      { id: 'u-dentist', fullName: 'Dra. Laura Gómez', role: 'DENTIST' },
      { id: 'u-dentist-2', fullName: 'Dr. Andrés Ruiz', role: 'DENTIST' },
    ],
    defaultProfessionalId: null,
    plans: [
      {
        id: 'plan-1',
        status: 'PRESENTED',
        optionLabel: 'Opción A: implante',
        createdAt: '2026-09-01T15:00:00.000Z',
        procedures: ['Endodoncia', 'Corona', 'Implante dental'],
        mismatchedTemplateIds: [],
        procedureCount: 5,
        total: 810.49,
        currency: 'USD',
      },
    ],
    recipient: {
      allowed: true,
      reason: null,
      destinationMasked: 'la***@example.com',
      signerType: 'PATIENT',
      signerName: 'Laura Castro',
      signerDocument: null,
      signerRelationship: null,
      minor: false,
    },
    ...overrides,
  };
}

const created = {
  id: 'sr-1',
  destinationMasked: 'la***@example.com',
  emailQueued: true,
} as SignatureRequestCreated;

function renderModal(props: Partial<React.ComponentProps<typeof SendToSignModal>> = {}) {
  const onSent = jest.fn();
  const onOpenChange = jest.fn();
  render(
    <SendToSignModal
      open
      onOpenChange={onOpenChange}
      token="tok"
      patientId="p1"
      userId="u-reception"
      clock={CLOCK}
      onSent={onSent}
      {...props}
    />,
  );
  return { onSent, onOpenChange };
}

describe('SendToSignModal (DX-243)', () => {
  beforeEach(() => {
    mockedOptions.mockReset();
    mockedCreate.mockReset();
  });

  it('DX-354b: el día del plan sale con la zona y el formato de la sede de la pantalla; sin sede, «—»', async () => {
    mockedOptions.mockResolvedValue(options());
    const berlin = testAgendaClock([
      caracasSede({ id: 'sede-berlin', timeZone: 'Europe/Berlin', locale: 'de-DE', hourCycle: 'h23' }),
    ]);
    const day = berlin.fmt.date(new Date('2026-09-01T15:00:00.000Z'), berlin.timeZone);
    renderModal({ clock: berlin });
    const plan = await screen.findByLabelText(/plan de tratamiento/i);
    expect(await within(plan).findByRole('option', { name: new RegExp(`Presentado · ${day.replace(/\./g, '\\.')} · `) })).toBeInTheDocument();
    cleanup();
    renderModal({ clock: null });
    const none = await screen.findByLabelText(/plan de tratamiento/i);
    expect(await within(none).findByRole('option', { name: /Presentado · — · .* · —$/ })).toBeInTheDocument();
  });

  it('DX-421-bis: avisa sin bloquear si el plan no trae lo que espera la plantilla', async () => {
    const user = setupUser();
    const base = options();
    mockedOptions.mockResolvedValue({
      ...base,
      defaultProfessionalId: 'u-dentist',
      templates: [{ ...base.templates[0], expectedProcedures: ['A', 'B', 'C', 'D', 'E'] }],
      plans: [{ ...base.plans[0], mismatchedTemplateIds: ['tpl-1'] }],
    });
    renderModal();
    await user.selectOptions(await screen.findByLabelText('Consentimiento'), 'tpl-1');
    const warning = /es para A, B, C y 2 más, y el plan elegido no lo incluye/;
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/plan de tratamiento/i), 'plan-1');
    expect(screen.getByText(warning)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar enlace' })).toBeEnabled();
  });

  it('recepción elige plantilla, profesional y plan; envía CONSENT por email al destino enmascarado', async () => {
    const user = setupUser();
    mockedOptions.mockResolvedValue(options());
    mockedCreate.mockResolvedValue(created);
    const { onSent, onOpenChange } = renderModal();

    const dialog = await screen.findByRole('dialog', {
      name: 'Enviar a firmar',
    });
    // Quien envía no es el profesional: no le dice «lo firmas tú».
    expect(dialog).not.toHaveTextContent(/firmas tú/);
    expect(within(dialog).getByText(/firma en la app el profesional que elijas/)).toBeInTheDocument();
    const recipient = await within(dialog).findByRole('region', {
      name: 'Destinatario',
    });
    expect(recipient).toHaveTextContent('Por correo electrónico');
    expect(recipient).toHaveTextContent('la***@example.com · firma Laura Castro (paciente)');

    await user.selectOptions(within(dialog).getByLabelText('Consentimiento'), 'tpl-1');
    // El profesional se ve con su rol.
    expect(
      within(dialog).getByRole('option', {
        name: 'Dr. Andrés Ruiz · Odontólogo/a',
      }),
    ).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText('Profesional que firmará'), 'u-dentist-2');
    // Recepción también elige el plan (lo ve en «Presupuestos»).
    const plan = within(dialog).getByLabelText(/plan de tratamiento/i);
    expect(
      within(plan).getByRole('option', {
        name: /Opción A: implante · Presentado/,
      }),
    ).toBeInTheDocument();
    await user.selectOptions(plan, 'plan-1');
    await user.click(within(dialog).getByRole('button', { name: 'Enviar enlace' }));

    await waitFor(() =>
      expect(mockedCreate).toHaveBeenCalledWith('tok', 'p1', {
        type: 'CONSENT',
        channel: 'EMAIL',
        templateId: 'tpl-1',
        professionalId: 'u-dentist-2',
        treatmentPlanId: 'plan-1',
      }),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onSent).toHaveBeenCalledWith(created);
  });

  it('sin elegir plantilla ni profesional, «Enviar enlace» dice qué falta junto a cada campo y no envía', async () => {
    const user = setupUser();
    mockedOptions.mockResolvedValue(options());
    renderModal();
    const send = await screen.findByRole('button', { name: 'Enviar enlace' });
    expect(send).toBeEnabled();
    expect(screen.getByText('Para enviar, elige el consentimiento y el profesional que firmará.')).toBeInTheDocument();
    await user.click(send);
    expect(await screen.findByText('Elige el consentimiento que quieres enviar.')).toBeInTheDocument();
    expect(screen.getByText('Elige el profesional que firmará después en la app.')).toBeInTheDocument();
    expect(screen.getByLabelText('Consentimiento')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Consentimiento')).toHaveFocus();
    expect(mockedCreate).not.toHaveBeenCalled();
    // Al elegirlo, el aviso de ese campo se va.
    await user.selectOptions(screen.getByLabelText('Consentimiento'), 'tpl-1');
    expect(screen.queryByText('Elige el consentimiento que quieres enviar.')).not.toBeInTheDocument();
  });

  it('un clínico: el profesional por defecto es él y la descripción le dice que firma después', async () => {
    const user = setupUser();
    mockedOptions.mockResolvedValue(options({ defaultProfessionalId: 'u-dentist' }));
    mockedCreate.mockResolvedValue(created);
    renderModal({ userId: 'u-dentist' });

    const professional = await screen.findByLabelText('Profesional que firmará');
    expect(professional).toHaveValue('u-dentist');
    expect(screen.getByRole('dialog')).toHaveTextContent('Después lo firmas tú en la app.');
    await user.selectOptions(screen.getByLabelText('Consentimiento'), 'tpl-1');
    await user.click(screen.getByRole('button', { name: 'Enviar enlace' }));
    await waitFor(() =>
      expect(mockedCreate).toHaveBeenCalledWith('tok', 'p1', expect.objectContaining({ professionalId: 'u-dentist' })),
    );
  });

  it('DX-060: sin plan, si la plantilla usa el tratamiento, avisa de la frase neutra que dirá; la ayuda no enseña la variable', async () => {
    const user = setupUser();
    mockedOptions.mockResolvedValue(options());
    renderModal();
    await user.selectOptions(await screen.findByLabelText('Consentimiento'), 'tpl-1');
    expect(screen.queryByText(/\{\{/)).not.toBeInTheDocument();
    expect(screen.queryByText(/No especificado/)).not.toBeInTheDocument();
    expect(screen.getByText('Sin plan, el documento dirá «el tratamiento indicado por el profesional en la consulta» en lugar de los procedimientos.')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/plan de tratamiento/i), 'plan-1');
    expect(screen.queryByText(/en lugar de los procedimientos/)).not.toBeInTheDocument();
  });

  it('si el paciente ya completó esa plantilla, avisa con la fecha de la sede pero deja enviar', async () => {
    const user = setupUser();
    mockedOptions.mockResolvedValue(
      options({
        defaultProfessionalId: 'u-dentist',
        templates: [
          {
            id: 'tpl-1',
            title: 'Consentimiento informado — Exodoncia',
            version: 2,
            usesTreatment: false,
            // 02:00 UTC del 2 = 22:00 del 1 de octubre en Caracas.
            expectedProcedures: [],
            lastCompletedAt: '2026-10-02T02:00:00.000Z',
          },
        ],
      }),
    );
    mockedCreate.mockResolvedValue(created);
    renderModal({ userId: 'u-dentist' });
    await user.selectOptions(await screen.findByLabelText('Consentimiento'), 'tpl-1');
    expect(screen.getByText(/^Este paciente ya firmó este consentimiento el 1 de octubre de 2026/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Enviar enlace' }));
    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
  });

  it('un menor: dice que firma su responsable', async () => {
    mockedOptions.mockResolvedValue(
      options({
        recipient: {
          allowed: true,
          reason: null,
          destinationMasked: 'cl***@example.com',
          signerType: 'GUARDIAN',
          signerName: 'Claudia Navarro',
          signerDocument: 'V-20111222',
          signerRelationship: 'MOTHER',
          minor: true,
        },
      }),
    );
    renderModal();
    expect(await screen.findByRole('region', { name: 'Destinatario' })).toHaveTextContent(
      'cl***@example.com · firma Claudia Navarro, su responsable (la persona es menor de edad)',
    );
  });

  it('DX-060-bis: un menor: pide nombre, documento y relación del tutor, precargados de la ficha, y los envía', async () => {
    const user = setupUser();
    mockedOptions.mockResolvedValue(
      options({
        defaultProfessionalId: 'u-dentist',
        recipient: {
          allowed: true,
          reason: null,
          destinationMasked: 'cl***@example.com',
          signerType: 'GUARDIAN',
          signerName: 'Claudia Navarro',
          signerDocument: 'V-20111222',
          signerRelationship: 'MOTHER',
          minor: true,
        },
      }),
    );
    mockedCreate.mockResolvedValue(created);
    renderModal({ userId: 'u-dentist' });
    const group = await screen.findByRole('group', { name: 'Quién firma en nombre del paciente' });
    expect(within(group).getByLabelText('Nombre del tutor')).toHaveValue('Claudia Navarro');
    expect(within(group).getByLabelText('Documento del tutor')).toHaveValue('V-20111222');
    expect(within(group).getByLabelText(/Relación con el paciente/)).toHaveValue('MOTHER');
    expect(
      within(group).getByText('El documento dirá quién firma en nombre del paciente y su relación con él.'),
    ).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Consentimiento'), 'tpl-1');
    await user.clear(within(group).getByLabelText('Documento del tutor'));
    expect(
      screen.getByText('Para enviar, completa el nombre, el documento y la relación del tutor.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Enviar enlace' }));
    expect(screen.getByText('Escribe el documento del tutor: el documento lo nombra.')).toBeInTheDocument();
    expect(within(group).getByLabelText('Documento del tutor')).toHaveFocus();
    expect(within(group).getByLabelText('Documento del tutor')).toHaveAttribute('aria-invalid', 'true');
    expect(mockedCreate).not.toHaveBeenCalled();

    await user.type(within(group).getByLabelText('Documento del tutor'), ' V-20.111.222 ');
    await user.selectOptions(within(group).getByLabelText(/Relación con el paciente/), 'LEGAL_GUARDIAN');
    await user.click(screen.getByRole('button', { name: 'Enviar enlace' }));
    await waitFor(() =>
      expect(mockedCreate).toHaveBeenCalledWith('tok', 'p1', {
        type: 'CONSENT',
        channel: 'EMAIL',
        templateId: 'tpl-1',
        professionalId: 'u-dentist',
        guardianName: 'Claudia Navarro',
        guardianDocument: 'V-20.111.222',
        guardianRelationship: 'LEGAL_GUARDIAN',
      }),
    );
  });

  it('DX-060-bis: si firma el paciente, no pide datos de tutor ni los envía', async () => {
    mockedOptions.mockResolvedValue(options());
    renderModal();
    await screen.findByLabelText('Consentimiento');
    expect(screen.queryByLabelText('Nombre del tutor')).not.toBeInTheDocument();
  });

  it('si no se puede enviar, dice por qué y el botón deshabilitado apunta al motivo', async () => {
    const user = setupUser();
    mockedOptions.mockResolvedValue(
      options({
        recipient: {
          allowed: false,
          reason: 'El paciente no tiene email: añádelo en su ficha para enviarle el documento.',
          destinationMasked: null,
          signerType: null,
          signerName: null,
          signerDocument: null,
          signerRelationship: null,
          minor: false,
        },
      }),
    );
    renderModal();
    expect(await screen.findByRole('alert')).toHaveTextContent('El paciente no tiene email');
    await user.selectOptions(screen.getByLabelText('Consentimiento'), 'tpl-1');
    await user.selectOptions(screen.getByLabelText('Profesional que firmará'), 'u-dentist');
    const send = screen.getByRole('button', { name: 'Enviar enlace' });
    expect(send).toBeDisabled();
    expect(send).toHaveAccessibleDescription(/No se puede enviar: El paciente no tiene email/);
  });

  it('error al cargar las opciones: SectionError con reintento', async () => {
    const user = setupUser();
    mockedOptions.mockRejectedValueOnce(new ApiError(500, 'Se cayó'));
    mockedOptions.mockResolvedValueOnce(options());
    renderModal();
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos preparar el envío.');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByLabelText('Consentimiento')).toBeInTheDocument();
  });

  it('un fallo al enviar deja el modal abierto con el motivo en español', async () => {
    const user = setupUser();
    mockedOptions.mockResolvedValue(options({ defaultProfessionalId: 'u-dentist' }));
    mockedCreate.mockRejectedValue(
      new ApiError(
        429,
        'Ya enviamos un correo a esta persona hace un momento. Espera 30 segundos antes de volver a enviarlo.',
      ),
    );
    const { onOpenChange, onSent } = renderModal({ userId: 'u-dentist' });
    await user.selectOptions(await screen.findByLabelText('Consentimiento'), 'tpl-1');
    await user.click(screen.getByRole('button', { name: 'Enviar enlace' }));
    expect(await screen.findByText(/Espera 30 segundos/)).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onSent).not.toHaveBeenCalled();
  });

  it('DX-421: cada plan dice estado, fecha, los 3 primeros procedimientos «y N más» y el total con el formato de la sede', async () => {
    mockedOptions.mockResolvedValue(
      options({
        plans: [
          ...options().plans,
          {
            id: 'plan-2',
            status: 'ACCEPTED',
            optionLabel: null,
            createdAt: '2026-08-20T15:00:00.000Z',
            procedures: ['Limpieza'],
            mismatchedTemplateIds: [],
            procedureCount: 1,
            total: 40,
            currency: 'USD',
          },
          {
            id: 'plan-3',
            status: 'DRAFT',
            optionLabel: null,
            createdAt: '2026-08-10T15:00:00.000Z',
            procedures: [],
            mismatchedTemplateIds: [],
            procedureCount: 0,
            total: 0,
            currency: 'USD',
          },
        ],
      }),
    );
    renderModal();
    const select = await screen.findByLabelText(/plan de tratamiento/i);
    const day = (iso: string) => CLOCK.fmt.date(new Date(iso), CLOCK.timeZone);
    const money = (amount: number) => moneyWithCode(amount, 'USD', CLOCK.fmt);
    const names = within(select)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(names).toEqual([
      'Sin plan asociado',
      `Opción A: implante · Presentado · ${day('2026-09-01T15:00:00.000Z')} · Endodoncia, Corona, Implante dental y 2 más · ${money(810.49)}`,
      `Aceptado · ${day('2026-08-20T15:00:00.000Z')} · Limpieza · ${money(40)}`,
      `Borrador · ${day('2026-08-10T15:00:00.000Z')} · Sin procedimientos · ${money(0)}`,
    ]);
    // es-VE: coma decimal y el código ISO, nunca un símbolo a mano.
    expect(money(810.49)).toMatch(/USD/);
    expect(money(810.49)).toMatch(/810,49/);
  });

  it('DX-421: el profesional solo puede ser odontólogo o administrador, aunque la lista traiga otro rol', async () => {
    mockedOptions.mockResolvedValue(
      options({
        professionals: [
          { id: 'u-dentist', fullName: 'Dra. Laura Gómez', role: 'DENTIST' },
          { id: 'u-admin', fullName: 'Carmen Díaz', role: 'ADMIN' },
          { id: 'u-assistant', fullName: 'Rosa Pérez', role: 'ASSISTANT' },
          { id: 'u-reception', fullName: 'Luis Mora', role: 'RECEPTION' },
        ],
        // Una asistente por defecto no se preselecciona.
        defaultProfessionalId: 'u-assistant',
      }),
    );
    renderModal({ userId: 'u-assistant' });
    const select = await screen.findByLabelText('Profesional que firmará');
    expect(select).toHaveValue('');
    const ids = within(select)
      .getAllByRole('option')
      .map((o) => (o as HTMLOptionElement).value)
      .filter(Boolean);
    expect(ids).toEqual(['u-dentist', 'u-admin']);
  });

  it('DX-421: el 400 CONSENT_PROFESSIONAL_NOT_ELIGIBLE sale junto al profesional, en español', async () => {
    const user = setupUser();
    mockedOptions.mockResolvedValue(options({ defaultProfessionalId: 'u-dentist' }));
    mockedCreate.mockRejectedValue(
      new ApiError(400, 'x', { messages: ['x'], code: 'CONSENT_PROFESSIONAL_NOT_ELIGIBLE' }),
    );
    renderModal({ userId: 'u-dentist' });
    await user.selectOptions(await screen.findByLabelText('Consentimiento'), 'tpl-1');
    await user.click(screen.getByRole('button', { name: 'Enviar enlace' }));
    const select = screen.getByLabelText('Profesional que firmará');
    await waitFor(() => expect(select).toHaveAttribute('aria-invalid', 'true'));
    expect(select).toHaveAccessibleDescription(
      'Ese profesional no puede firmar consentimientos: elige un odontólogo o un administrador activo.',
    );
    expect(select).toHaveFocus();
  });
});
