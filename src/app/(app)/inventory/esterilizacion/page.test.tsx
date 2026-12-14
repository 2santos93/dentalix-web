import { render, screen } from '@testing-library/react';
import SterilizationPage from './page';
import { useAuthStore } from '@/lib/auth/auth-store';
import { tokenFor } from '@/lib/test/prescriptions';
import { routeRoleGateCopy } from '@/components/layouts/route-role-gate';

const viewRendered = jest.fn();
jest.mock('../../../../components/sterilization/sterilization-view', () => ({
  SterilizationView: () => {
    viewRendered();
    return <section aria-label="Libro (vista)" />;
  },
}));

describe('Inventario › Esterilización (DX-192): roles de la API', () => {
  beforeEach(() => viewRendered.mockReset());

  it.each(['ADMIN', 'DENTIST', 'ASSISTANT'])('%s abre el libro', (role) => {
    useAuthStore.setState({ accessToken: tokenFor(role), _hasHydrated: true });
    render(<SterilizationPage />);
    expect(screen.getByRole('region', { name: 'Libro (vista)' })).toBeInTheDocument();
  });

  it('recepción ve el aviso sin permiso (la API le da 403)', () => {
    useAuthStore.setState({ accessToken: tokenFor('RECEPTION'), _hasHydrated: true });
    render(<SterilizationPage />);
    expect(screen.getByText(routeRoleGateCopy.title)).toBeInTheDocument();
    expect(viewRendered).not.toHaveBeenCalled();
  });
});
