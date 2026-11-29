/** Entrada de imagens: arquivos, quadros de vídeo e canvas. Tudo permanece no dispositivo. */
import type { ImageDataLike } from '../core/geometry/raster';

/** Lado maior máximo da imagem de trabalho (equilíbrio entre precisão e desempenho em celulares). */
export const MAX_SIDE = 1600;

export function fitCanvas(src: CanvasImageSource, w: number, h: number, maxSide = MAX_SIDE, mirror = false): HTMLCanvasElement {
  const k = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  if (mirror) {
    g.translate(c.width, 0);
    g.scale(-1, 1);
  }
  g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** Decodifica um arquivo de imagem respeitando a orientação EXIF (o navegador aplica ao decodificar <img>). */
export async function loadImageFile(file: File): Promise<HTMLCanvasElement> {
  if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif|avif)$/i.test(file.name)) {
    throw new Error('Formato não suportado. Envie uma foto (JPEG, PNG, WEBP).');
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    if (!img.naturalWidth) throw new Error('Imagem vazia.');
    return fitCanvas(img, img.naturalWidth, img.naturalHeight);
  } catch (e) {
    throw new Error(`Não foi possível abrir a imagem (${(e as Error).message}). Se for HEIC, exporte como JPEG.`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function imageDataOf(c: HTMLCanvasElement): ImageDataLike {
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const d = g.getImageData(0, 0, c.width, c.height);
  return { width: d.width, height: d.height, data: d.data };
}

export function canvasToBlob(c: HTMLCanvasElement, type = 'image/jpeg', q = 0.92): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('falha ao codificar imagem'))), type, q));
}

export async function blobToCanvas(b: Blob): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(b);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return fitCanvas(img, img.naturalWidth, img.naturalHeight, Number.MAX_SAFE_INTEGER);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function cloneCanvas(c: HTMLCanvasElement): HTMLCanvasElement {
  return fitCanvas(c, c.width, c.height, Number.MAX_SAFE_INTEGER);
}
