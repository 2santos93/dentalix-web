import { applyTone, fitScale, toneTable, type ImageView } from './image-view';

export interface ExportPanel {
  /** Los bytes del original. */
  blob: Blob;
  view: ImageView;
  /** Fecha y tipo. Nunca el nombre del paciente ni el del archivo. */
  caption: string;
}

const PANEL_HEIGHT = 1200;
const CAPTION_HEIGHT = 72;
const GAP = 16;

/**
 * Un PNG con los paneles uno al lado del otro, tal como se ven (DX-008-bis).
 * `aspect` es ancho/alto del panel en pantalla, para que el encuadre coincida.
 */
export async function exportPanelsPng(panels: ExportPanel[], aspect: number): Promise<Blob> {
  const width = Math.ceil(PANEL_HEIGHT * aspect);
  const canvas = document.createElement('canvas');
  canvas.width = panels.length * width + (panels.length - 1) * GAP;
  canvas.height = PANEL_HEIGHT + CAPTION_HEIGHT;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('canvas sin contexto 2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (const [i, { blob, view, caption }] of panels.entries()) {
    const left = i * (width + GAP);
    const bitmap = await createImageBitmap(blob);
    try {
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, 0, width, PANEL_HEIGHT);
      ctx.clip();
      ctx.translate(left + width / 2 + view.panX * width, PANEL_HEIGHT / 2 + view.panY * PANEL_HEIGHT);
      ctx.rotate((view.rotation * Math.PI) / 180);
      const scale = fitScale(bitmap, { width, height: PANEL_HEIGHT }, view.rotation) * view.zoom;
      ctx.scale(scale, scale);
      ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
      ctx.restore();
    } finally {
      bitmap.close();
    }
    const pixels = ctx.getImageData(left, 0, width, PANEL_HEIGHT);
    applyTone(pixels.data, toneTable(view));
    ctx.putImageData(pixels, left, 0);
    ctx.fillStyle = '#fff';
    ctx.font = '32px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(caption, left + 16, PANEL_HEIGHT + CAPTION_HEIGHT / 2, width - 32);
  }

  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('canvas sin PNG');
  return png;
}
