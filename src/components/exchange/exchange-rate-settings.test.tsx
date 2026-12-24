import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  BACKUP_PREVIEW_DEBOUNCE_MS,
  ExchangeRateSettingsView,
  correctRateCopy,
  exchangeRateCopy,
  isQueryableBacklogDay,
  rateFormCopy,
} from './exchange-rate-settings';
import {
  getExchangeRateSettings,
  listManualExchangeRates,
  correctManualExchangeRate,
  RATE_INPUT_COPY,
  registerManualExchangeRate,
  saveExchangeRateSettings,
  saveManualRateMaxAgeDays,
  type ManualExchangeRate,
} from '@/lib/exchange/exchange-settings-api';
import { listCurrencies } from '@/lib/reference/currencies-api';
import { getRateBacklogDay } from '@/lib/payments/rate-backlog-api';
import { getExchangeRates } from '@/lib/exchange/exchange-api';
import { listLocations } from '@/lib/locations/locations-api';
import { todayRatesCopy } from './today-rates';
import { ApiError } from '@/lib/api/api-error';
import { regionalFormat } from '@/lib/format/regional-format';
import { setupUser } from '@/lib/test/user';
import { typeTime } from '@/components/appointments/date-segments-for-tests';
import { EXCHANGE_RATES_CHANGED_EVENT } from '@/lib/exchange/exchange-header-api';

jest.mock('../../lib/exchange/exchange-settings-api', () => ({
  ...jest.requireActual('../../lib/exchange/exchange-settings-api'),
  getExchangeRateSettings: jest.fn(),
  saveExchangeRateSettings: jest.fn(),
  saveManualRateMaxAgeDays: jest.fn(),
  listManualExchangeRates: jest.fn(),
  registerManualExchangeRate: jest.fn(),
  correctManualExchangeRate: jest.fn(),
}));
jest.mock('../../lib/reference/currencies-api', () => ({ listCurrencies: jest.fn() }));
jest.mock('../../lib/exchange/exchange-api', () => ({ getExchangeRates: jest.fn() }));
jest.mock('../../lib/locations/locations-api', () => ({
  ...jest.requireActual('../../lib/locations/locations-api'),
  listLocations: jest.fn(),
}));
jest.mock('../../lib/payments/rate-backlog-api', () => ({
  ...jest.requireActual('../../lib/payments/rate-backlog-api'),
  getRateBacklogDay: jest.fn(),
}));
jest.mock('../../lib/locations/use-sede-time-zone', () => ({
  ...jest.requireActual('../../lib/locations/use-sede-time-zone'),
  useSedeTimeZone: jest.fn(() => ({ status: 'ready', timeZone: 'America/Caracas' })),
  sedeToday: () => '2026-10-30',
}));
jest.mock('../../lib/locations/use-sede-format', () => ({
  ...jest.requireActual('../../lib/locations/use-sede-format'),
  useSedeFormat: jest.fn(() => ({
    status: 'ready',
    fmt: jest.requireActual('../../lib/format/regional-format').regionalFormat({ locale: 'es-VE', hourCycle: 'h12' }),
  })),
}));

const mockedGet = jest.mocked(getExchangeRateSettings);
const mockedSave = jest.mocked(saveExchangeRateSettings);
const mockedSaveMaxAge = jest.mocked(saveManualRateMaxAgeDays);
const mockedList = jest.mocked(listManualExchangeRates);
const mockedRegister = jest.mocked(registerManualExchangeRate);
const mockedCorrect = jest.mocked(correctManualExchangeRate);
const mockedCurrencies = jest.mocked(listCurrencies);
const mockedDay = jest.mocked(getRateBacklogDay);
const mockedRates = jest.mocked(getExchangeRates);
const mockedLocations = jest.mocked(listLocations);
const copy = exchangeRateCopy;
const fmt = regionalFormat({ locale: 'es-VE', hourCycle: 'h12' });
const AUTO = {
  source: 'AUTOMATIC',
  manualSince: null,
  manualRateMaxAgeDays: 3,
  baseCurrency: 'USD',
  acceptedCurrencies: [] as string[],
  rateReferenceCurrency: null,
  showRateInHeader: null,
} as const;
const MANUAL = {
  source: 'MANUAL',
  manualSince: '2026-10-30',
  manualRateMaxAgeDays: 3,
  baseCurrency: 'USD',
  acceptedCurrencies: [] as string[],
  rateReferenceCurrency: null,
  showRateInHeader: null,
} as const;
const rateLabel = rateFormCopy.rate('USD');
const cleanups: (() => void)[] = [];
/** Limpieza al terminar la prueba (listeners de ventana). */
const afterTest = (fn: () => void) => cleanups.push(fn);
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

const ves: ManualExchangeRate = {
  id: 'r-ves',
  date: '2026-10-29',
  currency: 'VES',
  rate: 36.12345678,
  // Las anteriores a DX-586 (y la primera de cada día): desde el inicio del día en Caracas.
  effectiveFrom: '2026-10-29T04:00:00.000Z',
  createdBy: { userId: 'u1', fullName: 'Dra. Admin' },
  createdAt: '2026-10-29T13:00:00.000Z',
  inUse: false,
};

/** Una sede que cobra en `currency` (solo lo que lee la tasa de hoy). */
function sede(currency: string | null) {
  return { id: `loc-${currency}`, name: 'Sede', isActive: true, currency } as unknown as Awaited<
    ReturnType<typeof listLocations>
  >[number];
}

const NO_OTHER = { count: 0, currencies: [] };

beforeEach(() => {
  jest.clearAllMocks();
  mockedLocations.mockResolvedValue([sede('VES')]);
  mockedRates.mockImplementation((_token, date) =>
    Promise.resolve({
      base: 'USD',
      source: 'AUTOMATIC',
      rates: { VES: 36.5, EUR: 0.92 },
      rateDate: date,
    }),
  );
  mockedCurrencies.mockResolvedValue([
    { code: 'USD', name: 'Dólar', symbol: '$' },
    { code: 'VES', name: 'Bolívar', symbol: 'Bs.' },
    { code: 'EUR', name: 'Euro', symbol: '€' },
  ]);
  // El aviso del modal consulta el día 300 ms después de teclear: en un runner
  // lento llega a hacerlo en cualquier prueba, y sin respuesta lanzaba.
  mockedDay.mockResolvedValue({
    date: '2026-10-28',
    currency: 'VES',
    count: 0,
    providerRateSaved: false,
    otherRatesMissing: NO_OTHER,
  });
});

/** El grupo de segmentos del `DatePicker` «Fecha» del modal. */
function dateGroup(dialog: HTMLElement): HTMLElement {
  return within(dialog).getByRole('group', { name: rateFormCopy.date });
}

