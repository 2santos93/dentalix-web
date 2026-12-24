import { render, screen, waitFor, within } from '@testing-library/react';
import { ApiError } from '@/lib/api/client';
import { listLocations } from '@/lib/locations/locations-api';
import { usePatientMemberships } from '@/lib/memberships/use-patient-memberships';
import * as api from '@/lib/memberships/memberships-api';
import { listCatalogItems } from '@/lib/odontogram/catalog-api';
import { listCurrencies } from '@/lib/reference/currencies-api';
import type { ClinicRole } from '@/lib/me/me-api';
import { utcSede } from '@/lib/test/sede-clock';
import { setupUser } from '@/lib/test/user';
import { MembershipsView, membershipsReportCopy } from '@/components/reports/memberships-view';
import { endCopy, EndMembershipDialog, VoidMembershipChargeDialog } from './end-membership-dialog';
import { EnrollMembershipDialog, enrollCopy } from './enroll-membership-dialog';
import { MembershipChip } from './membership-chip';
import { planFormCopy } from './membership-plan-form-modal';
import { MembershipPlansManager, plansCopy } from './membership-plans-manager';
import { membershipSectionCopy as copy, PatientMembershipSection } from './patient-membership-section';

jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));
jest.mock('../../lib/odontogram/catalog-api', () => ({ listCatalogItems: jest.fn() }));
jest.mock('../../lib/reference/currencies-api', () => ({
  ...jest.requireActual('../../lib/reference/currencies-api'),
  listCurrencies: jest.fn(),
}));
jest.mock('../../lib/memberships/memberships-api', () => ({
  ...jest.requireActual('../../lib/memberships/memberships-api'),
  listMembershipPlans: jest.fn(),
  createMembershipPlan: jest.fn(),
  saveMembershipPlan: jest.fn(),
  listPatientMemberships: jest.fn(),
  enrollPatient: jest.fn(),
  endMembership: jest.fn(),
  voidMembershipCharge: jest.fn(),
  getMembershipReport: jest.fn(),
}));

const mocked = jest.mocked(api);

const plan: api.MembershipPlan = {
  id: 'plan-1',
  name: 'Sonrisa al día',
  currency: 'USD',
  interval: 'MONTHLY',
  fee: 20,
  signupFee: 15,
  minimumTermMonths: 6,
  discountPercent: 10,
  graceDays: 5,
  active: true,
  hasMembers: true,
  activeMembers: 3,
  benefits: [{ catalogItemId: 'limpieza', label: 'Limpieza dental', quantityPerYear: 2 }],
};
const member: api.PatientMembership = {
  id: 'm1',
  patientId: 'p1',
  planId: 'plan-1',
  planName: 'Sonrisa al día',
  locationId: 'sede-1',
  locationName: 'Sede Este',
  feePlanId: 'tp-1',
  currency: 'USD',
  interval: 'MONTHLY',
  fee: 20,
  signupFee: 0,
  discountPercent: 10,
  graceDays: 5,
  status: 'ACTIVE',
  startsOn: '2020-01-10',
  minimumTermEndsOn: '2020-07-10',
  endsOn: null,
  endReason: null,
  earlyEnd: false,
  nextFeeDueOn: '2099-02-10',
  benefitsRenewOn: '2099-01-10',
  balance: 0,
  benefits: [{ catalogItemId: 'limpieza', label: 'Limpieza dental', quantityPerYear: 2, remaining: 1 }],
  charges: [
    { id: 'c2', kind: 'FEE', sequence: 1, dueOn: '2020-02-10', amount: 20, balance: 20, voidedAt: null, voidReason: null },
    { id: 'c1', kind: 'FEE', sequence: 0, dueOn: '2020-01-10', amount: 20, balance: 0, voidedAt: null, voidReason: null },
  ],
};
const stamp = {
  fmt: null,
  today: () => '2027-03-10',
  civilDate: (day: string | null | undefined) => `[${day}]`,
  money: (amount: number, currency: string) => `${currency} ${amount}`,
} as unknown as React.ComponentProps<typeof EndMembershipDialog>['stamp'];

function Section({ role, onMoneyChanged = () => undefined }: { role: ClinicRole; onMoneyChanged?: () => void }) {
  const memberships = usePatientMemberships('tok', 'p1');
  return (
    <>
      <MembershipChip flag={memberships.flag} />
      <PatientMembershipSection
        token="tok"
        patientId="p1"
        role={role}
        memberships={memberships}
        onMoneyChanged={onMoneyChanged}
        accountHref="/patients/p1?tab=account-statement"
      />
    </>
  );
}

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(listLocations).mockResolvedValue([utcSede()]);
  jest.mocked(listCurrencies).mockResolvedValue([]);
  mocked.listMembershipPlans.mockResolvedValue([plan]);
  mocked.listPatientMemberships.mockResolvedValue([member]);
});

