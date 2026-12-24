import { moneyInputCopy } from '@/lib/format/money';
import { clearSessionStore } from '@/lib/session/session-store';
import { regionalFormat } from '@/lib/format/regional-format';
import { moneyWithCode } from '@/lib/format/sede-number';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { getPlanWarranties, registerRedo } from '@/lib/treatment-plans/plan-warranties-api';
import userEvent from '@testing-library/user-event';
import { TreatmentPlansTab } from './treatment-plans-tab';
import { acceptPlan, getPlanQuote, previewPartialAcceptance } from '@/lib/treatment-plans/plan-quote-api';
import { planQuoteFixture, SIGNED_ACCEPTANCE } from './plan-quote-fixture';
import { ApiError } from '@/lib/api/client';
import { Toaster } from '@/components/errors/toaster';
import {
  addItem,
  createPlan,
  getPlan,
  listPlans,
  removeItem,
  updateItem,
  updatePlan,
  type TreatmentPlanItem,
} from '@/lib/treatment-plans/treatment-plans-api';
import {
  getPlanBalance,
  listPayments,
  recordPayment,
  voidPayment,
  type Payment,
  type PlanBalance,
} from '@/lib/payments/payments-api';
import { listCatalogItems } from '@/lib/odontogram/catalog-api';
import { getPaymentReceipt } from '@/lib/payments/payment-receipts-api';
import { paymentReceiptFixture } from '@/lib/test/payment-receipt';
import { listCurrencies } from '@/lib/reference/currencies-api';
import { getPaymentPlan } from '@/lib/payment-plans/payment-plan-api';
import {
  BALANCE_WITHOUT_ALLOCATIONS,
  ITEM_WITHOUT_DISCOUNT,
  PAYMENT_IN_PLAN_CURRENCY,
  PLAN_WITHOUT_OPTIONS,
} from './plan-fixture';
import { withoutRateCopy } from '@/components/payments/without-rate-notice';
import { paymentRateCopy } from '@/lib/payments/payment-rate';
import { getPriceQuote, type PriceQuote } from '@/lib/patients/patient-agreement-api';
import { applyBulkDiscount, getDiscountPolicy } from '@/lib/discounts/discounts-api';
import { listStaff } from '@/lib/appointments/staff-api';
import { voidCancellationFee } from '@/lib/cancellations/cancellation-fee-api';
import { getPaymentAllocations, replacePaymentAllocations } from '@/lib/payments/payment-allocations-api';
import { presentPlan } from '@/lib/treatment-plans/plan-options-api';
import { listLocations } from '@/lib/locations/locations-api';
import { clinicLocation } from '@/lib/test/locations';
import { dateIn, dateTimeIn, STAMP_SEDES } from '@/lib/test/stamp';
import { getPlanVisits } from '@/lib/treatment-plans/plan-visits-api';
import { listNoteTemplates } from '@/lib/clinical-notes/note-templates-api';
import { createClinicalEntry } from '@/lib/patients/clinical-api';
import { NetworkError } from '@/lib/api/api-error';
import {
  dropAndRestoreNetwork,
  installMemoryDraftStore,
  resetConnectivityForTests,
  uninstallDraftStore,
} from '@/lib/test/draft-store';
import { prophylaxisTemplate, resinTemplate } from '@/components/clinical-notes/fixtures';

