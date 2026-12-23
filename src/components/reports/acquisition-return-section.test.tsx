import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { ApiError } from '@/lib/api/client';
import { regionalFormat } from '@/lib/format/regional-format';
import { moneyWithCode } from '@/lib/format/sede-number';
import { listCurrencies } from '@/lib/reference/currencies-api';
import {
  getAcquisitionReturn,
  getAcquisitionSpends,
  saveAcquisitionSpends,
  type AcquisitionReturn,
  type AcquisitionReturnRow,
  type AcquisitionSpendMonth,
} from '@/lib/reports/acquisition-return-api';
import { AcquisitionReturnSection, acquisitionReturnCopy as copy } from './acquisition-return-section';
import { acquisitionSpendCopy as spendCopy } from './acquisition-spend-modal';

jest.mock('../../lib/reports/acquisition-return-api', () => ({
  getAcquisitionReturn: jest.fn(),
  getAcquisitionSpends: jest.fn(),
  saveAcquisitionSpends: jest.fn(),
}));
jest.mock('../../lib/reference/currencies-api', () => ({ listCurrencies: jest.fn() }));

const mockedReturn = jest.mocked(getAcquisitionReturn);
const mockedSpends = jest.mocked(getAcquisitionSpends);
const mockedSave = jest.mocked(saveAcquisitionSpends);
const fmt = regionalFormat({ locale: 'es-VE', hourCycle: 'h12' });
const flat = (text: string | null | undefined) => (text ?? '').replace(/\s/g, ' ');
const usd = (n: number) => flat(moneyWithCode(n, 'USD', fmt));
const OCTOBER = { from: '2026-10-01', to: '2026-10-31' };

const row = (over: Partial<AcquisitionReturnRow> = {}): AcquisitionReturnRow => ({
  sourceId: 's-ig',
  name: 'Instagram',
  isActive: true,
  invested: 300,
  leads: 10,
  newPatients: 6,
  collected: 750,
  costPerNewPatient: 50,
  returnRatio: 2.5,
  spendWithoutRate: false,
  collectedWithoutRate: false,
  ...over,
});
const google = row({
  sourceId: 's-go',
  name: 'Google',
  invested: null,
  leads: 0,
  newPatients: 1,
  collected: 0,
  costPerNewPatient: null,
  returnRatio: null,
});

const report = (over: Partial<AcquisitionReturn> = {}): AcquisitionReturn => ({
  period: OCTOBER,
  spendMonths: { from: '2026-10', to: '2026-10' },
  wholeMonths: true,
  currency: 'USD',
  clinicWideExcluded: false,
  rows: [row(), google],
  totals: row({ newPatients: 7 }),
  ...over,
});

const spendMonth = (over: Partial<AcquisitionSpendMonth> = {}): AcquisitionSpendMonth => ({
  month: '2026-10',
  locationId: null,
  currency: 'USD',
  items: [
    { sourceId: 's-ig', name: 'Instagram', isActive: true, amount: 300, currency: 'USD' },
    { sourceId: 's-go', name: 'Google', isActive: true, amount: null, currency: null },
  ],
  ...over,
});

function setup(filters: { from: string; to: string; locationId?: string } = OCTOBER) {
  return render(
    <AcquisitionReturnSection
      token="t"
      filters={filters}
      locations={[{ id: 'loc-1', name: 'Sede Altamira', isActive: true }]}
      today="2026-11-16"
      fmt={fmt}
    />,
  );
}