describe('PatientMembershipSection (DX-206)', () => {
  it('al día: marca, «1 de 2 restantes» y su próxima cuota', async () => {
    render(<Section role="DENTIST" />);
    expect(await screen.findByText(copy.remaining(1, 2))).toBeInTheDocument();
    expect(screen.getByTestId('membership-chip')).toHaveTextContent('Socio · al día');
    expect(screen.queryByText(copy.pastDue)).not.toBeInTheDocument();
    // El odontólogo lo ve, pero no da altas, bajas ni anula.
    expect(screen.queryByRole('button', { name: copy.end })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Anular/ })).not.toBeInTheDocument();
  });

  it('en mora: lo dice, con lo que debe y a dónde ir a cobrarlo', async () => {
    mocked.listPatientMemberships.mockResolvedValue([{ ...member, status: 'PAST_DUE', balance: 20 }]);
    render(<Section role="RECEPTION" />);
    expect(await screen.findByText(copy.pastDue)).toBeInTheDocument();
    expect(screen.getByTestId('membership-chip')).toHaveTextContent('Socio · en mora');
    expect(screen.getByRole('link', { name: copy.goToAccount })).toHaveAttribute(
      'href',
      '/patients/p1?tab=account-statement',
    );
  });

  it('solo ADMIN anula, y solo una cuota sin abonos', async () => {
    render(<Section role="ADMIN" />);
    await screen.findByText(copy.remaining(1, 2));
    expect(screen.getAllByRole('button', { name: /^Anular la cuota/ })).toHaveLength(1);
  });

  it('sin plan, vacío con su acción; un alta terminada queda en el historial', async () => {
    mocked.listPatientMemberships.mockResolvedValue([{ ...member, status: 'ENDED', endsOn: '2021-01-10' }]);
    render(<Section role="RECEPTION" />);
    expect(await screen.findByText(copy.empty)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: copy.enroll })).toBeInTheDocument();
    expect(screen.getByText(copy.history(1))).toBeInTheDocument();
    expect(screen.queryByTestId('membership-chip')).not.toBeInTheDocument();
  });

  it('si falla la lectura, error con reintento', async () => {
    mocked.listPatientMemberships.mockRejectedValueOnce(new ApiError(500, 'x'));
    render(<Section role="RECEPTION" />);
    await setupUser().click(await screen.findByRole('button', { name: /Reintentar/ }));
    expect(await screen.findByText(copy.remaining(1, 2))).toBeInTheDocument();
  });
});

describe('alta, baja y anulación (DX-206)', () => {
  it('el alta enseña lo que se cobra hoy y manda el plan elegido', async () => {
    const onEnrolled = jest.fn();
    mocked.enrollPatient.mockResolvedValue(member);
    render(
      <EnrollMembershipDialog onOpenChange={jest.fn()} token="tok" patientId="p1" stamp={stamp} onEnrolled={onEnrolled} />,
    );
    expect(await screen.findByText('USD 35')).toBeInTheDocument();
    expect(screen.getByText('2 × Limpieza dental')).toBeInTheDocument();
    await setupUser().click(screen.getByRole('button', { name: enrollCopy.submit }));
    await waitFor(() => expect(onEnrolled).toHaveBeenCalledWith(member));
    expect(mocked.enrollPatient).toHaveBeenCalledWith('tok', 'p1', 'plan-1');
  });

  it('sin planes activos no ofrece dar de alta', async () => {
    mocked.listMembershipPlans.mockResolvedValue([]);
    render(<EnrollMembershipDialog onOpenChange={jest.fn()} token="tok" patientId="p1" stamp={stamp} onEnrolled={jest.fn()} />);
    expect(await screen.findByText(enrollCopy.empty)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: enrollCopy.submit })).not.toBeInTheDocument();
  });

  const inTerm = { ...member, minimumTermEndsOn: '2027-06-10' };
  const renderEnd = (isAdmin: boolean) =>
    render(
      <EndMembershipDialog
        onOpenChange={jest.fn()}
        token="tok"
        membership={inTerm}
        isAdmin={isAdmin}
        stamp={stamp}
        onEnded={jest.fn()}
      />,
    );

  it('recepción empieza en el fin de la permanencia, sin motivo obligatorio', async () => {
    mocked.endMembership.mockResolvedValue(inTerm);
    renderEnd(false);
    await setupUser().click(screen.getByRole('button', { name: endCopy.submit }));
    await waitFor(() => expect(mocked.endMembership).toHaveBeenCalledWith('tok', 'p1', 'm1', { endsOn: '2027-06-10' }));
  });

  it('ADMIN puede antes, con motivo', async () => {
    mocked.endMembership.mockResolvedValue(inTerm);
    renderEnd(true);
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: endCopy.submit }));
    expect(await screen.findByText(endCopy.reasonInvalid)).toBeInTheDocument();
    expect(mocked.endMembership).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(endCopy.reasonEarly), 'Se muda de ciudad');
    await user.click(screen.getByRole('button', { name: endCopy.submit }));
    await waitFor(() =>
      expect(mocked.endMembership).toHaveBeenCalledWith('tok', 'p1', 'm1', {
        endsOn: '2027-03-10',
        reason: 'Se muda de ciudad',
      }),
    );
  });

  it('anular una cuota exige motivo', async () => {
    mocked.voidMembershipCharge.mockResolvedValue(member);
    render(
      <VoidMembershipChargeDialog
        onOpenChange={jest.fn()}
        token="tok"
        membership={member}
        charge={member.charges[0]}
        stamp={stamp}
        onVoided={jest.fn()}
      />,
    );
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: endCopy.voidSubmit }));
    expect(mocked.voidMembershipCharge).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(endCopy.reason), 'Alta por error');
    await user.click(screen.getByRole('button', { name: endCopy.voidSubmit }));
    await waitFor(() =>
      expect(mocked.voidMembershipCharge).toHaveBeenCalledWith('tok', 'p1', 'm1', 'c2', 'Alta por error'),
    );
  });
});

