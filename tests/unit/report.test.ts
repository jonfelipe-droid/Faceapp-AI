import { describe, expect, it } from 'vitest';
import { analyzeView } from '../../src/core/analysis/analyzeView';
import { runHarmony } from '../../src/core/harmony/engine';
import { analyzeSkin } from '../../src/core/skin/analysis';
import { harmonyForExport, reportData, reportHtml } from '../../src/core/report/buildReport';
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
  it('sem métricas internas do motor no JSON exportado (equilíbrio de base e pontuações de ganho)', () => {
    expect(input.harmony.baseline).toHaveProperty('balance'); // existe internamente…
    // ("balance" também é o id da verificação de luz lateral — por isso a busca é no bloco de harmonia)
    expect(JSON.stringify(reportData(input).harmony)).not.toMatch(/"balance"|deltaBalance|identityCost|"net"|"score"/); // …mas não sai do app
    expect(JSON.stringify(reportData(input))).not.toMatch(/deltaBalance|identityCost|"baseline"/);
    const h = reportData(input).harmony!;
    expect(h.opportunities.length).toBe(input.harmony.opportunities.length);
    expect(h.measurementsCompared).toBe(input.harmony.baseline.considered);
  });
  it('possibilidades exportadas sem a pontuação interna de ganho', () => {
    const fake = { id: 'x', procedureId: 'p', title: 'T', score: { deltaBalance: 0.4, identityCost: 0.1, net: 0.3, intensity: 0.5 } };
    const h = harmonyForExport({ ...input.harmony, opportunities: [fake as never] })!;
    expect(h.opportunities[0]).toMatchObject({ id: 'x', title: 'T' });
    expect(h.opportunities[0]).not.toHaveProperty('score');
    expect(h).not.toHaveProperty('baseline');
  });
  it('relatório HTML também não mostra nota ou equilíbrio agregado', () => {
    const html = reportHtml(input);
    expect(html).not.toMatch(/Equilíbrio de base|\/100|pontuação/i);
  });
});
