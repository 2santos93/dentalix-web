import { render, screen, waitFor, within } from '@testing-library/react';
import { clearSessionStore } from '@/lib/session/session-store';
import userEvent from '@testing-library/user-event';
import { StaffMemberProfile } from './staff-member-profile';
import {
  getStaffMember,
  updateStaff,
  deactivateStaff,
  reactivateStaff,
  unlockStaffLogin,
} from '@/lib/staff/staff-api';
import { ApiError } from '@/lib/api/client';
import { Toaster } from '@/components/errors/toaster';
import { listLocations } from '@/lib/locations/locations-api';
import { SEDE_TIME_ZONE_ERROR } from '@/lib/locations/use-sede-time-zone';
import { utcSede } from '@/lib/test/sede-clock';

// NOTE: jest.mock's string literal is not alias-rewritten by the SWC
// transform (only real `import`/`require` specifiers are) — use a relative
// path here, same convention as agenda-view.test.tsx.
jest.mock('../../lib/staff/staff-api', () => ({
  getStaffMember: jest.fn(),
  updateStaff: jest.fn(),
  deactivateStaff: jest.fn(),
  reactivateStaff: jest.fn(),
  unlockStaffLogin: jest.fn(),
  getStaffLocations: jest.fn().mockResolvedValue({ all: true, locationIds: [] }),
  replaceStaffLocations: jest.fn(),
}));

jest.mock('../../lib/locations/locations-api', () => ({
  listLocations: jest.fn().mockResolvedValue([]),
}));

const mockedGet = getStaffMember as jest.MockedFunction<typeof getStaffMember>;
const mockedUpdate = updateStaff as jest.MockedFunction<typeof updateStaff>;
const mockedDeactivate = deactivateStaff as jest.MockedFunction<typeof deactivateStaff>;
const mockedReactivate = reactivateStaff as jest.MockedFunction<typeof reactivateStaff>;
const mockedUnlock = unlockStaffLogin as jest.MockedFunction<typeof unlockStaffLogin>;

const activo = {
  userId: 'u1',
  fullName: 'Ana Ríos',
  email: 'ana@clinic.com',
  role: 'DENTIST' as const,
  status: 'ACTIVE' as const,
  locationIds: null,
  loginBlockedUntil: null,
  displayName: null,
  accountName: 'Ana Ríos',
};

