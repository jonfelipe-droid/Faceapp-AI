/**
 * Imagens do relatório PDF, geradas no aparelho a partir das capturas (canvas → JPEG):
 *  - fotos de cada vista (reduzidas);
 *  - mapa de análise: foto frontal com eixo de simetria e terços, desenhados pelo MESMO código das telas.
 * Só são produzidas quando a pessoa escolhe incluir fotos no arquivo.
 */
import type { CaptureEntry } from '../../app/pipeline';
import { LAYER_META, type LayerId, type LayerState } from '../../app/store';
import type { ViewId } from '../../core/types';
import { drawOverlays } from './overlays';

function scaled(c: HTMLCanvasElement, max: number): { canvas: HTMLCanvasElement; k: number } {
  const k = Math.min(1, max / Math.max(c.width, c.height));
  const t = document.createElement('canvas');
  t.width = Math.round(c.width * k);
  t.height = Math.round(c.height * k);
  t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height);
  return { canvas: t, k };
}

export function photoDataUrls(captures: Partial<Record<ViewId, CaptureEntry>>, max = 900): Partial<Record<ViewId, string>> {
  return Object.fromEntries(Object.entries(captures).map(([v, c]) => [v, scaled(c!.canvas, max).canvas.toDataURL('image/jpeg', 0.86)]));
}

/**
 * Foto frontal recortada no rosto, com eixo central e terços (camadas padrão da análise estrutural),
 * desenhados pelo mesmo código das telas. O recorte usa a caixa dos pontos detectados, com folga extra
 * acima para a linha do cabelo — assim as linhas ficam legíveis no papel mesmo em fotos de meio corpo.
 */
export function analysisMapDataUrl(frontal: CaptureEntry | undefined, max = 1000): string | null {
  if (!frontal?.detection) return null;
  const src = frontal.canvas;
  const lm = frontal.detection.landmarks;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < 468; i++) {
    x0 = Math.min(x0, lm[i * 3]); x1 = Math.max(x1, lm[i * 3]);
    y0 = Math.min(y0, lm[i * 3 + 1]); y1 = Math.max(y1, lm[i * 3 + 1]);
  }
  const fw = x1 - x0, fh = y1 - y0;
  const cx = Math.max(0, Math.floor(x0 - 0.5 * fw));
  const cy = Math.max(0, Math.floor(y0 - 0.42 * fh));
  const cw = Math.min(src.width, Math.ceil(x1 + 0.75 * fw)) - cx;
  const ch = Math.min(src.height, Math.ceil(y1 + 0.22 * fh)) - cy;
  const k = Math.min(2, max / Math.max(cw, ch));
  const t = document.createElement('canvas');
  t.width = Math.round(cw * k);
  t.height = Math.round(ch * k);
  const g = t.getContext('2d')!;
  g.drawImage(src, cx, cy, cw, ch, 0, 0, t.width, t.height);
  const on: LayerId[] = ['axis', 'thirds', 'hairline'];
  const layers = Object.fromEntries((Object.keys(LAYER_META) as LayerId[]).map((id) => [id, { on: on.includes(id), opacity: 0.95 } satisfies LayerState])) as Record<LayerId, LayerState>;
  g.setTransform(k, 0, 0, k, -cx * k, -cy * k);
  // "scale" = pixels de saída por pixel da imagem; dividir por 1,6 engrossa traços e rótulos para a impressão
  drawOverlays(g, frontal.analysis, { scale: k / 1.6, layers, selected: null, skin: null, selectedPoint: null, showLabels: true });
  return t.toDataURL('image/jpeg', 0.9);
}
