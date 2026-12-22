import {
  applyTone,
  clampView,
  DEFAULT_VIEW,
  fitScale,
  MAX_ZOOM,
  panBy,
  rotate,
  toneTable,
  viewForKey,
  zoomBy,
} from './image-view';

describe('image-view (DX-008-bis)', () => {
  it('el zoom va de 1 a 8 y al alejar del todo la imagen vuelve al centro', () => {
    expect(zoomBy(DEFAULT_VIEW, 100).zoom).toBe(MAX_ZOOM);
    const moved = panBy(zoomBy(DEFAULT_VIEW, 4), 1, -1);
    expect(moved).toMatchObject({ zoom: 4, panX: 1, panY: -1 });
    expect(zoomBy(moved, 0.01)).toEqual(DEFAULT_VIEW);
  });

  it('el desplazamiento no saca la imagen del panel', () => {
    expect(panBy(DEFAULT_VIEW, 1, 1)).toEqual(DEFAULT_VIEW);
    expect(clampView({ ...DEFAULT_VIEW, zoom: 2, panX: 9, panY: -9 })).toMatchObject({ panX: 0.5, panY: -0.5 });
  });

  it('teclado: +/− hacen zoom, las flechas mueven, 0 restablece el encuadre y lo demás no es suyo', () => {
    const near = viewForKey(DEFAULT_VIEW, '+')!;
    expect(near.zoom).toBeGreaterThan(1);
    expect(viewForKey(near, '-')!.zoom).toBeCloseTo(1);
    expect(viewForKey(near, 'ArrowRight')!.panX).toBeLessThan(0);
    expect(viewForKey(near, 'ArrowUp')!.panY).toBeGreaterThan(0);
    expect(viewForKey(near, '0')).toEqual(DEFAULT_VIEW);
    expect(viewForKey(near, 'Tab')).toBeNull();
  });

  it('cuatro giros vuelven al principio', () => {
    expect(rotate(DEFAULT_VIEW).rotation).toBe(90);
    expect([1, 2, 3, 4].reduce((v) => rotate(v), DEFAULT_VIEW)).toEqual(DEFAULT_VIEW);
  });

  it('girada un cuarto de vuelta encaja por el otro lado', () => {
    const image = { width: 200, height: 100 };
    expect(fitScale(image, { width: 100, height: 100 }, 0)).toBe(0.5);
    expect(fitScale(image, { width: 100, height: 400 }, 90)).toBe(1);
  });

  it('tono: sin ajustes no cambia nada; brillo, contraste e inversión como en CSS; el alfa se respeta', () => {
    const same = toneTable(DEFAULT_VIEW);
    expect([same[0], same[100], same[255]]).toEqual([0, 100, 255]);
    expect(toneTable({ ...DEFAULT_VIEW, brightness: 2 })[100]).toBe(200);
    expect(toneTable({ ...DEFAULT_VIEW, contrast: 2 })[50]).toBe(0);
    const pixels = new Uint8ClampedArray([0, 100, 255, 77]);
    applyTone(pixels, toneTable({ ...DEFAULT_VIEW, invert: true }));
    expect([...pixels]).toEqual([255, 155, 0, 77]);
  });
});