describe('StaffMemberProfile', () => {
  beforeEach(() => {
    mockedGet.mockReset();
    mockedUpdate.mockReset();
    mockedDeactivate.mockReset();
    mockedReactivate.mockReset();
    mockedUnlock.mockReset();
    mockedGet.mockResolvedValue(activo);
    (listLocations as jest.Mock).mockResolvedValue([]);
  });

  it('muestra los datos del miembro y su estado', async () => {
    render(<StaffMemberProfile token="tok" userId="u1" />);

    // Patrón de ficha: el nombre es el título de la página.
    expect(await screen.findByRole('heading', { level: 1, name: 'Ana Ríos' })).toBeInTheDocument();
    expect(screen.getByText('Activo')).toBeInTheDocument();
    // SEC-015: sin nombre visible, el campo va vacío con el de la cuenta de muestra.
    const visible = screen.getByLabelText('Nombre visible en esta clínica');
    expect(visible).toHaveValue('');
    expect(visible).toHaveAttribute('placeholder', 'Ana Ríos');
    expect(visible).toHaveAccessibleDescription(
      'Solo cambia cómo aparece en esta clínica, no su nombre en otras clínicas ni en su cuenta. Vacío, se usa el de su cuenta: Ana Ríos.',
    );
    expect(screen.queryByLabelText(/nombre completo/i)).not.toBeInTheDocument();
  });

  it('el correo se ve pero no se edita: identifica la cuenta', async () => {
    render(<StaffMemberProfile token="tok" userId="u1" />);

    // Se lee en la sección «Acceso» (lista de descripción), no en un campo.
    expect(await screen.findByText('ana@clinic.com')).toBeInTheDocument();
    expect(screen.getByText('Correo electrónico').tagName).toBe('DT');
    expect(screen.queryByRole('textbox', { name: /correo electrónico/i })).not.toBeInTheDocument();
  });

  it('guardar solo manda lo que cambió: el nombre visible, recortado', async () => {
    mockedUpdate.mockResolvedValue({ ...activo, fullName: 'Dra. Ana (Caracas)', displayName: 'Dra. Ana (Caracas)' });
    const user = userEvent.setup();
    render(<StaffMemberProfile token="tok" userId="u1" />);
    await screen.findByText('Ana Ríos');

    const nombre = screen.getByLabelText('Nombre visible en esta clínica');
    await user.type(nombre, '  Dra. Ana (Caracas) ');
    await user.click(screen.getByRole('button', { name: /guardar cambios/i }));

    // Sin `role`: mandarlo sin haberlo tocado dispararía la guardia de
    // "último admin" del backend sin que el usuario haya cambiado el rol.
    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith('tok', 'u1', {
        displayName: 'Dra. Ana (Caracas)',
      }),
    );
    // La cabecera pasa al nombre efectivo y el formulario queda sin cambios.
    expect(await screen.findByRole('heading', { level: 1, name: 'Dra. Ana (Caracas)' })).toBeInTheDocument();
    expect(nombre).toHaveValue('Dra. Ana (Caracas)');
    expect(screen.getByRole('button', { name: /guardar cambios/i })).toBeDisabled();
  });

  it('SEC-015: vaciar el nombre visible manda null y vuelve al de la cuenta', async () => {
    mockedGet.mockResolvedValue({ ...activo, fullName: 'NO CONTRATAR', displayName: 'NO CONTRATAR' });
    mockedUpdate.mockResolvedValue({ ...activo, displayName: null });
    const user = userEvent.setup();
    render(<StaffMemberProfile token="tok" userId="u1" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'NO CONTRATAR' })).toBeInTheDocument();

    const nombre = screen.getByLabelText('Nombre visible en esta clínica');
    expect(nombre).toHaveValue('NO CONTRATAR');
    await user.clear(nombre);
    await user.click(screen.getByRole('button', { name: /guardar cambios/i }));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith('tok', 'u1', { displayName: null }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Ana Ríos' })).toBeInTheDocument();
    expect(nombre).toHaveValue('');
  });

  it('edita el nº de registro profesional (DX-013) y solo manda ese campo', async () => {
    mockedGet.mockResolvedValue({ ...activo, professionalLicense: null });
    mockedUpdate.mockResolvedValue({ ...activo, professionalLicense: 'RM-77' });
    const user = userEvent.setup();
    render(<StaffMemberProfile token="tok" userId="u1" />);
    const license = await screen.findByLabelText(/registro profesional/i);
    expect(license).toHaveValue('');
    await user.type(license, 'RM-77');
    await user.click(screen.getByRole('button', { name: /guardar cambios/i }));
    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith('tok', 'u1', { professionalLicense: 'RM-77' }),
    );
    expect(await screen.findByLabelText(/registro profesional/i)).toHaveValue('RM-77');
  });

  it('profile edits specialty and sends only what changed', async () => {
    mockedGet.mockResolvedValue({ ...activo, professionalLicense: 'RM-77', professionalSpecialty: null });
    mockedUpdate.mockResolvedValue({ ...activo, professionalLicense: 'RM-77', professionalSpecialty: 'Endodoncia' });
    const user = userEvent.setup();
    const { container } = render(<StaffMemberProfile token="tok" userId="u1" />);
    const license = await screen.findByLabelText('Nº de registro profesional');
    expect(license).toHaveAccessibleDescription('Sale en las recetas que emite.');
    const specialty = screen.getByLabelText('Especialidad (opcional)');
    expect(specialty).toHaveValue('');
    expect(specialty).toHaveAttribute('maxLength', '80');
    expect(specialty).toHaveAccessibleDescription('Sale en sus recetas, bajo su nombre.');
    expect(container).not.toHaveTextContent(/Colom[b]ia|España|colegiado|RETHU[S]/);
    await user.type(specialty, '  Endodoncia ');
    await user.click(screen.getByRole('button', { name: /guardar cambios/i }));
    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith('tok', 'u1', { professionalSpecialty: 'Endodoncia' }),
    );
    expect(await screen.findByLabelText('Especialidad (opcional)')).toHaveValue('Endodoncia');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /guardar cambios/i })).toBeDisabled(),
    );
  });

  it('borrar la especialidad manda una cadena vacía (la API responde null)', async () => {
    mockedGet.mockResolvedValue({ ...activo, professionalSpecialty: 'Endodoncia' });
    mockedUpdate.mockResolvedValue({ ...activo, professionalSpecialty: null });
    const user = userEvent.setup();
    render(<StaffMemberProfile token="tok" userId="u1" />);
    const specialty = await screen.findByLabelText('Especialidad (opcional)');
    expect(specialty).toHaveValue('Endodoncia');
    await user.clear(specialty);
    await user.click(screen.getByRole('button', { name: /guardar cambios/i }));
    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith('tok', 'u1', { professionalSpecialty: '' }),
    );
    await waitFor(() => expect(screen.getByLabelText('Especialidad (opcional)')).toHaveValue(''));
  });

  it('borrar el registro profesional lo deja vacío (la API responde null)', async () => {
    mockedGet.mockResolvedValue({ ...activo, professionalLicense: 'RM-77' });
    mockedUpdate.mockResolvedValue({ ...activo, professionalLicense: null });
    const user = userEvent.setup();
    render(<StaffMemberProfile token="tok" userId="u1" />);
    const license = await screen.findByLabelText(/registro profesional/i);
    expect(license).toHaveValue('RM-77');
    await user.clear(license);
    await user.click(screen.getByRole('button', { name: /guardar cambios/i }));
    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith('tok', 'u1', { professionalLicense: '' }),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /guardar cambios/i })).toBeDisabled(),
    );
    expect(screen.getByLabelText(/registro profesional/i)).toHaveValue('');
  });

  it('el botón de guardar está inhabilitado si no se cambió nada', async () => {
    render(<StaffMemberProfile token="tok" userId="u1" />);
    await screen.findByText('Ana Ríos');

    expect(screen.getByRole('button', { name: /guardar cambios/i })).toBeDisabled();
  });

  it('un fallo al guardar se muestra junto al formulario', async () => {
    mockedUpdate.mockRejectedValue(new ApiError(409, 'No puedes quitar el último admin'));
    const user = userEvent.setup();
    render(<StaffMemberProfile token="tok" userId="u1" />);
    await screen.findByText('Ana Ríos');

    await user.selectOptions(screen.getByLabelText(/^rol$/i), 'ASSISTANT');
    await user.click(screen.getByRole('button', { name: /guardar cambios/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/último admin/i);
  });

  it('desactivar pide confirmación y recarga el perfil', async () => {
    mockedDeactivate.mockResolvedValue(undefined);
    mockedGet
      .mockResolvedValueOnce(activo)
      .mockResolvedValueOnce({ ...activo, status: 'INACTIVE' });
    const user = userEvent.setup();
    render(<StaffMemberProfile token="tok" userId="u1" />);
    await screen.findByText('Ana Ríos');

    await user.click(screen.getByRole('button', { name: /desactivar acceso/i }));
    expect(mockedDeactivate).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /sí, desactivar/i }));

    await waitFor(() => expect(mockedDeactivate).toHaveBeenCalledWith('tok', 'u1'));
    expect(await screen.findByText('Inactivo')).toBeInTheDocument();
  });

  it('un inactivo ofrece reactivar en vez de desactivar', async () => {
    mockedGet.mockResolvedValue({ ...activo, status: 'INACTIVE' });
    mockedReactivate.mockResolvedValue(activo);
    mockedGet
      .mockResolvedValueOnce({ ...activo, status: 'INACTIVE' })
      .mockResolvedValueOnce(activo);
    const user = userEvent.setup();
    render(<StaffMemberProfile token="tok" userId="u1" />);
    await screen.findByText('Inactivo');

    expect(
      screen.queryByRole('button', { name: /desactivar acceso/i }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /reactivar acceso/i }));

    await waitFor(() => expect(mockedReactivate).toHaveBeenCalledWith('tok', 'u1'));
    expect(await screen.findByText('Activo')).toBeInTheDocument();
  });

  it('un fallo al desactivar cierra el diálogo y ofrece reintentar en el toast', async () => {
    mockedDeactivate.mockRejectedValue(new ApiError(500, 'Se cayó el servidor'));
    const user = userEvent.setup();
    render(
      <>
        <StaffMemberProfile token="tok" userId="u1" />
        <Toaster />
      </>,
    );
    await screen.findByText('Ana Ríos');

    await user.click(screen.getByRole('button', { name: /desactivar acceso/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /sí, desactivar/i }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('No pudimos desactivar el acceso.')).toBeInTheDocument();
  });

  it('un error de carga se muestra con opción de reintentar', async () => {
    mockedGet.mockRejectedValue(new ApiError(404, 'No existe esa persona'));
    render(<StaffMemberProfile token="tok" userId="u1" />);

    expect(await screen.findByText(/no existe esa persona/i)).toBeInTheDocument();
  });

  it('siempre hay salida de vuelta a la lista', async () => {
    render(<StaffMemberProfile token="tok" userId="u1" />);
    await screen.findByText('Ana Ríos');

    expect(screen.getByRole('link', { name: 'Personal' })).toHaveAttribute(
      'href',
      '/staff',
    );
  });

  it('DX-122: quien puede bloquear agendas lo hace desde el perfil; sin rol legible, no', async () => {
    // DX-378: el bloqueo se calcula en el reloj de la sede.
    (listLocations as jest.Mock).mockResolvedValue([utcSede()]);
    const { unmount } = render(<StaffMemberProfile token="tok" userId="u1" />);
    await screen.findByText('Ana Ríos');
    expect(screen.queryByRole('button', { name: 'Bloquear agenda' })).not.toBeInTheDocument();
    unmount();
    clearSessionStore(); // FE-031: la caché de sesión no pasa a la vista siguiente

    const admin = `h.${btoa(JSON.stringify({ sub: 'adm', tenantId: 't1', role: 'ADMIN' }))}.s`;
    render(<StaffMemberProfile token={admin} userId="u1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Bloquear agenda' }));
    const dialog = await screen.findByRole('dialog', { name: 'Bloquear horario' });
    expect(within(dialog).getByLabelText('Profesional')).toHaveValue('u1');
    expect(within(dialog).getByLabelText('Profesional')).toBeDisabled();
  });

  it('DX-378: sin el reloj de la sede no abre el bloqueo con el del navegador; avisa con Reintentar', async () => {
    (listLocations as jest.Mock).mockResolvedValue([utcSede({ timeZone: null })]);
    const admin = `h.${btoa(JSON.stringify({ sub: 'adm', tenantId: 't1', role: 'ADMIN' }))}.s`;
    render(
      <>
        <StaffMemberProfile token={admin} userId="u1" />
        <Toaster />
      </>,
    );
    await screen.findByText('Ana Ríos');
    await waitFor(() => expect(listLocations).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole('button', { name: 'Bloquear agenda' }));
    expect(await screen.findByText(SEDE_TIME_ZONE_ERROR)).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Bloquear horario' })).not.toBeInTheDocument();
  });

  it('DX-122: a un miembro no clínico no se le ofrece bloquear la agenda', async () => {
    mockedGet.mockResolvedValue({ ...activo, role: 'RECEPTION' as const });
    const admin = `h.${btoa(JSON.stringify({ sub: 'adm', tenantId: 't1', role: 'ADMIN' }))}.s`;
    render(<StaffMemberProfile token={admin} userId="u1" />);
    await screen.findByText('Ana Ríos');
    expect(screen.queryByRole('button', { name: 'Bloquear agenda' })).not.toBeInTheDocument();
  });

  it('DX-089: el ADMIN ve la tarjeta «Sedes» del miembro; otro rol no', async () => {
    const { unmount } = render(<StaffMemberProfile token="tok" userId="u1" />);
    await screen.findByText('Ana Ríos');
    expect(screen.queryByRole('heading', { name: 'Sedes' })).not.toBeInTheDocument();
    unmount();
    clearSessionStore(); // FE-031: la caché de sesión no pasa a la vista siguiente

    const admin = `h.${btoa(JSON.stringify({ sub: 'adm', tenantId: 't1', role: 'ADMIN' }))}.s`;
    render(<StaffMemberProfile token={admin} userId="u1" />);
    expect(await screen.findByRole('heading', { name: 'Sedes' })).toBeInTheDocument();
    expect(await screen.findByRole('checkbox', { name: 'Todas las sedes' })).toBeChecked();
  });

  describe('inicio de sesión bloqueado (DX-048)', () => {
    const bloqueada = {
      ...activo,
      loginBlockedUntil: new Date(Date.now() + 4 * 60_000).toISOString(),
    };

    it('sin bloqueo no ofrece desbloquear', async () => {
      render(<StaffMemberProfile token="tok" userId="u1" />);
      await screen.findByText('Ana Ríos');
      expect(
        screen.queryByRole('button', { name: /desbloquear inicio de sesión/i }),
      ).not.toBeInTheDocument();
    });

    it('bloqueada: lo explica y desbloquea tras confirmar; luego recarga el perfil', async () => {
      mockedGet.mockResolvedValueOnce(bloqueada).mockResolvedValueOnce(activo);
      mockedUnlock.mockResolvedValue(undefined);
      const user = userEvent.setup();
      render(<StaffMemberProfile token="tok" userId="u1" />);

      expect(
        await screen.findByText(/inicio de sesión bloqueado por intentos fallidos/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/puede volver a intentarlo en 4 min/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /desbloquear inicio de sesión/i }));

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText(/Ana Ríos podrá volver a iniciar sesión/i)).toBeInTheDocument();
      expect(mockedUnlock).not.toHaveBeenCalled();
      await user.click(within(dialog).getByRole('button', { name: /sí, desbloquear/i }));

      await waitFor(() => expect(mockedUnlock).toHaveBeenCalledWith('tok', 'u1'));
      await waitFor(() =>
        expect(
          screen.queryByRole('button', { name: /desbloquear inicio de sesión/i }),
        ).not.toBeInTheDocument(),
      );
      expect(mockedGet).toHaveBeenCalledTimes(2);
    });

    it('si falla, avisa con un toast que permite reintentar', async () => {
      mockedGet.mockResolvedValue(bloqueada);
      mockedUnlock.mockRejectedValueOnce(new ApiError(500, 'boom'));
      const user = userEvent.setup();
      render(
        <>
          <StaffMemberProfile token="tok" userId="u1" />
          <Toaster />
        </>,
      );
      await user.click(
        await screen.findByRole('button', { name: /desbloquear inicio de sesión/i }),
      );
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: /sí, desbloquear/i }));
      expect(await screen.findByText(/no pudimos desbloquear el inicio de sesión/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /reintentar/i })).toBeInTheDocument();
    });

    it('DX-213: un perfil desactivado no ofrece desbloquear aunque llegue una espera', async () => {
      mockedGet.mockResolvedValue({ ...bloqueada, status: 'INACTIVE' as const });
      render(<StaffMemberProfile token="tok" userId="u1" />);
      await screen.findByText('Ana Ríos');
      expect(screen.getByText('Inactivo')).toBeInTheDocument();
      expect(
        screen.queryByText(/inicio de sesión bloqueado por intentos fallidos/i),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /desbloquear inicio de sesión/i }),
      ).not.toBeInTheDocument();
    });

    it('DX-213: con un 409 (la cuenta da acceso a otra clínica) muestra el mensaje tal cual junto al botón, sin toast de reintento', async () => {
      const OTRA =
        'Esta cuenta da acceso a otra clínica: pide a la persona que espere unos minutos o que restablezca su contraseña';
      mockedGet.mockResolvedValue(bloqueada);
      mockedUnlock.mockRejectedValueOnce(new ApiError(409, OTRA));
      const user = userEvent.setup();
      render(
        <>
          <StaffMemberProfile token="tok" userId="u1" />
          <Toaster />
        </>,
      );
      await user.click(
        await screen.findByRole('button', { name: /desbloquear inicio de sesión/i }),
      );
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: /sí, desbloquear/i }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(OTRA);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      // La pantalla sigue entera: datos, espera y el resto del bloque Acceso.
      expect(screen.getByLabelText('Nombre visible en esta clínica')).toHaveAttribute('placeholder', 'Ana Ríos');
      expect(screen.getByText(/inicio de sesión bloqueado por intentos fallidos/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /desactivar acceso/i })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /reintentar/i })).not.toBeInTheDocument();
      // No recarga: el contador no cambió.
      expect(mockedGet).toHaveBeenCalledTimes(1);
    });

    it('DX-213: el aviso del 409 desaparece al volver a intentarlo', async () => {
      mockedGet.mockResolvedValueOnce(bloqueada).mockResolvedValueOnce(activo);
      mockedUnlock
        .mockRejectedValueOnce(new ApiError(409, 'Esta cuenta da acceso a otra clínica: pide a la persona que espere unos minutos o que restablezca su contraseña'))
        .mockResolvedValueOnce(undefined);
      const user = userEvent.setup();
      render(<StaffMemberProfile token="tok" userId="u1" />);
      for (let i = 0; i < 2; i++) {
        await user.click(
          await screen.findByRole('button', { name: /desbloquear inicio de sesión/i }),
        );
        const dialog = await screen.findByRole('dialog');
        await user.click(within(dialog).getByRole('button', { name: /sí, desbloquear/i }));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      }
      await waitFor(() =>
        expect(screen.queryByText(/da acceso a otra clínica/i)).not.toBeInTheDocument(),
      );
    });

    it('DX-213: con un 404 (lo desactivaron mientras tanto) avisa y recarga el perfil', async () => {
      mockedGet
        .mockResolvedValueOnce(bloqueada)
        .mockResolvedValueOnce({ ...activo, status: 'INACTIVE' as const });
      mockedUnlock.mockRejectedValueOnce(new ApiError(404, 'Staff member not found'));
      const user = userEvent.setup();
      render(
        <>
          <StaffMemberProfile token="tok" userId="u1" />
          <Toaster />
        </>,
      );
      await user.click(
        await screen.findByRole('button', { name: /desbloquear inicio de sesión/i }),
      );
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: /sí, desbloquear/i }));
      expect(
        await screen.findByText(/esta persona ya no tiene el acceso activo/i),
      ).toBeInTheDocument();
      expect(await screen.findByText('Inactivo')).toBeInTheDocument();
      expect(mockedGet).toHaveBeenCalledTimes(2);
      expect(
        screen.queryByRole('button', { name: /desbloquear inicio de sesión/i }),
      ).not.toBeInTheDocument();
    });
  });
});
