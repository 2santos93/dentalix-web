import type { PhotoSeries, PhotoSeriesSlot } from '@/lib/patient-photo-series/photo-series-api';

const LABELS = ['Sonrisa, antes', 'Sonrisa, después', 'Intraoral frontal, antes', 'Intraoral frontal, después'];

/** Foto puesta en una toma (DX-444). */
export function makeSlotPhoto(documentId: string): NonNullable<PhotoSeriesSlot['photo']> {
  return {
    documentId,
    originalName: `${documentId}.jpg`,
    inlineViewable: true,
    documentVoided: false,
    linkedAt: '2026-10-10T15:00:00.000Z',
    linkedByName: 'Dra. Laura Ruiz',
  };
}

/** Serie de antes/después (4 tomas) con las fotos indicadas por posición. */
export function makePhotoSeries(
  photos: Record<number, string> = {},
  overrides: Partial<PhotoSeries> = {},
): PhotoSeries {
  return {
    id: 's1',
    patientId: 'p1',
    locationId: 'loc-1',
    template: 'AESTHETIC_BEFORE_AFTER',
    takenOn: '2026-10-10',
    label: null,
    createdById: 'u-dentist',
    createdByName: 'Dra. Laura Ruiz',
    createdAt: '2026-10-10T15:00:00.000Z',
    voidedAt: null,
    voidedByName: null,
    voidReason: null,
    slots: LABELS.map((label, i) => ({
      position: i + 1,
      label,
      kind: i < 2 ? 'EXTRAORAL' : 'INTRAORAL',
      photo: photos[i + 1] ? makeSlotPhoto(photos[i + 1]) : null,
    })),
    completed: Object.keys(photos).length,
    ...overrides,
  };
}
