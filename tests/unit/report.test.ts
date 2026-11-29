import { describe, expect, it } from 'vitest';
import { analyzeView } from '../../src/core/analysis/analyzeView';
import { runHarmony } from '../../src/core/harmony/engine';
import { analyzeSkin } from '../../src/core/skin/analysis';
import { reportData, reportHtml } from '../../src/core/report/buildReport';
import { loadFixture } from './helpers';

describe('relatório', () => {
  const { detection, image } = loadFixture('business-person');
  const a = analyzeView({ detection, image });
  const input = { generatedAt: new Date('2026-11-29T12:00:00Z'), views: { frontal: a }, harmony: runHarmony(a), skin: analyzeSkin(image, detection.landmarks, a.quality) };
  it('HTML autocontido: sem scripts, sem recursos externos, CSP restritiva', () => {
    const html = reportHtml(input);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).toContain("default-src 'none'");
    expect(html).toContain('Características que não precisam de intervenção');
    expect(html).toMatch(/não é diagnóstico/i);
  });
  it('escapa conteúdo (sem injeção de HTML)', () => {
    const evil = { ...a, measurements: [{ ...a.measurements[0], label: '<img src=x onerror=alert(1)>' }] };
    const html = reportHtml({ ...input, views: { frontal: evil } });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });
  it('fotos só entram quando fornecidas', () => {
    expect(reportHtml(input)).not.toContain('data:image');
    expect(reportHtml({ ...input, photos: { frontal: 'data:image/jpeg;base64,AAA' } })).toContain('data:image/jpeg;base64,AAA');
  });
  it('JSON estruturado inclui proveniência e omite imagens', () => {
    const d = reportData(input);
    const txt = JSON.stringify(d);
    expect(txt).not.toContain('data:image');
    expect(d.views.frontal.measurements[0]).toHaveProperty('provenance');
  });
});