// NOTE: jest.mock's string literal is not alias-rewritten by the SWC
// transform (only real `import`/`require` specifiers are) — use a relative
// path here, matching odontogram-tab.test.tsx's / agenda-view.test.tsx's
// convention.
// DX-256: la disponibilidad de visitas es una lectura del hijo, aislada de los fallos del detalle.
jest.mock('../../lib/treatment-plans/plan-visits-api', () => ({
  getPlanVisits: jest.fn().mockResolvedValue({planId:'plan-1',items:[],visitIntervals:{},visits:[]}),
  updatePlanVisits: jest.fn(),
}));
// DX-417 (ronda 1, M-8): la aceptación parcial desde la ficha; por defecto, lo de verdad.
jest.mock('../../lib/treatment-plans/plan-quote-api', () => {
  const actual = jest.requireActual('../../lib/treatment-plans/plan-quote-api');
  return {
    ...actual,
    getPlanQuote: jest.fn(actual.getPlanQuote),
    previewPartialAcceptance: jest.fn(actual.previewPartialAcceptance),
    acceptPlan: jest.fn(actual.acceptPlan),
  };
});
jest.mock('../../lib/treatment-plans/treatment-plans-api', () => ({
  createPlan: jest.fn(),
  listPlans: jest.fn(),
  getPlan: jest.fn(),
  updatePlan: jest.fn(),
  addItem: jest.fn(),
  updateItem: jest.fn(),
  removeItem: jest.fn(),
}));
// DX-204: la política de descuentos. Por defecto no carga (como si fallara):
// el formulario no avisa y decide la API; los tests de descuento la resuelven.
// DX-217: garantías y retratamientos; por defecto, un plan sin ninguna.
jest.mock('../../lib/treatment-plans/plan-warranties-api', () => ({
  ...jest.requireActual('../../lib/treatment-plans/plan-warranties-api'),
  getPlanWarranties: jest.fn((_token: string, planId: string) => Promise.resolve({ planId, items: [], redos: [] })),
  registerRedo: jest.fn(),
}));
jest.mock('../../lib/discounts/discounts-api', () => ({
  getDiscountPolicy: jest.fn(),
  applyBulkDiscount: jest.fn(),
}));
// DX-105: el precio resuelto del paciente. Por defecto el de catálogo (sin
// convenio); los tests de convenio lo sustituyen.
jest.mock('../../lib/patients/patient-agreement-api', () => ({
  getPriceQuote: jest.fn(),
}));
// SEC-050: «Anular cargo» del ítem de un cargo por inasistencia.
jest.mock('../../lib/cancellations/cancellation-fee-api', () => ({
  ...jest.requireActual('../../lib/cancellations/cancellation-fee-api'),
  voidCancellationFee: jest.fn(),
}));
jest.mock('../../lib/payments/payments-api', () => ({
  getPlanBalance: jest.fn(),
  listPayments: jest.fn(),
  recordPayment: jest.fn(),
  voidPayment: jest.fn(),
}));
// DX-051: la imputación de un abono (modal «Imputar abono», solo ADMIN).
// Una sede en Caracas (fixture explícito): la fecha por defecto del abono es su «hoy».
jest.mock('../../lib/locations/locations-api', () => ({
  ...jest.requireActual('../../lib/locations/locations-api'),
  listLocations: jest.fn().mockResolvedValue([jest.requireActual('../../lib/test/locations').clinicLocation({ currency: 'VES' })]),
}));
jest.mock('../../lib/payments/payment-allocations-api', () => ({
  getPaymentAllocations: jest.fn(),
  replacePaymentAllocations: jest.fn(),
}));
// DX-040: presentar un plan (DX-051: tras hacerlo también se relee el saldo).
jest.mock('../../lib/treatment-plans/plan-options-api', () => ({
  ...jest.requireActual('../../lib/treatment-plans/plan-options-api'),
  presentPlan: jest.fn(),
}));
// DX-050: los profesionales que pueden figurar como quien realizó un ítem.
// DX-379 B: «Actualizar precios».
jest.mock('../../lib/treatment-plans/plan-repricing-api', () => ({
  ...jest.requireActual('../../lib/treatment-plans/plan-repricing-api'),
  previewRepricing: jest.fn(),
  applyRepricing: jest.fn(),
}));
// DX-455: «Nueva evolución» (el real) tras marcar hecho un procedimiento con plantilla.
jest.mock('../../lib/clinical-notes/note-templates-api', () => ({
  ...jest.requireActual('../../lib/clinical-notes/note-templates-api'),
  listNoteTemplates: jest.fn(() => Promise.resolve([])),
}));
jest.mock('../../lib/patients/clinical-api', () => ({
  ...jest.requireActual('../../lib/patients/clinical-api'),
  createClinicalEntry: jest.fn(),
  getClinicalEntrySigning: jest.fn(() =>
    Promise.resolve({ professionalLicense: 'RP-1', warnMissingProfessionalLicense: true, warnings: [] }),
  ),
}));
jest.mock('../../lib/appointments/staff-api', () => ({
  listStaff: jest.fn(),
}));
jest.mock('../../lib/odontogram/catalog-api', () => ({
  listCatalogItems: jest.fn(),
}));
// PaymentPlanSection (a child rendered whenever the balance loads) fetches
// its own payment plan — unmocked, it hits the real (unavailable) network
// and pollutes the DOM with its own error alert. Mock it to the normal
// "no active plan" (`null`) response so it renders its empty state instead.
jest.mock('../../lib/payment-plans/payment-plan-api', () => ({
  getPaymentPlan: jest.fn(),
  // DX-123: sin planes de cuotas cancelados.
  listCancelledPaymentPlans: jest.fn(() => Promise.resolve([])),
  createPaymentPlan: jest.fn(),
  deletePaymentPlan: jest.fn(),
}));
// CurrencySelect (Task 10, wired in this component per Task 11) fetches its
// own options via `listCurrencies` — mock it here so the abono-currency and
// new-plan-currency selects render deterministically.
jest.mock('../../lib/reference/currencies-api', () => ({
  listCurrencies: jest.fn(),
}));
// DX-376: la previsualización del cobro en otra moneda pide las tasas del día.
// DX-386: la fuente de la clínica (solo ADMIN) decide qué propone el aviso «sin tasa».
jest.mock('../../lib/exchange/exchange-settings-api', () => ({
  ...jest.requireActual('../../lib/exchange/exchange-settings-api'),
  getExchangeRateSettings: jest.fn().mockResolvedValue({ source: 'MANUAL', manualSince: '2026-10-01', baseCurrency: 'USD' }),
}));
jest.mock('../../lib/exchange/exchange-api', () => ({
  getExchangeRates: jest.fn().mockResolvedValue({ base: 'USD', source: 'MANUAL', rates: { VES: 4000 } }),
}));
// Recibo de caja (DX-136): el diálogo pide el recibo a la API.
// DX-377: medios de pago activos de la clínica (el formulario de abono).
jest.mock('../../lib/payments/payment-methods-api', () => ({
  ...jest.requireActual('../../lib/payments/payment-methods-api'),
  listPaymentMethods: jest.fn().mockResolvedValue([
    {
      id: 'pm-mobile',
      name: 'Pago móvil',
      kind: 'DIGITAL',
      active: true,
      requiresReference: true,
      legacyMethod: null,
      adjustments: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ]),
}));
jest.mock('../../lib/payments/payment-receipts-api', () => ({
  ...jest.requireActual('../../lib/payments/payment-receipts-api'),
  getPaymentReceipt: jest.fn(),
}));

const mockedCreatePlan = createPlan as jest.MockedFunction<typeof createPlan>;
const mockedListPlans = listPlans as jest.MockedFunction<typeof listPlans>;
const mockedGetPlan = getPlan as jest.MockedFunction<typeof getPlan>;
const mockedUpdatePlan = updatePlan as jest.MockedFunction<typeof updatePlan>;
const mockedAddItem = addItem as jest.MockedFunction<typeof addItem>;
const mockedUpdateItem = updateItem as jest.MockedFunction<typeof updateItem>;
const mockedRemoveItem = removeItem as jest.MockedFunction<typeof removeItem>;
const mockedListCatalogItems = listCatalogItems as jest.MockedFunction<typeof listCatalogItems>;
const mockedGetPlanBalance = getPlanBalance as jest.MockedFunction<typeof getPlanBalance>;
const mockedListPayments = listPayments as jest.MockedFunction<typeof listPayments>;
const mockedRecordPayment = recordPayment as jest.MockedFunction<typeof recordPayment>;

/** El texto de lo que describe un campo (`aria-describedby`): error y vista previa. */
function describedText(field: HTMLElement): string {
  return (field.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
}
const mockedVoidPayment = voidPayment as jest.MockedFunction<typeof voidPayment>;
const mockedGetReceipt = getPaymentReceipt as jest.MockedFunction<typeof getPaymentReceipt>;
const mockedListCurrencies = listCurrencies as jest.MockedFunction<typeof listCurrencies>;
const mockedGetPaymentPlan = getPaymentPlan as jest.MockedFunction<typeof getPaymentPlan>;
const mockedGetDiscountPolicy = getDiscountPolicy as jest.MockedFunction<typeof getDiscountPolicy>;
const mockedGetPriceQuote = getPriceQuote as jest.MockedFunction<typeof getPriceQuote>;
const mockedApplyBulkDiscount = applyBulkDiscount as jest.MockedFunction<typeof applyBulkDiscount>;
const DISCOUNT_POLICY = {
  maxPercentByRole: { ADMIN: 100, DENTIST: 10, ASSISTANT: 0, RECEPTION: 0 },
  reasonRequiredAbovePercent: 10,
  isDefault: true,
  updatedAt: null,
  updatedById: null,
};
/**
 * Token por defecto de la suite: RECEPTION, un rol de cobro (DX-051: saldo y
 * abonos solo se piden y se pintan para ADMIN y RECEPTION).
 */
const tok = `h.${btoa(JSON.stringify({ sub: 'u-recep', tenantId: 't1', role: 'RECEPTION' }))}.s`;
const discountDentistToken = `h.${btoa(JSON.stringify({ sub: 'u1', tenantId: 't1', role: 'DENTIST' }))}.s`;
const discountAdminToken = `h.${btoa(JSON.stringify({ sub: 'u2', tenantId: 't1', role: 'ADMIN' }))}.s`;

const catalog = [
  {
    id: 'cat-1',
    tenantId: 't1',
    code: 'RES',
    category: null,
    kind: 'PROCEDURE' as const,
    labelEs: 'Resina',
    labelEn: null,
    labelPt: null,
    color: '#00AAFF',
    defaultPrice: 50000,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat-2',
    tenantId: 't1',
    code: 'LIM',
    category: null,
    kind: 'PROCEDURE' as const,
    labelEs: 'Limpieza',
    labelEn: null,
    labelPt: null,
    color: '#00FFAA',
    defaultPrice: 80000,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

function plan(overrides: Partial<import('@/lib/treatment-plans/treatment-plans-api').TreatmentPlan> & { id: string }) {
  return {
    tenantId: 't1',
    patientId: 'pat-1',
    status: 'DRAFT' as const,
    currency: 'USD',
    notes: null,
    createdById: null,
    ...PLAN_WITHOUT_OPTIONS,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const item1: TreatmentPlanItem = {
  id: 'item-1',
  tenantId: 't1',
  planId: 'plan-1',
  toothNumber: '11',
  surfaces: [],
  catalogItemId: 'cat-1',
  price: 50000,
  discount: 0,
  visit: 1,
    ...ITEM_WITHOUT_DISCOUNT,
  status: 'PROPOSED',
  notes: null,
  createdAt: '2026-01-02T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
};

const item2: TreatmentPlanItem = {
  id: 'item-2',
  tenantId: 't1',
  planId: 'plan-1',
  toothNumber: '26',
  surfaces: ['OCCLUSAL'],
  catalogItemId: 'cat-2',
  price: 80000,
  discount: 0,
  visit: 1,
    ...ITEM_WITHOUT_DISCOUNT,
  status: 'ACCEPTED',
  notes: null,
  createdAt: '2026-01-02T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
};

const plan1 = plan({ id: 'plan-1' });
const plan1Detail = { ...plan1, items: [item1, item2], total: item1.price + item2.price };
// A second plan, used only by the "toast de plan obsoleto" coverage test
// below — needs its own id/detail so switching the plan selector is
// observable in the mocked `getPlan` call args.
const plan2 = plan({ id: 'plan-2' });
const plan2Detail = { ...plan2, items: [item1], total: item1.price };

const payment1: Payment = {
  id: 'pay-1',
  tenantId: 't1',
  splitId: null,
  splitLine: null,
  treatmentPlanId: 'plan-1',
  openingBalanceId: null,
  productSaleId: null,
  patientId: 'pat-1',
  amount: 50000,
  currency: 'USD',
  paidAt: '2026-01-05T00:00:00.000Z',
  paidOn: '2026-01-05',
  method: 'CASH',
  paymentMethodId: null,
  paymentMethodName: null,
  reference: null,
  duplicateReferenceReason: null,
  externalInvoiceNumber: null,
  notes: null,
  createdById: null,
  createdAt: '2026-01-05T00:00:00.000Z',
  updatedAt: '2026-01-05T00:00:00.000Z',
  receiptNumber: 'PRI-000001',
  ...PAYMENT_IN_PLAN_CURRENCY,
  adjustments: [],
  collectedAmount: 50000,
  hasProof: false,
};

const balance1: PlanBalance = {
  planCurrency: 'USD',
  billable: 130000,
  paid: 50000,
  balance: 80000,
  creditMovements: 0,
  paymentsCount: 1,
  ...BALANCE_WITHOUT_ALLOCATIONS,
};

/** Empty balance/payments — the default for tests that don't exercise the abonos block. */
function emptyBalance(): PlanBalance {
  return { planCurrency: 'USD', billable: 0, paid: 0, creditMovements: 0, balance: 0, paymentsCount: 0, ...BALANCE_WITHOUT_ALLOCATIONS };
}

/**
 * La tabla de abonos vive plegada dentro de un `Disclosure` cuando el plan ya
 * tiene abonos: lo que decide si hace falta abrirla —cuántos hay— se lee en la
 * propia fila, y el Saldo sigue arriba. Los tests que miran el detalle abren
 * el pliegue primero.
 */
async function openPaymentsTable(
  user: ReturnType<typeof userEvent.setup>,
): Promise<HTMLElement> {
  const trigger = await screen.findByRole("button", { name: /abonos registrados/i });
  if (trigger.getAttribute("aria-expanded") === "false") await user.click(trigger);
  return screen.findByRole("table", { name: /abonos del plan de tratamiento/i });
}


/** El día ISO del `DatePicker` del abono (su `<input type="hidden">`). */
function paymentDateValue(): string | undefined {
  return document.querySelector<HTMLInputElement>('input[name="tp-payment-date"]')?.value;
}

/**
 * UX v2: Recibo, Imputación y Anular viven en el «⋯» de la fila del abono
 * (`RowActions`). Abre el menú de `row` y elige `item`.
 */
async function pickRowAction(
  user: ReturnType<typeof userEvent.setup>,
  row: HTMLElement,
  item: string | RegExp,
): Promise<void> {
  await user.click(within(row).getByRole('button', { name: /^Acciones de abono/ }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}

/**
 * DX-386: la lista de abonos, «Cobrado»/«Pendiente» por ítem y la
 * previsualización del cobro van con el formato de la sede del fixture (es-VE)
 * y el código ISO («USD 50.000,00»), nunca con el símbolo.
 */
const SEDE_FMT = regionalFormat({ locale: 'es-VE', hourCycle: 'h12' });
function sedeCurrencyText(amount: number, currency = 'USD'): string {
  return moneyWithCode(amount, currency, SEDE_FMT).replace(/\u00A0/g, ' ');
}

/** A promise this test controls the settlement of, to assert on the interim (pending) state — same helper as odontogram-tab.test.tsx / agenda-view.test.tsx. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Precio resuelto de ejemplo: por defecto el de catálogo, sin convenio. */
function quoteOf(catalogItemId: string, overrides: Partial<PriceQuote> = {}, currency = 'USD'): PriceQuote {
  const base = catalog.find((c) => c.id === catalogItemId)?.defaultPrice ?? null;
  return {
    basePrice: base,
    // DX-502: el catálogo en la moneda del plan, salvo que el test diga otra.
    catalogCurrency: currency,
    price: base,
    source: 'CATALOG',
    agreementId: null,
    agreementName: null,
    membershipId: null,
    membershipName: null,
    allowDiscount: true,
    currency,
    // DX-513-bis: la referencia ya en la moneda del plan (a la par: la misma
    // cifra que `price`), salvo que el test diga otra.
    referenceCurrency: currency,
    referencePriceInPlan: overrides.price !== undefined ? overrides.price : base,
    rate: null,
    rateMissing: false,
    missingRateCurrency: null,
    ...overrides,
  };
}

describe('TreatmentPlansTab', () => {
  beforeEach(() => {
    mockedCreatePlan.mockReset();
    mockedListPlans.mockReset();
    mockedGetPlan.mockReset();
    mockedUpdatePlan.mockReset();
    mockedAddItem.mockReset();
    mockedUpdateItem.mockReset();
    mockedRemoveItem.mockReset();
    mockedListCatalogItems.mockReset();
    mockedListCatalogItems.mockResolvedValue(catalog);
    jest.mocked(listStaff).mockReset();
    jest.mocked(listStaff).mockResolvedValue([
      { userId: 'u-laura', fullName: 'Dra. Laura Gómez', role: 'DENTIST', locationIds: null },
      { userId: 'u-asis', fullName: 'Ana Asistente', role: 'ASSISTANT', locationIds: null },
    ]);
    mockedGetDiscountPolicy.mockReset();
    mockedGetDiscountPolicy.mockRejectedValue(new Error('sin política en este test'));
    mockedApplyBulkDiscount.mockReset();
    mockedGetPriceQuote.mockReset();
    mockedGetPriceQuote.mockImplementation(async (_token, _patientId, { catalogItemId, currency }) =>
      quoteOf(catalogItemId, {}, currency),
    );
    mockedGetPlanBalance.mockReset();
    mockedListPayments.mockReset();
    mockedRecordPayment.mockReset();
    mockedVoidPayment.mockReset();
    mockedGetReceipt.mockReset();
    mockedListCurrencies.mockReset();
    mockedListCurrencies.mockResolvedValue([
      { code: 'USD', name: 'Dólar estadounidense', symbol: '$' },
      { code: 'VES', name: 'Bolívar venezolano', symbol: 'Bs.' },
    ]);
    mockedGetPaymentPlan.mockReset();
    // Default: no active payment plan — PaymentPlanSection renders its empty
    // state instead of erroring, same rationale as the balance/patient
    // defaults below.
    mockedGetPaymentPlan.mockResolvedValue(null);
    // Default: empty balance/no abonos, so tests that don't exercise the
    // payments block (most of the existing item/plan tests below) don't hang
    // on an unresolved mock.
    mockedGetPlanBalance.mockResolvedValue(emptyBalance());
    mockedListPayments.mockResolvedValue([]);
    // Default: patient/clinic name resolve — most existing tests don't
    // assert on these, but they must not hang or reject unhandled.
  });

  it('shows the empty state when the patient has no plans, and creates a DRAFT plan on "Nuevo plan"', async () => {
    mockedListPlans.mockResolvedValueOnce([]);
    const created = plan({ id: 'plan-new', status: 'DRAFT' });
    mockedCreatePlan.mockResolvedValue(created);
    // After creation, the refresh-in-place listPlans() call returns the new plan.
    mockedListPlans.mockResolvedValueOnce([created]);
    mockedGetPlan.mockResolvedValue({ ...created, items: [], total: 0 });

    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

    expect(await screen.findByText(/todavía no tiene un plan de tratamiento/i)).toBeInTheDocument();

    // The "Nuevo plan" currency select has no adjacent <label> (it sits next
    // to the button, not in a FormField) — must still be reachable by its
    // accessible name (WCAG 4.1.2, via CurrencySelect's `ariaLabel`).
    expect(screen.getByLabelText(/moneda del nuevo plan/i)).toHaveDisplayValue(/./);

    await user.click(screen.getByRole('button', { name: /nuevo plan/i }));

    // GLOBAL-G1 (R14): sin sede activa, la moneda común de la clínica (la del
    // fixture de sede, VES), nunca USD por defecto.
    await waitFor(() =>
      expect(mockedCreatePlan).toHaveBeenCalledWith(tok, 'pat-1', { currency: 'VES' }, expect.any(String)),
    );
    await waitFor(() => expect(mockedListPlans).toHaveBeenCalledTimes(2));
    // The new plan is auto-selected -> its (empty) detail is fetched.
    await waitFor(() => expect(mockedGetPlan).toHaveBeenCalledWith(tok, 'plan-new'));
    expect(await screen.findByText(/este plan todavía no tiene ítems/i)).toBeInTheDocument();
  });

  // DX-340: el total del plan es la suma de sus líneas y se pinta con los
  // decimales de su moneda (JPY sin decimales; EUR con céntimos).
  it.each([
    {
      currency: 'JPY',
      lines: [
        { price: 12345, discount: 926 },
        { price: 8001, discount: 600 },
        { price: 99, discount: 7 },
      ],
      total: 18912,
      shown: /^18\.912\sJPY$|^JPY\s18\.912$/,
    },
    {
      currency: 'EUR',
      lines: [
        { price: 123.45, discount: 9.26 },
        { price: 0.99, discount: 0.07 },
        { price: 80.01, discount: 6 },
      ],
      total: 189.12,
      shown: /^EUR\s189,12$/,
    },
  ])('$currency: el total es la suma de las líneas y lleva los decimales de la moneda', async ({ currency, lines, total, shown }) => {
    const items = lines.map((line, i) => ({ ...item2, id: `item-${i}`, toothNumber: String(11 + i), ...line }));
    const detail = {
      ...plan({ id: 'plan-1', currency }),
      items,
      total,
      currencyDigits: currency === 'JPY' ? { minorUnits: 0, roundingDigits: 0 } : { minorUnits: 2, roundingDigits: 2 },
    };
    mockedListPlans.mockResolvedValue([plan({ id: 'plan-1', currency })]);
    mockedGetPlan.mockResolvedValue(detail);

    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

    const label = await screen.findByText('Total');
    const figure = label.parentElement?.textContent?.replace('Total', '').replace(/\s/g, ' ').trim() ?? '';
    expect(figure).toMatch(shown);
    expect(figure.includes(',00')).toBe(false);
  });

  it("renders a plan's items with the total equal to the sum of the items' prices", async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);

    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

    const table = await screen.findByRole('table', { name: /ítems de la visita/i });
    expect(within(table).getByText('11')).toBeInTheDocument();
    expect(within(table).getByText('Resina')).toBeInTheDocument();
    expect(within(table).getByText('26')).toBeInTheDocument();
    expect(within(table).getByText('Limpieza')).toBeInTheDocument();

    // Total must equal the sum of the two items' prices (130000), formatted
    // as currency — not hardcoded independently of `item1`/`item2`.
    const expectedTotal = item1.price + item2.price;
    expect(screen.getByText(sedeCurrencyText(expectedTotal))).toBeInTheDocument();
  });

  it('DX-558: `initialPlanId` (el `?planId=` de la ficha) llega elegido; uno que no está cae en el primero', async () => {
    mockedListPlans.mockResolvedValue([plan1, plan2]);
    mockedGetPlan.mockImplementation((_t, id) => Promise.resolve(id === 'plan-2' ? plan2Detail : plan1Detail));
    const { unmount } = render(<TreatmentPlansTab patientId="pat-1" token={tok} initialPlanId="plan-2" />);
    await waitFor(() => expect(screen.getByLabelText<HTMLSelectElement>(/^plan$/i)).toHaveValue('plan-2'));
    expect(mockedGetPlan).toHaveBeenCalledWith(tok, 'plan-2');
    expect(mockedGetPlan).not.toHaveBeenCalledWith(tok, 'plan-1');
    unmount();

    mockedGetPlan.mockClear();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} initialPlanId="plan-ajeno" />);
    await waitFor(() => expect(screen.getByLabelText<HTMLSelectElement>(/^plan$/i)).toHaveValue('plan-1'));
    expect(mockedGetPlan).toHaveBeenCalledWith(tok, 'plan-1');
  });

  it('DX-191: «Registrar implante» en los ítems aceptados o realizados lleva a Implantes con el ítem y el diente', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    const done = { ...item2, id: 'item-3', toothNumber: '36', status: 'DONE' as const };
    mockedGetPlan.mockResolvedValue({ ...plan1, items: [item1, item2, done], total: 0 });

    render(
      <TreatmentPlansTab
        patientId="pat-1"
        token={tok}
        implantHref={(item) => `/patients/pat-1?tab=implants&registerTooth=${item.toothNumber}&planItem=${item.id}`}
      />,
    );

    const table = await screen.findByRole('table', { name: /ítems de la visita/i });
    const links = within(table).getAllByRole('link', { name: /^registrar implante/i });
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/patients/pat-1?tab=implants&registerTooth=26&planItem=item-2',
      '/patients/pat-1?tab=implants&registerTooth=36&planItem=item-3',
    ]);
    expect(links[0]).toHaveAccessibleName('Registrar implante en el diente 26');
    // Un ítem solo propuesto (11) aún no se ejecuta: sin acceso directo.
    expect(
      within(table).queryByRole('link', { name: /registrar implante en el diente 11/i }),
    ).not.toBeInTheDocument();
    // La lista móvil ofrece el mismo acceso.
    const mobile = screen.getAllByRole('link', { name: /registrar implante en el diente 36/i });
    expect(mobile).toHaveLength(2);
  });

  describe('DX-217: garantías y retratamientos', () => {
    const done = { ...item2, id: 'item-3', toothNumber: '36', status: 'DONE' as const };
    const waived = { ...item1, id: 'item-9', price: 0, redoOfItemId: 'item-3', redoWaivedAmount: 80000 };
    const warranties = {
      planId: 'plan-1',
      items: [
        {
          itemId: 'item-3',
          warrantyUntil: '2027-10-20',
          warrantyActive: true,
          warrantyConditions: null,
          redoItemId: null,
          redoPlanId: null,
        },
      ],
      redos: [],
    };

    it('registra el retratamiento, relee el plan y, si quedó en otro, ofrece verlo', async () => {
      const user = userEvent.setup();
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue({ ...plan1, items: [done], total: 0 });
      jest.mocked(getPlanWarranties).mockResolvedValue(warranties);
      jest.mocked(registerRedo).mockResolvedValue({ ...waived, planId: 'plan-2' });
      render(
        <>
          <TreatmentPlansTab patientId="pat-1" token={discountDentistToken} />
          <Toaster />
        </>,
      );

      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(await within(table).findByText('En garantía hasta 20/10/2027')).toBeInTheDocument();
      await user.click(within(table).getByRole('button', { name: /^Registrar retratamiento/ }));
      const dialog = await screen.findByRole('dialog', { name: 'Registrar retratamiento' });
      await user.selectOptions(within(dialog).getByLabelText('Motivo'), 'FAILURE');
      const reads = mockedGetPlan.mock.calls.length;
      await user.click(within(dialog).getByRole('button', { name: 'Registrar' }));
      expect(await screen.findByText('Retratamiento registrado sin cobro.')).toBeInTheDocument();
      await waitFor(() => expect(mockedGetPlan.mock.calls.length).toBeGreaterThan(reads));
      await user.click(screen.getByRole('button', { name: 'Ver plan' }));
      await waitFor(() => expect(mockedGetPlan).toHaveBeenCalledWith(discountDentistToken, 'plan-2'));
    });

    it('recepción ve la garantía sin poder registrar', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue({ ...plan1, items: [done], total: 0 });
      jest.mocked(getPlanWarranties).mockResolvedValue(warranties);
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      expect((await screen.findAllByText('En garantía hasta 20/10/2027')).length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', { name: /^Registrar retratamiento/ })).not.toBeInTheDocument();
    });

    it('si las garantías no cargan, la tabla sigue y se pueden reintentar', async () => {
      const user = userEvent.setup();
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue({ ...plan1, items: [done], total: 0 });
      jest.mocked(getPlanWarranties).mockRejectedValueOnce(new Error('x')).mockResolvedValue(warranties);
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      expect(await screen.findByText('No pudimos cargar las garantías')).toBeInTheDocument();
      expect(screen.getByRole('table', { name: /ítems de la visita/i })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Reintentar las garantías' }));
      expect((await screen.findAllByText('En garantía hasta 20/10/2027')).length).toBeGreaterThan(0);
    });

    it('sin nada realizado ni repetido no pide las garantías', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      jest.mocked(getPlanWarranties).mockClear();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(getPlanWarranties).not.toHaveBeenCalled();
    });

    it('un retratamiento sin cobro no se selecciona para descuento', async () => {
      const user = userEvent.setup();
      mockedGetDiscountPolicy.mockResolvedValue(DISCOUNT_POLICY);
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue({ ...plan1, items: [item1, waived], total: item1.price });
      render(<TreatmentPlansTab patientId="pat-1" token={discountAdminToken} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(await within(table).findAllByRole('checkbox')).toHaveLength(1);
      await user.click(screen.getByRole('button', { name: /^seleccionar todos/i }));
      expect(within(table).getByRole('checkbox')).toBeChecked();
      expect(screen.getByRole('button', { name: /quitar selección|limpiar selección/i })).toBeInTheDocument();
    });
  });

  it('DX-291: el ítem sin diente (cargo administrativo) dice «Sin diente», sin caras ni implante ni odontograma', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    const fee = { ...item2, id: 'item-fee', toothNumber: '', surfaces: [], status: 'DONE' as const };
    mockedGetPlan.mockResolvedValue({ ...plan1, items: [fee], total: fee.price });

    render(
      <TreatmentPlansTab
        patientId="pat-1"
        token={tok}
        implantHref={(item) => `/patients/pat-1?tab=implants&registerTooth=${item.toothNumber}&planItem=${item.id}`}
        odontogramHref={(tooth) => `/patients/pat-1?tab=odontogram&tooth=${tooth}`}
      />,
    );

    const table = await screen.findByRole('table', { name: /ítems de la visita/i });
    expect(within(table).getByText('Sin diente')).toBeInTheDocument();
    expect(within(table).queryByText('Diente completo')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /registrar implante/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /odontograma/i })).not.toBeInTheDocument();
  });

  it('DX-191: sin `implantHref` (rol que no registra) no hay «Registrar implante»', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);

    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

    await screen.findByRole('table', { name: /ítems de la visita/i });
    expect(screen.queryByRole('link', { name: /registrar implante/i })).not.toBeInTheDocument();
  });

  it("DX-560: sin el procedimiento en el catálogo dice «Procedimiento», nunca el id", async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    const orphanItem = { ...item1, id: 'item-orphan', catalogItemId: 'cat-missing' };
    mockedGetPlan.mockResolvedValue({ ...plan1, items: [orphanItem], total: orphanItem.price });

    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

    const table = await screen.findByRole('table', { name: /ítems de la visita/i });
    expect(within(table).getByRole('cell', { name: 'Procedimiento' })).toBeInTheDocument();
    expect(within(table).queryByText('cat-missing')).not.toBeInTheDocument();
  });

  it('DX-502-ter: el selector de procedimiento muestra el precio con la moneda del catálogo; sin moneda no lo muestra', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);
    mockedListCatalogItems.mockResolvedValue([
      { ...catalog[0], catalogCurrency: 'USD' },
      ...catalog.slice(1).map((c) => ({ ...c, catalogCurrency: null })),
    ]);

    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
    await screen.findByRole('table', { name: /ítems de la visita/i });

    const resina = await screen.findByRole('radio', { name: /resina/i });
    expect(resina.closest('label')).toHaveTextContent(/US\$|USD/);
    // Los demás ítems llevan precio pero la API no sabe su moneda: nada de importes sin moneda.
    expect(screen.getAllByTestId('catalog-picker-price')).toHaveLength(1);
  });

  it("prefills the price with the selected procedure's catalog defaultPrice, staying editable", async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);

    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

    await screen.findByRole('table', { name: /ítems de la visita/i });

    // El procedimiento se elige en el `CatalogPicker` filtrado (radios), el
    // mismo que usa el odontograma — ya no en un `<select>` nativo sobre el
    // catálogo entero.
    const priceInput = screen.getByLabelText<HTMLInputElement>(/^precio$/i);
    expect(priceInput.value).toBe('');

    await user.click(screen.getByRole('radio', { name: /resina/i }));
    expect(priceInput.value).toBe('50000');

    // Still editable after the prefill.
    await user.clear(priceInput);
    await user.type(priceInput, '45000');
    expect(priceInput.value).toBe('45000');

    // Submitting sends the edited price, not the catalog default.
    mockedAddItem.mockResolvedValue({ ...item1, id: 'item-3', price: 45000 });
    mockedGetPlan.mockResolvedValueOnce({
      ...plan1Detail,
      items: [...(plan1Detail.items ?? []), { ...item1, id: 'item-3', price: 45000 }],
      total: plan1Detail.total + 45000,
    });

    await user.type(screen.getByLabelText(/código fdi/i), '16');
    await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));

    await waitFor(() =>
      expect(mockedAddItem).toHaveBeenCalledWith(tok, 'plan-1', {
        toothNumber: '16',
        catalogItemId: 'cat-1',
        price: 45000,
      }, expect.any(String)),
    );
  });

  it('rejects an invalid FDI tooth number client-side, without calling addItem', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);

    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
    await screen.findByRole('table', { name: /ítems de la visita/i });

    await user.type(screen.getByLabelText(/código fdi/i), '99');
    await user.click(screen.getByRole('radio', { name: /resina/i }));
    await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));

    expect(await screen.findByText(/número de diente inválido/i)).toBeInTheDocument();
    expect(mockedAddItem).not.toHaveBeenCalled();
  });

  it("changing an item's status calls updateItem then refreshes the plan in place — the table stays mounted (no remount), the row disabled until the refetch resolves", async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedUpdateItem.mockResolvedValue({ ...item1, status: 'ACCEPTED' });

    // First getPlan call (initial detail load) resolves immediately; the
    // second call (the post-update refresh triggered by
    // `handleItemStatusChange`) is controlled manually so the test can
    // assert the interim (disabled) state before it settles — mirrors
    // agenda-view.test.tsx's status-change test.
    const refetch = deferred<typeof plan1Detail>();
    let callCount = 0;
    mockedGetPlan.mockImplementation(() => {
      callCount += 1;
      return callCount === 1 ? Promise.resolve(plan1Detail) : refetch.promise;
    });

    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

    const table = await screen.findByRole('table', { name: /ítems de la visita/i });
    const statusSelect = within(table).getByRole<HTMLSelectElement>('combobox', {
      name: /estado del ítem del diente 11/i,
    });
    expect(statusSelect.value).toBe('PROPOSED');
    expect(statusSelect).not.toBeDisabled();

    await user.selectOptions(statusSelect, 'ACCEPTED');

    await waitFor(() =>
      expect(mockedUpdateItem).toHaveBeenCalledWith(tok, 'plan-1', 'item-1', { status: 'ACCEPTED' }),
    );
    // The refresh-in-place fetch has started (2nd getPlan call pending on
    // `refetch`) — same mounted table node, and the row stays disabled while
    // its own refresh is in flight (it must NOT re-enable just because the
    // PATCH itself settled).
    await waitFor(() => expect(mockedGetPlan).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('table', { name: /ítems de la visita/i })).toBe(table);
    expect(within(table).getByRole<HTMLSelectElement>('combobox', { name: /estado del ítem del diente 11/i })).toBeDisabled();

    refetch.resolve({ ...plan1Detail, items: [{ ...item1, status: 'ACCEPTED' }, item2] });

    await waitFor(() =>
      expect(
        within(table).getByRole<HTMLSelectElement>('combobox', { name: /estado del ítem del diente 11/i }),
      ).not.toBeDisabled(),
    );
    expect(
      within(table).getByRole<HTMLSelectElement>('combobox', { name: /estado del ítem del diente 11/i }).value,
    ).toBe('ACCEPTED');
    expect(screen.getByRole('table', { name: /ítems de la visita/i })).toBe(table);
  });

  it('DX-015-bis: sacar de realizado una profilaxis avisa del recall que recalcula, con el formato de la sede activa', async () => {
    // Sacar de realizado: el ADMIN (o quien lo realizó).
    const adminTok = `h.${btoa(JSON.stringify({ sub: 'u-admin', tenantId: 't1', role: 'ADMIN' }))}.s`;
    window.localStorage.setItem('dentalix.activeLocationId', 'loc-1');
    const done = { ...item2, status: 'DONE' as const, performedById: 'u-laura', performedLocationId: 'loc-1' };
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue({ ...plan1Detail, items: [item1, done] });
    mockedUpdateItem.mockResolvedValue({
      ...item2,
      status: 'ACCEPTED',
      performedLocationId: null,
      recallUpdates: [
        { recallId: 'r1', recallTypeId: 't-hyg', recallTypeName: 'Higiene', dueAt: '2027-10-10', deactivated: false, replacedBy: null },
      ],
    });
    const user = userEvent.setup();
    render(
      <>
        <TreatmentPlansTab patientId="pat-1" token={adminTok} />
        <Toaster />
      </>,
    );
    const table = await screen.findByRole('table', { name: /ítems de la visita/i });
    const select = within(table).getByRole<HTMLSelectElement>('combobox', { name: /estado del ítem del diente 26/i });
    await waitFor(() => expect(select.value).toBe('DONE'));
    await user.selectOptions(select, 'ACCEPTED');
    await waitFor(() =>
      expect(mockedUpdateItem).toHaveBeenCalledWith(adminTok, 'plan-1', 'item-2', { status: 'ACCEPTED' }),
    );
    expect(await screen.findByText('Recall de Higiene: vence el 10/10/2027')).toBeInTheDocument();
    window.localStorage.removeItem('dentalix.activeLocationId');
  });

  it('removing an item calls removeItem then refreshes the plan in place — the removed item disappears and the total drops, table stays mounted', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedRemoveItem.mockResolvedValue(undefined);

    const refetch = deferred<typeof plan1Detail>();
    let callCount = 0;
    mockedGetPlan.mockImplementation(() => {
      callCount += 1;
      return callCount === 1 ? Promise.resolve(plan1Detail) : refetch.promise;
    });

    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

    const table = await screen.findByRole('table', { name: /ítems de la visita/i });
    const row = within(table).getByText('11').closest('tr') as HTMLTableRowElement;
    const removeButton = within(row).getByRole('button', { name: /quitar/i });

    await user.click(removeButton);
    // La fila ya no quita directamente: abre la confirmación.
    const confirm = await screen.findByRole('dialog', { name: /quitar este ítem del plan/i });
    expect(mockedRemoveItem).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Quitar ítem' }));

    await waitFor(() => expect(mockedRemoveItem).toHaveBeenCalledWith(tok, 'plan-1', 'item-1'));
    await waitFor(() => expect(mockedGetPlan).toHaveBeenCalledTimes(2));
    // Still the same table node while the refetch is pending — no remount.
    expect(screen.getByRole('table', { name: /ítems de la visita/i })).toBe(table);
    expect(within(row).getByRole('button', { name: /quitando/i })).toBeDisabled();

    refetch.resolve({ ...plan1Detail, items: [item2], total: item2.price });

    await waitFor(() => expect(within(table).queryByText('11')).not.toBeInTheDocument());
    expect(screen.getByRole('table', { name: /ítems de la visita/i })).toBe(table);
    // Scope to the "Total" row specifically — after removal the total
    // (80000) happens to equal item2's own price, which also still renders
    // in its table cell + mobile card, so an unscoped query would match 3
    // nodes.
    const totalRow = screen.getByText('Total').closest('div') as HTMLElement;
    expect(within(totalRow).getByText(sedeCurrencyText(item2.price))).toBeInTheDocument();
  });

  it('cancelling the "quitar ítem" confirmation leaves the item alone — removeItem is never called', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);
    mockedRemoveItem.mockResolvedValue(undefined);

    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

    const table = await screen.findByRole('table', { name: /ítems de la visita/i });
    const row = within(table).getByText('11').closest('tr') as HTMLTableRowElement;
    await user.click(within(row).getByRole('button', { name: /quitar/i }));

    const confirm = await screen.findByRole('dialog', { name: /quitar este ítem del plan/i });
    // La descripción dice lo que de verdad hace el backend (soft-delete: sale
    // del plan, no se borra de la base de datos) — no promete un deshacer.
    expect(confirm).toHaveTextContent(/no se borra de la base de datos/i);
    await user.click(within(confirm).getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mockedRemoveItem).not.toHaveBeenCalled();
    expect(within(table).getByText('11')).toBeInTheDocument();
  });

  // DX-375: cada abono en otra moneda dice con qué tasa se congeló, o que
  // sigue «sin tasa».
  it('cada abono en otra moneda enseña su tasa congelada o «Sin tasa»', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);
    mockedGetPlanBalance.mockResolvedValue(balance1);
    mockedListPayments.mockResolvedValue([
      {
        ...payment1,
        id: 'pay-ves',
        amount: 200000,
        currency: 'VES',
        exchangeRateCurrency: 'USD',
        exchangeRateStatus: 'FROZEN',
        adjustments: [],
        collectedAmount: 200000,
        hasProof: false,
        frozenRate: {
          currency: 'USD',
          fromPerBase: 4000,
          toPerBase: 1,
          source: 'MANUAL',
          date: '2026-01-05',
        },
      },
      {
        ...payment1,
        id: 'pay-ves',
        amount: 365,
        currency: 'VES',
        exchangeRateCurrency: 'USD',
        exchangeRateStatus: 'MISSING',
        adjustments: [],
        collectedAmount: 365,
        hasProof: false,
      },
    ]);

    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
    const paymentsTable = await openPaymentsTable(user);

    expect(
      // DX-378: con el formato de la sede (es-VE del fixture) y el código ISO.
      await within(paymentsTable).findByText(/Tasa congelada: 1 USD = VES\s4\.000,00 · manual · 05\/01\/2026/),
    ).toBeInTheDocument();
    expect(within(paymentsTable).getByText(paymentRateCopy.missing)).toBeInTheDocument();
  });

  it('cancelling the "anular abono" confirmation leaves the abono alone — voidPayment is never called', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);
    mockedGetPlanBalance.mockResolvedValue(balance1);
    mockedListPayments.mockResolvedValue([payment1]);
    mockedVoidPayment.mockResolvedValue(undefined);

    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

    const paymentsTable = await openPaymentsTable(user);
    const row = within(paymentsTable)
      .getByText(sedeCurrencyText(payment1.amount))
      .closest('tr') as HTMLTableRowElement;
    await pickRowAction(user, row, /^anular$/i);

    const confirm = await screen.findByRole('dialog', { name: /anular este abono/i });
    expect(confirm).toHaveTextContent(/quién lo anuló, cuándo y por qué/i);
    await user.click(within(confirm).getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mockedVoidPayment).not.toHaveBeenCalled();
    expect(within(paymentsTable).getByText(sedeCurrencyText(payment1.amount))).toBeInTheDocument();
  });

  it("changing the plan's status calls updatePlan then refreshes the detail (and the plan list) in place", async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);
    mockedUpdatePlan.mockResolvedValue({ ...plan1, status: 'CANCELLED' });

    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
    await screen.findByRole('table', { name: /ítems de la visita/i });

    mockedGetPlan.mockResolvedValueOnce({ ...plan1Detail, status: 'CANCELLED' });
    mockedListPlans.mockResolvedValueOnce([{ ...plan1, status: 'CANCELLED' }]);

    const planStatusSelect = screen.getByLabelText<HTMLSelectElement>(/^estado del plan$/i);
    await user.selectOptions(planStatusSelect, 'CANCELLED');

    await waitFor(() =>
      expect(mockedUpdatePlan).toHaveBeenCalledWith(tok, 'plan-1', { status: 'CANCELLED' }),
    );
    await waitFor(() => expect(planStatusSelect.value).toBe('CANCELLED'));
  });

  it('DX-091: cancelar el plan con cuotas vencidas en un período cerrado enseña el 409 PERIOD_LOCKED en español', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);
    const message =
      'El plan de cuotas tiene cuotas vencidas en un período contable cerrado: ya no se puede cancelar. Pide a administración que lo revise.';
    mockedUpdatePlan.mockRejectedValueOnce(
      new ApiError(409, message, { code: 'PERIOD_LOCKED', lockedThrough: '2026-09-30' }),
    );
    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
    await screen.findByRole('table', { name: /ítems de la visita/i });
    await user.selectOptions(screen.getByLabelText<HTMLSelectElement>(/^estado del plan$/i), 'CANCELLED');
    expect(await screen.findByText(new RegExp(`^${message.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))).toBeInTheDocument();
  });

  it('shows the balance figures (A pagar, Pagado, Saldo) formatted in the plan currency, and lists abonos in their own currency', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);
    mockedGetPlanBalance.mockResolvedValue(balance1);
    mockedListPayments.mockResolvedValue([payment1]);

    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
    await screen.findByRole('table', { name: /ítems de la visita/i });

    // Scope each figure to its own card — `billable` (130000) happens to
    // equal the items total, which also renders in the "Total" row above, so
    // an unscoped `getByText` on the formatted amount would match twice.
    const billableCard = (await screen.findByText('A pagar')).closest('div') as HTMLElement;
    expect(within(billableCard).getByText(sedeCurrencyText(balance1.billable))).toBeInTheDocument();
    const paidCard = screen.getByText('Pagado').closest('div') as HTMLElement;
    expect(within(paidCard).getByText(sedeCurrencyText(balance1.paid))).toBeInTheDocument();
    const balanceCard = screen.getByText('Saldo').closest('div') as HTMLElement;
    expect(within(balanceCard).getByText(sedeCurrencyText(balance1.balance))).toBeInTheDocument();

    const paymentsTable = await openPaymentsTable(user);
    expect(within(paymentsTable).getByText(sedeCurrencyText(payment1.amount))).toBeInTheDocument();
    expect(within(paymentsTable).getByText('Efectivo')).toBeInTheDocument();
    // DX-386: importe y día de cada abono con el formato de la sede y el código ISO.
    expect(paymentsTable).not.toHaveTextContent('US$');
  });

  // DX-489: plan en EUR y catálogo en VES (la moneda de las sedes del fixture).
  describe('DX-489: plan en EUR con el catálogo en VES', () => {
    const eurItem = {
      ...item1,
      price: 100.55,
      discount: 0,
      catalogPrice: 100.55,
      basePrice: 80000,
      // DX-502: la moneda del catálogo, congelada en el ítem por la API.
      catalogCurrency: 'VES',
      priceSource: 'AGREEMENT_PRICE_LIST' as const,
      agreementId: 'ag-1',
      agreementName: 'Seguros Sol',
    };
    const eurPlan = plan({ id: 'plan-1', currency: 'EUR' });
    const eurText = (amount: number) => sedeCurrencyText(amount, 'EUR');

    beforeEach(() => {
      mockedListPlans.mockResolvedValue([eurPlan]);
      mockedGetPlan.mockResolvedValue({ ...eurPlan, items: [eurItem], total: 100.55 });
      mockedGetPlanBalance.mockResolvedValue({ ...balance1, planCurrency: 'EUR', billable: 100.55, paid: 100.55, balance: 0 });
      mockedListPayments.mockResolvedValue([{ ...payment1, amount: 100.55, currency: 'EUR' }]);
    });

    it('el ítem pinta el precio de lista en VES, nunca en EUR', async () => {
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(
        within(table).getByText(/^Convenio Seguros Sol · precio de lista VES 80\.000,00$/),
      ).toBeInTheDocument();
      expect(table).not.toHaveTextContent(/80\.000,00\sEUR|EUR\s80\.000,00/);
    });

    it('DX-502: con la moneda congelada en el ítem, aunque las sedes que ve el usuario estén en otra', async () => {
      // Un usuario restringido a una sede en USD: la moneda del catálogo es la
      // que guardó la API (la común de TODAS las sedes), no la de su sede.
      jest.mocked(listLocations).mockResolvedValue([{ ...clinicLocation(), currency: 'USD' }]);
      try {
        render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
        const table = await screen.findByRole('table', { name: /ítems de la visita/i });
        expect(
          within(table).getByText(/^Convenio Seguros Sol · precio de lista VES 80\.000,00$/),
        ).toBeInTheDocument();
        expect(table).not.toHaveTextContent(/USD\s80\.000,00/);
      } finally {
        jest.mocked(listLocations).mockResolvedValue([clinicLocation()]);
      }
    });

    it('DX-502: sin moneda del catálogo conocida, el ítem oculta la cifra y lo dice', async () => {
      mockedGetPlan.mockResolvedValue({ ...eurPlan, items: [{ ...eurItem, catalogCurrency: null }], total: 100.55 });
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(
        within(table).getByText(/^Convenio Seguros Sol · precio de lista oculto: moneda del catálogo desconocida$/),
      ).toBeInTheDocument();
      expect(table).not.toHaveTextContent(/80\.000,00/);
    });

    it('DX-502: el formulario con la moneda del catálogo desconocida tampoco pinta la cifra', async () => {
      mockedGetPriceQuote.mockResolvedValue({
        basePrice: 80000,
        catalogCurrency: null,
        price: 100.55,
        source: 'AGREEMENT_PRICE_LIST',
        agreementId: 'ag-1',
        agreementName: 'Seguros Sol',
        membershipId: null,
        membershipName: null,
        allowDiscount: true,
        currency: 'EUR',
        referenceCurrency: 'EUR',
        referencePriceInPlan: 100.55,
        rate: null,
        rateMissing: false,
        missingRateCurrency: null,
      });
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      await user.type(screen.getByLabelText(/código fdi/i), '16');
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      expect(
        await screen.findByText(
          /^Convenio \(lista de precios\) · Seguros Sol · precio de lista oculto: moneda del catálogo desconocida$/,
        ),
      ).toBeInTheDocument();
    });

    it('el formulario dice el precio de lista en VES', async () => {
      mockedGetPriceQuote.mockResolvedValue({
        basePrice: 80000,
        catalogCurrency: 'VES',
        price: 100.55,
        source: 'AGREEMENT_PRICE_LIST',
        agreementId: 'ag-1',
        agreementName: 'Seguros Sol',
        membershipId: null,
        membershipName: null,
        allowDiscount: true,
        currency: 'EUR',
        referenceCurrency: 'EUR',
        referencePriceInPlan: 100.55,
        rate: null,
        rateMissing: false,
        missingRateCurrency: null,
      });
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      await user.type(screen.getByLabelText(/código fdi/i), '16');
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      expect(
        await screen.findByText(/^Convenio \(lista de precios\) · Seguros Sol · precio de lista VES 80\.000,00$/),
      ).toBeInTheDocument();
    });

    it('DX-513-bis: sin lista en EUR, la rebaja se mide frente al catálogo convertido (160 €), no frente a 80.000 «EUR»', async () => {
      mockedGetPriceQuote.mockResolvedValue({
        basePrice: 80000,
        catalogCurrency: 'VES',
        price: 80000,
        source: 'CATALOG',
        agreementId: null,
        agreementName: null,
        membershipId: null,
        membershipName: null,
        allowDiscount: true,
        currency: 'EUR',
        referenceCurrency: 'VES',
        referencePriceInPlan: 160,
        rate: { fromPerBase: 400, toPerBase: 0.8, source: 'MANUAL', rateDate: '2026-11-07' },
        rateMissing: false,
        missingRateCurrency: null,
      });
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      await user.type(screen.getByLabelText(/código fdi/i), '16');
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      const field = screen.getByLabelText('Precio', { exact: true });
      await user.clear(field);
      await user.type(field, '100,55');
      const notice = document.getElementById('tp-price-below-catalog');
      await waitFor(() => expect(notice).toHaveTextContent(/Rebaja de EUR\s59,45 sobre EUR\s160,00/));
      expect(notice).not.toHaveTextContent(/80\.000/);
      expect(document.getElementById('tp-price-converted')).toHaveTextContent(/^Catálogo: VES 80\.000,00 ≈ EUR\s160,00 \(tasa 1 EUR = 500 VES del .+, manual\)\.$/);
    });

    it('DX-502: con el catálogo en una moneda que no se sabe, el aviso no inventa cifra ni moneda', async () => {
      mockedGetPriceQuote.mockResolvedValue({
        basePrice: 80000,
        catalogCurrency: null,
        price: 80000,
        source: 'CATALOG',
        agreementId: null,
        agreementName: null,
        membershipId: null,
        membershipName: null,
        allowDiscount: true,
        currency: 'EUR',
        referenceCurrency: null,
        referencePriceInPlan: 80000,
        rate: null,
        rateMissing: false,
        missingRateCurrency: null,
      });
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      await user.type(screen.getByLabelText(/código fdi/i), '16');
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      const field = screen.getByLabelText('Precio', { exact: true });
      await user.clear(field);
      await user.type(field, '100,55');
      expect(
        await screen.findByText(/^Precio de catálogo en una moneda que no se sabe, sin convertir\./),
      ).toBeInTheDocument();
      expect(document.getElementById('tp-price-below-catalog')).not.toHaveTextContent(/80\.000|Rebaja de/);
    });

    it('B4: sin precio resuelto (falló), el aviso no pinta la rebaja ni la variante «en otra moneda»', async () => {
      mockedGetPriceQuote.mockRejectedValue(new Error('red'));
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      await user.type(screen.getByLabelText(/código fdi/i), '16');
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      const field = screen.getByLabelText('Precio', { exact: true });
      await user.clear(field);
      await user.type(field, '1');
      expect(document.getElementById('tp-price-below-catalog')).not.toHaveTextContent(/otra moneda|Rebaja de/);
    });

    it('el mismo importe sale con UN formato en el resumen, la tabla y la lista de abonos', async () => {
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      const totalCard = (await screen.findByText('Total')).closest('div') as HTMLElement;
      expect(within(totalCard).getByText(eurText(100.55))).toBeInTheDocument();
      const paidCard = (await screen.findByText('Pagado')).closest('div') as HTMLElement;
      expect(within(paidCard).getByText(eurText(100.55))).toBeInTheDocument();
      expect(within(table).getAllByText(eurText(100.55)).length).toBeGreaterThan(0);
      const paymentsTable = await openPaymentsTable(user);
      expect(within(paymentsTable).getByText(eurText(100.55))).toBeInTheDocument();
      // Ni el formato de `formatCurrency` («100,55 EUR») ni un símbolo.
      expect(document.body).not.toHaveTextContent(/100,55\sEUR|100,55\s€/);
    });
  });

  it('DX-097: la fecha por defecto del abono es hoy en la sede, no en el navegador (20:30 en Caracas = 00:30Z)', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-16T00:30:00.000Z'), advanceTimers: true });
    try {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      mockedGetPlanBalance.mockResolvedValue(balance1);
      mockedListPayments.mockResolvedValue([]);

      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(await screen.findByText('A pagar')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /^registrar abono$/i }));

      // La sede del fixture está en Caracas: el día es el 15, aunque en UTC ya
      // sea el 16.
      expect(paymentDateValue()).toBe('2026-10-15');
    } finally {
      jest.useRealTimers();
    }
  });

  it('"Registrar abono" toggles the form, defaulting moneda to the plan currency and fecha to today; submitting calls recordPayment then refreshes balance + list in place', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);
    mockedGetPlanBalance.mockResolvedValue(balance1);
    mockedListPayments.mockResolvedValue([]);

    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
    await screen.findByRole('table', { name: /ítems de la visita/i });
    expect(await screen.findByText('A pagar')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^registrar abono$/i }));

    const currencySelect = screen.getByLabelText<HTMLSelectElement>(/^moneda$/i);
    expect(currencySelect.value).toBe(plan1.currency);
    // `DatePicker` (segmentos): el día ISO viaja en su campo oculto.
    expect(screen.getByRole('group', { name: /^fecha$/i })).toBeInTheDocument();
    expect(paymentDateValue()).not.toBe('');

    // Picking a different currency from the select (Task 11: CurrencySelect
    // replaces the old free-text input) must be what's submitted — wait for
    // its (mocked `listCurrencies`) options to load in first. Scoped to this
    // select specifically: the "Nuevo plan" currency select above also
    // renders the same options once loaded.
    await waitFor(() => expect(currencySelect.querySelector('option[value="VES"]')).not.toBeNull());
    await user.selectOptions(currencySelect, 'VES');

    await user.type(screen.getByLabelText(/^monto$/i), '25000');

    // DX-376: antes de guardar, lo que cubre en la moneda del plan y con qué tasa.
    const preview = await screen.findByTestId('rp-rate-preview');
    await waitFor(() => expect(preview.textContent?.replace(/\s/g, ' ')).toContain('Equivalente en USDUSD 6,25'));
    expect(preview.textContent?.replace(/\s/g, ' ')).toContain('Pendiente tras el abonoUSD 79.993,75');
    expect(preview.textContent?.replace(/\s/g, ' ')).toMatch(/Se cobrará con 1 USD = VES 4\.000,00 \(manual · \d{2}\/\d{2}\/\d{4}\)/);
    // DX-386: el mismo formato que la «Tasa congelada» de cada abono, sin «US$».
    expect(preview).not.toHaveTextContent('US$');

    const newPayment = { ...payment1, id: 'pay-2', amount: 25000, currency: 'VES' };
    const updatedBalance = { ...balance1, paid: balance1.paid + 25000, balance: balance1.balance - 25000 };
    mockedRecordPayment.mockResolvedValue(newPayment);
    mockedGetPlanBalance.mockResolvedValueOnce(updatedBalance);
    mockedListPayments.mockResolvedValueOnce([newPayment]);

    await user.click(screen.getByRole('button', { name: /^registrar abono$/i }));

    await waitFor(() => expect(mockedRecordPayment).toHaveBeenCalledTimes(1));
    const [tokenArg, planIdArg, input] = mockedRecordPayment.mock.calls[0];
    expect(tokenArg).toBe(tok);
    expect(planIdArg).toBe('plan-1');
    expect(input.amount).toBe(25000);
    expect(input.currency).toBe('VES');
    // DX-097: el día civil, sin hora (la API lo guarda al mediodía de la sede).
    expect(input.paidAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(input.method).toBeUndefined();

    await waitFor(() => expect(mockedGetPlanBalance).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(mockedListPayments).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(sedeCurrencyText(updatedBalance.paid))).toBeInTheDocument();
  });

  it('DX-075: un día posterior a hoy en la sede se rechaza junto al campo, con el foco y sin llamar a la API', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);
    mockedGetPlanBalance.mockResolvedValue(balance1);
    mockedListPayments.mockResolvedValue([]);

    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
    await screen.findByRole('table', { name: /ítems de la visita/i });
    await user.click(await screen.findByRole('button', { name: /^registrar abono$/i }));

    await user.type(screen.getByLabelText(/^monto$/i), '25000');
    const [day] = within(screen.getByRole('group', { name: /^fecha$/i })).getAllByRole('spinbutton');
    await user.click(day);
    await user.keyboard('01012099');
    await user.click(screen.getByRole('button', { name: /^registrar abono$/i }));

    expect(await screen.findByText('La fecha de pago no puede ser posterior a hoy.')).toBeInTheDocument();
    expect(mockedRecordPayment).not.toHaveBeenCalled();
    expect(document.activeElement).toHaveAttribute('role', 'spinbutton');
    expect(document.activeElement?.closest('#tp-payment-date')).not.toBeNull();
  });

  it('DX-075: tras registrar el abono sale el aviso de éxito (toast) con el monto', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);
    mockedGetPlanBalance.mockResolvedValue(balance1);
    mockedListPayments.mockResolvedValue([]);
    mockedRecordPayment.mockResolvedValue({ ...payment1, id: 'pay-2', amount: 25000, currency: 'USD' });

    const user = userEvent.setup();
    render(
      <>
        <TreatmentPlansTab patientId="pat-1" token={tok} />
        <Toaster />
      </>,
    );
    await screen.findByRole('table', { name: /ítems de la visita/i });
    await user.click(await screen.findByRole('button', { name: /^registrar abono$/i }));
    await user.type(screen.getByLabelText(/^monto$/i), '25000');
    await user.click(screen.getByRole('button', { name: /^registrar abono$/i }));

    expect(await screen.findByText(/^Abono registrado: .*25\.000,00/)).toBeInTheDocument();
  });

  it('DX-377: el abono del plan usa los medios de la clínica, exige la referencia y confirma la repetida con motivo', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);
    mockedGetPlanBalance.mockResolvedValue(balance1);
    mockedListPayments.mockResolvedValue([]);
    mockedRecordPayment
      .mockRejectedValueOnce(
        new ApiError(409, 'Esta referencia ya se usó con este medio de pago en otro abono de los últimos 90 días.', {
          code: 'PAYMENT_REFERENCE_DUPLICATE',
        }),
      )
      .mockResolvedValueOnce({ ...payment1, id: 'pay-2' });

    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
    await screen.findByRole('table', { name: /ítems de la visita/i });
    await user.click(screen.getByRole('button', { name: /^registrar abono$/i }));
    await user.type(screen.getByLabelText(/^monto$/i), '100');
    const method = screen.getByLabelText<HTMLSelectElement>(/^método$/i);
    await waitFor(() => expect(method.querySelector('option[value="pm-mobile"]')).not.toBeNull());
    await user.selectOptions(method, 'pm-mobile');

    await user.click(screen.getByRole('button', { name: /^registrar abono$/i }));
    expect(await screen.findByText('Este medio de pago pide la referencia del pago.')).toBeInTheDocument();
    expect(mockedRecordPayment).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Referencia (obligatoria)'), '0412 555');
    await user.click(screen.getByRole('button', { name: /^registrar abono$/i }));
    expect(await screen.findByText(/Esta referencia ya se usó/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Motivo para registrarla igualmente'), 'Dos cuotas');
    await user.click(screen.getByRole('button', { name: 'Registrar igualmente' }));

    await waitFor(() => expect(mockedRecordPayment).toHaveBeenCalledTimes(2));
    const [first, second] = mockedRecordPayment.mock.calls;
    expect(first[2]).toEqual(expect.objectContaining({ paymentMethodId: 'pm-mobile', reference: '0412 555' }));
    expect(second[2]).toEqual(expect.objectContaining({ duplicateReferenceReason: 'Dos cuotas' }));
    // El reintento confirmado es el mismo abono: misma Idempotency-Key.
    expect(second[3]).toBe(first[3]);
  });

  it('"Anular" on an abono calls voidPayment then refreshes balance + list in place', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);
    mockedGetPlanBalance.mockResolvedValue(balance1);
    mockedListPayments.mockResolvedValue([payment1]);
    mockedVoidPayment.mockResolvedValue(undefined);

    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

    const paymentsTable = await openPaymentsTable(user);
    const row = within(paymentsTable)
      .getByText(sedeCurrencyText(payment1.amount))
      .closest('tr') as HTMLTableRowElement;

    const updatedBalance = { ...balance1, paid: 0, balance: balance1.billable, paymentsCount: 0 };
    mockedGetPlanBalance.mockResolvedValueOnce(updatedBalance);
    mockedListPayments.mockResolvedValueOnce([]);

    await pickRowAction(user, row, /^anular$/i);
    // La fila ya no anula directamente: abre la confirmación.
    const confirm = await screen.findByRole('dialog', { name: /anular este abono/i });
    expect(mockedVoidPayment).not.toHaveBeenCalled();
    // paste, no type: teclear tecla a tecla roza el timeout de 5 s aquí.
    await user.click(within(confirm).getByLabelText(/motivo de la anulación/i));
    await user.paste('Cobro duplicado');
    await user.click(within(confirm).getByRole('button', { name: 'Anular abono' }));

    await waitFor(() => expect(mockedVoidPayment).toHaveBeenCalledWith(tok, 'pay-1', 'Cobro duplicado'));
    await waitFor(() => expect(mockedGetPlanBalance).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(mockedListPayments).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/este plan todavía no tiene abonos/i)).toBeInTheDocument();
  });

  it('cada abono muestra su número de recibo y «Recibo» abre el recibo de caja de ESE abono (DX-136)', async () => {
    mockedListPlans.mockResolvedValue([plan1]);
    mockedGetPlan.mockResolvedValue(plan1Detail);
    mockedGetPlanBalance.mockResolvedValue(balance1);
    mockedListPayments.mockResolvedValue([payment1, { ...payment1, id: 'pay-old', receiptNumber: null, amount: 1000 }]);
    mockedGetReceipt.mockResolvedValue(paymentReceiptFixture({ paymentId: 'pay-1', reference: 'PRI-000001' }));

    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

    const paymentsTable = await openPaymentsTable(user);
    expect(within(paymentsTable).getByText('PRI-000001')).toBeInTheDocument();
    // Un abono anterior a la numeración no se renumera: «Sin serie».
    expect(within(paymentsTable).getByText('Sin serie')).toBeInTheDocument();
    const row = within(paymentsTable)
      .getByText(sedeCurrencyText(payment1.amount))
      .closest('tr') as HTMLTableRowElement;
    await pickRowAction(user, row, /^recibo$/i);

    const dialog = await screen.findByRole('dialog', { name: /recibo de caja/i });
    expect(await within(dialog).findByTestId('receipt-document')).toHaveTextContent('N.º PRI-000001');
    expect(mockedGetReceipt).toHaveBeenCalledWith(tok, 'pay-1');

    await user.click(within(dialog).getAllByRole('button', { name: /^cerrar$/i })[0]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  // Error-states ladder (Task 8): each `text-danger-text` site classified by what
  // the user can still do — see task-8-report.md for the full table.
  describe('DX-417: aceptación parcial en la cabecera del plan', () => {
    const original = plan({
      id: 'plan-1',
      status: 'ACCEPTED',
      acceptedAt: '2026-10-20T15:00:00.000Z',
      partialPendingPlanId: 'plan-2',
    });
    const pending = plan({
      id: 'plan-2',
      status: 'PRESENTED',
      createdAt: '2026-10-20T15:00:00.000Z',
      splitFromPlanId: 'plan-1',
    });
    const day = SEDE_FMT.civilDate('2026-10-20');

    beforeEach(() => {
      mockedListPlans.mockResolvedValue([original, pending]);
      mockedGetPlan.mockImplementation(async (_t, id) =>
        id === 'plan-2' ? { ...pending, items: [item1], total: item1.price } : { ...original, items: [item2], total: item2.price },
      );
    });

    it('el original: chip «Aceptado parcialmente» y el enlace al pendiente, que lo selecciona', async () => {
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const line = await screen.findByTestId('tp-plan-status-line');
      await waitFor(() => expect(within(line).getByText('Aceptado parcialmente')).toBeInTheDocument());
      expect(within(line).getByText('Aceptado parcialmente').closest('[data-status]')).toHaveAttribute(
        'data-status',
        'PARTIAL',
      );
      const link = await screen.findByRole('button', { name: /Lo no aceptado está en el presupuesto pendiente del/ });
      await waitFor(() => expect(link).toHaveTextContent(`Lo no aceptado está en el presupuesto pendiente del ${day}`));
      await user.click(link);
      await waitFor(() => expect(screen.getByLabelText('Plan')).toHaveValue('plan-2'));
      const pendingLine = await screen.findByTestId('tp-plan-status-line');
      await waitFor(() => expect(within(pendingLine).getByText('Pendiente de aceptación parcial')).toBeInTheDocument());
      expect(mockedGetPlan).toHaveBeenLastCalledWith(tok, 'plan-2');
    });

    it('el pendiente: chip propio, «Resto del plan aceptado el …» al original y el sufijo «· pendiente» en el selector', async () => {
      const user = userEvent.setup();
      mockedListPlans.mockResolvedValue([pending, original]);
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const select = await screen.findByLabelText('Plan');
      const options = within(select).getAllByRole('option');
      expect(options[0].textContent).toMatch(/· pendiente$/);
      expect(options[1].textContent).not.toMatch(/pendiente/);
      const line = await screen.findByTestId('tp-plan-status-line');
      expect(within(line).getByText('Pendiente de aceptación parcial')).toBeInTheDocument();
      const back = await screen.findByRole('button', { name: /Resto del plan aceptado el/ });
      await waitFor(() => expect(back).toHaveTextContent(`Resto del plan aceptado el ${day}`));
      await user.click(back);
      await waitFor(() => expect(select).toHaveValue('plan-1'));
    });

    it('DX-206: el plan de las cuotas de socio no se abre por defecto y, abierto, no deja presupuestar en él', async () => {
      const user = userEvent.setup();
      const fees = plan({ id: 'plan-fees', status: 'ACCEPTED', membershipFeesOf: 'Sonrisa al día' });
      mockedListPlans.mockResolvedValue([fees, plan1]);
      mockedGetPlan.mockImplementation((_t, id) =>
        Promise.resolve(id === fees.id ? { ...plan1Detail, ...fees, items: [] } : plan1Detail),
      );
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const select = await screen.findByLabelText('Plan');
      await waitFor(() => expect(select).toHaveValue('plan-1'));
      expect(await screen.findByRole('form', { name: 'Agregar ítem' })).toBeInTheDocument();
      expect(within(select).getAllByRole('option')[0].textContent).toMatch(/^Cuotas de Sonrisa al día · /);

      await user.selectOptions(select, fees.id);
      expect(await screen.findByText(/Aquí solo se cobran las cuotas de «Sonrisa al día»/)).toBeInTheDocument();
      expect(screen.queryByRole('form', { name: 'Agregar ítem' })).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Estado del plan')).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Imprimir presupuesto/ })).not.toBeInTheDocument();
    });

    it('un plan sin partir no lleva chip ni enlace', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByTestId('tp-plan-status-line');
      expect(screen.queryByText('Aceptado parcialmente')).not.toBeInTheDocument();
      expect(screen.queryByText(/presupuesto pendiente del/)).not.toBeInTheDocument();
    });
  });

  describe('DX-417 ronda 1: el pendiente ya respondido, la segunda partición y el éxito', () => {
    const day = SEDE_FMT.civilDate('2026-10-20');
    const original = plan({
      id: 'plan-1',
      status: 'ACCEPTED',
      acceptedAt: '2026-10-20T15:00:00.000Z',
      partialPendingPlanId: 'plan-2',
    });

    it('I-1: un pendiente ya aceptado lleva el chip normal, sin «pendiente», y conserva el enlace al original', async () => {
      const accepted = plan({
        id: 'plan-2',
        status: 'ACCEPTED',
        createdAt: '2026-10-20T15:00:00.000Z',
        splitFromPlanId: 'plan-1',
        acceptedAt: '2026-10-27T15:00:00.000Z',
        acceptance: { signerName: 'Ana', acceptedAt: '2026-10-27T15:00:00.000Z', remote: null, portal: null },
      });
      mockedListPlans.mockResolvedValue([accepted, original]);
      mockedGetPlan.mockImplementation(async (_t, id) =>
        id === 'plan-2' ? { ...accepted, items: [item2], total: item2.price } : { ...original, items: [item2], total: item2.price },
      );
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const select = await screen.findByLabelText('Plan');
      expect(within(select).getAllByRole('option')[0].textContent).not.toMatch(/pendiente/);
      const line = await screen.findByTestId('tp-plan-status-line');
      expect(within(line).getByText('Aceptado')).toBeInTheDocument();
      expect(within(line).queryByText('Pendiente de aceptación parcial')).not.toBeInTheDocument();
      const back = await screen.findByRole('button', { name: /Resto del plan aceptado el/ });
      await waitFor(() => expect(back).toHaveTextContent(`Resto del plan aceptado el ${day}`));
    });

    it('M-5: un pendiente aceptado otra vez en parte enlaza a su original y a su nuevo pendiente', async () => {
      const middle = plan({
        id: 'plan-2',
        status: 'ACCEPTED',
        createdAt: '2026-10-20T15:00:00.000Z',
        splitFromPlanId: 'plan-1',
        partialPendingPlanId: 'plan-3',
        acceptedAt: '2026-10-27T15:00:00.000Z',
      });
      const last = plan({ id: 'plan-3', status: 'PRESENTED', createdAt: '2026-10-27T15:00:00.000Z', splitFromPlanId: 'plan-2' });
      mockedListPlans.mockResolvedValue([middle, original, last]);
      mockedGetPlan.mockImplementation(async (_t, id) => ({
        ...[middle, original, last].find((p) => p.id === id)!,
        items: [item2],
        total: item2.price,
      }));
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const line = await screen.findByTestId('tp-plan-status-line');
      expect(within(line).getByText('Aceptado parcialmente')).toBeInTheDocument();
      expect(await screen.findByRole('button', { name: /Resto del plan aceptado el/ })).toBeInTheDocument();
      const forward = screen.getByRole('button', { name: /Lo no aceptado está en el presupuesto pendiente del/ });
      await waitFor(() =>
        expect(forward).toHaveTextContent(`Lo no aceptado está en el presupuesto pendiente del ${SEDE_FMT.civilDate('2026-10-27')}`),
      );
      await user.click(forward);
      await waitFor(() => expect(screen.getByLabelText('Plan')).toHaveValue('plan-3'));
    });

    describe('M-8: aceptar en parte desde la ficha', () => {
      beforeAll(() => {
        jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
          () =>
            ({
              setTransform: jest.fn(),
              clearRect: jest.fn(),
              beginPath: jest.fn(),
              moveTo: jest.fn(),
              lineTo: jest.fn(),
              stroke: jest.fn(),
            }) as unknown as CanvasRenderingContext2D,
        );
        jest.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => 'data:image/png;base64,FIRMA');
      });
      afterAll(() => jest.restoreAllMocks());
      afterEach(() => {
        const actual = jest.requireActual('../../lib/treatment-plans/plan-quote-api');
        jest.mocked(getPlanQuote).mockImplementation(actual.getPlanQuote);
        jest.mocked(previewPartialAcceptance).mockImplementation(actual.previewPartialAcceptance);
        jest.mocked(acceptPlan).mockImplementation(actual.acceptPlan);
      });

      it('aviso de éxito con «Ver el pendiente», el original seleccionado y lista y detalle al día', async () => {
        const user = userEvent.setup();
        const presented = plan({ id: 'plan-1', status: 'PRESENTED', presentedAt: '2026-10-01T15:00:00.000Z' });
        const proposed2 = { ...item2, status: 'PROPOSED' as const };
        const pending = plan({ id: 'plan-2', status: 'PRESENTED', createdAt: '2026-10-20T15:00:00.000Z', splitFromPlanId: 'plan-1' });
        mockedListPlans.mockResolvedValueOnce([presented]).mockResolvedValue([original, pending]);
        mockedGetPlan.mockImplementation(async (_t, id) => {
          const listed = await mockedListPlans.mock.results.at(-1)!.value;
          const p = (listed as typeof original[]).find((x) => x.id === id) ?? presented;
          return { ...p, items: p.id === 'plan-2' ? [proposed2] : [item1, proposed2], total: 0 };
        });
        const quote = planQuoteFixture({ planStatus: 'PRESENTED', currency: 'USD' });
        jest.mocked(getPlanQuote).mockResolvedValue(quote);
        jest.mocked(previewPartialAcceptance).mockResolvedValue({
          accepted: planQuoteFixture({ currency: 'USD', items: [quote.items[0]], contentHash: 'h-i1' }),
          pending: { items: [quote.items[1]], totals: [{ currency: 'USD', gross: 1, discount: 0, net: 1, agreementSaving: 0 }] },
          original: { totals: [{ currency: 'USD', gross: 2, discount: 0, net: 2, agreementSaving: 0 }] },
          repricing: null,
        });
        jest.mocked(acceptPlan).mockResolvedValue(
          planQuoteFixture({
            planStatus: 'ACCEPTED',
            acceptance: { ...SIGNED_ACCEPTANCE, pendingPlanId: 'plan-2', pendingItemIds: ['item-2'], pendingTotal: 1 },
          }),
        );
        render(
          <>
            <TreatmentPlansTab patientId="pat-1" token={discountDentistToken} />
            <Toaster />
          </>,
        );
        await user.click(await screen.findByRole('button', { name: 'Aceptar en parte' }));
        const dialog = await screen.findByRole('dialog', { name: 'Aceptar en parte' });
        await user.click(await within(dialog).findByLabelText('Aceptar Implante'));
        await within(dialog).findByRole('region', { name: 'Totales de la aceptación parcial' });
        await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));
        const canvas = await within(dialog).findByRole('img', { name: 'Firma del paciente' });
        fireEvent.pointerDown(canvas, { clientX: 5, clientY: 5, pointerId: 1 });
        fireEvent.pointerMove(canvas, { clientX: 50, clientY: 30, pointerId: 1 });
        fireEvent.pointerUp(canvas, { pointerId: 1 });
        const detailCalls = mockedGetPlan.mock.calls.length;
        const listCalls = mockedListPlans.mock.calls.length;
        await user.click(within(dialog).getByRole('button', { name: 'Aceptar en parte y firmar' }));

        expect(await screen.findByText('Presupuesto aceptado en parte')).toBeInTheDocument();
        await waitFor(() => expect(screen.getByLabelText('Plan')).toHaveValue('plan-1'));
        await waitFor(() => expect(within(screen.getByLabelText('Plan')).getAllByRole('option')).toHaveLength(2));
        // Detalle y lista al día (el saldo, solo con un rol que cobra: el odontólogo no lo ve).
        expect(mockedListPlans.mock.calls.length).toBeGreaterThan(listCalls);
        expect(mockedGetPlan.mock.calls.length).toBeGreaterThan(detailCalls);
        await user.click(screen.getByRole('button', { name: 'Ver el pendiente' }));
        await waitFor(() => expect(screen.getByLabelText('Plan')).toHaveValue('plan-2'));
      });
    });
  });

  describe('DX-379: la validez del presupuesto en la cabecera del plan', () => {
    // Un borrador impreso también tiene validez; el panel de opciones solo la
    // repite en un plan presentado, así que aquí sale una sola vez.
    const day = SEDE_FMT.civilDate('2026-11-06');
    const dated = { ...plan1, quoteIssuedOn: '2026-10-07', quoteValidUntil: '2026-11-06' };

    it('vencido: chip «Vencido · valía hasta el …» junto al estado', async () => {
      mockedListPlans.mockResolvedValue([{ ...dated, quoteExpired: true }]);
      mockedGetPlan.mockResolvedValue({ ...plan1Detail, ...dated, quoteExpired: true });
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const chip = await screen.findByTestId('quote-expired');
      await waitFor(() => expect(chip).toHaveTextContent(`Vencido · valía hasta el ${day}`));
      expect(chip).toHaveAttribute('data-status', 'EXPIRED');
    });

    it('vigente: «Válido hasta el …» junto al estado', async () => {
      mockedListPlans.mockResolvedValue([{ ...dated, quoteExpired: false }]);
      mockedGetPlan.mockResolvedValue({ ...plan1Detail, ...dated, quoteExpired: false });
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const line = await screen.findByTestId('quote-valid-until');
      await waitFor(() => expect(line).toHaveTextContent(`Válido hasta el ${day}`));
      expect(screen.queryByTestId('quote-expired')).not.toBeInTheDocument();
    });

    it.each(['ACCEPTED', 'REJECTED'] as const)(
      '%s con una validez ya pasada: nada en la cabecera (I-1)',
      async (status) => {
        const past = { ...dated, quoteValidUntil: '2026-10-01', quoteExpired: false, status };
        mockedListPlans.mockResolvedValue([past]);
        mockedGetPlan.mockResolvedValue({ ...plan1Detail, ...past });
        render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
        await screen.findByRole('table', { name: /ítems de la visita/i });
        expect(screen.queryByTestId('quote-valid-until')).not.toBeInTheDocument();
        expect(screen.queryByTestId('quote-expired')).not.toBeInTheDocument();
      },
    );

    describe('DX-379 (C): el selector de estado de un presupuesto vencido', () => {
      const presented = { ...dated, status: 'PRESENTED' as const, presentedAt: '2026-10-07T12:00:00.000Z' };

      it('vencido: no ofrece «Aceptado» y explica que se acepta con firma', async () => {
        mockedListPlans.mockResolvedValue([{ ...presented, quoteExpired: true }]);
        mockedGetPlan.mockResolvedValue({ ...plan1Detail, ...presented, quoteExpired: true });
        render(<TreatmentPlansTab patientId="pat-1" token={discountDentistToken} />);
        const select = await screen.findByLabelText<HTMLSelectElement>(/^estado del plan$/i);
        const options = within(select).getAllByRole('option').map((o) => o.getAttribute('value'));
        expect(options).not.toContain('ACCEPTED');
        expect(options).toContain('CANCELLED');
        expect(screen.getByText('Vencido: acéptalo con firma para elegir cómo.')).toHaveAttribute(
          'id',
          select.getAttribute('aria-describedby'),
        );
      });

      it('vigente: «Aceptado» sigue en el selector, sin el aviso', async () => {
        mockedListPlans.mockResolvedValue([{ ...presented, quoteExpired: false }]);
        mockedGetPlan.mockResolvedValue({ ...plan1Detail, ...presented, quoteExpired: false });
        render(<TreatmentPlansTab patientId="pat-1" token={discountDentistToken} />);
        const select = await screen.findByLabelText<HTMLSelectElement>(/^estado del plan$/i);
        expect(within(select).getAllByRole('option').map((o) => o.getAttribute('value'))).toContain('ACCEPTED');
        expect(screen.queryByText('Vencido: acéptalo con firma para elegir cómo.')).not.toBeInTheDocument();
      });

      it('409 QUOTE_EXPIRED (venció con la pantalla abierta): dice el mensaje y recarga el plan, ya sin «Aceptado»', async () => {
        const user = userEvent.setup();
        mockedListPlans.mockResolvedValue([{ ...presented, quoteExpired: false }]);
        mockedGetPlan
          .mockResolvedValueOnce({ ...plan1Detail, ...presented, quoteExpired: false })
          .mockResolvedValue({ ...plan1Detail, ...presented, quoteExpired: true });
        mockedUpdatePlan.mockRejectedValueOnce(
          new ApiError(409, 'El presupuesto venció el 06/11/2026: acéptalo con firma para elegir cómo.', {
            code: 'QUOTE_EXPIRED',
          }),
        );
        render(<TreatmentPlansTab patientId="pat-1" token={discountDentistToken} />);
        const select = await screen.findByLabelText<HTMLSelectElement>(/^estado del plan$/i);
        await user.selectOptions(select, 'ACCEPTED');
        expect(
          await screen.findByText('El presupuesto venció el 06/11/2026: acéptalo con firma para elegir cómo.'),
        ).toBeInTheDocument();
        await waitFor(() => expect(mockedGetPlan).toHaveBeenCalledTimes(2));
        await waitFor(() =>
          expect(
            within(screen.getByLabelText<HTMLSelectElement>(/^estado del plan$/i))
              .getAllByRole('option')
              .map((o) => o.getAttribute('value')),
          ).not.toContain('ACCEPTED'),
        );
      });
    });

    it('sin fechas (plan anterior): nada', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(screen.queryByTestId('quote-expired')).not.toBeInTheDocument();
      expect(screen.queryByTestId('quote-valid-until')).not.toBeInTheDocument();
    });
  });

  describe('DX-109: planes no cobrables o cerrados', () => {
    it('un plan rechazado deshabilita «Registrar abono» con el motivo, no ofrece plan de cuotas y congela los ítems', async () => {
      const rejected = { ...plan1Detail, status: 'REJECTED' as const };
      mockedListPlans.mockResolvedValue([{ ...plan1, status: 'REJECTED' as const }]);
      mockedGetPlan.mockResolvedValue(rejected);

      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });

      const payButton = await screen.findByRole('button', { name: /^registrar abono$/i });
      expect(payButton).toBeDisabled();
      expect(payButton).toHaveAccessibleDescription(
        'Este plan está «Rechazado»: no admite abonos ni planes de cuotas.',
      );
      expect(await screen.findByText('Un plan rechazado o cancelado no se financia en cuotas.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /crear plan de pagos/i })).not.toBeInTheDocument();
      // El vacío de abonos no invita a registrar uno.
      expect(await screen.findByText(/este plan todavía no tiene abonos/i)).toBeInTheDocument();
      expect(screen.queryByText(/registra el primer abono/i)).not.toBeInTheDocument();

      expect(
        screen.getByText('Este plan está «Rechazado»: sus ítems ya no se pueden añadir, cambiar ni quitar.'),
      ).toBeInTheDocument();
      expect(screen.queryByRole('form', { name: /agregar ítem/i })).not.toBeInTheDocument();
      for (const select of screen.getAllByLabelText(/estado del ítem/i)) {
        expect(select).toBeDisabled();
      }
      expect(screen.queryByRole('button', { name: /^quitar$/i })).not.toBeInTheDocument();
    });

    it('cambiar el estado desde el selector refresca el saldo sin recargar (QA DX-109)', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      mockedGetPlanBalance.mockResolvedValue(balance1);
      mockedUpdatePlan.mockResolvedValue({ ...plan1, status: 'CANCELLED' });

      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      const billableCard = (await screen.findByText('A pagar')).closest('div') as HTMLElement;
      expect(within(billableCard).getByText(sedeCurrencyText(balance1.billable))).toBeInTheDocument();

      mockedGetPlan.mockResolvedValue({ ...plan1Detail, status: 'CANCELLED' });
      mockedListPlans.mockResolvedValue([{ ...plan1, status: 'CANCELLED' }]);
      mockedGetPlanBalance.mockResolvedValue({ ...balance1, billable: 0, balance: 0 });
      await user.selectOptions(screen.getByLabelText(/^estado del plan$/i), 'CANCELLED');

      await waitFor(() => {
        const card = screen.getByText('A pagar').closest('div') as HTMLElement;
        expect(within(card).getByText(sedeCurrencyText(0))).toBeInTheDocument();
      });
    });

    it('un plan completado sigue cobrando, pero sus ítems quedan congelados', async () => {
      const completed = { ...plan1Detail, status: 'COMPLETED' as const };
      mockedListPlans.mockResolvedValue([{ ...plan1, status: 'COMPLETED' as const }]);
      mockedGetPlan.mockResolvedValue(completed);

      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });

      expect(await screen.findByRole('button', { name: /^registrar abono$/i })).toBeEnabled();
      expect(await screen.findByRole('button', { name: /crear plan de pagos/i })).toBeInTheDocument();
      expect(screen.queryByRole('form', { name: /agregar ítem/i })).not.toBeInTheDocument();
    });

    it('en un plan completado, un ítem aceptado se puede marcar como realizado (y nada más)', async () => {
      const completed = { ...plan1Detail, status: 'COMPLETED' as const };
      mockedListPlans.mockResolvedValue([{ ...plan1, status: 'COMPLETED' as const }]);
      mockedGetPlan.mockResolvedValue(completed);
      mockedUpdateItem.mockResolvedValue({ ...item2, status: 'DONE' });

      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });

      expect(
        screen.getByText(
          'Este plan está «Completado»: sus ítems ya no se pueden añadir, cambiar ni quitar. Solo puedes marcar como realizado un procedimiento que quedó aceptado.',
        ),
      ).toBeInTheDocument();
      // Propuesto: congelado. Aceptado: solo puede pasar a realizado.
      expect(within(table).getByRole('combobox', { name: /estado del ítem del diente 11/i })).toBeDisabled();
      const accepted = within(table).getByRole<HTMLSelectElement>('combobox', {
        name: /estado del ítem del diente 26/i,
      });
      expect(accepted).toBeEnabled();
      expect(within(accepted).getByRole<HTMLOptionElement>('option', { name: 'Propuesto' }).disabled).toBe(true);
      expect(within(accepted).getByRole<HTMLOptionElement>('option', { name: 'Realizado' }).disabled).toBe(false);

      await user.selectOptions(accepted, 'DONE');
      // DX-050: antes, quién lo realizó (la única que atiende viene elegida).
      const dialog = await screen.findByRole('dialog', { name: 'Marcar como realizado' });
      await waitFor(() =>
        expect(within(dialog).getByRole('combobox', { name: 'Profesional que lo realizó' })).toHaveValue('u-laura'),
      );
      expect(mockedUpdateItem).not.toHaveBeenCalled();
      await user.click(within(dialog).getByRole('button', { name: 'Marcar realizado' }));
      await waitFor(() =>
        expect(mockedUpdateItem).toHaveBeenCalledWith(tok, 'plan-1', 'item-2', {
          status: 'DONE',
          performedById: 'u-laura',
        }),
      );
    });
  });

  describe('SEC-050 · ítem de un cargo por inasistencia', () => {
    const adminToken = `h.${btoa(JSON.stringify({ sub: 'u-admin', tenantId: 't1', role: 'ADMIN' }))}.s`;
    const dentistToken = `h.${btoa(JSON.stringify({ sub: 'u-den', tenantId: 't1', role: 'DENTIST' }))}.s`;
    const feeItem: TreatmentPlanItem = {
      ...item1,
      id: 'item-fee',
      toothNumber: '',
      status: 'DONE',
      cancellationFeeAppointmentId: 'appt-1',
    };
    const feePlan = { ...plan1, status: 'ACCEPTED' as const, optionLabel: 'Cargos administrativos' };

    function renderFeePlan(token: string) {
      mockedListPlans.mockResolvedValue([feePlan]);
      mockedGetPlan.mockResolvedValue({ ...feePlan, items: [feeItem, item2], total: feeItem.price + item2.price });
      render(<TreatmentPlansTab patientId="pat-1" token={token} />);
    }

    it.each([
      ['DENTIST', dentistToken],
      ['ADMIN', adminToken],
    ])('%s: sin «Quitar» ni cambio de estado en el ítem del cargo; el ítem normal, como hoy', async (_role, token) => {
      renderFeePlan(token);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      const rows = within(table).getAllByRole('row').slice(1);
      const feeRow = rows.find((r) => within(r).queryByText(/Cargo por inasistencia/))!;
      const normalRow = rows.find((r) => r !== feeRow)!;
      expect(within(feeRow).queryByRole('button', { name: 'Quitar' })).not.toBeInTheDocument();
      expect(within(feeRow).getByRole('combobox')).toBeDisabled();
      expect(within(normalRow).getByRole('button', { name: 'Quitar' })).toBeInTheDocument();
      expect(within(normalRow).getByRole('combobox')).toBeEnabled();
      // La lista móvil tampoco lo ofrece: un solo «Quitar» (el del ítem normal) por vista.
      expect(screen.getAllByRole('button', { name: 'Quitar' })).toHaveLength(2);
    });

    it('DENTIST no ve «Anular cargo»', async () => {
      renderFeePlan(dentistToken);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(screen.queryByRole('button', { name: /Anular cargo/ })).not.toBeInTheDocument();
    });

    it('un solo cargo: «Anular cargo» nombra el ítem y el importe, sin numeración (DX-343)', async () => {
      renderFeePlan(adminToken);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      const action = within(table).getByRole('button', { name: /Anular cargo/ });
      expect(action).toHaveAccessibleName(/^Anular cargo: Resina, .*50\.000/);
      expect(screen.queryByText(/^Cargo 1 de/)).not.toBeInTheDocument();
    });

    it('varios cargos iguales: cada «Anular cargo» tiene un nombre único que coincide con su fila (DX-343)', async () => {
      const second = { ...feeItem, id: 'item-fee-2', cancellationFeeAppointmentId: 'appt-2' };
      mockedListPlans.mockResolvedValue([feePlan]);
      mockedGetPlan.mockResolvedValue({ ...feePlan, items: [feeItem, second], total: feeItem.price * 2 });
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      const rows = within(table).getAllByRole('row').slice(1);
      expect(within(rows[0]).getByRole('button', { name: /Anular cargo/ })).toHaveAccessibleName(
        /^Anular cargo 1 de 2: Resina, .*50\.000/,
      );
      expect(within(rows[0]).getByText('Cargo 1 de 2')).toBeInTheDocument();
      expect(within(rows[1]).getByRole('button', { name: /Anular cargo/ })).toHaveAccessibleName(
        /^Anular cargo 2 de 2: Resina, .*50\.000/,
      );
      expect(within(rows[1]).getByText('Cargo 2 de 2')).toBeInTheDocument();
      // Las tarjetas (móvil) dicen lo mismo: dos nombres por cargo, uno por vista.
      const names = screen.getAllByRole('button', { name: /Anular cargo/ }).map((b) => b.getAttribute('aria-label'));
      expect(new Set(names).size).toBe(2);
      expect(names.some((name) => name?.includes('item-fee'))).toBe(false);
    });

    it('«Cargo n de N» sigue el orden en pantalla (visita a visita), no el de los ítems (DX-343)', async () => {
      // El primer cargo de `items` se movió a la visita 2: en pantalla va segundo.
      const movedFirst = { ...feeItem, visit: 2 };
      const second = { ...feeItem, id: 'item-fee-2', cancellationFeeAppointmentId: 'appt-2', visit: 1 };
      mockedListPlans.mockResolvedValue([feePlan]);
      mockedGetPlan.mockResolvedValue({ ...feePlan, items: [movedFirst, second], total: feeItem.price * 2 });
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      const visit1 = await screen.findByRole('table', { name: 'Ítems de la visita 1' });
      const visit2 = screen.getByRole('table', { name: 'Ítems de la visita 2' });
      expect(within(visit1).getByText('Cargo 1 de 2')).toBeInTheDocument();
      expect(within(visit1).getByRole('button', { name: /Anular cargo/ })).toHaveAccessibleName(/^Anular cargo 1 de 2:/);
      expect(within(visit2).getByText('Cargo 2 de 2')).toBeInTheDocument();
      expect(within(visit2).getByRole('button', { name: /Anular cargo/ })).toHaveAccessibleName(/^Anular cargo 2 de 2:/);
    });

    it('cada tabla nombra su visita y ninguna repite el encabezado de los ítems (DX-343)', async () => {
      mockedListPlans.mockResolvedValue([feePlan]);
      mockedGetPlan.mockResolvedValue({
        ...feePlan,
        items: [feeItem, { ...item2, visit: 2 }],
        total: feeItem.price + item2.price,
      });
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      await screen.findByRole('table', { name: 'Ítems de la visita 1' });
      const heading = screen.getByRole('heading', { name: 'Ítems del plan de tratamiento' });
      const names = screen.getAllByRole('table').map((t) => t.querySelector('caption')?.textContent);
      expect(names).toEqual(expect.arrayContaining(['Ítems de la visita 1', 'Ítems de la visita 2']));
      expect(names).not.toContain(heading.textContent);
    });

    it('tras un 409, si releer el plan falla, los ítems ceden su sitio al error de sección y Reintentar los trae (DX-343)', async () => {
      const fresh = { ...feePlan, items: [item2], total: item2.price };
      mockedListPlans.mockResolvedValue([feePlan]);
      mockedGetPlan
        .mockResolvedValueOnce({ ...feePlan, items: [feeItem, item2], total: feeItem.price + item2.price })
        .mockRejectedValueOnce(new Error('red'))
        .mockResolvedValue(fresh);
      jest.mocked(voidCancellationFee).mockRejectedValueOnce(new ApiError(409, 'El cargo ya está anulado.'));
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      await user.click(within(table).getByRole('button', { name: /Anular cargo/ }));
      const dialog = await screen.findByRole('dialog', { name: 'Anular el cargo' });
      await user.type(within(dialog).getByLabelText('Motivo'), 'Cargo erróneo');
      await user.click(within(dialog).getByRole('button', { name: 'Anular cargo' }));
      await within(dialog).findByText('El cargo ya está anulado.');
      expect(within(dialog).getByRole('status')).toHaveTextContent(/cambió mientras lo tenías abierto/);
      await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
      const failure = await screen.findByRole('alert');
      expect(failure).toHaveTextContent('No pudimos actualizar el plan.');
      // Sin datos fiables no queda ni la tabla vieja ni un «Actualizando…» que ya no es verdad.
      expect(screen.queryByRole('table', { name: /ítems de la visita/i })).not.toBeInTheDocument();
      expect(screen.queryByText(/Actualizando el estado del cargo/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Anular cargo/ })).not.toBeInTheDocument();
      await user.click(within(failure).getByRole('button', { name: 'Reintentar' }));
      const refreshed = await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(within(refreshed).queryByRole('button', { name: /Anular cargo/ })).not.toBeInTheDocument();
    });

    it('tras un 409, al cerrar el foco va al encabezado de los ítems (DX-343)', async () => {
      mockedListPlans.mockResolvedValue([feePlan]);
      mockedGetPlan
        .mockResolvedValueOnce({ ...feePlan, items: [feeItem, item2], total: feeItem.price + item2.price })
        .mockResolvedValue({ ...feePlan, items: [item2], total: item2.price });
      jest.mocked(voidCancellationFee).mockRejectedValueOnce(new ApiError(409, 'El cargo ya está anulado.'));
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      await user.click(within(table).getByRole('button', { name: /Anular cargo/ }));
      const dialog = await screen.findByRole('dialog', { name: 'Anular el cargo' });
      await user.type(within(dialog).getByLabelText('Motivo'), 'Cargo erróneo');
      await user.click(within(dialog).getByRole('button', { name: 'Anular cargo' }));
      await within(dialog).findByText('El cargo ya está anulado.');
      // La relectura quita la fila del cargo (y con ella el botón que abrió el diálogo).
      await waitFor(() => expect(screen.queryAllByRole('button', { name: /Anular cargo \d|Anular cargo:/, hidden: true })).toHaveLength(0));
      await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
      await waitFor(() => expect(screen.getByRole('heading', { name: 'Ítems del plan de tratamiento' })).toHaveFocus());
    });

    it('ignora la respuesta tardía del plan anterior tras un conflicto', async () => {
      let resolveOld!: (value: typeof feePlan & { items: TreatmentPlanItem[]; total: number }) => void;
      const oldDetail = { ...feePlan, items: [feeItem], total: feeItem.price };
      mockedListPlans.mockResolvedValue([feePlan, plan2]);
      mockedGetPlan.mockResolvedValueOnce(oldDetail)
        .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
        .mockResolvedValue(plan2Detail);
      jest.mocked(voidCancellationFee).mockRejectedValueOnce(new ApiError(409, 'Cargo actualizado'));
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      await user.click(within(table).getByRole('button', { name: /Anular cargo/ }));
      const dialog = await screen.findByRole('dialog', { name: 'Anular el cargo' });
      await user.type(within(dialog).getByLabelText('Motivo'), 'Cargo erróneo');
      await user.click(within(dialog).getByRole('button', { name: 'Anular cargo' }));
      await within(dialog).findByText('Cargo actualizado');
      await user.click(within(dialog).getByRole('button', { name: 'Cerrar' }));
      await user.selectOptions(screen.getByLabelText(/^plan$/i), 'plan-2');
      await waitFor(() => expect(mockedGetPlan).toHaveBeenCalledWith(adminToken, 'plan-2'));
      await act(async () => { resolveOld(oldDetail); });
      expect(screen.getByLabelText<HTMLSelectElement>(/^plan$/i)).toHaveValue('plan-2');
      expect(screen.queryByRole('button', { name: /Anular cargo/ })).not.toBeInTheDocument();
    });

    it('ADMIN anula el cargo con motivo y el plan se refresca', async () => {
      jest.mocked(voidCancellationFee).mockResolvedValue({} as never);
      const user = userEvent.setup();
      renderFeePlan(adminToken);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      await user.click(within(table).getByRole('button', { name: /Anular cargo/ }));
      const dialog = await screen.findByRole('dialog', { name: 'Anular el cargo' });
      await user.type(within(dialog).getByLabelText('Motivo'), 'Cargo generado por error');
      const calls = mockedGetPlan.mock.calls.length;
      await user.click(within(dialog).getByRole('button', { name: 'Anular cargo' }));
      await waitFor(() =>
        expect(voidCancellationFee).toHaveBeenCalledWith(adminToken, 'appt-1', 'Cargo generado por error'),
      );
      await waitFor(() => expect(mockedGetPlan.mock.calls.length).toBeGreaterThan(calls));
      expect(screen.getByRole('heading', { name: 'Ítems del plan de tratamiento' })).toHaveFocus();
      expect(mockedRemoveItem).not.toHaveBeenCalled();
    });
  });

  describe('DX-050 · quién realizó cada ítem', () => {
    const adminToken = `h.${btoa(JSON.stringify({ sub: 'u-admin', tenantId: 't1', role: 'ADMIN' }))}.s`;
    const otherDentistToken = `h.${btoa(JSON.stringify({ sub: 'u-otra', tenantId: 't1', role: 'DENTIST' }))}.s`;
    const doneByLaura: TreatmentPlanItem = {
      ...item2,
      status: 'DONE',
      performedById: 'u-laura',
      performedByName: 'Dra. Laura Gómez',
      performedLocationId: 'loc-norte',
      performedLocationName: 'Sede Norte',
      // 02:30Z: el 19 en Caracas (la pantalla) y el 20 en Berlín (la sede donde se realizó).
      completedAt: '2026-10-20T02:30:00.000Z',
    };
    const legacyDone: TreatmentPlanItem = { ...item1, id: 'item-9', toothNumber: '47', status: 'DONE' };

    afterEach(() => {
      // La sede de la prueba de la fecha por fila no se hereda en las siguientes.
      jest.mocked(listLocations).mockResolvedValue([clinicLocation({ currency: 'VES' })]);
    });

    it('la ficha dice quién, cuándo y en qué sede, o «Sin atribuir»', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue({ ...plan1, items: [doneByLaura, legacyDone], total: 0 });
      // La pantalla es Caracas (12 h); «Sede Norte» es Berlín: la fecha sale con el reloj de la sede donde se realizó (DX-354b, E1).
      jest.mocked(listLocations).mockResolvedValue([
        clinicLocation({ currency: 'VES' }),
        { ...STAMP_SEDES.berlin, id: 'loc-norte', name: 'Sede Norte' },
      ]);
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      const line = `Realizado por Dra. Laura Gómez · ${dateIn('berlin', doneByLaura.completedAt!)} · Sede Norte`;
      expect(dateIn('berlin', doneByLaura.completedAt!)).not.toBe(dateIn('caracas', doneByLaura.completedAt!));
      expect(await within(table).findByText(line)).toBeInTheDocument();
      expect(within(table).getByText('Sin atribuir')).toBeInTheDocument();
      // La lista móvil dice lo mismo.
      expect(screen.getAllByText(line)).toHaveLength(2);
    });

    it('si la sede donde se realizó no se conoce, la fecha es «—» con el aviso (no la de la pantalla)', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue({ ...plan1, items: [doneByLaura], total: 0 });
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(await within(table).findByText('Realizado por Dra. Laura Gómez · — · Sede Norte')).toBeInTheDocument();
      expect(await screen.findAllByText(/No se pudo saber el formato regional o el reloj de la sede/)).toHaveLength(1);
    });

    it('otra dentista no puede sacarlo de «Realizado» ni corregirlo', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue({ ...plan1, items: [doneByLaura], total: 0 });
      render(<TreatmentPlansTab patientId="pat-1" token={otherDentistToken} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      const select = within(table).getByRole('combobox', { name: /estado del ítem del diente 26/i });
      expect(within(select).getByRole('option', { name: 'Aceptado' })).toBeDisabled();
      expect(within(table).queryByRole('button', { name: /corregir quién/i })).not.toBeInTheDocument();
    });

    it('un ADMIN corrige quién lo realizó desde la ficha', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue({ ...plan1, items: [doneByLaura], total: 0 });
      jest.mocked(listStaff).mockResolvedValue([
        { userId: 'u-laura', fullName: 'Dra. Laura Gómez', role: 'DENTIST', locationIds: null },
        { userId: 'u-admin', fullName: 'Dr. Owner', role: 'ADMIN', locationIds: null },
      ]);
      mockedUpdateItem.mockResolvedValue({ ...doneByLaura, performedById: 'u-admin' });
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      const select = within(table).getByRole('combobox', { name: /estado del ítem del diente 26/i });
      expect(within(select).getByRole('option', { name: 'Aceptado' })).toBeEnabled();
      await user.click(within(table).getByRole('button', { name: /^Corregir quién realizó el ítem del diente 26 · / }));
      const dialog = await screen.findByRole('dialog', { name: 'Corregir quién lo realizó' });
      const performer = within(dialog).getByRole('combobox', { name: 'Profesional que lo realizó' });
      await waitFor(() => expect(performer).toHaveValue('u-laura'));
      await user.selectOptions(performer, 'u-admin');
      await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
      await waitFor(() =>
        expect(mockedUpdateItem).toHaveBeenCalledWith(adminToken, 'plan-1', 'item-2', {
          performedById: 'u-admin',
        }),
      );
    });

    it('un ADMIN atribuye un «Sin atribuir»: el modal pide sede y fecha (DX-305)', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue({ ...plan1, items: [legacyDone], total: 0 });
      jest.mocked(listStaff).mockResolvedValue([
        { userId: 'u-laura', fullName: 'Dra. Laura Gómez', role: 'DENTIST', locationIds: null },
      ]);
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(within(table).queryByRole('button', { name: /corregir quién/i })).not.toBeInTheDocument();
      await user.click(
        within(table).getByRole('button', { name: /^Atribuir quién, cuándo y dónde se realizó el ítem del diente 47 · / }),
      );
      const dialog = await screen.findByRole('dialog', { name: 'Atribuir el procedimiento' });
      expect(within(dialog).getByRole('combobox', { name: 'Sede donde se realizó' })).toBeInTheDocument();
      expect(within(dialog).getByRole('group', { name: 'Fecha en que se realizó' })).toBeInTheDocument();
    });

    it('volver de «Realizado» a aceptado no pide profesional', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue({ ...plan1, items: [doneByLaura], total: 0 });
      mockedUpdateItem.mockResolvedValue({ ...item2 });
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      await user.selectOptions(
        within(table).getByRole('combobox', { name: /estado del ítem del diente 26/i }),
        'ACCEPTED',
      );
      await waitFor(() =>
        expect(mockedUpdateItem).toHaveBeenCalledWith(adminToken, 'plan-1', 'item-2', { status: 'ACCEPTED' }),
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  describe('error states ladder', () => {
    it('cuando no hay planes que mostrar, usa el estado de sección con reintento (escalón 1: loadError)', async () => {
      mockedListPlans.mockRejectedValueOnce(new ApiError(500, 'Error del servidor'));

      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('No pudimos cargar los planes de tratamiento.');
      expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
      // Rung-1 copy with its own retry affordance drops "Intenta de nuevo."
      expect(screen.queryByText(/intenta de nuevo/i)).not.toBeInTheDocument();
    });

    it('un refresh en segundo plano fallido de los planes se muestra como un toast, no como una franja roja (escalón 3: refreshError)', async () => {
      mockedListPlans
        // Initial mount load.
        .mockResolvedValueOnce([plan1])
        // `refreshPlansInPlace()`, called after "Nuevo plan" reuses the
        // existing empty DRAFT below — this is what we rig to fail.
        .mockRejectedValueOnce(new ApiError(500, 'No se pudo refrescar'));
      mockedGetPlan
        // Initial plan-detail load (has items, so the table renders).
        .mockResolvedValueOnce(plan1Detail)
        // `findReusableDraftPlan`'s emptiness check on plan1 — reports it
        // empty so "Nuevo plan" takes the reuse path (straight into
        // `refreshPlansInPlace()`) instead of POSTing a new plan.
        .mockResolvedValueOnce({ ...plan1, items: [], total: 0 });

      const user = userEvent.setup();
      render(
        <>
          <TreatmentPlansTab patientId="pat-1" token={tok} />
          <Toaster />
        </>,
      );
      await screen.findByRole('table', { name: /ítems de la visita/i });

      // No inline red strip for a background refresh failure.
      expect(screen.queryAllByRole('alert')).toHaveLength(0);

      await user.click(screen.getByRole('button', { name: /^nuevo plan$/i }));

      const toastText = await screen.findByText('No pudimos actualizar los planes de tratamiento.');
      expect(toastText.closest('[role="alert"]')).toBeNull();
      expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
      expect(screen.queryByText(/intenta de nuevo/i)).not.toBeInTheDocument();

      // Fix round 1: the toast's retry must trigger a genuinely fresh fetch
      // (via `reloadKey`, not a stale captured closure) — not just show a
      // button that does nothing.
      mockedListPlans.mockResolvedValueOnce([plan1]);
      await user.click(screen.getByRole('button', { name: 'Reintentar' }));
      await waitFor(() => expect(mockedListPlans).toHaveBeenCalledTimes(3));
    });

    it('crear un plan que falla se muestra junto al botón que se acaba de pulsar (escalón 4: createPlanError)', async () => {
      mockedListPlans.mockResolvedValueOnce([]);
      mockedCreatePlan.mockRejectedValueOnce(new ApiError(500, 'No se pudo crear'));

      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByText(/todavía no tiene un plan de tratamiento/i);

      await user.click(screen.getByRole('button', { name: /^nuevo plan$/i }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('No pudimos crear el plan. Intenta de nuevo.');
    });

    it('el detalle del plan que falla al cargar usa el estado de sección con reintento, y el reintento limpia el error y muestra el contenido (escalón 1: planDetailError)', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockRejectedValueOnce(new ApiError(500, 'No se pudo cargar el plan'));

      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('No pudimos cargar el plan.');
      expect(screen.queryByText(/intenta de nuevo/i)).not.toBeInTheDocument();

      // Revisión final #1: `refreshPlanDetail` no limpiaba `planDetailError`,
      // así que aunque el reintento tuviera éxito el `SectionError` seguía
      // en pantalla para siempre y ocultaba los datos ya cargados. La
      // aserción (b) — que desaparece — es la que lo habría cazado.
      mockedGetPlan.mockResolvedValueOnce(plan1Detail);
      await user.click(screen.getByRole('button', { name: 'Reintentar' }));

      await waitFor(() => expect(mockedGetPlan).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
      await screen.findByRole('table', { name: /ítems de la visita/i });
    });

    it('un refresh en segundo plano fallido del detalle del plan se muestra como un toast (escalón 3: planDetailRefreshError)', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedUpdatePlan.mockResolvedValue({ ...plan1, status: 'ACCEPTED' });
      mockedGetPlan
        .mockResolvedValueOnce(plan1Detail)
        .mockRejectedValueOnce(new ApiError(500, 'No se pudo refrescar el plan'));

      const user = userEvent.setup();
      render(
        <>
          <TreatmentPlansTab patientId="pat-1" token={tok} />
          <Toaster />
        </>,
      );
      await screen.findByRole('table', { name: /ítems de la visita/i });

      const planStatusSelect = screen.getByLabelText<HTMLSelectElement>(/^estado del plan$/i);
      await user.selectOptions(planStatusSelect, 'CANCELLED');

      const toastText = await screen.findByText('No pudimos actualizar el plan.');
      expect(toastText.closest('[role="alert"]')).toBeNull();
      expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();

      // Fix round 1: retry must bump `planDetailReloadKey` and genuinely
      // re-fetch, not replay a stale closure.
      mockedGetPlan.mockResolvedValueOnce({ ...plan1Detail, status: 'ACCEPTED' });
      await user.click(screen.getByRole('button', { name: 'Reintentar' }));
      await waitFor(() => expect(mockedGetPlan).toHaveBeenCalledTimes(3));
    });

    it('un toast de refresh obsoleto: cambiar de plan antes de pulsar "Reintentar" reintenta el plan actualmente seleccionado, no el original (Minor: cobertura de plan obsoleto)', async () => {
      mockedListPlans.mockResolvedValue([plan1, plan2]);
      mockedUpdatePlan.mockResolvedValue({ ...plan1, status: 'ACCEPTED' });
      // Persistent fallback for any call beyond the three explicit ones below
      // — the toast's retry, fired after switching to plan2, should land
      // here (a *fourth* call, for plan2).
      mockedGetPlan.mockResolvedValue(plan2Detail);
      mockedGetPlan
        .mockResolvedValueOnce(plan1Detail) // 1: initial load, plan1
        .mockRejectedValueOnce(new ApiError(500, 'No se pudo refrescar el plan')) // 2: refreshPlanDetail after status change, plan1
        .mockResolvedValueOnce(plan2Detail); // 3: initial load, plan2 (selector switch)

      const user = userEvent.setup();
      render(
        <>
          <TreatmentPlansTab patientId="pat-1" token={tok} />
          <Toaster />
        </>,
      );
      await screen.findByRole('table', { name: /ítems de la visita/i });

      const planStatusSelect = screen.getByLabelText<HTMLSelectElement>(/^estado del plan$/i);
      await user.selectOptions(planStatusSelect, 'CANCELLED');

      // Plan 1's background refresh fails — its toast appears, built with an
      // `onRetry` that only bumps `planDetailReloadKey` (see the component's
      // comment on `refreshPlanDetail`'s catch: it re-reads `selectedPlanId`
      // fresh rather than closing over it, precisely so a leftover toast
      // can't replay a stale plan id).
      await screen.findByText('No pudimos actualizar el plan.');
      await waitFor(() => expect(mockedGetPlan).toHaveBeenCalledTimes(2));

      // Switch plans *while the plan-1 toast is still on screen* — nothing
      // dismisses it.
      const planSelect = screen.getByLabelText<HTMLSelectElement>(/^plan$/i);
      await user.selectOptions(planSelect, 'plan-2');
      await screen.findByRole('table', { name: /ítems de la visita/i });
      await waitFor(() => expect(mockedGetPlan).toHaveBeenCalledTimes(3));
      expect(mockedGetPlan).toHaveBeenNthCalledWith(3, tok, 'plan-2');

      // Now click the *stale* toast's retry. It reads `selectedPlanId` fresh
      // at click time — plan-2, the currently selected plan — not plan-1,
      // the plan the toast was originally about.
      await user.click(screen.getByRole('button', { name: 'Reintentar' }));
      await waitFor(() => expect(mockedGetPlan).toHaveBeenCalledTimes(4));
      expect(mockedGetPlan).toHaveBeenNthCalledWith(4, tok, 'plan-2');
    });

    it('un cambio de estado del plan que falla se muestra en línea (escalón 4: planStatusError)', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      mockedUpdatePlan.mockRejectedValueOnce(new ApiError(500, 'No se pudo cambiar el estado'));

      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });

      const planStatusSelect = screen.getByLabelText<HTMLSelectElement>(/^estado del plan$/i);
      await user.selectOptions(planStatusSelect, 'CANCELLED');

      const alert = await screen.findByText('No pudimos actualizar el estado del plan. Intenta de nuevo.');
      expect(alert.closest('[role="alert"]')).not.toBeNull();
    });

    it('quitar un ítem que falla se muestra dentro del diálogo de confirmación (escalón 4: removeItemError)', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      mockedRemoveItem.mockRejectedValueOnce(new ApiError(500, 'No se pudo quitar'));

      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      const row = within(table).getByText('11').closest('tr') as HTMLTableRowElement;

      await user.click(within(row).getByRole('button', { name: /quitar/i }));
      const confirm = await screen.findByRole('dialog', { name: /quitar este ítem del plan/i });
      await user.click(within(confirm).getByRole('button', { name: 'Quitar ítem' }));

      const alert = await screen.findByText('No pudimos quitar el ítem. Intenta de nuevo.');
      expect(alert.closest('[role="alert"]')).not.toBeNull();
      // El fallo se queda donde el usuario decidió: el diálogo sigue abierto.
      expect(screen.getByRole('dialog', { name: /quitar este ítem del plan/i })).toBeInTheDocument();
    });

    it('el saldo/abonos que fallan al cargar usan el estado de sección con reintento, y el reintento limpia el error y muestra el contenido (escalón 1: paymentsError)', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      mockedGetPlanBalance.mockRejectedValueOnce(new ApiError(500, 'No se pudo cargar el saldo'));

      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('No pudimos cargar el saldo.');
      expect(screen.queryByText(/intenta de nuevo/i)).not.toBeInTheDocument();

      // Revisión final #1: mismo bug que planDetailError, en
      // `refreshBalanceAndPayments`, que tampoco limpiaba `paymentsError`.
      mockedGetPlanBalance.mockResolvedValueOnce(balance1);
      await user.click(screen.getByRole('button', { name: 'Reintentar' }));

      await waitFor(() => expect(mockedGetPlanBalance).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
      // The balance grid ("A pagar"/"Pagado"/"Saldo") is the content gated by
      // `!paymentsError && planBalance` — it renders regardless of whether
      // there happen to be any abonos yet (the default mock resolves an
      // empty list, so the abonos table itself would be an `EmptyState`, not
      // a `table`).
      await screen.findByText('A pagar');
    });

    it('un refresh en segundo plano fallido del saldo/abonos se muestra como un toast (escalón 3: paymentsRefreshError)', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      mockedVoidPayment.mockResolvedValue(undefined);
      mockedGetPlanBalance
        .mockResolvedValueOnce(balance1)
        .mockRejectedValueOnce(new ApiError(500, 'No se pudo refrescar el saldo'));
      mockedListPayments.mockResolvedValue([payment1]);

      const user = userEvent.setup();
      render(
        <>
          <TreatmentPlansTab patientId="pat-1" token={tok} />
          <Toaster />
        </>,
      );
      const paymentsTable = await openPaymentsTable(user);
      const row = within(paymentsTable)
        .getByText(sedeCurrencyText(payment1.amount))
        .closest('tr') as HTMLTableRowElement;

      await pickRowAction(user, row, /^anular$/i);
      const confirm = await screen.findByRole('dialog', { name: /anular este abono/i });
      // paste, no type: teclear tecla a tecla roza el timeout de 5 s aquí.
      await user.click(within(confirm).getByLabelText(/motivo de la anulación/i));
      await user.paste('Cobro duplicado');
      await user.click(within(confirm).getByRole('button', { name: 'Anular abono' }));

      const toastText = await screen.findByText('No pudimos actualizar el saldo.');
      expect(toastText.closest('[role="alert"]')).toBeNull();
      expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();

      // Fix round 1: retry must bump `paymentsReloadKey` and genuinely
      // re-fetch, not replay a stale closure.
      mockedGetPlanBalance.mockResolvedValueOnce(balance1);
      await user.click(screen.getByRole('button', { name: 'Reintentar' }));
      await waitFor(() => expect(mockedGetPlanBalance).toHaveBeenCalledTimes(3));
    });

    it('anular un abono que falla se muestra dentro del diálogo de confirmación (escalón 4: paymentActionError)', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      mockedGetPlanBalance.mockResolvedValue(balance1);
      mockedListPayments.mockResolvedValue([payment1]);
      mockedVoidPayment.mockRejectedValueOnce(new ApiError(500, 'No se pudo anular'));

      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const paymentsTable = await openPaymentsTable(user);
      const row = within(paymentsTable)
        .getByText(sedeCurrencyText(payment1.amount))
        .closest('tr') as HTMLTableRowElement;

      await pickRowAction(user, row, /^anular$/i);
      const confirm = await screen.findByRole('dialog', { name: /anular este abono/i });
      // paste, no type: teclear tecla a tecla roza el timeout de 5 s aquí.
      await user.click(within(confirm).getByLabelText(/motivo de la anulación/i));
      await user.paste('Cobro duplicado');
      await user.click(within(confirm).getByRole('button', { name: 'Anular abono' }));

      // Un 500 no enseña el texto del servidor (puede venir en inglés): la
      // copia genérica en español (DX-057).
      const alert = await screen.findByText('No pudimos anular el abono. Intenta de nuevo.');
      expect(alert.closest('[role="alert"]')).not.toBeNull();
      expect(screen.getByRole('dialog', { name: /anular este abono/i })).toBeInTheDocument();
    });

    it('anular un abono que ya no está activo (404 en inglés de la API) explica en español qué pasó', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      mockedGetPlanBalance.mockResolvedValue(balance1);
      mockedListPayments.mockResolvedValue([payment1]);
      mockedVoidPayment.mockRejectedValueOnce(new ApiError(404, 'Payment not found'));

      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const paymentsTable = await openPaymentsTable(user);
      const row = within(paymentsTable)
        .getByText(sedeCurrencyText(payment1.amount))
        .closest('tr') as HTMLTableRowElement;

      await pickRowAction(user, row, /^anular$/i);
      const confirm = await screen.findByRole('dialog', { name: /anular este abono/i });
      // paste, no type: teclear tecla a tecla roza el timeout de 5 s aquí.
      await user.click(within(confirm).getByLabelText(/motivo de la anulación/i));
      await user.paste('Cobro duplicado');
      await user.click(within(confirm).getByRole('button', { name: 'Anular abono' }));

      const alert = await within(confirm).findByRole('alert');
      expect(alert).toHaveTextContent(/ya estaba anulado o ya no existe/i);
      expect(alert).not.toHaveTextContent('Payment not found');
    });

    it('agregar un ítem que falla en el backend se muestra en línea junto al formulario (escalón 4: addItemError)', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      mockedAddItem.mockRejectedValueOnce(new ApiError(400, 'Precio requerido'));

      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });

      await user.type(screen.getByLabelText(/código fdi/i), '16');
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));

      const alert = await screen.findByText('Precio requerido');
      expect(alert.closest('[role="alert"]')).not.toBeNull();
    });
  });

  describe('presupuesto y aceptación firmada (DX-012)', () => {
    // Token de clínica con rol (solo se leen los claims para decidir qué pintar).
    const dentistToken = `h.${btoa(JSON.stringify({ sub: 'u1', tenantId: 't1', role: 'DENTIST' }))}.s`;
    const signedDetail = {
      ...plan1Detail,
      status: 'ACCEPTED' as const,
      items: [{ ...item1, status: 'ACCEPTED' as const }, item2],
      acceptance: { signerName: 'Ana García', acceptedAt: '2026-10-16T15:30:00.000Z', remote: null, portal: null },
    };

    it('ofrece «Imprimir presupuesto» y «Aceptar con firma» en un plan sin firmar', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue({ ...plan1Detail, acceptance: null });
      render(<TreatmentPlansTab patientId="pat-1" token={dentistToken} />);
      const link = await screen.findByRole('link', { name: /imprimir presupuesto/i });
      expect(link).toHaveAttribute('href', '/print/patients/pat-1/treatment-plans/plan-1');
      expect(screen.getByRole('button', { name: 'Aceptar con firma' })).toBeInTheDocument();
    });

    it('un plan firmado lo dice y congela sus ítems: sin «Quitar», sin «Agregar ítem», sin volver a propuesto ni a borrador', async () => {
      mockedListPlans.mockResolvedValue([{ ...plan1, status: 'ACCEPTED' }]);
      mockedGetPlan.mockResolvedValue(signedDetail);
      render(<TreatmentPlansTab patientId="pat-1" token={dentistToken} />);

      expect(
        await screen.findByText(`Aceptado y firmado por Ana García el ${dateTimeIn('caracas', '2026-10-16T15:30:00.000Z')}`),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Aceptar con firma' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^quitar$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('form', { name: /agregar ítem/i })).not.toBeInTheDocument();
      const [statusSelect] = screen.getAllByLabelText(/^Estado del ítem del diente 11 · /);
      expect(within(statusSelect).getByRole('option', { name: 'Propuesto' })).toBeDisabled();
      expect(within(statusSelect).getByRole('option', { name: 'Realizado' })).toBeEnabled();
      // Máquina de estados (DX-040): un plan aceptado solo pasa a completado o
      // cancelado; volver a borrador ni se ofrece.
      const planStatus = screen.getByLabelText(/estado del plan/i);
      expect(within(planStatus).queryByRole('option', { name: 'Borrador' })).not.toBeInTheDocument();
      expect(
        within(planStatus)
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual(['Aceptado', 'Completado', 'Cancelado']);
    });

    it('el selector de estado solo ofrece transiciones válidas; «Aceptado» solo a quien decide el plan (DX-040)', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      const assistantToken = `h.${btoa(JSON.stringify({ sub: 'u2', tenantId: 't1', role: 'ASSISTANT' }))}.s`;
      const { unmount } = render(<TreatmentPlansTab patientId="pat-1" token={dentistToken} />);
      const forDentist = await screen.findByLabelText(/^estado del plan$/i);
      expect(within(forDentist).getAllByRole('option').map((o) => o.textContent)).toEqual([
        'Borrador',
        'Aceptado',
        'Cancelado',
      ]);
      expect(screen.getByRole('button', { name: 'Presentar al paciente' })).toBeInTheDocument();
      unmount();
      clearSessionStore(); // FE-031: la caché de sesión no pasa a la vista siguiente

      render(<TreatmentPlansTab patientId="pat-1" token={assistantToken} />);
      const forAssistant = await screen.findByLabelText(/^estado del plan$/i);
      expect(within(forAssistant).getAllByRole('option').map((o) => o.textContent)).toEqual([
        'Borrador',
        'Cancelado',
      ]);
      expect(screen.queryByRole('button', { name: 'Presentar al paciente' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Crear alternativa' })).toBeInTheDocument();
    });

    it('con opciones A/B, el selector las nombra y el detalle las compara (DX-040)', async () => {
      const optionA = { ...plan1, optionGroupId: 'plan-1', optionLabel: 'Opción A: implante', status: 'PRESENTED' as const };
      const optionB = {
        ...plan1,
        id: 'plan-b',
        optionGroupId: 'plan-1',
        optionLabel: 'Opción B: puente',
        status: 'PRESENTED' as const,
      };
      mockedListPlans.mockResolvedValue([optionA, optionB]);
      mockedGetPlan.mockImplementation((_t, id) =>
        Promise.resolve(id === 'plan-b' ? { ...plan1Detail, ...optionB } : { ...plan1Detail, ...optionA }),
      );
      render(<TreatmentPlansTab patientId="pat-1" token={dentistToken} />);
      const select = await screen.findByLabelText<HTMLSelectElement>(/^plan$/i);
      expect(within(select).getAllByRole('option')[1].textContent).toMatch(/Presentado · Opción B: puente$/);
      expect(await screen.findByRole('heading', { name: 'Comparar opciones' })).toBeInTheDocument();
      expect(await screen.findByRole('listitem', { name: 'Opción B: puente' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Marcar rechazado' })).toBeInTheDocument();
    });

    it('el descuento del ítem se envía al agregarlo y se muestra en la fila', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue({
        ...plan1Detail,
        items: [{ ...item1, discount: 5000 }, item2],
        total: plan1Detail.total - 5000,
      });
      mockedAddItem.mockResolvedValue({ ...item1, id: 'item-3' });
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(
        within(table).getByText(`Descuento −${sedeCurrencyText(5000)}`),
      ).toBeInTheDocument();

      await user.type(screen.getByLabelText(/código fdi/i), '16');
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      await user.type(screen.getByLabelText(/descuento/i), '2500');
      await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));
      await waitFor(() =>
        expect(mockedAddItem).toHaveBeenCalledWith(tok, 'plan-1', {
          toothNumber: '16',
          catalogItemId: 'cat-1',
          discount: 2500,
        }, expect.any(String)),
      );
    });

    it('un descuento mayor que el precio se rechaza antes de enviar', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });

      await user.type(screen.getByLabelText(/código fdi/i), '16');
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      await user.type(screen.getByLabelText(/descuento/i), '60000');
      await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));
      expect(
        await screen.findByText('El descuento debe ser un monto válido, no mayor que el precio.'),
      ).toBeInTheDocument();
      expect(mockedAddItem).not.toHaveBeenCalled();
    });
    // Revisión DX-241 (2.ª pasada): un precio o descuento ambiguo dice por qué
    // (no un «monto válido» genérico) y no llega a la API.
    it.each([
      ['Precio', 'El precio no se entiende.'],
      ['Descuento (opcional)', 'El descuento no se entiende.'],
    ])('«1.50.0» en «%s» se rechaza con el motivo antes de enviar', async (label, lead) => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });

      await user.type(screen.getByLabelText(/código fdi/i), '16');
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      const field = screen.getByLabelText(label, { exact: true });
      await user.clear(field);
      await user.type(field, '1.50.0');
      await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));
      // QA DX-241 (BUG-1): el motivo va junto al campo, que queda inválido y
      // enlazado al error, como en el resto de formularios de dinero.
      await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
      expect(describedText(field)).toMatch(new RegExp(`${lead} No sabemos leer «1\\.50\\.0»`));
      expect(mockedAddItem).not.toHaveBeenCalled();
      // Al volver a escribir, el error se va.
      await user.type(field, '0');
      expect(field).not.toHaveAttribute('aria-invalid');
    });

    it('«-50» en el descuento y un descuento mayor que el precio marcan el campo «Descuento»', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });

      await user.type(screen.getByLabelText(/código fdi/i), '16');
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      const field = screen.getByLabelText('Descuento (opcional)', { exact: true });
      await user.type(field, '-50');
      await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));
      await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
      expect(describedText(field)).toContain(moneyInputCopy.signed);

      await user.clear(field);
      await user.type(field, '60000');
      await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));
      await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
      expect(describedText(field)).toContain('El descuento debe ser un monto válido, no mayor que el precio.');
      expect(mockedAddItem).not.toHaveBeenCalled();
    });

    it.each(['1.50.0', '-50', '0'])('«%s» en el monto de «Registrar abono» marca el campo y no envía', async (text) => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      mockedGetPlanBalance.mockResolvedValue(balance1);
      mockedListPayments.mockResolvedValue([]);
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(await screen.findByText('A pagar')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /^registrar abono$/i }));
      const field = screen.getByLabelText(/^monto$/i);
      await user.type(field, text);
      await user.click(screen.getByRole('button', { name: /^registrar abono$/i }));
      await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
      const expected =
        text === '1.50.0' ? /No sabemos leer «1\.50\.0»/ : text === '-50' ? /sin signo/ : /Escribe un importe mayor que 0\./;
      expect(describedText(field)).toMatch(expected);
      expect(mockedRecordPayment).not.toHaveBeenCalled();
    });
  });
  describe('tope de descuento por rol y «Descuento %» (DX-204)', () => {
    beforeEach(() => {
      mockedGetPlanBalance.mockResolvedValue(emptyBalance());
      mockedListPayments.mockResolvedValue([]);
      mockedGetPaymentPlan.mockResolvedValue(null);
      mockedListCurrencies.mockResolvedValue([]);
      mockedGetDiscountPolicy.mockResolvedValue(DISCOUNT_POLICY);
    });

    it('un DENTIST no puede agregar un 15 %: aviso en español y no se envía', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={discountDentistToken} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      await waitFor(() => expect(mockedGetDiscountPolicy).toHaveBeenCalled());

      await user.type(screen.getByLabelText(/código fdi/i), '16');
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      await user.type(screen.getByLabelText(/^descuento/i), '7500');
      await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));
      expect(
        await screen.findByText('Tu rol permite hasta un 10 % de descuento por ítem.'),
      ).toBeInTheDocument();
      expect(mockedAddItem).not.toHaveBeenCalled();
    });

    it('por encima del umbral el formulario exige el motivo y lo envía', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      mockedAddItem.mockResolvedValue({ ...item1, id: 'item-3' });
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={discountAdminToken} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      await waitFor(() => expect(mockedGetDiscountPolicy).toHaveBeenCalled());

      await user.type(screen.getByLabelText(/código fdi/i), '16');
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      await user.type(screen.getByLabelText(/^descuento/i), '10000');
      expect(screen.getByText('Por encima del 10 % el motivo es obligatorio.')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));
      expect(await screen.findByText('Elige el motivo del descuento.')).toBeInTheDocument();
      expect(mockedAddItem).not.toHaveBeenCalled();

      await user.selectOptions(screen.getByLabelText('Motivo del descuento'), 'LOYALTY');
      await user.type(screen.getByLabelText('Nota del motivo (opcional)'), 'Viene hace 10 años');
      await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));
      await waitFor(() =>
        expect(mockedAddItem).toHaveBeenCalledWith(discountAdminToken, 'plan-1', {
          toothNumber: '16',
          catalogItemId: 'cat-1',
          discount: 10000,
          discountReason: 'LOYALTY',
          discountReasonNote: 'Viene hace 10 años',
        }, expect.any(String)),
      );
    });

    it('«Descuento %» sobre los ítems seleccionados aplica y refresca el plan', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      mockedApplyBulkDiscount.mockResolvedValue({
        items: [
          { ...item1, discount: 2500 },
          { ...item2, discount: 4000 },
        ],
        skippedNoDiscount: 0,
      });
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={discountDentistToken} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      await waitFor(() => expect(mockedGetDiscountPolicy).toHaveBeenCalled());

      const bulk = screen.getByRole('button', { name: 'Descuento %' });
      expect(bulk).toBeDisabled();
      await user.click(within(table).getByRole('checkbox', { name: /^Seleccionar el ítem del diente 11 · / }));
      await user.click(within(table).getByRole('checkbox', { name: /^Seleccionar el ítem del diente 26 · / }));
      expect(screen.getByText('2 ítems seleccionados')).toBeInTheDocument();
      await user.click(bulk);

      const dialog = await screen.findByRole('dialog');
      await user.type(within(dialog).getByLabelText('Porcentaje de descuento'), '5');
      await user.click(within(dialog).getByRole('button', { name: 'Aplicar descuento' }));
      await waitFor(() =>
        expect(mockedApplyBulkDiscount).toHaveBeenCalledWith(discountDentistToken, 'plan-1', {
          itemIds: ['item-1', 'item-2'],
          percent: 5,
        }),
      );
      expect(await screen.findByText('Descuento aplicado a 2 ítems.')).toBeInTheDocument();
      await waitFor(() => expect(mockedGetPlan.mock.calls.length).toBeGreaterThan(1));
    });

    it('DENTIST: aplicar «Descuento %» no relee saldo ni abonos (403) ni lanza un toast', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      mockedGetPlanBalance.mockRejectedValue(new ApiError(403, 'Forbidden'));
      mockedListPayments.mockRejectedValue(new ApiError(403, 'Forbidden'));
      mockedApplyBulkDiscount.mockResolvedValue({
        items: [{ ...item1, discount: 2500 }],
        skippedNoDiscount: 0,
      });
      const user = userEvent.setup();
      render(
        <>
          <TreatmentPlansTab patientId="pat-1" token={discountDentistToken} />
          <Toaster />
        </>,
      );
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      await waitFor(() => expect(mockedGetDiscountPolicy).toHaveBeenCalled());
      await user.click(within(table).getByRole('checkbox', { name: /^Seleccionar el ítem del diente 11 · / }));
      await user.click(screen.getByRole('button', { name: 'Descuento %' }));
      const dialog = await screen.findByRole('dialog');
      await user.type(within(dialog).getByLabelText('Porcentaje de descuento'), '5');
      await user.click(within(dialog).getByRole('button', { name: 'Aplicar descuento' }));
      expect(await screen.findByText('Descuento aplicado a 1 ítem.')).toBeInTheDocument();
      await waitFor(() => expect(mockedGetPlan.mock.calls.length).toBeGreaterThan(1));
      // Puerta por rol: ni una petición de cobro, ni toast, ni sección de abonos.
      expect(mockedGetPlanBalance).not.toHaveBeenCalled();
      expect(mockedListPayments).not.toHaveBeenCalled();
      expect(screen.queryByText('No pudimos actualizar el saldo.')).not.toBeInTheDocument();
      expect(screen.queryByText(/Forbidden/)).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Abonos y saldo' })).not.toBeInTheDocument();
    });

    it('a token without a readable role is not a billing role: no balance requests, no «Abonos y saldo»', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      render(<TreatmentPlansTab patientId="pat-1" token="tok-sin-rol" />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(mockedGetPlanBalance).not.toHaveBeenCalled();
      expect(mockedListPayments).not.toHaveBeenCalled();
      expect(screen.queryByRole('heading', { name: 'Abonos y saldo' })).not.toBeInTheDocument();
    });

    it.each([['ADMIN'], ['RECEPTION']])('%s sigue leyendo saldo y abonos y ve «Abonos y saldo»', async (role) => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      const token = `h.${btoa(JSON.stringify({ sub: 'u1', tenantId: 't1', role }))}.s`;
      render(<TreatmentPlansTab patientId="pat-1" token={token} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      await waitFor(() => expect(mockedGetPlanBalance).toHaveBeenCalledWith(token, 'plan-1'));
      expect(mockedListPayments).toHaveBeenCalledWith(token, 'plan-1');
      expect(await screen.findByRole('heading', { name: 'Abonos y saldo' })).toBeInTheDocument();
    });

    // SEC-041: un precio por debajo del de catálogo cuenta como descuento.
    describe('precio por debajo del de catálogo (SEC-041)', () => {
      // El catálogo en la moneda del plan (el precio resuelto lo da en USD,
      // DX-502): la rebaja se puede restar. Con el catálogo en otra moneda,
      // ver DX-489.
      const { clinicLocation } = jest.requireActual('../../lib/test/locations');
      beforeEach(() => {
        jest.mocked(listLocations).mockResolvedValue([{ ...clinicLocation(), currency: 'USD' }]);
      });
      afterEach(() => {
        jest.mocked(listLocations).mockResolvedValue([clinicLocation({ currency: 'VES' })]);
      });

      async function openForm(token: string) {
        mockedListPlans.mockResolvedValue([plan1]);
        mockedGetPlan.mockResolvedValue(plan1Detail);
        const user = userEvent.setup();
        render(<TreatmentPlansTab patientId="pat-1" token={token} />);
        await screen.findByRole('table', { name: /ítems de la visita/i });
        await waitFor(() => expect(mockedGetDiscountPolicy).toHaveBeenCalled());
        await user.type(screen.getByLabelText(/código fdi/i), '16');
        // Resina: 50.000 de catálogo, que rellena el precio.
        await user.click(screen.getByRole('radio', { name: /resina/i }));
        return user;
      }

      async function typePrice(user: ReturnType<typeof userEvent.setup>, price: string) {
        const field = screen.getByLabelText('Precio', { exact: true });
        await user.clear(field);
        await user.type(field, price);
      }

      it('avisa bajo el precio y, por encima del umbral, exige el motivo y lo envía sin descuento', async () => {
        mockedAddItem.mockResolvedValue({ ...item1, id: 'item-3' });
        const user = await openForm(discountAdminToken);
        expect(
          screen.queryByText('Precio por debajo del de catálogo: cuenta como descuento.'),
        ).not.toBeInTheDocument();

        await typePrice(user, '40000');
        expect(screen.getByText('Precio por debajo del de catálogo: cuenta como descuento.')).toBeInTheDocument();
        expect(screen.getByText(/Rebaja de USD 10\.000,00 sobre USD 50\.000,00/)).toBeInTheDocument();
        // 20 % > 10 %: el motivo es obligatorio aunque no haya descuento.
        expect(screen.getByText('Por encima del 10 % el motivo es obligatorio.')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));
        expect(await screen.findByText('Elige el motivo del descuento.')).toBeInTheDocument();
        expect(mockedAddItem).not.toHaveBeenCalled();

        await user.selectOptions(screen.getByLabelText('Motivo del descuento'), 'PROMOTION');
        await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));
        await waitFor(() =>
          expect(mockedAddItem).toHaveBeenCalledWith(discountAdminToken, 'plan-1', {
            toothNumber: '16',
            catalogItemId: 'cat-1',
            price: 40000,
            discountReason: 'PROMOTION',
          }, expect.any(String)),
        );
      });

      it('un DENTIST no puede bajar más de su 10 %: aviso en español y no se envía', async () => {
        const user = await openForm(discountDentistToken);
        await typePrice(user, '40000');
        await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));
        expect(
          await screen.findByText(
            'Precio por debajo del de catálogo: cuenta como descuento. Tu rol permite hasta un 10 % de descuento por ítem.',
          ),
        ).toBeInTheDocument();
        expect(mockedAddItem).not.toHaveBeenCalled();
      });

      it('dentro del tope avisa pero el motivo es opcional; subir el precio no avisa', async () => {
        mockedAddItem.mockResolvedValue({ ...item1, id: 'item-3' });
        const user = await openForm(discountDentistToken);
        await typePrice(user, '60000');
        expect(
          screen.queryByText('Precio por debajo del de catálogo: cuenta como descuento.'),
        ).not.toBeInTheDocument();
        expect(screen.queryByLabelText(/motivo del descuento/i)).not.toBeInTheDocument();

        await typePrice(user, '47500');
        expect(screen.getByText('Precio por debajo del de catálogo: cuenta como descuento.')).toBeInTheDocument();
        expect(screen.getByLabelText('Motivo del descuento (opcional)')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));
        await waitFor(() =>
          expect(mockedAddItem).toHaveBeenCalledWith(discountDentistToken, 'plan-1', {
            toothNumber: '16',
            catalogItemId: 'cat-1',
            price: 47500,
          }, expect.any(String)),
        );
      });

      it('el 403 de la API se enseña en español, con su texto', async () => {
        mockedAddItem.mockRejectedValueOnce(
          new ApiError(
            403,
            'Precio por debajo del de catálogo: cuenta como descuento. Tu rol permite hasta un 0 % de descuento por ítem.',
          ),
        );
        const user = await openForm(discountAdminToken);
        await typePrice(user, '49000');
        await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));
        expect(
          await screen.findByText(
            'Precio por debajo del de catálogo: cuenta como descuento. Tu rol permite hasta un 0 % de descuento por ítem.',
          ),
        ).toBeInTheDocument();
      });

      // DX-513-bis: la referencia en otra moneda CONOCIDA llega convertida a
      // la del plan con la tasa de hoy (price-quote) y bajar de ella cuenta
      // como descuento, igual que en la misma moneda. El plan de estos tests
      // está en USD; el catálogo, en VES (3.600,00 a 880 Bs./USD = 4,09 USD).
      describe('DX-513-bis: catálogo en otra moneda, convertido', () => {
        const assistantToken = `h.${btoa(JSON.stringify({ sub: 'u3', tenantId: 't1', role: 'ASSISTANT' }))}.s`;
        const RATE = { fromPerBase: 880, toPerBase: 1, source: 'MANUAL' as const, rateDate: '2026-11-07' };
        const vesQuote = (overrides: Partial<PriceQuote> = {}) =>
          quoteOf(
            'cat-1',
            {
              basePrice: 3600,
              price: 3600,
              catalogCurrency: 'VES',
              referenceCurrency: 'VES',
              referencePriceInPlan: 4.09,
              rate: RATE,
              ...overrides,
            },
            'USD',
          );

        it('precarga la referencia convertida (4,09) y dice el catálogo en VES con la tasa', async () => {
          mockedGetPriceQuote.mockResolvedValue(vesQuote());
          await openForm(assistantToken);
          const price = screen.getByLabelText<HTMLInputElement>('Precio', { exact: true });
          await waitFor(() => expect(price.value).toBe('4.09'));
          const note = document.getElementById('tp-price-converted');
          expect(note).toHaveTextContent(/^Catálogo: VES 3\.600,00 ≈ USD 4,09 \(tasa 1 USD = 880 VES del .+, manual\)\.$/);
          expect(price.getAttribute('aria-describedby')?.split(' ')).toContain('tp-price-converted');
          expect(document.getElementById('tp-price-below-catalog')).toBeEmptyDOMElement();
        });

        it('sin tocar el precio, la asistente lo agrega sin motivo ni precio manual', async () => {
          mockedGetPriceQuote.mockResolvedValue(vesQuote());
          mockedAddItem.mockResolvedValue({ ...item1, id: 'item-3' });
          const user = await openForm(assistantToken);
          await waitFor(() =>
            expect(screen.getByLabelText<HTMLInputElement>('Precio', { exact: true }).value).toBe('4.09'),
          );
          await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));
          await waitFor(() =>
            expect(mockedAddItem).toHaveBeenCalledWith(assistantToken, 'plan-1', {
              toothNumber: '16',
              catalogItemId: 'cat-1',
            }, expect.any(String)),
          );
        });

        it('a 4,00 USD es una rebaja: aviso con la referencia en USD y 403 previo de la asistente (0 %)', async () => {
          mockedGetPriceQuote.mockResolvedValue(vesQuote());
          const user = await openForm(assistantToken);
          await typePrice(user, '4');
          const notice = document.getElementById('tp-price-below-catalog');
          expect(notice).toHaveTextContent('Precio por debajo del de catálogo: cuenta como descuento.');
          expect(notice).toHaveTextContent(/Rebaja de USD 0,09 sobre USD 4,09/);
          await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));
          expect(
            await screen.findByText(
              'Precio por debajo del de catálogo: cuenta como descuento. Tu rol permite hasta un 0 % de descuento por ítem.',
            ),
          ).toBeInTheDocument();
          expect(mockedAddItem).not.toHaveBeenCalled();
        });

        it('el ADMIN a 3,60 (12 %): pide el motivo', async () => {
          mockedGetPriceQuote.mockResolvedValue(vesQuote());
          const user = await openForm(discountAdminToken);
          await typePrice(user, '3.6');
          expect(screen.getByText('Por encima del 10 % el motivo es obligatorio.')).toBeInTheDocument();
        });

        it('convenio por % sobre el catálogo en VES: la referencia convertida (3,68) también cuenta', async () => {
          mockedGetPriceQuote.mockResolvedValue(
            vesQuote({
              price: 3240,
              referencePriceInPlan: 3.68,
              source: 'AGREEMENT_PERCENT',
              agreementId: 'ag-1',
              agreementName: 'Seguros Sol',
            }),
          );
          const user = await openForm(discountAdminToken);
          await typePrice(user, '3');
          expect(screen.getByText('Precio por debajo del de catálogo: cuenta como descuento.')).toBeInTheDocument();
          expect(screen.getByText('Por encima del 10 % el motivo es obligatorio.')).toBeInTheDocument();
        });

        it('sin tasa de hoy: no propone precio, lo dice (Ajustes o una lista en USD) y no deja agregar', async () => {
          mockedGetPriceQuote.mockResolvedValue(
            vesQuote({ referencePriceInPlan: null, rate: null, rateMissing: true, missingRateCurrency: 'VES' }),
          );
          const user = await openForm(discountAdminToken);
          expect(
            await screen.findByText(
              'No hay tasa de VES para hoy: regístrala en Ajustes › Tasa de cambio o usa una lista de precios en USD.',
            ),
          ).toBeInTheDocument();
          expect(screen.getByLabelText<HTMLInputElement>('Precio', { exact: true }).value).toBe('');
          const submitButton = screen.getByRole('button', { name: /^agregar ítem$/i });
          expect(submitButton).toBeDisabled();
          await typePrice(user, '4');
          expect(mockedAddItem).not.toHaveBeenCalled();
        });

        it('L7: sin tasa, la asistente lee que se lo pida a un administrador', async () => {
          mockedGetPriceQuote.mockResolvedValue(
            vesQuote({ referencePriceInPlan: null, rate: null, rateMissing: true, missingRateCurrency: 'VES' }),
          );
          await openForm(assistantToken);
          expect(
            await screen.findByText(
              'No hay tasa de VES para hoy: pide a un administrador que registre la tasa del día o una lista de precios en USD.',
            ),
          ).toBeInTheDocument();
          expect(screen.queryByText(/regístrala en Ajustes/)).not.toBeInTheDocument();
        });

        it('lista de la sede en USD con el catálogo en VES: sin tasa, la rebaja frente a la lista cuenta', async () => {
          mockedGetPriceQuote.mockResolvedValue(
            vesQuote({ price: 100, referenceCurrency: 'USD', referencePriceInPlan: 100, rate: null, source: 'PRICE_LIST' }),
          );
          const user = await openForm(discountAdminToken);
          await typePrice(user, '80');
          expect(document.getElementById('tp-price-converted')).toBeNull();
          expect(screen.getByText('Precio por debajo del de catálogo: cuenta como descuento.')).toBeInTheDocument();
          expect(screen.getByText('Por encima del 10 % el motivo es obligatorio.')).toBeInTheDocument();
        });

        it('catalogCurrency NULL: cuenta como hoy (aviso, motivo y tope), sin inventar cifra ni moneda', async () => {
          mockedGetPriceQuote.mockResolvedValue(
            vesQuote({ catalogCurrency: null, referenceCurrency: null, referencePriceInPlan: 3600, rate: null }),
          );
          const user = await openForm(discountAdminToken);
          await typePrice(user, '80');
          expect(screen.getByText('Precio por debajo del de catálogo: cuenta como descuento.')).toBeInTheDocument();
          expect(screen.getByText('Por encima del 10 % el motivo es obligatorio.')).toBeInTheDocument();
          const note = document.getElementById('tp-price-below-catalog');
          expect(note).toHaveTextContent(
            'Precio de catálogo en una moneda que no se sabe, sin convertir. Se compara con el tope de tu rol y sale en el informe de descuentos.',
          );
          expect(note).not.toHaveTextContent(/3\.600/);
        });

        it('frontera: a la referencia convertida (4,09), ni aviso ni rebaja', async () => {
          mockedGetPriceQuote.mockResolvedValue(vesQuote());
          const user = await openForm(assistantToken);
          await typePrice(user, '4.09');
          expect(document.getElementById('tp-price-below-catalog')).toBeEmptyDOMElement();
        });

        it('en la tabla, un ítem con foto pinta la rebaja en USD y el catálogo en VES con su tasa', async () => {
          const converted = {
            ...item1,
            price: 4,
            catalogPrice: 3600,
            basePrice: 3600,
            catalogCurrency: 'VES',
            priceSource: 'CATALOG' as const,
            referenceCurrency: 'VES',
            referencePriceInPlan: 4.09,
            basePriceInPlan: 4.09,
            referenceRate: RATE,
          };
          mockedListPlans.mockResolvedValue([plan1]);
          mockedGetPlan.mockResolvedValue({ ...plan1Detail, items: [converted, item2] });
          render(<TreatmentPlansTab patientId="pat-1" token={discountAdminToken} />);
          const table = await screen.findByRole('table', { name: /ítems de la visita/i });
          expect(within(table).getByText(/Rebaja −USD 0,09 \(catálogo USD 4,09\)/)).toBeInTheDocument();
          expect(within(table).getByText(/^Catálogo VES 3\.600,00, tasa 1 USD = 880 VES del .+, manual$/)).toBeInTheDocument();
        });

        it('en la tabla, un ítem anterior (sin foto) en USD con el catálogo en VES no pinta «Rebaja» (DX-513)', async () => {
          const legacy = {
            ...item1,
            price: 80,
            catalogPrice: 3600,
            basePrice: 3600,
            catalogCurrency: 'VES',
            priceSource: 'CATALOG' as const,
          };
          mockedListPlans.mockResolvedValue([plan1]);
          mockedGetPlan.mockResolvedValue({ ...plan1Detail, items: [legacy, item2] });
          render(<TreatmentPlansTab patientId="pat-1" token={discountAdminToken} />);
          const table = await screen.findByRole('table', { name: /ítems de la visita/i });
          expect(table).not.toHaveTextContent(/Rebaja −/);
        });

        it('en la tabla, con la moneda del catálogo desconocida la «Rebaja» se pinta como hoy', async () => {
          const unknown = {
            ...item1,
            price: 50000,
            catalogPrice: 60000,
            catalogCurrency: null,
            priceSource: 'CATALOG' as const,
          };
          mockedListPlans.mockResolvedValue([plan1]);
          mockedGetPlan.mockResolvedValue({ ...plan1Detail, items: [unknown, item2] });
          render(<TreatmentPlansTab patientId="pat-1" token={discountAdminToken} />);
          const table = await screen.findByRole('table', { name: /ítems de la visita/i });
          expect(within(table).getByText(/Rebaja −USD 10\.000,00/)).toBeInTheDocument();
        });
      });

      it('el ítem con el precio rebajado muestra el de catálogo y la rebaja', async () => {
        const reduced = { ...item1, catalogPrice: 60000, discountReason: 'LOYALTY' as const };
        mockedListPlans.mockResolvedValue([plan1]);
        mockedGetPlan.mockResolvedValue({ ...plan1Detail, items: [reduced, item2] });
        render(<TreatmentPlansTab patientId="pat-1" token={discountAdminToken} />);
        const table = await screen.findByRole('table', { name: /ítems de la visita/i });
        expect(within(table).getByText(/Rebaja −USD 10\.000,00 \(catálogo USD 60\.000,00/)).toBeInTheDocument();
        expect(within(table).getByText('Motivo: Paciente frecuente')).toBeInTheDocument();
      });
    });

    it('un presupuesto aceptado no ofrece casillas ni «Descuento %»', async () => {
      const accepted = { ...plan1Detail, status: 'ACCEPTED' as const };
      mockedListPlans.mockResolvedValue([{ ...plan1, status: 'ACCEPTED' as const }]);
      mockedGetPlan.mockResolvedValue(accepted);
      render(<TreatmentPlansTab patientId="pat-1" token={discountAdminToken} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(within(table).queryByRole('checkbox')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Descuento %' })).not.toBeInTheDocument();
      expect(
        screen.getByText('El presupuesto está aceptado: sus descuentos ya no se pueden cambiar.'),
      ).toBeInTheDocument();
    });
  });

  // DX-105: el precio sale del convenio del paciente; la web lo precarga y
  // solo manda `price` si el usuario lo tocó.
  describe('precio resuelto por convenio (DX-105)', () => {
    const agreementQuote = (overrides: Partial<PriceQuote> = {}) =>
      quoteOf(
        'cat-1',
        {
          price: 40000,
          basePrice: 50000,
          // El catálogo en VES (DX-502: lo dice la API); el plan, en USD.
          catalogCurrency: 'VES',
          source: 'AGREEMENT_PERCENT',
          agreementId: 'ag-1',
          agreementName: 'Seguros Sol',
          ...overrides,
        },
        'USD',
      );

    async function openForm() {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      await user.type(screen.getByLabelText(/código fdi/i), '16');
      return user;
    }

    const submit = () => screen.getByRole('button', { name: /^agregar ítem$/i });

    describe('borradores sin conexión (DX-574)', () => {
      const SCOPE = { owner: 'u-recep|t1', patientId: 'pat-1', form: 'plan-item' as const, variant: 'plan-1' };
      let drafts: Awaited<ReturnType<typeof installMemoryDraftStore>>;
      beforeEach(async () => {
        resetConnectivityForTests();
        drafts = await installMemoryDraftStore();
      });
      afterEach(() => uninstallDraftStore());

      it('sin red: el ítem no se pierde, avisa y al volver la red se agrega UNA vez con la misma clave', async () => {
        mockedGetPriceQuote.mockResolvedValue(agreementQuote());
        mockedAddItem
          .mockRejectedValueOnce(new NetworkError(new TypeError('Failed to fetch')))
          .mockResolvedValueOnce({ ...item1, id: 'item-3' });
        const user = await openForm();
        await user.click(screen.getByRole('radio', { name: /resina/i }));
        const price = screen.getByLabelText<HTMLInputElement>(/^precio$/i);
        await waitFor(() => expect(price.value).toBe('40000'));
        await user.clear(price);
        await user.type(price, '45000');
        await user.click(submit());

        expect(await screen.findByText('Sin conexión; se guardó en este dispositivo.')).toBeInTheDocument();
        expect(screen.getByLabelText<HTMLInputElement>(/^precio$/i).value).toBe('45000');
        expect((await drafts.read(SCOPE))?.payload.value).toMatchObject({ toothNumber: '16', price: '45000' });

        dropAndRestoreNetwork();
        await waitFor(() => expect(mockedAddItem).toHaveBeenCalledTimes(2));
        expect(mockedAddItem.mock.calls[1][3]).toBe(mockedAddItem.mock.calls[0][3]);
        await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>(/^precio$/i).value).toBe(''));
        await waitFor(async () => expect(await drafts.store.has(SCOPE)).toBe(false));
      });

      it('Recuperar rellena el ítem (el precio escrito a mano no lo pisa el resuelto) y no lo agrega solo', async () => {
        mockedGetPriceQuote.mockResolvedValue(agreementQuote());
        await drafts.seed(
          SCOPE,
          {
            toothNumber: '16',
            catalogItemId: 'cat-1',
            price: '45000',
            priceEdited: true,
            discount: '',
            surfaces: { VESTIBULAR: false, LINGUAL: false, MESIAL: false, DISTAL: false, OCCLUSAL: true },
            notes: 'Paciente prefiere cita en la mañana',
            addReason: { reason: '', note: '' },
          },
          'clave-item',
        );
        mockedListPlans.mockResolvedValue([plan1]);
        mockedGetPlan.mockResolvedValue(plan1Detail);
        const user = userEvent.setup();
        render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
        await user.click(await screen.findByRole('button', { name: 'Recuperar' }));
        await waitFor(() => expect(mockedGetPriceQuote).toHaveBeenCalled());
        await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>(/^precio$/i)).toBeEnabled());
        expect(screen.getByLabelText<HTMLInputElement>(/^precio$/i).value).toBe('45000');
        expect(screen.getByLabelText(/código fdi/i)).toHaveValue('16');
        expect(mockedAddItem).not.toHaveBeenCalled();
        mockedAddItem.mockResolvedValueOnce({ ...item1, id: 'item-3' });
        await user.click(submit());
        await waitFor(() => expect(mockedAddItem).toHaveBeenCalledTimes(1));
        expect(mockedAddItem.mock.calls[0][2]).toMatchObject({ price: 45000, surfaces: ['OCCLUSAL'] });
        expect(mockedAddItem.mock.calls[0][3]).toBe('clave-item');
      });
    });

    it('pide el precio del paciente para la prestación, lo precarga y dice de dónde sale', async () => {
      mockedGetPriceQuote.mockResolvedValue(agreementQuote());
      const user = await openForm();
      await user.click(screen.getByRole('radio', { name: /resina/i }));

      await waitFor(() =>
        expect(mockedGetPriceQuote).toHaveBeenCalledWith(tok, 'pat-1', {
          catalogItemId: 'cat-1',
          currency: 'USD',
        }),
      );
      const price = screen.getByLabelText<HTMLInputElement>(/^precio$/i);
      await waitFor(() => expect(price.value).toBe('40000'));
      expect(await screen.findByText(/Convenio · Seguros Sol · precio de lista VES 50\.000,00$/)).toBeInTheDocument();
    });

    it('la línea de origen queda atada al campo de precio (aria-describedby)', async () => {
      mockedGetPriceQuote.mockResolvedValue(agreementQuote());
      const user = await openForm();
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      const line = await screen.findByText(/Convenio · Seguros Sol · precio de lista/);
      const price = screen.getByLabelText(/^precio$/i);
      expect(line.id).toBeTruthy();
      expect(price.getAttribute('aria-describedby')?.split(' ')).toContain(line.id);
    });

    it('mientras llega el precio el campo está en espera y no se puede agregar', async () => {
      let resolve!: (q: PriceQuote) => void;
      mockedGetPriceQuote.mockReturnValue(new Promise<PriceQuote>((r) => (resolve = r)));
      const user = await openForm();
      await user.click(screen.getByRole('radio', { name: /resina/i }));

      expect(screen.getByLabelText(/^precio$/i)).toBeDisabled();
      expect(screen.getByText('Calculando el precio…')).toBeInTheDocument();
      expect(submit()).toBeDisabled();

      resolve(agreementQuote());
      await waitFor(() => expect(screen.getByLabelText(/^precio$/i)).toBeEnabled());
      expect(submit()).toBeEnabled();
    });

    it('sin tocar el precio precargado, no lo envía: lo resuelve la API', async () => {
      mockedGetPriceQuote.mockResolvedValue(agreementQuote());
      mockedAddItem.mockResolvedValue({ ...item1, id: 'item-3' });
      const user = await openForm();
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>(/^precio$/i).value).toBe('40000'));
      await user.click(submit());

      await waitFor(() =>
        expect(mockedAddItem).toHaveBeenCalledWith(tok, 'plan-1', { toothNumber: '16', catalogItemId: 'cat-1' }, expect.any(String)),
      );
    });

    it('si el usuario cambia el precio, lo envía', async () => {
      mockedGetPriceQuote.mockResolvedValue(agreementQuote());
      mockedAddItem.mockResolvedValue({ ...item1, id: 'item-3' });
      const user = await openForm();
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      const price = screen.getByLabelText<HTMLInputElement>(/^precio$/i);
      await waitFor(() => expect(price.value).toBe('40000'));
      await user.clear(price);
      await user.type(price, '45000');
      await user.click(submit());

      await waitFor(() =>
        expect(mockedAddItem).toHaveBeenCalledWith(tok, 'plan-1', {
          toothNumber: '16',
          catalogItemId: 'cat-1',
          price: 45000,
        }, expect.any(String)),
      );
    });

    it('sin precio resuelto (null) el campo queda vacío y lo que se escribe se envía', async () => {
      mockedGetPriceQuote.mockResolvedValue(agreementQuote({ price: null, basePrice: null, source: 'CATALOG' }));
      mockedAddItem.mockResolvedValue({ ...item1, id: 'item-3' });
      const user = await openForm();
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      const price = screen.getByLabelText<HTMLInputElement>(/^precio$/i);
      await waitFor(() => expect(price).toBeEnabled());
      expect(price.value).toBe('');
      await user.type(price, '30000');
      await user.click(submit());

      await waitFor(() =>
        expect(mockedAddItem).toHaveBeenCalledWith(tok, 'plan-1', {
          toothNumber: '16',
          catalogItemId: 'cat-1',
          price: 30000,
        }, expect.any(String)),
      );
    });

    it('si falla el precio resuelto: aviso con reintento, campo editable y precio de catálogo', async () => {
      mockedGetPriceQuote.mockRejectedValueOnce(new Error('boom'));
      mockedAddItem.mockResolvedValue({ ...item1, id: 'item-3' });
      const user = await openForm();
      await user.click(screen.getByRole('radio', { name: /resina/i }));

      expect(await screen.findByText('No pudimos traer el precio')).toBeInTheDocument();
      const price = screen.getByLabelText<HTMLInputElement>(/^precio$/i);
      expect(price).toBeEnabled();
      expect(price.value).toBe('50000');

      // El fallo de vista previa no convierte el catálogo en un precio manual:
      // la API debe resolver el convenio al crear el ítem.
      await user.click(submit());
      await waitFor(() =>
        expect(mockedAddItem).toHaveBeenCalledWith(tok, 'plan-1', {
          toothNumber: '16',
          catalogItemId: 'cat-1',
        }, expect.any(String)),
      );
    });

    it('L5 (DX-513-bis): si falla el precio y el catálogo está en otra moneda, no precarga la cifra cruda ni la toma como referencia', async () => {
      mockedListCatalogItems.mockResolvedValue(catalog.map((c) => ({ ...c, catalogCurrency: 'VES' })));
      mockedGetPriceQuote.mockRejectedValueOnce(new Error('boom'));
      const user = await openForm();
      await user.click(screen.getByRole('radio', { name: /resina/i }));

      expect(await screen.findByText('No pudimos traer el precio')).toBeInTheDocument();
      const price = screen.getByLabelText<HTMLInputElement>(/^precio$/i);
      expect(price).toBeEnabled();
      expect(price.value).toBe('');
      // Sin referencia en la moneda del plan, 40.000 no se compara con los
      // 50.000 VES: no hay aviso inventado.
      await user.type(price, '40000');
      expect(document.getElementById('tp-price-below-catalog')).toBeEmptyDOMElement();
    });

    it('«Reintentar» vuelve a pedir el precio y lo precarga', async () => {
      mockedGetPriceQuote.mockRejectedValueOnce(new Error('boom')).mockResolvedValue(agreementQuote());
      const user = await openForm();
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      await user.click(await screen.findByRole('button', { name: /reintentar/i }));

      await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>(/^precio$/i).value).toBe('40000'));
      expect(screen.queryByText('No pudimos traer el precio')).not.toBeInTheDocument();
    });

    it('una prestación sin descuentos bloquea el campo de descuento y rechaza un precio por debajo', async () => {
      // DX-513: el catálogo en la moneda del plan; en otra, bajar de él no es
      // un descuento (como en la API).
      mockedGetPriceQuote.mockResolvedValue(agreementQuote({ allowDiscount: false, catalogCurrency: 'USD' }));
      const user = await openForm();
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      const price = screen.getByLabelText<HTMLInputElement>(/^precio$/i);
      await waitFor(() => expect(price.value).toBe('40000'));

      const discount = screen.getByLabelText(/^descuento/i);
      expect(discount).toBeDisabled();
      const hint = screen.getByText('Esta prestación no admite descuentos.');
      expect(hint.id).toBeTruthy();
      expect(discount.getAttribute('aria-describedby')?.split(' ')).toContain(hint.id);

      await user.clear(price);
      await user.type(price, '35000');
      await user.click(submit());
      // El mismo texto, ahora también como error del campo de precio.
      await waitFor(() => expect(screen.getAllByText('Esta prestación no admite descuentos.')).toHaveLength(2));
      expect(price).toHaveAttribute('aria-invalid', 'true');
      expect(mockedAddItem).not.toHaveBeenCalled();
    });

    it('una prestación sin descuentos admite subir el precio', async () => {
      mockedGetPriceQuote.mockResolvedValue(agreementQuote({ allowDiscount: false }));
      mockedAddItem.mockResolvedValue({ ...item1, id: 'item-3' });
      const user = await openForm();
      await user.click(screen.getByRole('radio', { name: /resina/i }));
      const price = screen.getByLabelText<HTMLInputElement>(/^precio$/i);
      await waitFor(() => expect(price.value).toBe('40000'));
      await user.clear(price);
      await user.type(price, '42000');
      await user.click(submit());

      await waitFor(() => expect(mockedAddItem).toHaveBeenCalled());
    });

    it('el ítem con convenio muestra «Convenio X · precio de lista»', async () => {
      const withAgreement = {
        ...item1,
        catalogPrice: 40000,
        basePrice: 50000,
        catalogCurrency: 'VES',
        priceSource: 'AGREEMENT_PERCENT' as const,
        agreementId: 'ag-1',
        agreementName: 'Seguros Sol',
      };
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue({ ...plan1Detail, items: [withAgreement, item2] });
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(within(table).getByText(/Convenio Seguros Sol · precio de lista VES 50\.000,00$/)).toBeInTheDocument();
    });

    it('un ítem con convenio y descuento muestra la línea del convenio Y la del descuento', async () => {
      const both = {
        ...item1,
        catalogPrice: 40000,
        basePrice: 50000,
        catalogCurrency: 'VES',
        discount: 2000,
        priceSource: 'AGREEMENT_PERCENT' as const,
        agreementId: 'ag-1',
        agreementName: 'Seguros Sol',
      };
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue({ ...plan1Detail, items: [both, item2] });
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(within(table).getByText(/Convenio Seguros Sol · precio de lista VES 50\.000,00$/)).toBeInTheDocument();
      expect(within(table).getByText(/Descuento −USD 2\.000,00/)).toBeInTheDocument();
    });

    it('el ítem con lista de precios de la sede lo dice solo si el precio de lista difiere', async () => {
      const fromList = {
        ...item1,
        catalogPrice: 45000,
        basePrice: 50000,
        priceSource: 'PRICE_LIST' as const,
      };
      const sameAsList = { ...item2, catalogPrice: 80000, basePrice: 80000, priceSource: 'PRICE_LIST' as const };
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue({ ...plan1Detail, items: [fromList, sameAsList] });
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      expect(within(table).getAllByText(/Lista de precios de la sede · precio de lista/)).toHaveLength(1);
    });

    it('«Descuento %» avisa cuántas prestaciones no admiten descuento y se dejaron igual', async () => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      mockedGetDiscountPolicy.mockResolvedValue(DISCOUNT_POLICY);
      mockedApplyBulkDiscount.mockResolvedValue({ items: [{ ...item1, discount: 2500 }], skippedNoDiscount: 2 });
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={discountDentistToken} />);
      const table = await screen.findByRole('table', { name: /ítems de la visita/i });
      await waitFor(() => expect(mockedGetDiscountPolicy).toHaveBeenCalled());
      await user.click(within(table).getByRole('checkbox', { name: /^Seleccionar el ítem del diente 11 · / }));
      await user.click(screen.getByRole('button', { name: 'Descuento %' }));
      const dialog = await screen.findByRole('dialog');
      await user.type(within(dialog).getByLabelText('Porcentaje de descuento'), '5');
      await user.click(within(dialog).getByRole('button', { name: 'Aplicar descuento' }));

      expect(
        await screen.findByText('Descuento aplicado a 1 ítem. 2 prestaciones no admiten descuento y se dejaron igual.'),
      ).toBeInTheDocument();
    });
  });

  // DX-051: cobrado y pendiente por ítem (ADMIN; DENTIST y ASSISTANT reciben
  // 403 del saldo y no ven nada nuevo).
  describe('cobrado por ítem (DX-051)', () => {
    const adminToken = `h.${btoa(JSON.stringify({ sub: 'u-admin', tenantId: 't1', role: 'ADMIN' }))}.s`;
    const balanceWithItems: PlanBalance = {
      ...balance1,
      allocated: 50000,
      items: [
        {
          itemId: item1.id,
          toothNumber: '11',
          procedureName: 'Resina',
          status: 'PROPOSED',
          billable: 0,
          paid: 0,
          balance: 0,
        },
        {
          itemId: item2.id,
          toothNumber: '26',
          procedureName: 'Limpieza',
          status: 'ACCEPTED',
          billable: 80000,
          paid: 50000,
          balance: 30000,
        },
      ],
    };

    async function itemsTable() {
      return screen.findByRole('table', { name: /ítems de la visita/i });
    }

    /** El `<dl>` de cifras del plan: «Sin imputar» vive ahí, junto a «Pagado». */
    function moneySummary(): HTMLElement {
      return screen.getByText('A pagar').closest('dl') as HTMLElement;
    }

    beforeEach(() => {
      mockedListPlans.mockResolvedValue([plan1]);
      mockedGetPlan.mockResolvedValue(plan1Detail);
      mockedListPayments.mockResolvedValue([payment1]);
    });

    it('renders Cobrado/Pendiente when balance has items', async () => {
      mockedGetPlanBalance.mockResolvedValue(balanceWithItems);
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);

      const table = await itemsTable();
      const headers = await within(table).findAllByRole('columnheader');
      const names = headers.map((h) => h.textContent);
      // Tras el importe, antes del estado.
      expect(names.indexOf('Cobrado')).toBe(names.indexOf('Precio') + 1);
      expect(names.indexOf('Pendiente')).toBe(names.indexOf('Precio') + 2);

      const accepted = within(table).getByText('26').closest('tr') as HTMLTableRowElement;
      expect(within(accepted).getByText(sedeCurrencyText(50000))).toBeInTheDocument();
      expect(within(accepted).getByText(sedeCurrencyText(30000))).toBeInTheDocument();
      const proposed = within(table).getByText('11').closest('tr') as HTMLTableRowElement;
      expect(within(proposed).getAllByLabelText('Sin importe a cobrar')).toHaveLength(2);

      // Tarjetas móviles: «Cobrado {x} · Pendiente {y}».
      expect(
        screen.getByText(`Cobrado ${sedeCurrencyText(50000)} · Pendiente ${sedeCurrencyText(30000)}`),
      ).toBeInTheDocument();
    });

    it('Sin imputar only when unallocated > 0', async () => {
      mockedGetPlanBalance.mockResolvedValue(balanceWithItems);
      const { unmount } = render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      await itemsTable();
      await within(await itemsTable()).findAllByText('Cobrado');
      expect(within(moneySummary()).queryByText('Sin imputar')).not.toBeInTheDocument();
      unmount();
      clearSessionStore(); // FE-031: la caché de sesión no pasa a la vista siguiente

      mockedGetPlanBalance.mockResolvedValue({ ...balanceWithItems, unallocated: 12500 });
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      await within(await itemsTable()).findAllByText('Cobrado');
      const figure = within(moneySummary()).getByText('Sin imputar').closest('div') as HTMLElement;
      expect(within(figure).getByText(sedeCurrencyText(12500))).toBeInTheDocument();
      expect(figure).toHaveTextContent('Abonos que todavía no cubren ningún ítem.');
    });

    it('unconverted notice reads «{n} abono(s) todavía sin convertir a la moneda del plan: no se imputan a ítems.»', async () => {
      mockedGetPlanBalance.mockResolvedValue({ ...balanceWithItems, unconvertedPaymentsCount: 2 });
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);

      expect(
        await screen.findByText('2 abonos todavía sin convertir a la moneda del plan: no se imputan a ítems.'),
      ).toBeInTheDocument();
    });

    // DX-375: el saldo de arriba no cuenta los abonos «sin tasa»: el aviso
    // lo dice junto a las cifras, con el enlace a Ajustes › Tasa de cambio.
    it('abonos sin tasa: el aviso va junto al saldo y enlaza a Ajustes › Tasa de cambio', async () => {
      mockedGetPlanBalance.mockResolvedValue({
        ...balanceWithItems,
        unconvertedPaymentsCount: 1,
        paymentsWithoutRate: [
          {
            paymentId: 'p9',
            amount: 150000,
            currency: 'VES',
            paidOn: '2026-10-30',
          },
        ],
      });
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);

      const notice = await screen.findByText(withoutRateCopy.title(1));
      expect(notice.closest('[role="status"]')).toHaveTextContent('30/10/2026');
      expect(await screen.findByRole('link', { name: withoutRateCopy.adminLink })).toHaveAttribute(
        'href',
        '/settings/tasa-de-cambio',
      );
      expect(screen.queryByText(/todavía sin convertir/)).not.toBeInTheDocument();
    });

    it('unconverted notice for a single abono reads in singular, and is absent at 0', async () => {
      mockedGetPlanBalance.mockResolvedValue({
        ...balanceWithItems,
        unconvertedPaymentsCount: 1,
      });
      const { unmount } = render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      expect(
        await screen.findByText('1 abono todavía sin convertir a la moneda del plan: no se imputa a ítems.'),
      ).toBeInTheDocument();
      unmount();
      clearSessionStore(); // FE-031: la caché de sesión no pasa a la vista siguiente

      mockedGetPlanBalance.mockResolvedValue(balanceWithItems);
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      await within(await itemsTable()).findAllByText('Cobrado');
      expect(screen.queryByText(/todavía sin convertir/)).not.toBeInTheDocument();
    });

    it('no new columns when balance is 403', async () => {
      const dentistToken = `h.${btoa(JSON.stringify({ sub: 'u-d', tenantId: 't1', role: 'DENTIST' }))}.s`;
      mockedGetPlanBalance.mockRejectedValue(new ApiError(403, 'Forbidden'));
      mockedListPayments.mockRejectedValue(new ApiError(403, 'Forbidden'));
      render(<TreatmentPlansTab patientId="pat-1" token={dentistToken} />);

      const table = await itemsTable();
      // DX-051: DENTIST no ve datos de pago; ni se piden ni hay sección.
      expect(mockedGetPlanBalance).not.toHaveBeenCalled();
      expect(screen.queryByRole('heading', { name: 'Abonos y saldo' })).not.toBeInTheDocument();
      const names = within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent);
      expect(names).not.toContain('Cobrado');
      expect(names).not.toContain('Pendiente');
      expect(screen.queryByText(/^Cobrado /)).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Sin importe a cobrar')).not.toBeInTheDocument();
      expect(screen.queryByText('Sin imputar')).not.toBeInTheDocument();
    });

    it('Fijada a mano badge for ids in manualPaymentIds', async () => {
      const payment2: Payment = { ...payment1, id: 'pay-2', amount: 20000, receiptNumber: 'PRI-000002' };
      mockedListPayments.mockResolvedValue([payment1, payment2]);
      mockedGetPlanBalance.mockResolvedValue({ ...balanceWithItems, manualPaymentIds: ['pay-2'] });

      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      const payments = await openPaymentsTable(user);

      const pinned = within(payments).getByText('PRI-000002').closest('tr') as HTMLTableRowElement;
      expect(within(pinned).getByText('Fijada a mano')).toBeInTheDocument();
      const auto = within(payments).getByText('PRI-000001').closest('tr') as HTMLTableRowElement;
      expect(within(auto).queryByText('Fijada a mano')).not.toBeInTheDocument();
      // Una sola vez: `DataList` monta tabla O tarjetas, nunca las dos.
      expect(screen.getAllByText('Fijada a mano')).toHaveLength(1);
    });

    describe('las mutaciones de ítems releen el saldo por ítem (I-1)', () => {
      /** Espera a que el saldo se pida una vez más que `before`. */
      async function expectBalanceReloaded(before: number) {
        await waitFor(() => expect(mockedGetPlanBalance.mock.calls.length).toBe(before + 1));
        expect(mockedListPayments.mock.calls.length).toBeGreaterThanOrEqual(before + 1);
      }

      beforeEach(() => {
        mockedGetPlanBalance.mockResolvedValue(balanceWithItems);
      });

      it('after removing an item', async () => {
        mockedRemoveItem.mockResolvedValue(undefined);
        const user = userEvent.setup();
        render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
        const table = await itemsTable();
        await within(table).findAllByText('Cobrado');
        const before = mockedGetPlanBalance.mock.calls.length;

        const row = within(table).getByText('26').closest('tr') as HTMLTableRowElement;
        await user.click(within(row).getByRole('button', { name: /quitar/i }));
        const confirm = await screen.findByRole('dialog', { name: /quitar este ítem del plan/i });
        await user.click(within(confirm).getByRole('button', { name: 'Quitar ítem' }));

        await waitFor(() => expect(mockedRemoveItem).toHaveBeenCalled());
        await expectBalanceReloaded(before);
      });

      it('after adding an item', async () => {
        mockedAddItem.mockResolvedValue({ ...item1, id: 'item-3' });
        const user = userEvent.setup();
        render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
        const table = await itemsTable();
        await within(table).findAllByText('Cobrado');
        const before = mockedGetPlanBalance.mock.calls.length;

        await user.type(screen.getByLabelText(/código fdi/i), '16');
        await user.click(screen.getByRole('radio', { name: /resina/i }));
        await user.click(screen.getByRole('button', { name: /^agregar ítem$/i }));

        await waitFor(() => expect(mockedAddItem).toHaveBeenCalled());
        await expectBalanceReloaded(before);
      });

      it('after a bulk discount', async () => {
        mockedGetDiscountPolicy.mockResolvedValue(DISCOUNT_POLICY);
        mockedApplyBulkDiscount.mockResolvedValue({ items: [{ ...item2, discount: 4000 }], skippedNoDiscount: 0 });
        const user = userEvent.setup();
        render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
        const table = await itemsTable();
        await within(table).findAllByText('Cobrado');
        await waitFor(() => expect(mockedGetDiscountPolicy).toHaveBeenCalled());
        const before = mockedGetPlanBalance.mock.calls.length;

        await user.click(within(table).getByRole('checkbox', { name: /^Seleccionar el ítem del diente 26 · / }));
        await user.click(screen.getByRole('button', { name: 'Descuento %' }));
        const dialog = await screen.findByRole('dialog');
        await user.type(within(dialog).getByLabelText('Porcentaje de descuento'), '5');
        await user.click(within(dialog).getByRole('button', { name: 'Aplicar descuento' }));

        await waitFor(() => expect(mockedApplyBulkDiscount).toHaveBeenCalled());
        await expectBalanceReloaded(before);
      });

      it('after presenting the plan (plan options)', async () => {
        jest.mocked(presentPlan).mockResolvedValue({ ...plan1, status: 'PRESENTED' });
        const user = userEvent.setup();
        render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
        const table = await itemsTable();
        await within(table).findAllByText('Cobrado');
        const before = mockedGetPlanBalance.mock.calls.length;

        await user.click(screen.getByRole('button', { name: 'Presentar al paciente' }));

        await waitFor(() => expect(presentPlan).toHaveBeenCalled());
        await expectBalanceReloaded(before);
      });
    });

    it('Imputación action only for ADMIN', async () => {
      mockedGetPlanBalance.mockResolvedValue(balanceWithItems);
      const user = userEvent.setup();
      const { unmount } = render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      const payments = await openPaymentsTable(user);
      const row = within(payments).getByText('PRI-000001').closest('tr') as HTMLTableRowElement;
      // El «⋯» dice de qué abono es: con varios, «Acciones» a secas no distingue.
      await user.click(within(row).getByRole('button', { name: 'Acciones de abono PRI-000001' }));
      expect(await screen.findByRole('menuitem', { name: 'Imputación' })).toBeInTheDocument();
      await user.keyboard('{Escape}');
      unmount();
      clearSessionStore(); // FE-031: la caché de sesión no pasa a la vista siguiente

      const receptionToken = `h.${btoa(JSON.stringify({ sub: 'u-r', tenantId: 't1', role: 'RECEPTION' }))}.s`;
      render(<TreatmentPlansTab patientId="pat-1" token={receptionToken} />);
      const receptionPayments = await openPaymentsTable(user);
      await user.click(within(receptionPayments).getAllByRole('button', { name: /^Acciones de abono/ })[0]);
      expect(await screen.findByRole('menuitem', { name: 'Recibo' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Imputación' })).not.toBeInTheDocument();
    });

    it('no Imputación action on a cancelled plan: its payments are not allocated', async () => {
      const cancelled = plan({ id: 'plan-1', status: 'CANCELLED' });
      mockedListPlans.mockResolvedValue([cancelled]);
      mockedGetPlan.mockResolvedValue({ ...plan1Detail, ...cancelled });
      mockedGetPlanBalance.mockResolvedValue(balanceWithItems);
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      const cancelledPayments = await openPaymentsTable(user);
      await user.click(within(cancelledPayments).getAllByRole('button', { name: /^Acciones de abono/ })[0]);
      expect(await screen.findByRole('menuitem', { name: 'Recibo' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Imputación' })).not.toBeInTheDocument();
    });

    it('«Ver imputación» abre el detalle de solo lectura: ADMIN lo tiene, también con el plan cancelado', async () => {
      mockedGetPlanBalance.mockResolvedValue(balanceWithItems);
      jest.mocked(getPaymentAllocations).mockResolvedValue({
        paymentId: 'pay-1',
        receiptNumber: 'PRI-000001',
        locationId: 'loc-1',
        treatmentPlanId: 'plan-1',
        paymentAmount: 50000,
        paymentCurrency: 'USD',
        paidOn: '2026-01-05',
        planCurrency: 'USD',
        planStatus: 'ACCEPTED',
        planAmount: 50000,
        manual: false,
        allocated: 30000,
        unallocated: 20000,
        creditOut: 0,
        onAccount: 20000,
        version: 'a'.repeat(64),
        allocations: [{ treatmentPlanItemId: item2.id, amount: 30000, source: 'AUTO' }],
        items: [
          {
            itemId: item2.id,
            toothNumber: '26',
            procedureName: 'Limpieza',
            status: 'ACCEPTED',
            billable: 80000,
            paidByOthers: 0,
            free: 80000,
          },
        ],
      });
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      const payments = await openPaymentsTable(user);
      const row = within(payments).getByText('PRI-000001').closest('tr') as HTMLTableRowElement;
      await pickRowAction(user, row, 'Ver imputación');

      const dialog = await screen.findByRole('dialog', { name: 'Imputación del abono' });
      expect(jest.mocked(getPaymentAllocations)).toHaveBeenCalledWith(adminToken, 'pay-1');
      expect(await within(dialog).findByText('Automática (más antiguo primero)')).toBeInTheDocument();
      expect(within(dialog).getByRole('row', { name: /Limpieza/ })).toBeInTheDocument();
      expect(within(dialog).getByRole('row', { name: /A cuenta/ })).toBeInTheDocument();
      // ADMIN puede pasar de ahí a cambiarla.
      expect(within(dialog).getByRole('button', { name: 'Cambiar imputación' })).toBeInTheDocument();
    });

    it('«Ver imputación» no sale para un rol que no lee abonos', async () => {
      mockedGetPlanBalance.mockResolvedValue(balanceWithItems);
      const user = userEvent.setup();
      const receptionToken = `h.${btoa(JSON.stringify({ sub: 'u-r', tenantId: 't1', role: 'RECEPTION' }))}.s`;
      render(<TreatmentPlansTab patientId="pat-1" token={receptionToken} />);
      const payments = await openPaymentsTable(user);
      await user.click(within(payments).getAllByRole('button', { name: /^Acciones de abono/ })[0]);
      expect(await screen.findByRole('menuitem', { name: 'Recibo' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Ver imputación' })).not.toBeInTheDocument();
    });

    it('saving the allocation closes the modal and refreshes balance and payments', async () => {
      mockedGetPlanBalance.mockResolvedValue(balanceWithItems);
      const allocations = {
        paymentId: 'pay-1',
        receiptNumber: 'PRI-000001',
        locationId: 'loc-1',
        treatmentPlanId: 'plan-1',
        paymentAmount: 50000,
        paymentCurrency: 'USD',
        paidOn: '2026-01-05',
        planCurrency: 'USD',
        planStatus: 'DRAFT' as const,
        planAmount: 50000,
        manual: false,
        allocated: 50000,
        unallocated: 0,
        creditOut: 0,
        onAccount: 0,
        version: 'a'.repeat(64),
        allocations: [{ treatmentPlanItemId: item2.id, amount: 50000, source: 'AUTO' as const }],
        items: [
          {
            itemId: item2.id,
            toothNumber: '26',
            procedureName: 'Limpieza',
            status: 'ACCEPTED' as const,
            billable: 80000,
            paidByOthers: 0,
            free: 80000,
          },
        ],
      };
      jest.mocked(getPaymentAllocations).mockResolvedValue(allocations);
      jest.mocked(replacePaymentAllocations).mockResolvedValue({ ...allocations, manual: true, previous: [] });

      const user = userEvent.setup();
      render(
        <>
          <TreatmentPlansTab patientId="pat-1" token={adminToken} />
          <Toaster />
        </>,
      );
      const payments = await openPaymentsTable(user);
      const row = within(payments).getByText('PRI-000001').closest('tr') as HTMLTableRowElement;
      const trigger = within(row).getByRole('button', { name: /^Acciones de abono/ });
      await pickRowAction(user, row, 'Imputación');

      const modal = await screen.findByRole('dialog', { name: 'Imputar abono' });
      expect(jest.mocked(getPaymentAllocations)).toHaveBeenCalledWith(adminToken, 'pay-1');
      await within(modal).findByRole('radio', { name: /fijar a mano/i });
      const balanceCalls = mockedGetPlanBalance.mock.calls.length;
      const paymentsCalls = mockedListPayments.mock.calls.length;

      await user.click(within(modal).getByRole('radio', { name: /fijar a mano/i }));
      await user.click(within(modal).getByRole('button', { name: 'Guardar imputación' }));

      expect(await screen.findByText('Imputación guardada.')).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Imputar abono' })).not.toBeInTheDocument());
      await waitFor(() => expect(mockedGetPlanBalance.mock.calls.length).toBe(balanceCalls + 1));
      expect(mockedListPayments.mock.calls.length).toBe(paymentsCalls + 1);
      // El foco vuelve al «⋯» de la fila que abrió el modal (sigue en pantalla).
      await waitFor(() => expect(trigger).toHaveFocus());
    });

    it('if the row is gone when the modal closes, focus goes to the payments fold', async () => {
      mockedGetPlanBalance.mockResolvedValue(balanceWithItems);
      jest.mocked(getPaymentAllocations).mockRejectedValue(new ApiError(404, 'Abono no encontrado.'));
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={adminToken} />);
      const payments = await openPaymentsTable(user);
      const row = within(payments).getByText('PRI-000001').closest('tr') as HTMLTableRowElement;
      await pickRowAction(user, row, 'Imputación');
      const modal = await screen.findByRole('dialog', { name: 'Imputar abono' });
      expect(await within(modal).findByText('Abono no encontrado.')).toBeInTheDocument();

      // Otra persona anuló el abono: la fila ya no está al cerrar.
      row.remove();
      await user.keyboard('{Escape}');
      await waitFor(() =>
        expect(screen.getByRole('button', { name: /abonos registrados/i })).toHaveFocus(),
      );
    });
  });
  describe('moneda del plan (GLOBAL-G1, R14)', () => {
    const mockedLocations = jest.mocked(listLocations);
    const tokyo = clinicLocation({ id: 'loc-jp', name: 'Tokio', country: 'VE', currency: 'JPY', timeZone: 'Asia/Tokyo' });
    const madrid = clinicLocation({ id: 'loc-es', name: 'Madrid', country: 'ES', currency: 'EUR', timeZone: 'Europe/Madrid' });

    beforeEach(() => {
      window.localStorage.clear();
      mockedListCurrencies.mockResolvedValue([
        { code: 'JPY', name: 'Yen japonés', symbol: '¥' },
        { code: 'EUR', name: 'Euro', symbol: '€' },
      ]);
      mockedListPlans.mockResolvedValue([]);
    });
    afterEach(() => {
      window.localStorage.clear();
      mockedLocations.mockResolvedValue([clinicLocation({ currency: 'VES' })]);
    });

    it('new plan at a JPY location is created in JPY', async () => {
      window.localStorage.setItem('dentalix.activeLocationId', 'loc-jp');
      mockedLocations.mockResolvedValue([tokyo, madrid]);
      mockedCreatePlan.mockResolvedValue(plan({ id: 'plan-jp', currency: 'JPY' }));
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);

      const select = await screen.findByLabelText<HTMLSelectElement>('Moneda del nuevo plan');
      await waitFor(() => expect(select.value).toBe('JPY'));
      await user.click(screen.getByRole('button', { name: /^nuevo plan$/i }));
      await waitFor(() => expect(mockedCreatePlan).toHaveBeenCalledWith(tok, 'pat-1', { currency: 'JPY' }, expect.any(String)));
    });

    it('mixed currencies and no location leaves the plan currency empty and required', async () => {
      mockedLocations.mockResolvedValue([tokyo, madrid]);
      mockedCreatePlan.mockResolvedValue(plan({ id: 'plan-es', currency: 'EUR' }));
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByText(/todavía no tiene un plan de tratamiento/i);
      await waitFor(() => expect(mockedLocations).toHaveBeenCalled());

      const select = screen.getByLabelText<HTMLSelectElement>('Moneda del nuevo plan');
      expect(select.value).toBe('');
      await user.click(screen.getByRole('button', { name: /^nuevo plan$/i }));
      expect(await screen.findByText('Elige la moneda del nuevo plan.')).toBeInTheDocument();
      expect(mockedCreatePlan).not.toHaveBeenCalled();

      await waitFor(() => expect(select.querySelector('option[value="EUR"]')).not.toBeNull());
      await user.selectOptions(select, 'EUR');
      await user.click(screen.getByRole('button', { name: /^nuevo plan$/i }));
      await waitFor(() => expect(mockedCreatePlan).toHaveBeenCalledWith(tok, 'pat-1', { currency: 'EUR' }, expect.any(String)));
    });

    it('location without currency leaves the plan currency empty, never VES or USD', async () => {
      window.localStorage.setItem('dentalix.activeLocationId', 'loc-1');
      mockedLocations.mockResolvedValue([clinicLocation({ id: 'loc-1', country: 'VE', currency: null })]);
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByText(/todavía no tiene un plan de tratamiento/i);
      await waitFor(() => expect(mockedLocations).toHaveBeenCalled());

      expect(screen.getByLabelText<HTMLSelectElement>('Moneda del nuevo plan').value).toBe('');
      await user.click(screen.getByRole('button', { name: /^nuevo plan$/i }));
      expect(await screen.findByText('Elige la moneda del nuevo plan.')).toBeInTheDocument();
      expect(mockedCreatePlan).not.toHaveBeenCalled();
    });

    it('payment currency is the plan currency', async () => {
      const jpyPlan = plan({ id: 'plan-1', currency: 'JPY' });
      mockedListPlans.mockResolvedValue([jpyPlan]);
      mockedGetPlan.mockResolvedValue({ ...plan1Detail, currency: 'JPY' });
      mockedGetPlanBalance.mockResolvedValue({ ...balance1, planCurrency: 'JPY' });
      mockedListPayments.mockResolvedValue([]);
      const user = userEvent.setup();
      render(<TreatmentPlansTab patientId="pat-1" token={tok} />);
      await screen.findByRole('table', { name: /ítems de la visita/i });
      await user.click(await screen.findByRole('button', { name: /^registrar abono$/i }));
      expect(screen.getByLabelText<HTMLSelectElement>(/^moneda$/i).value).toBe('JPY');
    });
  });
});

// D2: UNA primaria (botón `default`) con el plan abierto, elegida por su estado.
describe('TreatmentPlansTab · una primaria por estado del plan (D2)', () => {
  const dentist = `h.${btoa(JSON.stringify({ sub: 'u-den', tenantId: 't1', role: 'DENTIST' }))}.s`;
  const assistant = `h.${btoa(JSON.stringify({ sub: 'u-asis', tenantId: 't1', role: 'ASSISTANT' }))}.s`;
  const admin = `h.${btoa(JSON.stringify({ sub: 'u-admin', tenantId: 't1', role: 'ADMIN' }))}.s`;
  const isPrimary = (el: HTMLElement) => /(^|\s)bg-primary(\s|$)/.test(el.className);
  const primaries = () => screen.getAllByRole('button').filter(isPrimary);

  beforeEach(() => {
    mockedListCatalogItems.mockReset();
    mockedListCatalogItems.mockResolvedValue(catalog);
    mockedListCurrencies.mockResolvedValue([{ code: 'USD', name: 'Dólar estadounidense', symbol: '$' }]);
    jest.mocked(listStaff).mockResolvedValue([]);
    jest.mocked(getPlanVisits).mockResolvedValue({ planId: 'plan-1', items: [], visitIntervals: {}, visits: [] });
    mockedGetPlan.mockReset();
    mockedListPlans.mockReset();
    mockedGetPlanBalance.mockReset();
    mockedGetPlanBalance.mockResolvedValue(emptyBalance());
    mockedListPayments.mockReset();
    mockedListPayments.mockResolvedValue([]);
    mockedGetPaymentPlan.mockResolvedValue(null);
    mockedGetDiscountPolicy.mockRejectedValue(new Error('sin política'));
    mockedGetPriceQuote.mockImplementation(async (_t, _p, { catalogItemId, currency }) =>
      quoteOf(catalogItemId, {}, currency),
    );
  });

  function show(status: import('@/lib/treatment-plans/treatment-plans-api').TreatmentPlanStatus, items = [item1, item2]) {
    const p = plan({ id: 'plan-1', status });
    mockedListPlans.mockResolvedValue([p]);
    mockedGetPlan.mockResolvedValue({ ...p, items, total: 0 });
  }

  it('DRAFT con ítems (odontólogo): «Agregar ítem» es la única; «Aceptar con firma» va en secundario', async () => {
    show('DRAFT');
    render(<TreatmentPlansTab patientId="pat-1" token={dentist} />);
    const accept = await screen.findByRole('button', { name: /aceptar con firma/i });
    const add = await screen.findByRole('button', { name: /^agregar ítem$/i });
    expect(isPrimary(add)).toBe(true);
    expect(isPrimary(accept)).toBe(false);
    expect(primaries()).toEqual([add]);
  });

  it.each(['DRAFT', 'PRESENTED'] as const)(
    'DX-559: %s ofrece «Añadir desde plantilla» como secundaria junto a «Agregar ítem»',
    async (status) => {
      show(status);
      render(<TreatmentPlansTab patientId="pat-1" token={dentist} />);
      await screen.findByRole('button', { name: /^agregar ítem$/i });
      const fromTemplate = screen.getByRole('button', { name: 'Añadir desde plantilla' });
      expect(isPrimary(fromTemplate)).toBe(false);
    },
  );

  it('DX-559: un plan aceptado sin firma no ofrece «Añadir desde plantilla» (la API da 409)', async () => {
    show('ACCEPTED');
    render(<TreatmentPlansTab patientId="pat-1" token={dentist} />);
    await screen.findByRole('heading', { name: /agregar ítem/i });
    expect(screen.queryByRole('button', { name: 'Añadir desde plantilla' })).not.toBeInTheDocument();
  });

  it('PRESENTED (odontólogo): «Aceptar con firma» es la única; «Agregar ítem» y «Enviar a aceptar» en secundario', async () => {
    show('PRESENTED');
    render(<TreatmentPlansTab patientId="pat-1" token={dentist} />);
    const accept = await screen.findByRole('button', { name: /aceptar con firma/i });
    const add = await screen.findByRole('button', { name: /^agregar ítem$/i });
    expect(isPrimary(accept)).toBe(true);
    expect(isPrimary(add)).toBe(false);
    expect(primaries()).toEqual([accept]);
  });

  it('DX-379 B: PRESENTED vencido (odontólogo): «Actualizar precios» es la única; «Aceptar con firma» en secundario', async () => {
    const p = plan({ id: 'plan-1', status: 'PRESENTED', quoteExpired: true, quoteValidUntil: '2026-10-31' });
    mockedListPlans.mockResolvedValue([p]);
    mockedGetPlan.mockResolvedValue({ ...p, items: [item1, item2], total: 0 });
    render(<TreatmentPlansTab patientId="pat-1" token={dentist} />);
    const reprice = await screen.findByRole('button', { name: 'Actualizar precios' });
    const accept = await screen.findByRole('button', { name: /aceptar con firma/i });
    expect(isPrimary(accept)).toBe(false);
    expect(primaries()).toEqual([reprice]);
  });

  it('DX-379 B: tras actualizar los precios se recargan el plan, la lista de planes y el saldo', async () => {
    const { previewRepricing, applyRepricing } = jest.requireMock('../../lib/treatment-plans/plan-repricing-api') as {
      previewRepricing: jest.Mock;
      applyRepricing: jest.Mock;
    };
    const price = (total: number) => ({
      price: total,
      discount: 0,
      total,
      listPrice: total,
      priceSource: 'CATALOG',
      agreementId: null,
      agreementName: null,
    });
    const preview = {
      planId: 'plan-1',
      currency: 'USD',
      previewHash: 'a'.repeat(64),
      lines: [
        {
          itemId: item1.id,
          catalogItemId: item1.catalogItemId,
          toothNumber: item1.toothNumber,
          before: price(100),
          after: price(120),
          difference: 20,
          changed: true,
        },
      ],
      skipped: [],
      rate: null,
      previousValidity: null,
      validityRenewed: true,
      validityNote: null,
      validity: { issuedOn: '2026-11-09', validUntil: '2026-12-09' },
      totals: { before: 100, after: 120, difference: 20 },
    };
    previewRepricing.mockResolvedValue(preview);
    applyRepricing.mockResolvedValue({ ...preview, repricingId: 'r1', appliedAt: '2026-11-09T15:00:00.000Z', replayed: false });
    show('PRESENTED', [item1]);
    // ADMIN: el que ve el saldo del plan (y lo recarga).
    const user = userEvent.setup();
    render(<TreatmentPlansTab patientId="pat-1" token={admin} />);
    await user.click(await screen.findByRole('button', { name: 'Actualizar precios' }));
    const dialog = await screen.findByRole('dialog', { name: 'Actualizar precios' });
    await user.click(await within(dialog).findByRole('button', { name: 'Continuar' }));
    const confirm = within(dialog).getByRole('button', { name: 'Actualizar precios' });
    await waitFor(() => expect(confirm).toBeEnabled());
    const plansBefore = mockedListPlans.mock.calls.length;
    const detailBefore = mockedGetPlan.mock.calls.length;
    const balanceBefore = mockedGetPlanBalance.mock.calls.length;
    await user.click(confirm);
    await waitFor(() => expect(mockedGetPlan.mock.calls.length).toBeGreaterThan(detailBefore));
    await waitFor(() => expect(mockedListPlans.mock.calls.length).toBeGreaterThan(plansBefore));
    await waitFor(() => expect(mockedGetPlanBalance.mock.calls.length).toBeGreaterThan(balanceBefore));
    expect(applyRepricing).toHaveBeenCalledTimes(1);
  });

  it('DX-379 B: PRESENTED vigente: «Actualizar precios» en secundario', async () => {
    show('PRESENTED');
    render(<TreatmentPlansTab patientId="pat-1" token={dentist} />);
    const reprice = await screen.findByRole('button', { name: 'Actualizar precios' });
    expect(isPrimary(reprice)).toBe(false);
  });

  it('PRESENTED (asistente, que no decide): «Agregar ítem» es la única', async () => {
    show('PRESENTED');
    render(<TreatmentPlansTab patientId="pat-1" token={assistant} />);
    const add = await screen.findByRole('button', { name: /^agregar ítem$/i });
    expect(screen.queryByRole('button', { name: /aceptar con firma/i })).not.toBeInTheDocument();
    expect(primaries()).toEqual([add]);
  });

  it('ACCEPTED con una visita sin cita: «Agendar visita 1» es la única', async () => {
    const accepted = [{ ...item1, status: 'ACCEPTED' as const }, { ...item2, status: 'ACCEPTED' as const }];
    show('ACCEPTED', accepted);
    jest.mocked(getPlanVisits).mockResolvedValue({
      planId: 'plan-1',
      items: [],
      visitIntervals: {},
      visits: [
        {
          number: 1,
          label: null,
          minDaysAfterPrevious: 0,
          minimumDate: '2026-01-10T00:00:00.000Z',
          minimumDay: '2026-01-10',
          planItemIds: accepted.map((i) => i.id),
          planItems: [],
        },
      ],
    });
    render(<TreatmentPlansTab patientId="pat-1" token={admin} />);
    const schedule = await screen.findByRole('button', { name: /agendar visita 1/i });
    await waitFor(() => expect(isPrimary(schedule)).toBe(true));
    expect(primaries()).toEqual([schedule]);
  });

  it('ACCEPTED todo agendado y con saldo (ADMIN): «Registrar abono» es la única', async () => {
    show('ACCEPTED', [{ ...item1, status: 'ACCEPTED' as const }]);
    jest.mocked(getPlanVisits).mockResolvedValue({ planId: 'plan-1', items: [], visitIntervals: {}, visits: [] });
    mockedGetPlanBalance.mockResolvedValue(balance1);
    render(<TreatmentPlansTab patientId="pat-1" token={admin} />);
    const pay = await screen.findByRole('button', { name: /^registrar abono$/i });
    await waitFor(() => expect(isPrimary(pay)).toBe(true));
    expect(primaries()).toEqual([pay]);
  });

  it('REJECTED: ninguna primaria', async () => {
    show('REJECTED');
    render(<TreatmentPlansTab patientId="pat-1" token={dentist} />);
    await screen.findByRole('table', { name: /ítems de la visita/i });
    expect(primaries()).toEqual([]);
  });
});

describe('TreatmentPlansTab · evolución sugerida al marcar hecho (DX-455)', () => {
  const dentistToken = `h.${btoa(JSON.stringify({ sub: 'u-laura', tenantId: 't1', role: 'DENTIST' }))}.s`;
  const withTemplate = catalog.map((c) =>
    c.id === 'cat-2'
      ? { ...c, clinicalNoteTemplateId: 'tpl-resina', suggestedClinicalNoteTemplateId: 'tpl-resina' }
      : { ...c, clinicalNoteTemplateId: null, suggestedClinicalNoteTemplateId: null },
  );

  beforeEach(() => {
    mockedListPlans.mockReset().mockResolvedValue([plan1]);
    mockedGetPlan.mockReset().mockResolvedValue(plan1Detail);
    mockedUpdateItem.mockReset().mockResolvedValue({ ...item2, status: 'DONE', performedById: 'u-laura' });
    mockedListCatalogItems.mockReset().mockResolvedValue(withTemplate);
    mockedListCurrencies.mockResolvedValue([{ code: 'USD', name: 'Dólar estadounidense', symbol: '$' }]);
    jest.mocked(getPlanVisits).mockResolvedValue({ planId: 'plan-1', items: [], visitIntervals: {}, visits: [] });
    mockedGetPaymentPlan.mockResolvedValue(null);
    mockedGetPriceQuote.mockImplementation(async (_t, _p, { catalogItemId, currency }) =>
      quoteOf(catalogItemId, {}, currency),
    );
    mockedGetPlanBalance.mockReset().mockResolvedValue(emptyBalance());
    mockedListPayments.mockReset().mockResolvedValue([]);
    mockedGetDiscountPolicy.mockReset().mockRejectedValue(new Error('sin política en este test'));
    jest.mocked(listStaff).mockReset().mockResolvedValue([
      { userId: 'u-laura', fullName: 'Dra. Laura Gómez', role: 'DENTIST', locationIds: null },
    ]);
    jest.mocked(listNoteTemplates).mockReset().mockResolvedValue([resinTemplate, prophylaxisTemplate]);
    jest.mocked(createClinicalEntry).mockReset();
  });

  async function markItem2Done(token: string) {
    const user = userEvent.setup();
    render(
      <>
        <TreatmentPlansTab patientId="pat-1" token={token} />
        <Toaster />
      </>,
    );
    const table = await screen.findByRole('table', { name: /ítems de la visita/i });
    await user.selectOptions(within(table).getByRole('combobox', { name: /estado del ítem del diente 26/i }), 'DONE');
    const dialog = await screen.findByRole('dialog', { name: 'Marcar como realizado' });
    await waitFor(() =>
      expect(within(dialog).getByRole('combobox', { name: 'Profesional que lo realizó' })).toHaveValue('u-laura'),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Marcar realizado' }));
    await waitFor(() => expect(mockedUpdateItem).toHaveBeenCalledTimes(1));
    return user;
  }

  it('con plantilla en el procedimiento abre «Nueva evolución» con ella elegida, y guarda', async () => {
    jest.mocked(createClinicalEntry).mockResolvedValue({
      id: 'ce-1',
      tenantId: 't1',
      patientId: 'pat-1',
      entryDate: '2026-10-17T00:00:00.000Z',
      reason: null,
      notes: 'x',
      performedById: 'u-laura',
      createdAt: '2026-10-17T15:00:00.000Z',
      addenda: [],
    } as never);
    const user = await markItem2Done(dentistToken);
    const evolution = await screen.findByRole('dialog', { name: 'Nueva evolución' });
    expect(
      await within(evolution).findByRole('button', { name: 'Cambiar la plantilla «Resina»' }),
    ).toBeInTheDocument();
    expect(within(evolution).getByText(/sugerida por el procedimiento «Limpieza»/i)).toBeInTheDocument();
    await user.click(within(evolution).getByRole('radio', { name: 'O' }));
    await user.click(within(evolution).getByRole('button', { name: /guardar evolución/i }));
    await waitFor(() =>
      expect(createClinicalEntry).toHaveBeenCalledWith(dentistToken, 'pat-1', {
        notes: 'Resina en superficie O con Resina A2. Observaciones: [sin respuesta].',
        templateId: 'tpl-resina',
      }, expect.any(String)),
    );
    expect(await screen.findByText('Evolución guardada en la historia clínica.')).toBeInTheDocument();
  });

  it('antes de guardar se puede quitar la plantilla', async () => {
    const user = await markItem2Done(dentistToken);
    const evolution = await screen.findByRole('dialog', { name: 'Nueva evolución' });
    await user.click(await within(evolution).findByRole('button', { name: 'Quitar plantilla' }));
    expect(within(evolution).getByRole('radio', { name: /sin plantilla/i })).toBeChecked();
    expect(within(evolution).getByLabelText(/texto de la evolución/i)).toHaveValue('');
  });

  it('sin plantilla en el procedimiento todo sigue como antes: no se abre nada', async () => {
    mockedListCatalogItems.mockResolvedValue(
      withTemplate.map((c) => ({ ...c, clinicalNoteTemplateId: null, suggestedClinicalNoteTemplateId: null })),
    );
    await markItem2Done(dentistToken);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Marcar como realizado' })).not.toBeInTheDocument());
    expect(screen.queryByRole('dialog', { name: 'Nueva evolución' })).not.toBeInTheDocument();
    expect(listNoteTemplates).not.toHaveBeenCalled();
  });

  it('una plantilla desactivada (sugerida null aunque siga ligada) no se sugiere', async () => {
    mockedListCatalogItems.mockResolvedValue(
      withTemplate.map((c) => ({ ...c, suggestedClinicalNoteTemplateId: null })),
    );
    await markItem2Done(dentistToken);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Marcar como realizado' })).not.toBeInTheDocument());
    expect(screen.queryByRole('dialog', { name: 'Nueva evolución' })).not.toBeInTheDocument();
  });

  it('recepción (no escribe historia clínica) no ve la evolución', async () => {
    jest.mocked(listStaff).mockResolvedValue([
      { userId: 'u-laura', fullName: 'Dra. Laura Gómez', role: 'DENTIST', locationIds: null },
    ]);
    await markItem2Done(tok);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Marcar como realizado' })).not.toBeInTheDocument());
    expect(screen.queryByRole('dialog', { name: 'Nueva evolución' })).not.toBeInTheDocument();
  });
});