/** El día ISO que muestra el `DatePicker`. */
function readDate(dialog: HTMLElement): string {
  const group = dateGroup(dialog);
  const part = (type: string) => group.querySelector(`[data-type="${type}"]`)?.getAttribute('aria-valuenow') ?? '';
  return `${part('year')}-${part('month').padStart(2, '0')}-${part('day').padStart(2, '0')}`;
}

/** Escribe un día (dd/mm/aaaa, el orden de «es») segmento a segmento. */
async function typeDate(user: ReturnType<typeof setupUser>, dialog: HTMLElement, ddmmyyyy: string) {
  await user.click(within(dateGroup(dialog)).getAllByRole('spinbutton')[0]);
  await user.keyboard(ddmmyyyy);
}

function renderView(allowed = true) {
  render(<ExchangeRateSettingsView token="tok" allowed={allowed} />);
}

describe('ExchangeRateSettingsView (DX-374)', () => {
  it('sin permiso enseña el candado y no llama a la API', () => {
    renderView(false);
    expect(screen.getByText(copy.forbiddenTitle)).toBeInTheDocument();
    expect(mockedGet).not.toHaveBeenCalled();
    expect(mockedList).not.toHaveBeenCalled();
  });

  it('mientras carga, un estado de carga', () => {
    mockedGet.mockReturnValue(new Promise(() => undefined));
    mockedList.mockReturnValue(new Promise(() => undefined));
    renderView();
    expect(screen.getByRole('status', { name: copy.loading })).toBeInTheDocument();
  });

  it('si falla la carga, error de sección con reintento que vuelve a pedir', async () => {
    mockedGet.mockRejectedValueOnce(new ApiError(500, 'boom')).mockResolvedValueOnce(AUTO);
    mockedList.mockResolvedValue([]);
    const user = setupUser();
    renderView();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(copy.loadError);
    await user.click(within(alert).getByRole('button'));
    expect(await screen.findByTestId('exchange-rate-source')).toHaveTextContent('Automática');
    expect(mockedGet).toHaveBeenCalledTimes(2);
  });

  it('sin tasas: estado vacío con «Registrar tasa» y la nota de la fuente automática', async () => {
    mockedGet.mockResolvedValue(AUTO);
    mockedList.mockResolvedValue([]);
    renderView();
    expect(await screen.findByText(copy.emptyTitle)).toBeInTheDocument();
    expect(screen.getByText(copy.ratesHint.AUTOMATIC)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: copy.register })).toBeInTheDocument();
  });

  it('enseña arriba la tasa de hoy del proveedor para las monedas de las sedes', async () => {
    mockedGet.mockResolvedValue(AUTO);
    mockedList.mockResolvedValue([]);
    renderView();
    const today = await screen.findByTestId('exchange-rate-today');
    expect(today).toHaveTextContent(todayRatesCopy.per('VES', 'USD'));
    expect(today).toHaveTextContent(fmt.number(36.5, { min: 0, max: 8 }));
    // Solo las monedas en las que cobran las sedes, no la lista entera del proveedor.
    expect(today).not.toHaveTextContent('EUR');
    expect(screen.getByText(todayRatesCopy.automatic(fmt.civilDate('2026-10-30')))).toBeInTheDocument();
    expect(mockedRates).toHaveBeenCalledWith('tok', '2026-10-30');
  });

  it('con la fuente automática «Registrar tasa» no es la acción primaria', async () => {
    mockedGet.mockResolvedValue(AUTO);
    mockedList.mockResolvedValue([ves]);
    renderView();
    const button = await screen.findByRole('button', { name: copy.register });
    expect(button.className).not.toMatch(/bg-primary\b/);
  });

  it('si el proveedor aún no dio la tasa de hoy, lo dice y deja volver a mirar', async () => {
    mockedGet.mockResolvedValue(AUTO);
    mockedList.mockResolvedValue([]);
    mockedRates
      .mockRejectedValueOnce(new ApiError(503, 'x', { code: 'EXCHANGE_RATE_UNAVAILABLE' }))
      .mockResolvedValueOnce({
        base: 'USD',
        source: 'AUTOMATIC',
        rates: { VES: 36.5 },
        rateDate: '2026-10-30',
      });
    const user = setupUser();
    renderView();
    expect(await screen.findByText(todayRatesCopy.unavailableTitle)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: todayRatesCopy.retry }));
    expect(await screen.findByTestId('exchange-rate-today')).toHaveTextContent(fmt.number(36.5, { min: 0, max: 8 }));
  });

  it('con la fuente manual y sin tasa de hoy de una moneda, lo dice', async () => {
    mockedGet.mockResolvedValue(MANUAL);
    mockedList.mockResolvedValue([ves]);
    mockedRates.mockImplementation((_token, date) =>
      Promise.resolve({
        base: 'USD',
        source: 'MANUAL',
        rates: {},
        rateDate: date,
      }),
    );
    renderView();
    expect(await screen.findByTestId('exchange-rate-today')).toHaveTextContent(todayRatesCopy.missing);
    expect(screen.getByText(todayRatesCopy.missingManual)).toBeInTheDocument();
  });

  it('si todas las sedes cobran en la moneda de referencia, no hay nada que convertir', async () => {
    mockedGet.mockResolvedValue(AUTO);
    mockedList.mockResolvedValue([]);
    mockedLocations.mockResolvedValue([sede('USD')]);
    renderView();
    expect(await screen.findByText(todayRatesCopy.noCurrencies('USD'))).toBeInTheDocument();
  });

  it('lista las últimas tasas con fecha, moneda, tasa y autor en el formato de la sede', async () => {
    mockedGet.mockResolvedValue(MANUAL);
    mockedList.mockResolvedValue([ves]);
    renderView();
    const table = await screen.findByRole('table', { name: copy.dayList(fmt.civilDate('2026-10-29')) });
    const row = within(table).getAllByRole('row')[1];
    // DX-586: la lista va por día; cada fila dice desde qué hora rige.
    expect(screen.getByRole('heading', { level: 3, name: fmt.civilDate('2026-10-29') })).toBeInTheDocument();
    expect(row).toHaveTextContent(copy.fromDayStart);
    expect(row).toHaveTextContent('VES');
    expect(row).toHaveTextContent(fmt.number(36.12345678, { min: 0, max: 8 }));
    expect(row).toHaveTextContent('Dra. Admin');
    expect(screen.queryByText(copy.ratesHint.AUTOMATIC)).not.toBeInTheDocument();
    // La fuente manual dice desde qué día rige, en el formato de la sede.
    expect(screen.getByTestId('exchange-rate-source')).toHaveTextContent(
      copy.manualSince(fmt.civilDate('2026-10-30')),
    );
  });

  it('cambia la fuente a manual en un modal accesible', async () => {
    const onRatesChanged = jest.fn();
    window.addEventListener(EXCHANGE_RATES_CHANGED_EVENT, onRatesChanged);
    afterTest(() => window.removeEventListener(EXCHANGE_RATES_CHANGED_EVENT, onRatesChanged));
    mockedGet.mockResolvedValue(AUTO);
    mockedList.mockResolvedValue([]);
    mockedSave.mockResolvedValue(MANUAL);
    const user = setupUser();
    renderView();
    await user.click(await screen.findByRole('button', { name: copy.change }));
    const dialog = await screen.findByRole('dialog', { name: copy.sourceDialogTitle });
    expect(within(dialog).getByRole('radio', { name: /Automática/ })).toBeChecked();
    await user.click(within(dialog).getByRole('radio', { name: /Manual/ }));
    await user.click(within(dialog).getByRole('button', { name: copy.save }));
    await waitFor(() => expect(mockedSave).toHaveBeenCalledWith('tok', 'MANUAL'));
    // DX-584: el menú relee la tasa al momento.
    await waitFor(() => expect(onRatesChanged).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('exchange-rate-source')).toHaveTextContent(
      copy.manualSince(fmt.civilDate('2026-10-30')),
    );
    expect(screen.getByText(copy.sourceSaved)).toBeInTheDocument();
  });

  // DX-585: tercera fuente, la tasa oficial del BCV.
  describe('fuente BCV oficial (DX-585)', () => {
    const BCV = { ...AUTO, source: 'BCV' } as const;
    const bcvRates = (valueDate: string | null) =>
      mockedRates.mockImplementation((_token, date) =>
        Promise.resolve({
          base: 'USD',
          source: 'BCV',
          rates: (valueDate ? { VES: 918.7662, EUR: 0.90860842 } : {}) as Record<string, number>,
          rateDate: date,
          bcv: valueDate ? { valueDate, fetchedAt: '2026-10-29T21:00:00.000Z' } : null,
        }),
      );

    it('el diálogo ofrece las tres fuentes, con la explicación del BCV, y guarda BCV', async () => {
      const onRatesChanged = jest.fn();
      window.addEventListener(EXCHANGE_RATES_CHANGED_EVENT, onRatesChanged);
      afterTest(() => window.removeEventListener(EXCHANGE_RATES_CHANGED_EVENT, onRatesChanged));
      mockedGet.mockResolvedValue(AUTO);
      mockedList.mockResolvedValue([]);
      mockedSave.mockResolvedValue(BCV);
      const user = setupUser();
      renderView();
      await user.click(await screen.findByRole('button', { name: copy.change }));
      const dialog = await screen.findByRole('dialog', { name: copy.sourceDialogTitle });
      const radios = within(dialog).getAllByRole('radio');
      expect(radios).toHaveLength(3);
      const bcv = within(dialog).getByRole('radio', { name: /^BCV oficial/ });
      expect(within(dialog).getByText(copy.sourceHints.BCV)).toBeInTheDocument();
      expect(copy.sourceHints.BCV).toMatch(/tasa oficial del BCV/);
      expect(copy.sourceHints.BCV).toMatch(/fecha valor/);
      expect(copy.sourceHints.BCV).toMatch(/resto de monedas, con la automática/);
      await user.click(bcv);
      await user.click(within(dialog).getByRole('button', { name: copy.save }));
      await waitFor(() => expect(mockedSave).toHaveBeenCalledWith('tok', 'BCV'));
      await waitFor(() => expect(onRatesChanged).toHaveBeenCalledTimes(1));
      expect(await screen.findByTestId('exchange-rate-source')).toHaveTextContent('BCV oficial');
      expect(screen.getByText(copy.ratesHint.BCV)).toBeInTheDocument();
    });

    it('«Tasa de hoy» dice que VES y EUR salen del BCV con su fecha valor', async () => {
      mockedGet.mockResolvedValue(BCV);
      mockedList.mockResolvedValue([]);
      bcvRates('2026-10-29');
      renderView();
      expect(await screen.findByTestId('exchange-rate-today')).toHaveTextContent(fmt.number(918.7662, { min: 0, max: 8 }));
      expect(
        screen.getByText(todayRatesCopy.bcv(fmt.civilDate('2026-10-30'), fmt.civilDate('2026-10-29'))),
      ).toBeInTheDocument();
      expect(todayRatesCopy.bcv('30/10/2026', '29/10/2026')).toContain('BCV (fecha valor 29/10/2026)');
      expect(screen.queryByText(todayRatesCopy.missingBcv)).not.toBeInTheDocument();
      // Solo las monedas de las sedes: con VES la API no consulta al proveedor.
      expect(mockedRates).toHaveBeenCalledWith('tok', '2026-10-30', ['VES']);
    });

    it('sin tasa del BCV que rija hoy, lo dice sin inventar otra', async () => {
      mockedGet.mockResolvedValue(BCV);
      mockedList.mockResolvedValue([]);
      bcvRates(null);
      renderView();
      expect(await screen.findByTestId('exchange-rate-today')).toHaveTextContent(todayRatesCopy.missing);
      expect(screen.getByText(todayRatesCopy.missingBcv)).toBeInTheDocument();
      expect(screen.getByText(todayRatesCopy.bcv(fmt.civilDate('2026-10-30'), null))).toBeInTheDocument();
    });

    it('registrar una tasa manual con BCV avisa de que no se usa', async () => {
      mockedGet.mockResolvedValue(BCV);
      mockedList.mockResolvedValue([]);
      bcvRates('2026-10-29');
      const user = setupUser();
      renderView();
      await user.click(await screen.findByRole('button', { name: copy.register }));
      const dialog = await screen.findByRole('dialog', { name: rateFormCopy.title });
      expect(within(dialog).getByText(rateFormCopy.bcvNote)).toBeInTheDocument();
      expect(within(dialog).queryByText(rateFormCopy.automaticNote)).not.toBeInTheDocument();
    });

    it('cada fuente tiene etiqueta, explicación y nota de tasas manuales', () => {
      for (const map of [copy.sourceLabels, copy.sourceHints, copy.ratesHint]) {
        expect(Object.keys(map).sort()).toEqual(['AUTOMATIC', 'BCV', 'MANUAL']);
      }
    });
  });

  // DX-384: hasta cuántos días puede tener la última tasa registrada.
  describe('plazo de la última tasa registrada (DX-384)', () => {
    const maxAge = copy.maxAge;
    const openModal = async (user: ReturnType<typeof setupUser>) => {
      await user.click(await screen.findByRole('button', { name: maxAge.changeLabel }));
      return screen.findByRole('dialog', { name: maxAge.dialogTitle });
    };

    it('enseña el plazo vigente y 3 días por defecto', async () => {
      mockedGet.mockResolvedValue(MANUAL);
      mockedList.mockResolvedValue([]);
      renderView();
      expect(await screen.findByTestId('exchange-rate-max-age')).toHaveTextContent(maxAge.value(3));
      expect(maxAge.value(3)).toBe('Usar la última tasa registrada hasta 3 días');
      expect(maxAge.value(1)).toBe('Usar la última tasa registrada hasta 1 día');
      expect(maxAge.value(0)).toBe('Usar solo la tasa del mismo día');
    });

    it('el campo se llama «hasta N días» y explica que 0 es solo la tasa del mismo día', async () => {
      mockedGet.mockResolvedValue(MANUAL);
      mockedList.mockResolvedValue([]);
      const user = setupUser();
      renderView();
      const dialog = await openModal(user);
      const field = within(dialog).getByLabelText(maxAge.field);
      expect(field).toHaveValue('3');
      expect(within(dialog).getByText('0 = solo la tasa del mismo día')).toBeInTheDocument();
      expect(field).toHaveAccessibleDescription('0 = solo la tasa del mismo día');
    });

    it('guarda el nuevo plazo, lo enseña y avisa; solo manda el plazo, no la fuente', async () => {
      mockedGet.mockResolvedValue(MANUAL);
      mockedList.mockResolvedValue([]);
      mockedSaveMaxAge.mockResolvedValue({
        ...MANUAL,
        manualRateMaxAgeDays: 0,
      });
      const user = setupUser();
      renderView();
      const dialog = await openModal(user);
      const field = within(dialog).getByLabelText(maxAge.field);
      await user.clear(field);
      await user.type(field, '0');
      await user.click(within(dialog).getByRole('button', { name: copy.save }));
      await waitFor(() => expect(mockedSaveMaxAge).toHaveBeenCalledWith('tok', 0));
      expect(mockedSave).not.toHaveBeenCalled();
      expect(await screen.findByTestId('exchange-rate-max-age')).toHaveTextContent(maxAge.value(0));
      expect(screen.getByText(maxAge.saved)).toBeInTheDocument();
    });

    it.each(['31', '-1', '1,5', 'tres', ''])(
      'un plazo %p da el error en español junto al campo y no llama a la API',
      async (bad) => {
        mockedGet.mockResolvedValue(MANUAL);
        mockedList.mockResolvedValue([]);
        const user = setupUser();
        renderView();
        const dialog = await openModal(user);
        const field = within(dialog).getByLabelText(maxAge.field);
        await user.clear(field);
        if (bad) await user.type(field, bad);
        await user.click(within(dialog).getByRole('button', { name: copy.save }));
        const error = await within(dialog).findByText(/Escribe/);
        expect(error.textContent).toMatch(/entero de días entre 0 y 30|cuántos días/);
        expect(field).toHaveAttribute('aria-invalid', 'true');
        expect(field).toHaveAccessibleDescription(error.textContent ?? '');
        expect(mockedSaveMaxAge).not.toHaveBeenCalled();
      },
    );

    it('el 400 de la API va junto al campo, no arriba', async () => {
      mockedGet.mockResolvedValue(MANUAL);
      mockedList.mockResolvedValue([]);
      mockedSaveMaxAge.mockRejectedValue(new ApiError(400, 'El plazo tiene que estar entre 0 y 30 días.'));
      const user = setupUser();
      renderView();
      const dialog = await openModal(user);
      const field = within(dialog).getByLabelText(maxAge.field);
      await user.clear(field);
      await user.type(field, '7');
      await user.click(within(dialog).getByRole('button', { name: copy.save }));
      expect(await within(dialog).findByText('El plazo tiene que estar entre 0 y 30 días.')).toBeInTheDocument();
      expect(field).toHaveAttribute('aria-invalid', 'true');
    });

    it('otro fallo se dice arriba del modal sin tocar el campo', async () => {
      mockedGet.mockResolvedValue(MANUAL);
      mockedList.mockResolvedValue([]);
      mockedSaveMaxAge.mockRejectedValue(new ApiError(500, 'boom'));
      const user = setupUser();
      renderView();
      const dialog = await openModal(user);
      const field = within(dialog).getByLabelText(maxAge.field);
      await user.clear(field);
      await user.type(field, '7');
      await user.click(within(dialog).getByRole('button', { name: copy.save }));
      expect(await within(dialog).findByText(maxAge.saveError)).toBeInTheDocument();
      expect(field).not.toHaveAttribute('aria-invalid');
    });

    it('sin cambiar el valor, cierra sin llamar a la API', async () => {
      mockedGet.mockResolvedValue(MANUAL);
      mockedList.mockResolvedValue([]);
      const user = setupUser();
      renderView();
      const dialog = await openModal(user);
      await user.click(within(dialog).getByRole('button', { name: copy.save }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(mockedSaveMaxAge).not.toHaveBeenCalled();
    });

    it('sin permiso no hay plazo que cambiar ni llamada a la API', () => {
      renderView(false);
      expect(screen.queryByTestId('exchange-rate-max-age')).not.toBeInTheDocument();
      expect(mockedGet).not.toHaveBeenCalled();
    });
  });

  it('registra la tasa del día: hoy de la sede por defecto y como máximo, coma decimal y sin la moneda base', async () => {
    const onRatesChanged = jest.fn();
    window.addEventListener(EXCHANGE_RATES_CHANGED_EVENT, onRatesChanged);
    afterTest(() => window.removeEventListener(EXCHANGE_RATES_CHANGED_EVENT, onRatesChanged));
    mockedGet.mockResolvedValue(MANUAL);
    mockedList.mockResolvedValue([]);
    mockedRegister.mockResolvedValue({ ...ves, id: 'r-new', date: '2026-10-30', rate: 36.5 });
    const user = setupUser();
    renderView();
    await user.click(await screen.findByRole('button', { name: copy.register }));
    const dialog = await screen.findByRole('dialog', { name: rateFormCopy.title });
    expect(readDate(dialog)).toBe('2026-10-30');
    // Hoy de la sede es el máximo: un día futuro no se envía.
    await typeDate(user, dialog, '31102026');
    await user.click(within(dialog).getByRole('button', { name: rateFormCopy.submit }));
    expect(await within(dialog).findByText(rateFormCopy.dateFuture)).toBeInTheDocument();
    // DX-381: marcado como inválido y descrito por el error, sin burbuja nativa (el form es noValidate) y sin llamar a la API.
    const group = dateGroup(dialog);
    expect(group).toHaveAttribute('data-invalid', 'true');
    expect(group.getAttribute('aria-describedby')).toContain('manual-rate-form-date-error');
    expect(document.getElementById('manual-rate-form-date-error')).toHaveTextContent(rateFormCopy.dateFuture);
    expect(dialog.querySelector('form')).toHaveAttribute('novalidate');
    expect(mockedRegister).not.toHaveBeenCalled();
    await typeDate(user, dialog, '30102026');
    const select = within(dialog).getByLabelText(rateFormCopy.currency);
    await waitFor(() => expect(within(select).getByRole('option', { name: /Bolívar/ })).toBeInTheDocument());
    // La moneda base (la da la API) no se ofrece.
    expect(within(select).queryByRole('option', { name: /Dólar/ })).not.toBeInTheDocument();
    await user.selectOptions(select, 'VES');
    await user.type(within(dialog).getByLabelText(rateLabel), '36,5');
    await user.click(within(dialog).getByRole('button', { name: rateFormCopy.submit }));
    await waitFor(() =>
      expect(mockedRegister).toHaveBeenCalledWith('tok', { date: '2026-10-30', currency: 'VES', rate: 36.5 }),
    );
    expect(await screen.findByRole('table', { name: copy.dayList(fmt.civilDate('2026-10-30')) })).toBeInTheDocument();
    expect(screen.getByText(copy.rateSaved('VES'))).toBeInTheDocument();
    // DX-584: el menú relee la tasa al momento.
    expect(onRatesChanged).toHaveBeenCalledTimes(1);
  });

  it('valida en el modal antes de enviar: moneda y tasa', async () => {
    mockedGet.mockResolvedValue(MANUAL);
    mockedList.mockResolvedValue([]);
    const user = setupUser();
    renderView();
    await user.click(await screen.findByRole('button', { name: copy.register }));
    const dialog = await screen.findByRole('dialog', { name: rateFormCopy.title });
    await user.type(within(dialog).getByLabelText(rateLabel), '0');
    await user.click(within(dialog).getByRole('button', { name: rateFormCopy.submit }));
    expect(await within(dialog).findByText(rateFormCopy.currencyMissing)).toBeInTheDocument();
    expect(within(dialog).getByText(RATE_INPUT_COPY.notPositive)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(rateLabel)).toHaveAttribute('aria-invalid', 'true');
    expect(mockedRegister).not.toHaveBeenCalled();
  });

  it('un 400 de la API con `field` va junto a su campo', async () => {
    mockedGet.mockResolvedValue(MANUAL);
    mockedList.mockResolvedValue([]);
    const tooBig = 'La tasa tiene que ser un número mayor que 0, con hasta 8 decimales y menos de 10.000.000.';
    mockedRegister.mockRejectedValue(new ApiError(400, tooBig, { field: 'rate' }));
    const user = setupUser();
    renderView();
    await user.click(await screen.findByRole('button', { name: copy.register }));
    const dialog = await screen.findByRole('dialog', { name: rateFormCopy.title });
    const select = within(dialog).getByLabelText(rateFormCopy.currency);
    await waitFor(() => expect(within(select).getByRole('option', { name: /Bolívar/ })).toBeInTheDocument());
    await user.selectOptions(select, 'VES');
    await user.type(within(dialog).getByLabelText(rateLabel), '1');
    await user.click(within(dialog).getByRole('button', { name: rateFormCopy.submit }));
    expect(await within(dialog).findByText(tooBig)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(rateLabel)).toHaveAttribute('aria-invalid', 'true');
  });

  describe('varias tasas el mismo día (DX-586)', () => {
    const morning: ManualExchangeRate = {
      ...ves,
      id: 'r-ves-am',
      date: '2026-10-30',
      rate: 36.5,
      effectiveFrom: '2026-10-30T04:00:00.000Z',
      inUse: true,
    };
    const afternoon: ManualExchangeRate = {
      ...morning,
      id: 'r-ves-pm',
      rate: 37.25,
      // 14:30 en Caracas (UTC−4).
      effectiveFrom: '2026-10-30T18:30:00.000Z',
      inUse: false,
    };

    it('la lista va por día, la más reciente arriba, y cada fila dice desde qué hora rige', async () => {
      mockedGet.mockResolvedValue(MANUAL);
      mockedList.mockResolvedValue([morning, ves, afternoon]);
      renderView();
      const days = await screen.findAllByTestId('manual-rates-day');
      expect(days).toHaveLength(2);
      expect(within(days[0]).getByRole('heading', { level: 3 })).toHaveTextContent(fmt.civilDate('2026-10-30'));
      expect(within(days[1]).getByRole('heading', { level: 3 })).toHaveTextContent(fmt.civilDate('2026-10-29'));
      const today = within(days[0]).getByRole('table', { name: copy.dayList(fmt.civilDate('2026-10-30')) });
      const rows = within(today).getAllByRole('row').slice(1);
      expect(rows).toHaveLength(2);
      const time = fmt.time(new Date(afternoon.effectiveFrom), 'America/Caracas');
      expect(rows[0]).toHaveTextContent(copy.fromTime(time));
      expect(rows[0]).toHaveTextContent(fmt.number(37.25, { min: 0, max: 8 }));
      expect(rows[1]).toHaveTextContent(copy.fromDayStart);
      // La de la tarde (sin usar) se corrige; su nombre lleva la hora para no confundirla con la de la mañana.
      expect(
        within(today).getByRole('button', {
          name: `Acciones de ${copy.rowLabel('VES', fmt.civilDate('2026-10-30'), time)}`,
        }),
      ).toBeInTheDocument();
    });

    it('registra una tasa «desde las 14:30» de un día: manda el instante con zona', async () => {
      mockedGet.mockResolvedValue(MANUAL);
      mockedList.mockResolvedValue([morning]);
      mockedRegister.mockResolvedValue({ ...afternoon, date: '2026-10-29', effectiveFrom: '2026-10-29T18:30:00.000Z' });
      const user = setupUser();
      renderView();
      await user.click(await screen.findByRole('button', { name: copy.register }));
      const dialog = await screen.findByRole('dialog', { name: rateFormCopy.title });
      await typeDate(user, dialog, '29102026');
      await typeTime(user, rateFormCopy.effectiveFrom, '14:30', dialog);
      expect(within(dialog).getByText(rateFormCopy.effectiveFromHint)).toBeInTheDocument();
      const select = within(dialog).getByLabelText(rateFormCopy.currency);
      await waitFor(() => expect(within(select).getByRole('option', { name: /Bolívar/ })).toBeInTheDocument());
      await user.selectOptions(select, 'VES');
      await user.type(within(dialog).getByLabelText(rateLabel), '37,25');
      await user.click(within(dialog).getByRole('button', { name: rateFormCopy.submit }));
      await waitFor(() =>
        expect(mockedRegister).toHaveBeenCalledWith('tok', {
          date: '2026-10-29',
          currency: 'VES',
          rate: 37.25,
          effectiveFrom: '2026-10-29T18:30:00.000Z',
        }),
      );
      expect(await screen.findByText(copy.rateSaved('VES'))).toBeInTheDocument();
    });

    it('una hora de hoy que aún no llega se marca en el campo, sin llamar a la API', async () => {
      // Hoy en la sede (mock) es el 30/10/2026; son las 10:00 en Caracas.
      jest.useFakeTimers({ now: new Date('2026-10-30T14:00:00.000Z'), advanceTimers: true });
      try {
        mockedGet.mockResolvedValue(MANUAL);
        mockedList.mockResolvedValue([morning]);
        const user = setupUser();
        renderView();
        await user.click(await screen.findByRole('button', { name: copy.register }));
        const dialog = await screen.findByRole('dialog', { name: rateFormCopy.title });
        await typeTime(user, rateFormCopy.effectiveFrom, '11:00', dialog);
        const select = within(dialog).getByLabelText(rateFormCopy.currency);
        await waitFor(() => expect(within(select).getByRole('option', { name: /Bolívar/ })).toBeInTheDocument());
        await user.selectOptions(select, 'VES');
        await user.type(within(dialog).getByLabelText(rateLabel), '37');
        await user.click(within(dialog).getByRole('button', { name: rateFormCopy.submit }));
        expect(await within(dialog).findByText(rateFormCopy.effectiveFromFuture)).toBeInTheDocument();
        expect(mockedRegister).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('un 400 de la API sobre la hora va junto al campo', async () => {
      mockedGet.mockResolvedValue(MANUAL);
      mockedList.mockResolvedValue([]);
      const sameDay = 'La hora desde la que rige la tasa tiene que ser del mismo día de la tasa en la sede.';
      mockedRegister.mockRejectedValue(new ApiError(400, sameDay, { field: 'effectiveFrom', messages: [sameDay] }));
      const user = setupUser();
      renderView();
      await user.click(await screen.findByRole('button', { name: copy.register }));
      const dialog = await screen.findByRole('dialog', { name: rateFormCopy.title });
      const select = within(dialog).getByLabelText(rateFormCopy.currency);
      await waitFor(() => expect(within(select).getByRole('option', { name: /Bolívar/ })).toBeInTheDocument());
      await user.selectOptions(select, 'VES');
      await user.type(within(dialog).getByLabelText(rateLabel), '37');
      await user.click(within(dialog).getByRole('button', { name: rateFormCopy.submit }));
      expect(await within(dialog).findByText(sameDay)).toBeInTheDocument();
      expect(document.getElementById('manual-rate-form-effectiveFrom-error')).toHaveTextContent(sameDay);
    });

    it('«Registrar tasa» del menú (#registrar-tasa) abre el formulario al cargar y limpia el ancla', async () => {
      window.history.replaceState(null, '', '/settings/tasa-de-cambio#registrar-tasa');
      mockedGet.mockResolvedValue(MANUAL);
      mockedList.mockResolvedValue([morning]);
      renderView();
      expect(await screen.findByRole('dialog', { name: rateFormCopy.title })).toBeInTheDocument();
      expect(window.location.hash).toBe('');
    });
  });

  it('un 409 (ya hay tasa ese día) se enseña arriba del modal con el texto de la API', async () => {
    mockedGet.mockResolvedValue(MANUAL);
    mockedList.mockResolvedValue([]);
    const conflict = 'Ya hay una tasa registrada para esa moneda en ese día. Si ningún abono la usó, corrígela en la lista.';
    mockedRegister.mockRejectedValue(new ApiError(409, conflict));
    const user = setupUser();
    renderView();
    await user.click(await screen.findByRole('button', { name: copy.register }));
    const dialog = await screen.findByRole('dialog', { name: rateFormCopy.title });
    const select = within(dialog).getByLabelText(rateFormCopy.currency);
    await waitFor(() => expect(within(select).getByRole('option', { name: /Bolívar/ })).toBeInTheDocument());
    await user.selectOptions(select, 'VES');
    await user.type(within(dialog).getByLabelText(rateLabel), '40');
    await user.click(within(dialog).getByRole('button', { name: rateFormCopy.submit }));
    expect(await within(dialog).findByText(conflict)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: rateFormCopy.title })).toBeInTheDocument();
  });

  // DX-375: una tasa que ningún abono usó se corrige; una usada lo dice y no
  // ofrece corregirla (la API respondería 409).
  it('una tasa usada por abonos lo dice y no se puede corregir; una sin usar sí', async () => {
    mockedGet.mockResolvedValue(MANUAL);
    const eur: ManualExchangeRate = {
      ...ves,
      id: 'r-eur',
      currency: 'EUR',
      rate: 0.91,
      inUse: true,
    };
    mockedList.mockResolvedValue([eur, ves]);
    renderView();
    const table = await screen.findByRole('table', { name: copy.dayList(fmt.civilDate('2026-10-29')) });
    const [, eurRow, vesRow] = within(table).getAllByRole('row');
    expect(eurRow).toHaveTextContent(copy.inUse);
    expect(within(eurRow).queryByRole('button')).not.toBeInTheDocument();
    expect(
      within(vesRow).getByRole('button', {
        name: `Acciones de ${copy.rowLabel('VES', fmt.civilDate('2026-10-29'))}`,
      }),
    ).toBeInTheDocument();
  });

  it('corrige una tasa sin usar en un modal con el día y la moneda fijos', async () => {
    mockedGet.mockResolvedValue(MANUAL);
    mockedList.mockResolvedValue([ves]);
    mockedCorrect.mockResolvedValue({ ...ves, rate: 36.75 });
    const user = setupUser();
    renderView();
    await user.click(
      await screen.findByRole('button', {
        name: `Acciones de ${copy.rowLabel('VES', fmt.civilDate('2026-10-29'))}`,
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: copy.correct }));
    const dialog = await screen.findByRole('dialog', {
      name: correctRateCopy.title('VES', fmt.civilDate('2026-10-29')),
    });
    const input = within(dialog).getByLabelText(rateLabel);
    await user.clear(input);
    await user.type(input, '36,75');
    await user.click(within(dialog).getByRole('button', { name: correctRateCopy.submit }));
    await waitFor(() => expect(mockedCorrect).toHaveBeenCalledWith('tok', 'r-ves', 36.75));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const table = screen.getByRole('table', { name: copy.dayList(fmt.civilDate('2026-10-29')) });
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent(fmt.number(36.75, { min: 0, max: 8 }));
    expect(screen.getByText(copy.rateCorrected('VES'))).toBeInTheDocument();
  });

  it('si un abono la usó entretanto, el 409 se enseña arriba del modal', async () => {
    mockedGet.mockResolvedValue(MANUAL);
    mockedList.mockResolvedValue([ves]);
    const inUse =
      'Esta tasa ya la usa al menos un abono y no se puede cambiar: el saldo de esos abonos se calculó con ella.';
    mockedCorrect.mockRejectedValue(new ApiError(409, inUse));
    const user = setupUser();
    renderView();
    await user.click(
      await screen.findByRole('button', {
        name: `Acciones de ${copy.rowLabel('VES', fmt.civilDate('2026-10-29'))}`,
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: copy.correct }));
    const dialog = await screen.findByRole('dialog');
    await user.clear(within(dialog).getByLabelText(rateLabel));
    await user.type(within(dialog).getByLabelText(rateLabel), '37');
    await user.click(within(dialog).getByRole('button', { name: correctRateCopy.submit }));
    expect(await within(dialog).findByText(inUse)).toBeInTheDocument();
  });

  // Revisión DX-375: tras el 409 la lista deja de ofrecer «Corregir» en esa
  // fila (al cerrar el modal no se puede volver a intentar en vano).
  it('tras el 409 «en uso», la fila pasa a «Usada en abonos»', async () => {
    mockedGet.mockResolvedValue(MANUAL);
    mockedList.mockResolvedValue([ves]);
    const inUse = 'Esta tasa ya la usa al menos un abono y no se puede cambiar.';
    mockedCorrect.mockRejectedValue(new ApiError(409, inUse, { code: 'MANUAL_EXCHANGE_RATE_IN_USE' }));
    const user = setupUser();
    renderView();
    await user.click(
      await screen.findByRole('button', {
        name: `Acciones de ${copy.rowLabel('VES', fmt.civilDate('2026-10-29'))}`,
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: copy.correct }));
    const dialog = await screen.findByRole('dialog');
    await user.clear(within(dialog).getByLabelText(rateLabel));
    await user.type(within(dialog).getByLabelText(rateLabel), '37');
    await user.click(within(dialog).getByRole('button', { name: correctRateCopy.submit }));
    expect(await within(dialog).findByText(inUse)).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const table = screen.getByRole('table', { name: copy.dayList(fmt.civilDate('2026-10-29')) });
    const row = within(table).getAllByRole('row')[1];
    expect(row).toHaveTextContent(copy.inUse);
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
  });

  it('ningún texto de la pantalla nombra un país ni un banco central, salvo los de la fuente BCV', () => {
    const backup = rateFormCopy.backup;
    // DX-585: la fuente BCV la elige la clínica; solo sus textos nombran el banco y el país.
    const withoutBcv = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'BCV'));
    const { bcvNote, ...genericForm } = rateFormCopy;
    const { missingBcv, ...genericToday } = todayRatesCopy;
    expect(bcvNote).toMatch(/BCV/);
    expect(missingBcv).toMatch(/BCV/);
    expect(copy.sourceLabels.BCV).toBe('BCV oficial');
    const texts = JSON.stringify({
      exchangeRateCopy: {
        ...exchangeRateCopy,
        sourceLabels: withoutBcv(exchangeRateCopy.sourceLabels),
        sourceHints: withoutBcv(exchangeRateCopy.sourceHints),
        ratesHint: withoutBcv(exchangeRateCopy.ratesHint),
      },
      rateFormCopy: genericForm,
      RATE_INPUT_COPY,
      correctRateCopy,
      fns: [
        withoutBcv(copy.ratesHint),
        genericToday,
        todayRatesCopy.automatic('30/10/2026'),
        todayRatesCopy.noCurrencies('USD'),
        copy.colRate('USD'),
        rateFormCopy.rateHint('USD'),
        copy.manualSince('30/10/2026'),
        backup.heading('30/10/2026'),
        backup.applies(1, 'VES'),
        backup.applies(3, 'VES'),
        backup.none('VES'),
        backup.otherMissing(1, ['EUR']),
        backup.otherMissing(2, ['EUR', 'GBP']),
        backup.onlyOther(1, 'VES', ['EUR']),
        backup.onlyOther(2, 'VES', ['EUR']),
      ],
    });
    expect(texts).not.toMatch(/venezuela|colom[b]ia|españa|méxico|banco central|bcv|estadounidense/i);
  });
});

