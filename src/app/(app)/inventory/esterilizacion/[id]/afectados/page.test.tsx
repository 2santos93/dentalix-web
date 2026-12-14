import { render, screen } from '@testing-library/react';
import AffectedPage from './page';
import { useAuthStore } from '@/lib/auth/auth-store';
import { tokenFor } from '@/lib/test/prescriptions';
import { routeRoleGateCopy } from '@/components/layouts/route-role-gate';

const viewRendered = jest.fn();
jest.mock('next/navigation', () => ({ useParams: () => ({ id: 'load130' }) }));
jest.mock('../../../../../../components/sterilization/affected-view', () => ({
  AffectedView: ({ loadId }: { loadId: string }) => {
    viewRendered(loadId);
    return <section aria-label="Afectados (vista)" />;
  },
}));

describe('Esterilización › Pacientes afectados (DX-192): solo ADMIN', () => {
  beforeEach(() => viewRendered.mockReset());

  it('ADMIN ve la lista de la carga', () => {
    useAuthStore.setState({ accessToken: tokenFor('ADMIN', 'u-admin'), _hasHydrated: true });
    render(<AffectedPage />);
    expect(screen.getByRole('region', { name: 'Afectados (vista)' })).toBeInTheDocument();
    expect(viewRendered).toHaveBeenCalledWith('load130');
  });

  it.each(['DENTIST', 'ASSISTANT', 'RECEPTION'])('%s ve el aviso sin permiso y no se pide nada', (role) => {
    useAuthStore.setState({ accessToken: tokenFor(role), _hasHydrated: true });
    render(<AffectedPage />);
    expect(screen.getByText(routeRoleGateCopy.title)).toBeInTheDocument();
    expect(viewRendered).not.toHaveBeenCalled();
  });
});