describe('MembershipPlansManager (DX-206)', () => {
  const renderManager = (allowed = true) =>
    render(<MembershipPlansManager token="tok" allowed={allowed} locations={[utcSede()]} />);

  beforeEach(() => {
    jest.mocked(listCatalogItems).mockResolvedValue([
      { id: 'limpieza', code: 'LIM', labelEs: 'Limpieza dental' },
      { id: 'rx', code: 'RX', labelEs: 'Radiografía' },
    ] as Awaited<ReturnType<typeof listCatalogItems>>);
  });

  it('sin permiso no pide nada', () => {
    renderManager(false);
    expect(screen.getByText(plansCopy.forbiddenTitle)).toBeInTheDocument();
    expect(mocked.listMembershipPlans).not.toHaveBeenCalled();
  });

  it('crea un plan con una prestación incluida', async () => {
    mocked.listMembershipPlans.mockResolvedValue([]);
    mocked.createMembershipPlan.mockResolvedValue({ ...plan, id: 'plan-2' });
    renderManager();
    const user = setupUser();
    await user.click(await screen.findByRole('button', { name: plansCopy.newPlan }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: planFormCopy.create }));
    expect(within(dialog).getByText(planFormCopy.invalidName)).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(planFormCopy.name), 'Sonrisa al día');
    await user.type(within(dialog).getByLabelText(planFormCopy.fee), '20');
    await user.type(within(dialog).getByLabelText(planFormCopy.percent), '10');
    await user.click(await within(dialog).findByRole('checkbox', { name: /Radiografía/ }));
    const quantity = within(dialog).getByLabelText(planFormCopy.quantity('Radiografía'));
    await user.clear(quantity);
    await user.type(quantity, '2');
    await user.click(within(dialog).getByRole('button', { name: planFormCopy.create }));
    await waitFor(() => expect(mocked.createMembershipPlan).toHaveBeenCalled());
    expect(mocked.createMembershipPlan.mock.calls[0][1]).toMatchObject({
      name: 'Sonrisa al día',
      fee: 20,
      signupFee: 0,
      discountPercent: 10,
      benefits: [{ catalogItemId: 'rx', quantityPerYear: 2 }],
    });
  });

  it('con socios, la cuota no se toca', async () => {
    renderManager();
    const user = setupUser();
    const table = await screen.findByRole('table', { name: plansCopy.table });
    await user.click(within(table).getByRole('button', { name: /Sonrisa al día/ }));
    await user.click(await screen.findByRole('menuitem', { name: plansCopy.edit }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(planFormCopy.locked)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(planFormCopy.fee)).toBeDisabled();
    expect(within(dialog).getByLabelText(planFormCopy.percent)).toBeEnabled();
  });
});

describe('MembershipsView (DX-206)', () => {
  it('una fila por sede y moneda; vacío sin socios', async () => {
    mocked.getMembershipReport.mockResolvedValue({
      month: '2027-03',
      rows: [
        {
          locationId: 'l1',
          locationName: 'Sede Este',
          currency: 'USD',
          active: 12,
          pastDue: 2,
          joined: 3,
          left: 1,
          monthlyRecurring: 240,
        },
      ],
    });
    const { unmount } = render(<MembershipsView token="tok" />);
    const table = await screen.findByRole('table', { name: membershipsReportCopy.table });
    expect(within(table).getByText('Sede Este')).toBeInTheDocument();
    expect(within(table).getByText(/240,00/)).toBeInTheDocument();
    unmount();
    mocked.getMembershipReport.mockResolvedValue({ month: '2027-03', rows: [] });
    render(<MembershipsView token="tok" />);
    expect(await screen.findByText(membershipsReportCopy.empty)).toBeInTheDocument();
  });
});
