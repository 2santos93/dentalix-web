import type { UrgenciesReport, UrgencyFigures } from '@/lib/reports/urgencies-api';

export const urgencyFiguresFixture: UrgencyFigures = {
  attended: 8,
  withoutAppointment: 5,
  withAppointment: 3,
  withSignals: 5,
  plan: { closed: 6, presented: 3, rate: 0.5, open: 2, openPresented: 1 },
  slots: {
    total: 10,
    used: 6,
    usedByOtherType: 1,
    released: 3,
    releasedFilled: 2,
    lost: 1,
    usedRate: 0.6,
    releasedRate: 0.3,
    lostRate: 0.1,
    pending: 4,
  },
};

/** Un informe «Urgencias» (DX-471-bis) con 8 atendidas y 10 huecos en dos sedes. */
export function urgenciesFixture(overrides: Partial<UrgenciesReport> = {}): UrgenciesReport {
  const f = urgencyFiguresFixture;
  return {
    from: '2026-11-01',
    to: '2026-11-30',
    locationId: null,
    restrictedToLocations: false,
    totals: f,
    signals: [
      { signal: 'PAIN', count: 4, rate: 0.8 },
      { signal: 'SWELLING', count: 2, rate: 0.4 },
    ],
    byLocation: [
      { locationId: 'loc-1', locationName: 'Sede Centro', ...f },
      {
        locationId: 'loc-2',
        locationName: 'Sede Este',
        attended: 0,
        withoutAppointment: 0,
        withAppointment: 0,
        withSignals: 0,
        plan: { closed: 0, presented: 0, rate: null, open: 0, openPresented: 0 },
        slots: {
          total: 0,
          used: 0,
          usedByOtherType: 0,
          released: 0,
          releasedFilled: 0,
          lost: 0,
          usedRate: null,
          releasedRate: null,
          lostRate: null,
          pending: 0,
        },
      },
    ],
    ...overrides,
  };
}
