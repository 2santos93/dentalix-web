import { render, screen, waitFor, within } from '@testing-library/react';
import { AppointmentPackagesAction } from './appointment-packages-action';
import { ApiError } from '@/lib/api/client';
import { listPackageUses, registerPackageUse } from '@/lib/sterilization/sterilization-api';
import { setActiveLocationId } from '@/lib/locations/location-store';
import { clearSessionStore } from '@/lib/session/session-store';
import { setupUser } from '@/lib/test/user';
import { makePackageUse } from '@/lib/test/sterilization';

jest.mock('../../lib/locations/locations-api', () => {
  const { utcSede } = jest.requireActual('../../lib/test/sede-clock');
  return { listLocations: jest.fn().mockResolvedValue([utcSede({ id: 'loc1', name: 'Sede Centro' })]) };
});
jest.mock('../../lib/sterilization/sterilization-api', () => ({
  ...jest.requireActual('../../lib/sterilization/sterilization-api'),
  listPackageUses: jest.fn(),
  registerPackageUse: jest.fn(),
}));

const APPOINTMENT = { id: 'appt1', locationId: 'loc1', status: 'IN_CHAIR' };

describe('«Paquetes usados» en la cita (DX-192)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearSessionStore();
    setActiveLocationId('loc1');
  });

  it('anota el paquete S1-A1-125 escrito con minúsculas y lo lista como «Paquete de la carga 125 (14/12, liberada)»', async () => {
    const user = setupUser();
    jest.mocked(listPackageUses).mockResolvedValue([]);
    jest.mocked(registerPackageUse).mockResolvedValue(makePackageUse());
    render(<AppointmentPackagesAction token="tok" appointment={APPOINTMENT} />);
    expect(await screen.findByText('Sin paquetes anotados.')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Código de la etiqueta' }), ' s1-a1-125{Enter}');
    await waitFor(() =>
      expect(registerPackageUse).toHaveBeenCalledWith('tok', {
        appointmentId: 'appt1',
        code: 'S1-A1-125',
        packageDescription: null,
      }),
    );
    const list = await screen.findByRole('list', { name: 'Paquetes usados' });
    await waitFor(() =>
      expect(within(list).getByText('Paquete de la carga 125 (14/12, liberada)')).toBeInTheDocument(),
    );
    expect(screen.getByRole('textbox', { name: 'Código de la etiqueta' })).toHaveValue('');
  });

  it('un código de otra sede o clínica (404): «Ese código no es de una carga liberada de esta sede»', async () => {
    const user = setupUser();
    jest.mocked(listPackageUses).mockResolvedValue([]);
    jest
      .mocked(registerPackageUse)
      .mockRejectedValue(
        new ApiError(404, 'No hay ninguna carga con ese código en esta sede.', { code: 'LOAD_NOT_FOUND' }),
      );
    render(<AppointmentPackagesAction token="tok" appointment={APPOINTMENT} />);
    await screen.findByText('Sin paquetes anotados.');
    const input = screen.getByRole('textbox', { name: 'Código de la etiqueta' });
    await user.type(input, 'S2-A1-9{Enter}');
    expect(await screen.findByText('Ese código no es de una carga liberada de esta sede')).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('un código mal formado no viaja a la API', async () => {
    const user = setupUser();
    jest.mocked(listPackageUses).mockResolvedValue([makePackageUse({ loadStatus: 'REJECTED', loadNumber: 130 })]);
    render(<AppointmentPackagesAction token="tok" appointment={APPOINTMENT} />);
    expect(await screen.findByText(/Paquete de la carga 130 \(.*rechazada\)/)).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Código de la etiqueta' }), '125{Enter}');
    expect(
      await screen.findByText('El código tiene la forma S1-A1-125 (sede, autoclave y número de carga).'),
    ).toBeInTheDocument();
    expect(registerPackageUse).not.toHaveBeenCalled();
  });

  it('una cita cancelada no admite paquetes', async () => {
    jest.mocked(listPackageUses).mockResolvedValue([]);
    render(<AppointmentPackagesAction token="tok" appointment={{ ...APPOINTMENT, status: 'CANCELLED' }} />);
    expect(await screen.findByText('La cita está cancelada o no asistida: no se anotan paquetes.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Código de la etiqueta' })).not.toBeInTheDocument();
  });
});
