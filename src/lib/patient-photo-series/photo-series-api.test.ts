import { makePhotoSeries } from '@/lib/test/photo-series';
import { previousSlotPhoto } from './photo-series-api';

describe('previousSlotPhoto (DX-008-bis)', () => {
  const current = makePhotoSeries({ 1: 'hoy' }, { id: 's3' });

  it('salta las anuladas, las de otra plantilla y las que no tienen esa toma', () => {
    const all = [
      makePhotoSeries({ 1: 'futura' }, { id: 's4' }),
      current,
      makePhotoSeries({ 1: 'anulada' }, { id: 's2', voidedAt: '2026-10-11T00:00:00Z' }),
      makePhotoSeries({ 1: 'otra' }, { id: 's1', template: 'ORTHODONTICS' }),
      makePhotoSeries({ 2: 'segunda' }, { id: 's0' }),
      makePhotoSeries({ 1: 'buena' }, { id: 'sx' }),
    ];
    expect(previousSlotPhoto(all, current, 1)?.documentId).toBe('buena');
  });

  it('sin serie anterior, null', () => {
    expect(previousSlotPhoto([current], current, 1)).toBeNull();
  });
});
