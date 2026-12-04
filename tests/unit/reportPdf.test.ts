import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import pdfmake from 'pdfmake';
import { analyzeView } from '../../src/core/analysis/analyzeView';
import { runHarmony } from '../../src/core/harmony/engine';
import { analyzeSkin } from '../../src/core/skin/analysis';
import { reportPdfDefinition } from '../../src/core/report/reportPdf';
import { pdfFonts } from '../../src/ui/report/pdfExport';
import { loadFixture } from './helpers';

const FONTS_DIR = path.resolve('public');
const hasPdftotext = (() => {
  try {
    execFileSync('pdftotext', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

// JPEG 1×1 válido (cinza) — substitui as fotos sem depender de canvas no Node
const JPEG_1PX =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z';

describe('relatório PDF', () => {
  const { detection, image } = loadFixture('business-person');
  const a = analyzeView({ detection, image });
  const input = { generatedAt: new Date('2026-11-29T12:00:00Z'), views: { frontal: a }, harmony: runHarmony(a), skin: analyzeSkin(image, detection.landmarks, a.quality) };
  const meta = { analysisId: 'AES-20261129-ABC123', includePhotos: false };

  it('sem fotos por padrão: nenhuma imagem no documento', () => {
    const def = reportPdfDefinition(input, {}, meta);
    const txt = JSON.stringify(def);
    expect(txt).not.toContain('data:image');
    expect(txt).toContain('não incluídas');
    expect(txt).toContain('Não contém fotografias');
  });

  it('com fotos: só quando a pessoa escolhe, e o arquivo avisa que são dados sensíveis', () => {
    const def = reportPdfDefinition(input, { photos: { frontal: JPEG_1PX }, analysisMap: JPEG_1PX }, { ...meta, includePhotos: true });
    const txt = JSON.stringify(def);
    expect(txt).toContain('data:image/jpeg');
    expect(txt).toMatch(/dados pessoais sensíveis/);
    // fotos fornecidas mas escolha "sem fotos" → não entram
    expect(JSON.stringify(reportPdfDefinition(input, { photos: { frontal: JPEG_1PX }, analysisMap: JPEG_1PX }, meta))).not.toContain('data:image');
  });

  it('sem nota geral nem "equilíbrio de base"', () => {
    const txt = JSON.stringify(reportPdfDefinition(input, {}, meta));
    expect(txt).not.toMatch(/Equilíbrio de base/i);
    expect(txt).not.toMatch(/\d+\s*\/\s*100/);
    expect(txt).not.toMatch(/pontuação/i);
    expect(txt).not.toMatch(/"(balance|score|deltaBalance|identityCost)"/);
    expect(txt).toContain('Sem nota geral');
  });

  it('gera um PDF real (A4, várias páginas, fontes Inter embutidas) e o texto é extraível', async () => {
    pdfmake.setUrlAccessPolicy(() => false);
    pdfmake.setLocalAccessPolicy?.((p) => path.resolve(p).startsWith(FONTS_DIR));
    pdfmake.addFonts(pdfFonts((f) => path.join(FONTS_DIR, f)));
    const def = reportPdfDefinition(input, { photos: { frontal: JPEG_1PX }, analysisMap: JPEG_1PX }, { ...meta, includePhotos: true });
    const buf = Buffer.from(await pdfmake.createPdf(def).getBuffer());
    expect(buf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const raw = buf.toString('latin1');
    const pages = (raw.match(/\/Type \/Page\b/g) ?? []).length;
    expect(pages).toBeGreaterThanOrEqual(4);
    expect(raw).toMatch(/\/FontName \/[A-Z]{6}\+Inter-Regular/);
    expect(raw).toMatch(/\/FontName \/[A-Z]{6}\+Inter-SemiBold/);
    expect(raw).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\]/);
    expect((raw.match(/\/Subtype \/Image/g) ?? []).length).toBeGreaterThanOrEqual(2);

    if (hasPdftotext) {
      const dir = mkdtempSync(path.join(tmpdir(), 'aes-pdf-'));
      const f = path.join(dir, 'r.pdf');
      writeFileSync(f, buf);
      const text = execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', f, '-'], { encoding: 'utf8' });
      expect(text).toContain('Relatório individual de análise facial');
      expect(text).toContain('AES-20261129-ABC123');
      expect(text).toContain('Simetria por região');
      expect(text).toContain(`Página 1 de ${pages}`);
      expect(text).toContain('não é avaliação médica');
      expect(text).not.toMatch(/Equilíbrio de base/i);
    }
  });
});