describe('AcquisitionReturnSection (DX-557)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedReturn.mockResolvedValue(report());
    mockedSpends.mockResolvedValue(spendMonth());
    mockedSave.mockResolvedValue(spendMonth());
    jest.mocked(listCurrencies).mockResolvedValue([
      { code: 'USD', name: 'Dólar estadounidense', symbol: '$' },
      { code: 'VES', name: 'Bolívar', symbol: 'Bs.' },
    ]);
  });

  it('300 USD y 6 pacientes: 50 USD por paciente; sin inversión, «—»; la fórmula a la vista', async () => {
    const { container } = setup();
    const table = await screen.findByRole('table', { name: copy.tableLabel });
    const cells = (name: string) =>
      within(within(table).getByRole('row', { name: new RegExp(name) }))
        .getAllByRole('cell')
        .map((cell) => flat(cell.textContent));
    expect(cells('Instagram')).toEqual(['Instagram', usd(300), '10', '6', usd(50), usd(750), '2,50']);
    expect(cells('Google')).toEqual(['Google', '—Sin dato', '0', '1', '—Sin dato', usd(0), '—Sin dato']);
    expect(screen.getByText(copy.formula)).toBeInTheDocument();
    expect(flat(screen.getByTestId('acquisition-cost').textContent)).toContain(usd(50));
    expect(screen.queryByText(copy.partialMonths)).not.toBeInTheDocument();
    const results = await axe.run(container, {
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  it('cambia de moneda y pide el informe en ella', async () => {
    setup();
    await screen.findByRole('option', { name: /Bolívar/ });
    await userEvent.selectOptions(screen.getByLabelText(copy.currency), 'VES');
    await waitFor(() => expect(mockedReturn).toHaveBeenLastCalledWith('t', OCTOBER, 'VES'));
  });

  it('avisa del período incompleto, de lo de toda la clínica y de la tasa que falta', async () => {
    mockedReturn.mockResolvedValue(
      report({
        wholeMonths: false,
        clinicWideExcluded: true,
        rows: [row({ spendWithoutRate: true, costPerNewPatient: null, returnRatio: null })],
        totals: row({ spendWithoutRate: true, costPerNewPatient: null, returnRatio: null }),
      }),
    );
    setup();
    expect(await screen.findByText(copy.partialMonths)).toBeInTheDocument();
    expect(screen.getByText(copy.clinicWide)).toBeInTheDocument();
    expect(screen.getByText(copy.missingRate)).toBeInTheDocument();
    expect(screen.getByText(copy.withoutRate)).toBeInTheDocument();
  });

  it('un fallo se queda en la sección y se puede reintentar', async () => {
    mockedReturn.mockRejectedValueOnce(new ApiError(500, 'x'));
    setup();
    await userEvent.click(await screen.findByRole('button', { name: /Reintentar/ }));
    expect(await screen.findByRole('table', { name: copy.tableLabel })).toBeInTheDocument();
  });

  it('sin nada anotado: invita a anotar, guarda solo lo que cambió y recarga', async () => {
    mockedReturn.mockResolvedValueOnce(report({ totals: google, rows: [google] }));
    setup();
    expect(await screen.findByText(copy.empty)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: copy.edit }));
    const dialog = await screen.findByRole('dialog', { name: spendCopy.title });
    expect(mockedSpends).toHaveBeenCalledWith('t', '2026-10', undefined);
    const field = await within(dialog).findByLabelText('Google');
    expect(within(dialog).getByLabelText('Instagram')).toHaveValue('300');

    await userEvent.type(field, '1.500,50');
    await waitFor(() => expect(within(dialog).getAllByRole('option', { name: /Bolívar/ })).toHaveLength(2));
    // Una sola petición de monedas para todas las líneas.
    expect(listCurrencies).toHaveBeenCalledTimes(1);
    await userEvent.selectOptions(within(dialog).getByLabelText(spendCopy.currencyOf('Google')), 'VES');
    // Con cambios sin guardar no se salta de mes: se perderían.
    expect(within(dialog).getByLabelText(spendCopy.month)).toBeDisabled();
    expect(within(dialog).getByText(spendCopy.locked)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: spendCopy.submit }));

    expect(mockedSave).toHaveBeenCalledWith('t', {
      month: '2026-10',
      locationId: undefined,
      items: [{ sourceId: 's-go', amount: 1500.5, currency: 'VES' }],
    });
    expect(await screen.findByText(copy.saved)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(mockedReturn).toHaveBeenCalledTimes(2));
  });

  it('vaciar un importe lo deja en 0; uno que no se entiende no se envía; un fallo no pierde lo escrito', async () => {
    setup({ ...OCTOBER, locationId: 'loc-1' });
    await userEvent.click(await screen.findByRole('button', { name: copy.edit }));
    const dialog = await screen.findByRole('dialog', { name: spendCopy.title });
    expect(mockedSpends).toHaveBeenCalledWith('t', '2026-10', 'loc-1');
    const instagram = await within(dialog).findByLabelText('Instagram');
    const submit = within(dialog).getByRole('button', { name: spendCopy.submit });

    await userEvent.click(submit);
    expect(within(dialog).getByText(spendCopy.noChanges)).toBeInTheDocument();

    await userEvent.clear(instagram);
    await userEvent.type(instagram, '1,2,3');
    await userEvent.click(submit);
    expect(instagram).toHaveAttribute('aria-invalid', 'true');
    expect(mockedSave).not.toHaveBeenCalled();

    await userEvent.clear(instagram);
    mockedSave.mockRejectedValueOnce(new ApiError(500, 'x'));
    await userEvent.click(submit);
    await waitFor(() =>
      expect(mockedSave).toHaveBeenCalledWith('t', {
        month: '2026-10',
        locationId: 'loc-1',
        items: [{ sourceId: 's-ig', amount: 0, currency: 'USD' }],
      }),
    );
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(instagram).toHaveValue('');
  });
});
