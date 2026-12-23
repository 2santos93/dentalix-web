import type { RecallFunnelMetrics, RecallFunnelReport } from '@/lib/recall/recall-funnel-api';

export const recallFunnelMetrics: RecallFunnelMetrics = {
  due: 10,
  contacted: 8,
  booked: 6,
  bookedWithoutContact: 1,
  attended: 4,
  prebooked: 2,
  contactRate: 0.8,
  bookingRate: 0.6,
  attendanceRate: 0.4,
  prebookingRate: 0.2,
};

/** Un embudo de recall (DX-391) con 10 vencidos y meta del 70 %. */
export function recallFunnelFixture(overrides: Partial<RecallFunnelReport> = {}): RecallFunnelReport {
  return {
    from: '2026-11-01',
    to: '2026-11-30',
    locationId: null,
    recallTypeId: null,
    providerId: null,
    restrictedToLocations: false,
    bookingGoalPercent: 70,
    totals: recallFunnelMetrics,
    byType: [{ recallTypeId: 't-1', recallTypeName: 'Limpieza', ...recallFunnelMetrics }],
    byProvider: [
      { providerId: 'p-1', providerName: 'Lina Muela', ...recallFunnelMetrics, due: 9 },
      { providerId: null, providerName: null, ...recallFunnelMetrics, due: 1 },
    ],
    ...overrides,
  };
}
