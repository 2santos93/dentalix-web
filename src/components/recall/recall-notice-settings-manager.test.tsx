import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api/client';
import { listLocations } from '@/lib/locations/locations-api';
import {
  listRecallNoticeSettings,
  RECALL_NOTICE_LIMITS,
  RECALL_NOTICE_WINDOW_MESSAGE,
  updateRecallNoticeSettings,
  type LocationRecallNoticeSettings,
} from '@/lib/recall/recall-notice-settings-api';
import { STAMP_SEDES } from '@/lib/test/stamp';
import { RecallNoticeSettingsManager, recallNoticeManagerCopy as copy } from './recall-notice-settings-manager';
import { recallNoticeModalCopy as modalCopy } from './recall-notice-settings-modal';

jest.mock('../../lib/locations/locations-api', () => ({ listLocations: jest.fn() }));
jest.mock('../../lib/recall/recall-notice-settings-api', () => ({
  ...jest.requireActual('../../lib/recall/recall-notice-settings-api'),
  listRecallNoticeSettings: jest.fn(),
  updateRecallNoticeSettings: jest.fn(),
}));
const mockedList = jest.mocked(listRecallNoticeSettings);
const mockedUpdate = jest.mocked(updateRecallNoticeSettings);

const sede = (over: Partial<LocationRecallNoticeSettings> = {}): LocationRecallNoticeSettings => ({
  locationId: 'l1',
  locationName: 'Sede Chacao',
  enabled: false,
  daysBefore: 14,
  repeatEveryDays: 60,
  maxNotices: 6,
  maxMonthsOverdue: 24,
  sendFromHour: 9,
  sendUntilHour: 19,
  updatedAt: null,
  ...over,
});

async function openSede() {
  const user = userEvent.setup();
  render(<RecallNoticeSettingsManager token="tok" />);
  await user.click(await screen.findByRole('button', { name: /Sede Chacao/ }));
  const dialog = await screen.findByRole('dialog', { name: modalCopy.title('Sede Chacao') });
  const save = () => user.click(within(dialog).getByRole('button', { name: modalCopy.save }));
  return { user, dialog, save };
}

describe('Ajustes › Recall › Avisos automáticos (DX-391)', () => {
  beforeEach(() => {
    mockedList.mockReset();
    mockedUpdate.mockReset();
    jest.mocked(listLocations).mockResolvedValue([{ ...STAMP_SEDES.caracas, id: 'l1' }]);
  });

  it('una fila por sede con su estado, cada cuánto y hasta cuándo', async () => {
    mockedList.mockResolvedValue([
      sede(),
      sede({ locationId: 'l2', locationName: 'Sede Maracaibo', enabled: true, daysBefore: 0, maxNotices: 1, maxMonthsOverdue: 1 }),
    ]);
    render(<RecallNoticeSettingsManager token="tok" />);
    const table = await screen.findByRole('table', { name: copy.tableLabel });
    const [chacao, maracaibo] = within(table).getAllByRole('row').slice(1);
    expect(chacao).toHaveTextContent('Desactivados');
    expect(chacao).toHaveTextContent('14 días antes, al vencer y cada 60 días');
    expect(chacao).toHaveTextContent('6 avisos o 24 meses');
    expect(maracaibo).toHaveTextContent('Activos');
    expect(maracaibo).toHaveTextContent('Al vencer y cada 60 días');
    expect(maracaibo).toHaveTextContent('1 aviso o 1 mes');
  });

  it('error de carga con «Reintentar»; sin sedes, el vacío', async () => {
    mockedList.mockRejectedValueOnce(new ApiError(500, 'boom')).mockResolvedValue([]);
    render(<RecallNoticeSettingsManager token="tok" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText(copy.empty)).toBeInTheDocument();
  });

  it('valida cada campo como la API, guarda y la fila cambia', async () => {
    mockedList.mockResolvedValue([sede()]);
    mockedUpdate.mockResolvedValue(sede({ enabled: true, daysBefore: 7, updatedAt: '2026-12-23T12:00:00Z' }));
    const { user, dialog, save } = await openSede();
    await user.click(within(dialog).getByRole('checkbox', { name: modalCopy.enabled }));
    const before = within(dialog).getByLabelText(modalCopy.fields.daysBefore.label);
    const repeat = within(dialog).getByLabelText(modalCopy.fields.repeatEveryDays.label);
    await user.clear(before);
    await user.type(before, '61');
    await user.clear(repeat);
    await user.type(repeat, '6');
    await user.selectOptions(within(dialog).getByLabelText(modalCopy.until), '9');
    await save();
    expect(within(dialog).getByText(RECALL_NOTICE_LIMITS.daysBefore.message)).toBeInTheDocument();
    expect(within(dialog).getByText(RECALL_NOTICE_LIMITS.repeatEveryDays.message)).toBeInTheDocument();
    expect(within(dialog).getByText(RECALL_NOTICE_WINDOW_MESSAGE)).toBeInTheDocument();
    expect(before).toHaveFocus();
    expect(mockedUpdate).not.toHaveBeenCalled();

    await user.clear(before);
    await user.type(before, '7');
    await user.clear(repeat);
    await user.type(repeat, '60');
    await user.selectOptions(within(dialog).getByLabelText(modalCopy.until), '19');
    await save();
    expect(mockedUpdate).toHaveBeenCalledWith('tok', 'l1', {
      enabled: true,
      daysBefore: 7,
      repeatEveryDays: 60,
      maxNotices: 6,
      maxMonthsOverdue: 24,
      sendFromHour: 9,
      sendUntilHour: 19,
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('table', { name: copy.tableLabel })).toHaveTextContent('7 días antes');
    expect(screen.getByText(copy.saved('Sede Chacao', true))).toBeInTheDocument();
  });

  it('un 400 va junto a su campo; el 409 sin zona horaria enlaza al arreglo', async () => {
    mockedList.mockResolvedValue([sede()]);
    mockedUpdate
      .mockRejectedValueOnce(new ApiError(400, RECALL_NOTICE_LIMITS.maxNotices.message))
      .mockRejectedValueOnce(
        new ApiError(409, 'La sede no tiene zona horaria.', { code: 'LOCATION_TIMEZONE_REQUIRED', locationId: 'l1' }),
      );
    const { dialog, save } = await openSede();
    await save();
    const max = within(dialog).getByLabelText(modalCopy.fields.maxNotices.label);
    await waitFor(() => expect(max).toHaveFocus());
    expect(max).toHaveAttribute('aria-invalid', 'true');
    await save();
    expect(await within(dialog).findByText('La sede no tiene zona horaria.')).toBeInTheDocument();
  });
});
