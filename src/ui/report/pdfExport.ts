/**
 * Geração do relatório PDF no aparelho e entrega pelo próprio sistema (baixar / compartilhar).
 *  - pdfmake é carregado só quando a pessoa pede o PDF (módulo à parte, sem custo na abertura do app);
 *  - as fontes (Inter, OFL) vêm da própria origem do app — a política de URL do pdfmake recusa qualquer outra;
 *  - o compartilhamento usa a folha nativa do aparelho (Web Share com arquivo): o app não envia nada a servidor
 *    algum; quem escolhe o destino (WhatsApp, e-mail…) é a pessoa.
 */
import type { ReportInput } from '../../core/report/buildReport';
import { reportPdfDefinition, type PdfAssets, type PdfMeta } from '../../core/report/reportPdf';

export const PDF_FONT_FILES = {
  light: 'fonts/pdf/Inter-Light.otf',
  regular: 'fonts/pdf/Inter-Regular.otf',
  semibold: 'fonts/pdf/Inter-SemiBold.otf',
} as const;

/** Famílias usadas pela definição do documento, com arquivos resolvidos a partir de `base`. */
export function pdfFonts(resolve: (file: string) => string) {
  const r = resolve(PDF_FONT_FILES.regular);
  const b = resolve(PDF_FONT_FILES.semibold);
  const l = resolve(PDF_FONT_FILES.light);
  return {
    Inter: { normal: r, bold: b, italics: r, bolditalics: b },
    InterLight: { normal: l, bold: l, italics: l, bolditalics: l },
  };
}

/** Identificador aleatório da análise (não deriva de nenhum dado da pessoa). */
export function newAnalysisId(now = new Date()): string {
  const rnd = crypto.getRandomValues(new Uint8Array(3));
  const hex = Array.from(rnd, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  const d = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  return `AES-${d}-${hex}`;
}

export function pdfFileName(now = new Date()): string {
  const d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return `aesthetic-relatorio-${d}.pdf`;
}

export async function buildReportPdf(r: ReportInput, assets: PdfAssets, meta: PdfMeta): Promise<Blob> {
  const mod = await import('pdfmake');
  const pdfMake = ((mod as unknown as { default?: typeof mod.default }).default ?? mod) as typeof mod.default;
  const origin = window.location.origin;
  pdfMake.setUrlAccessPolicy((url) => {
    try {
      return new URL(url).origin === origin;
    } catch {
      return false;
    }
  });
  pdfMake.addFonts(pdfFonts((f) => new URL(f, window.location.href).href));
  return pdfMake.createPdf(reportPdfDefinition(r, assets, meta)).getBlob();
}

/** O aparelho consegue compartilhar ESTE arquivo pela folha nativa? */
export function canShareFile(file: File): boolean {
  const n = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  return typeof n.share === 'function' && typeof n.canShare === 'function' && n.canShare({ files: [file] });
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
