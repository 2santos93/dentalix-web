/**
 * Ajustes de visualización de una radiografía o foto (DX-008-bis). Solo cambian
 * cómo se VE: el original y su huella no se tocan.
 */
export interface ImageView {
  /** 1 = la imagen entera en su panel. */
  zoom: number;
  /** Desplazamiento en fracciones del panel. */
  panX: number;
  panY: number;
  /** 1 = sin cambio, como en `filter` de CSS. */
  brightness: number;
  contrast: number;
  invert: boolean;
  rotation: 0 | 90 | 180 | 270;
}

export const DEFAULT_VIEW: ImageView = {
  zoom: 1,
  panX: 0,
  panY: 0,
  brightness: 1,
  contrast: 1,
  invert: false,
  rotation: 0,
};

export const MAX_ZOOM = 8;
export const ZOOM_STEP = 1.25;
export const PAN_STEP = 0.1;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** El zoom entre 1 y 8, y el desplazamiento sin que la imagen se salga del panel. */
export function clampView(view: ImageView): ImageView {
  const zoom = clamp(view.zoom, 1, MAX_ZOOM);
  const limit = (zoom - 1) / 2;
  // `+ 0` evita el -0 que deja `clamp` con límite cero.
  return { ...view, zoom, panX: clamp(view.panX, -limit, limit) + 0, panY: clamp(view.panY, -limit, limit) + 0 };
}

/** Cambia el zoom sin mover el punto del centro del panel. */
export function zoomBy(view: ImageView, factor: number): ImageView {
  const zoom = clamp(view.zoom * factor, 1, MAX_ZOOM);
  const ratio = zoom / view.zoom;
  return clampView({ ...view, zoom, panX: view.panX * ratio, panY: view.panY * ratio });
}

export function panBy(view: ImageView, dx: number, dy: number): ImageView {
  return clampView({ ...view, panX: view.panX + dx, panY: view.panY + dy });
}

export function rotate(view: ImageView): ImageView {
  return { ...view, rotation: ((view.rotation + 90) % 360) as ImageView['rotation'] };
}

/** La tecla sobre un panel, o null si no es del visor. */
export function viewForKey(view: ImageView, key: string): ImageView | null {
  switch (key) {
    case '+':
    case '=':
      return zoomBy(view, ZOOM_STEP);
    case '-':
      return zoomBy(view, 1 / ZOOM_STEP);
    case '0':
      return clampView({ ...view, zoom: 1 });
    // La flecha enseña lo que hay hacia ese lado: la imagen va al contrario.
    case 'ArrowLeft':
      return panBy(view, PAN_STEP, 0);
    case 'ArrowRight':
      return panBy(view, -PAN_STEP, 0);
    case 'ArrowUp':
      return panBy(view, 0, PAN_STEP);
    case 'ArrowDown':
      return panBy(view, 0, -PAN_STEP);
    default:
      return null;
  }
}

export function cssFilter(view: ImageView): string {
  return `brightness(${view.brightness}) contrast(${view.contrast}) invert(${view.invert ? 1 : 0})`;
}

/**
 * Qué valor sale por cada valor de entrada (0–255), con las fórmulas y el orden
 * de `cssFilter`. Se aplica a los píxeles al exportar: `filter` en un canvas no
 * existe en todos los Safari, y allí saldría sin ajustes y sin avisar.
 */
export function toneTable(view: Pick<ImageView, 'brightness' | 'contrast' | 'invert'>): Uint8ClampedArray {
  const table = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) {
    const bright = clamp(i * view.brightness, 0, 255);
    const contrasted = clamp((bright - 127.5) * view.contrast + 127.5, 0, 255);
    table[i] = view.invert ? 255 - contrasted : contrasted;
  }
  return table;
}

/** Cambia los píxeles en el sitio; la transparencia no se toca. */
export function applyTone(pixels: Uint8ClampedArray, table: Uint8ClampedArray): void {
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = table[pixels[i]];
    pixels[i + 1] = table[pixels[i + 1]];
    pixels[i + 2] = table[pixels[i + 2]];
  }
}

/** Escala para que la imagen (ya girada) quepa entera en el panel. */
export function fitScale(
  image: { width: number; height: number },
  panel: { width: number; height: number },
  rotation: ImageView['rotation'],
): number {
  const turned = rotation === 90 || rotation === 270;
  const width = turned ? image.height : image.width;
  const height = turned ? image.width : image.height;
  return Math.min(panel.width / width, panel.height / height);
}