// DX-402: la tasa manual de un día anterior a «manual desde» sirve de respaldo
// a los abonos de ese día que siguen sin tasa. El formulario lo dice, con
// cuántos abonos la tomarán, o avisa de que no se usará.
describe('Registrar una tasa de un día anterior a «manual desde» (DX-402)', () => {
  const backup = rateFormCopy.backup;
  const SINCE = fmt.civilDate('2026-10-30');

  async function openForm(settings: typeof MANUAL | typeof AUTO = MANUAL) {
    mockedGet.mockResolvedValue(settings);
    mockedList.mockResolvedValue([]);
    const user = setupUser();
    renderView();
    await user.click(await screen.findByRole('button', { name: copy.register }));
    const dialog = await screen.findByRole('dialog', { name: rateFormCopy.title });
    const select = within(dialog).getByLabelText(rateFormCopy.currency);
    await waitFor(() => expect(within(select).getByRole('option', { name: /Bolívar/ })).toBeInTheDocument());
    return { user, dialog, select };
  }

  it('el día de inicio o posterior no lleva aviso ni pide nada', async () => {
    const { user, dialog, select } = await openForm();
    await user.selectOptions(select, 'VES');
    expect(within(dialog).queryByText(backup.heading(SINCE))).not.toBeInTheDocument();
    expect(mockedDay).not.toHaveBeenCalled();
  });

  it('con un día anterior y sin moneda explica la regla y pide la moneda', async () => {
    const { user, dialog } = await openForm();
    await typeDate(user, dialog, '28102026');
    const notice = within(dialog).getByTestId('manual-rate-backup-notice');
    expect(notice).toHaveTextContent(backup.heading(SINCE));
    expect(notice).toHaveTextContent(backup.pickCurrency);
    expect(mockedDay).not.toHaveBeenCalled();
  });

  it('dice a cuántos abonos sin tasa de ese día se aplicará', async () => {
    mockedDay.mockResolvedValue({ date: '2026-10-28', currency: 'VES', count: 2, providerRateSaved: false, otherRatesMissing: NO_OTHER });
    const { user, dialog, select } = await openForm();
    await typeDate(user, dialog, '28102026');
    await user.selectOptions(select, 'VES');
    const notice = within(dialog).getByTestId('manual-rate-backup-notice');
    expect(notice).toHaveAttribute('role', 'status');
    await waitFor(() => expect(notice).toHaveTextContent(backup.applies(2, 'VES')));
    expect(notice).toHaveTextContent(backup.heading(SINCE));
    expect(mockedDay).toHaveBeenLastCalledWith('tok', '2026-10-28', 'VES');
  });

  // DX-442 (FE-095): la fecha se teclea por segmentos. La consulta espera
  // 300 ms tras el último cambio (una por fecha completa, no una por tecla) y
  // no se hace con un año anterior a 1900.
  it('consulta una sola vez, 300 ms después del último cambio de fecha', async () => {
    jest.useFakeTimers();
    try {
      mockedDay.mockResolvedValue({ date: '2026-10-28', currency: 'VES', count: 1, providerRateSaved: false, otherRatesMissing: NO_OTHER });
      mockedGet.mockResolvedValue(MANUAL);
      mockedList.mockResolvedValue([]);
      const user = userEvent.setup({ pointerEventsCheck: 0, advanceTimers: jest.advanceTimersByTime });
      renderView();
      await user.click(await screen.findByRole('button', { name: copy.register }));
      const dialog = await screen.findByRole('dialog', { name: rateFormCopy.title });
      const select = within(dialog).getByLabelText(rateFormCopy.currency);
      await waitFor(() => expect(within(select).getByRole('option', { name: /Bolívar/ })).toBeInTheDocument());
      await user.selectOptions(select, 'VES');
      await typeDate(user, dialog, '28102026');
      // Aún no: el último cambio acaba de ocurrir.
      expect(mockedDay).not.toHaveBeenCalled();
      await act(async () => {
        jest.advanceTimersByTime(BACKUP_PREVIEW_DEBOUNCE_MS - 1);
      });
      expect(mockedDay).not.toHaveBeenCalled();
      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(mockedDay).toHaveBeenCalledTimes(1);
      expect(mockedDay).toHaveBeenLastCalledWith('tok', '2026-10-28', 'VES');
    } finally {
      jest.useRealTimers();
    }
  });

  it('un año anterior a 1900 ni se consulta', () => {
    expect(isQueryableBacklogDay('1899-12-31')).toBe(false);
    expect(isQueryableBacklogDay('0019-10-28')).toBe(false);
    expect(isQueryableBacklogDay('2026-10-2')).toBe(false);
    expect(isQueryableBacklogDay('1900-01-01')).toBe(true);
    expect(isQueryableBacklogDay('2026-10-28')).toBe(true);
  });

  it('sin abonos pendientes ese día, avisa de que la tasa no se usará', async () => {
    mockedDay.mockResolvedValue({ date: '2026-10-28', currency: 'VES', count: 0, providerRateSaved: false, otherRatesMissing: NO_OTHER });
    const { user, dialog, select } = await openForm();
    await typeDate(user, dialog, '28102026');
    await user.selectOptions(select, 'VES');
    await waitFor(() =>
      expect(within(dialog).getByTestId('manual-rate-backup-notice')).toHaveTextContent(backup.none('VES')),
    );
  });

  it('entre dos monedas sin la otra tasa del día, dice cuál falta además de a cuántos se aplicará', async () => {
    mockedDay.mockResolvedValue({
      date: '2026-10-28',
      currency: 'VES',
      count: 1,
      providerRateSaved: false,
      otherRatesMissing: { count: 2, currencies: ['GBP', 'EUR'] },
    });
    const { user, dialog, select } = await openForm();
    await typeDate(user, dialog, '28102026');
    await user.selectOptions(select, 'VES');
    const notice = within(dialog).getByTestId('manual-rate-backup-notice');
    await waitFor(() => expect(notice).toHaveTextContent(backup.applies(1, 'VES')));
    expect(notice).toHaveTextContent(backup.otherMissing(2, ['GBP', 'EUR']));
  });

  it('si todos sus abonos necesitan además otra tasa, avisa de que no se usará hasta registrarla', async () => {
    mockedDay.mockResolvedValue({
      date: '2026-10-28',
      currency: 'VES',
      count: 0,
      providerRateSaved: false,
      otherRatesMissing: { count: 1, currencies: ['EUR'] },
    });
    const { user, dialog, select } = await openForm();
    await typeDate(user, dialog, '28102026');
    await user.selectOptions(select, 'VES');
    const notice = within(dialog).getByTestId('manual-rate-backup-notice');
    await waitFor(() => expect(notice).toHaveTextContent(backup.onlyOther(1, 'VES', ['EUR'])));
    expect(notice).not.toHaveTextContent(backup.none('VES'));
  });

  it('si el proveedor ya tiene la tasa de ese día, avisa de que no se usará', async () => {
    mockedDay.mockResolvedValue({ date: '2026-10-28', currency: 'VES', count: 1, providerRateSaved: true, otherRatesMissing: NO_OTHER });
    const { user, dialog, select } = await openForm();
    await typeDate(user, dialog, '28102026');
    await user.selectOptions(select, 'VES');
    await waitFor(() =>
      expect(within(dialog).getByTestId('manual-rate-backup-notice')).toHaveTextContent(backup.provider),
    );
  });

  it('si no se puede comprobar, explica la regla sin prometer nada', async () => {
    mockedDay.mockRejectedValue(new ApiError(500, 'boom'));
    const { user, dialog, select } = await openForm();
    await typeDate(user, dialog, '28102026');
    await user.selectOptions(select, 'VES');
    await waitFor(() =>
      expect(within(dialog).getByTestId('manual-rate-backup-notice')).toHaveTextContent(backup.unknown),
    );
  });

  it('con la fuente automática dice que la tasa no se usa y no pide nada', async () => {
    const { user, dialog, select } = await openForm(AUTO);
    await typeDate(user, dialog, '28102026');
    await user.selectOptions(select, 'VES');
    expect(within(dialog).getByText(rateFormCopy.automaticNote)).toBeInTheDocument();
    expect(mockedDay).not.toHaveBeenCalled();
  });

  it('los textos de la fuente no prometen que la fuente nueva resuelva todo abono sin tasa', () => {
    expect(copy.sourceDialogDescription).not.toMatch(/la toman de la fuente nueva/);
    expect(copy.sourceDialogDescription).toMatch(/respaldo/);
    expect(copy.sourceHints.MANUAL).toMatch(/respaldo/);
    expect(copy.ratesHint.MANUAL).toMatch(/respaldo/);
  });
});
