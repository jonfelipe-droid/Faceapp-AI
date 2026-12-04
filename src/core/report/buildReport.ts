/**
 * Relatório individual. Estrutura pura + exportação HTML autocontida (sem recursos externos).
 * As fotos só entram no arquivo se o usuário escolher incluí-las.
 */
import { dec } from '../format';
import type { ViewAnalysis } from '../analysis/analyzeView';
import type { Measurement } from '../analysis/measurements';
import { VIEW_LABEL } from '../capture/pose';
import { CATEGORY_TITLE, type ClinicalCategory } from '../harmony/catalog';
import type { HarmonyReport } from '../harmony/engine';
import { referenceFor } from '../harmony/references';
import type { SkinReport } from '../skin/analysis';
import { PROVENANCE_LABEL, type ViewId } from '../types';

export interface ReportInput {
  generatedAt: Date;
  views: Partial<Record<ViewId, ViewAnalysis>>;
  harmony: HarmonyReport | null;
  skin: SkinReport | null;
  photos?: Partial<Record<ViewId, string>>; // data URLs (opcional)
}

export const REPORT_DISCLAIMERS = [
  'Este relatório é educativo e informativo. Não é diagnóstico, prescrição nem indicação de procedimento.',
  'Medidas por foto têm incerteza; valores “estimados” dependem de inferência do modelo ou de indicadores de imagem.',
  'Qualquer procedimento exige avaliação presencial por profissional habilitado, que considerará saúde, anatomia, histórico e expectativas.',
  'O Aesthetic não avalia lesões de pele. Procure um(a) dermatologista diante de pintas ou manchas que mudam, sangram, coçam ou não cicatrizam.',
  'Não há índice de beleza: faixas de referência variam entre populações e características fora delas não são defeitos.',
];

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function fmtMeasure(m: Pick<Measurement, 'unit'>, v: number): string {
  return m.unit === 'ratio' ? dec(v, 2) : m.unit === 'deg' ? `${dec(v, 1)}°` : m.unit === 'index' ? v.toFixed(0) : m.unit === 'pctIpd' ? `${v.toFixed(0)}% DIP` : `${dec(v, 1)}%`;
}

function measuresTable(ms: Measurement[]): string {
  const rows = ms
    .map((m) => {
      const ref = referenceFor(m.id);
      return `<tr><td>${esc(m.label)}</td><td>${m.value === null ? '—' : esc(fmtMeasure(m, m.value))}${m.value !== null && m.uncertainty !== null ? ` <small>± ${esc(dec(m.uncertainty, m.unit === 'ratio' ? 2 : 1))}</small>` : ''}${m.mm ? `<br><small>≈ ${m.mm.value.toFixed(0)} mm (escala estimada)</small>` : ''}</td><td>${esc(PROVENANCE_LABEL[m.provenance])}</td><td>${m.value === null ? esc(m.reason ?? '') : `${Math.round(m.confidence * 100)}%`}</td><td>${ref ? `${esc(fmtMeasure(m, ref.min))}–${esc(fmtMeasure(m, ref.max))}` : '—'}</td></tr>`;
    })
    .join('');
  return `<table><thead><tr><th>Medida</th><th>Valor</th><th>Origem</th><th>Confiança</th><th>Faixa</th></tr></thead><tbody>${rows}</tbody></table>`;
}

export function reportHtml(r: ReportInput): string {
  const fr = r.views.frontal;
  const sections: string[] = [];
  sections.push(`<header><p class="eyebrow">Aesthetic · Relatório individual</p><h1>Análise facial e possibilidades de harmonização</h1><p>Gerado em ${esc(r.generatedAt.toLocaleString('pt-BR'))}. Processado localmente no dispositivo do usuário.</p></header>`);
  sections.push(`<section class="notice">${REPORT_DISCLAIMERS.map((d) => `<p>${esc(d)}</p>`).join('')}</section>`);
  // capturas
  const caps = (Object.entries(r.views) as [ViewId, ViewAnalysis][])
    .map(([v, a]) => `<li><strong>${esc(VIEW_LABEL[v])}</strong>: ${a.quality.measurable ? 'mensurável' : 'reprovada'}${a.quality.checks.filter((c) => c.status !== 'ok').map((c) => ` · ${esc(c.label)}: ${esc(c.detail)}`).join('')}</li>`)
    .join('');
  sections.push(`<section><h2>Capturas e qualidade</h2><ul>${caps}</ul>${r.photos ? `<div class="photos">${(Object.entries(r.photos) as [ViewId, string][]).map(([v, u]) => `<figure><img alt="${esc(VIEW_LABEL[v])}" src="${esc(u)}"><figcaption>${esc(VIEW_LABEL[v])}</figcaption></figure>`).join('')}</div>` : ''}</section>`);
  if (fr) {
    sections.push(`<section><h2>Estrutura e proporções (frontal)</h2>${measuresTable(fr.measurements)}</section>`);
    if (fr.symmetry) {
      const s = fr.symmetry;
      sections.push(`<section><h2>Simetria</h2><p>${s.notes.map(esc).join(' ')}</p><table><thead><tr><th>Região</th><th>Medida</th><th>Sem pose</th><th>Leitura</th></tr></thead><tbody>${[s.overall, ...s.regions].map((x) => `<tr><td>${esc(x.region)}</td><td>${dec(x.raw, 1)}%</td><td>${x.corrected !== null ? dec(x.corrected, 1) + '%' : '—'}</td><td>${esc(x.verdict)}${[x.expressionNote, x.lightingNote, x.poseNote].filter(Boolean).map((n) => `<br><small>${esc(n)}</small>`).join('')}</td></tr>`).join('')}</tbody></table></section>`);
    }
  }
  for (const v of ['obliqueLeft', 'obliqueRight', 'profileLeft', 'profileRight'] as ViewId[]) {
    const a = r.views[v];
    if (a && a.measurements.length) sections.push(`<section><h2>${esc(VIEW_LABEL[v])}</h2>${measuresTable(a.measurements)}</section>`);
  }
  if (r.harmony) {
    const h = r.harmony;
    const cats: ClinicalCategory[] = ['minimamenteInvasivo', 'naoInvasivo', 'cirurgico'];
    const low = h.opportunities.flatMap((o) => o.alternatives.filter((a) => a.category === 'baixoImpacto').map((a) => `<li>${esc(a.name)} <small>(${esc(o.title)})</small> — ${esc(a.detail)}</li>`));
    let html = `<section><h2>Harmonização</h2>${h.notes.map((n) => `<p>${esc(n)}</p>`).join('')}<h3>${esc(CATEGORY_TITLE.baixoImpacto)}</h3>${low.length ? `<ul>${low.join('')}</ul>` : '<p>Nenhuma identificada.</p>'}`;
    for (const c of cats) {
      const list = h.opportunities.filter((o) => o.primaryCategory === c);
      html += `<h3>${esc(CATEGORY_TITLE[c])}</h3>`;
      if (!list.length) html += '<p>Nenhuma possibilidade com ganho de equilíbrio suficiente.</p>';
      for (const o of list) {
        html += `<article class="opp"><h4>${esc(o.title)} <small>· confiança ${Math.round(o.confidence * 100)}%</small></h4><dl>
<dt>Característica observada</dt><dd>${o.observed.map((f) => `${esc(f.label)}: ${esc(fmtMeasure({ unit: f.unit as Measurement['unit'] }, f.value))} (${esc(f.status)} da faixa; ${esc(PROVENANCE_LABEL[f.provenance])})`).join('<br>')}</dd>
<dt>Por que influencia</dt><dd>${esc(o.why)}</dd>
<dt>Alternativas</dt><dd>${o.alternatives.map((a) => `<div><strong>${esc(a.name)}</strong> — ${esc(a.detail)}${a.risks.length ? `<br><small>Riscos relevantes: ${esc(a.risks.join('; '))}</small>` : ''}</div>`).join('')}</dd>
<dt>Regiões afetadas</dt><dd>${o.affectedRegions.map((x) => `${esc(x.label)} — ${esc(x.effect)}`).join('<br>')}</dd>
<dt>Benefícios potenciais</dt><dd>${o.benefits.map(esc).join('<br>')}</dd>
<dt>Limitações</dt><dd>${o.limitations.map(esc).join('<br>')}</dd>
<dt>Avaliação profissional</dt><dd>${esc(o.professional)}</dd></dl></article>`;
      }
    }
    html += `<h3>${esc(CATEGORY_TITLE.semIntervencao)}</h3><ul>${h.preserve.map((p) => `<li><strong>${esc(p.label)}</strong> — ${esc(p.detail)}</li>`).join('')}</ul></section>`;
    sections.push(html);
  }
  if (r.skin) {
    sections.push(`<section><h2>Pele (indicadores visuais)</h2><ul>${r.skin.findings.map((f) => `<li><strong>${esc(f.label)}</strong>: ${esc(f.level)}${f.level !== 'indisponivel' ? ` (confiança ${Math.round(f.confidence * 100)}%)` : ''} — ${esc(f.reason ?? f.explanation)}</li>`).join('')}</ul><h3>${esc(CATEGORY_TITLE.dermatologico)}</h3><ul>${r.skin.suggestions.map((s) => `<li><strong>${esc(s.title)}</strong> — ${esc(s.detail)}</li>`).join('')}</ul></section>`);
  }
  sections.push(`<section><h2>Método e limitações</h2><p>Pontos faciais detectados localmente (MediaPipe Face Landmarker, 478 pontos) com múltiplas passagens para estimar incerteza. Medidas “observadas” vêm de coordenadas 2D numa vista adequada; “estimadas” usam profundidade inferida, escala pela íris (≈11,7 mm) ou indicadores de imagem; “manuais” foram marcadas pelo usuário; “indisponíveis” não puderam ser medidas com confiabilidade. A malha não cobre linha do cabelo, orelhas e pescoço. Simulações são ilustrativas.</p></section>`);
  const css = `body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:900px;margin:32px auto;padding:0 16px;color:#1b1b1b;line-height:1.5}h1{font-family:Georgia,serif;font-weight:500;font-size:30px}h2{font-family:Georgia,serif;font-weight:500;border-bottom:1px solid #ddd;padding-bottom:4px;margin-top:32px}table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;border-bottom:1px solid #eee;padding:6px;vertical-align:top}.eyebrow{letter-spacing:.16em;text-transform:uppercase;font-size:11px;color:#7a5c22}.notice{background:#faf6ee;border:1px solid #e8dcc3;padding:10px 14px;border-radius:10px;font-size:13px}.opp{border:1px solid #e6e6e6;border-radius:10px;padding:8px 14px;margin:10px 0}dt{font-weight:600;font-size:12px;text-transform:uppercase;color:#555;margin-top:8px}dd{margin:0}.photos{display:flex;gap:10px;flex-wrap:wrap}.photos img{width:160px;border-radius:8px}small{color:#666}`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>Relatório Aesthetic</title><style>${css}</style></head><body>${sections.join('\n')}</body></html>`;
}

/** Dados estruturados (sem imagens) para exportação JSON. */
/**
 * Harmonia para exportação: SEM métricas internas do motor (equilíbrio de base e pontuações de ganho),
 * que servem só para ordenar alternativas — nunca são exibidas nem exportadas (decisão de produto).
 */
export function harmonyForExport(h: ReportInput['harmony']) {
  if (!h) return null;
  return {
    notes: h.notes,
    preserve: h.preserve,
    measurementsCompared: h.baseline.considered,
    outsideReferenceRange: h.baseline.outOfRange,
    opportunities: h.opportunities.map(({ score: _score, ...o }) => o),
  };
}

export function reportData(r: ReportInput) {
  const strip = (a: ViewAnalysis) => ({
    view: a.view,
    pose: a.pose,
    quality: { overall: a.quality.overall, measurable: a.quality.measurable, checks: a.quality.checks },
    measurements: a.measurements.map(({ overlay: _o, ...m }) => m),
    symmetry: a.symmetry ? { overall: a.symmetry.overall, regions: a.symmetry.regions, vertical: a.symmetry.vertical, deviation: a.symmetry.deviation, notes: a.symmetry.notes } : null,
  });
  return {
    generator: 'Aesthetic',
    generatedAt: r.generatedAt.toISOString(),
    disclaimers: REPORT_DISCLAIMERS,
    views: Object.fromEntries((Object.entries(r.views) as [ViewId, ViewAnalysis][]).map(([v, a]) => [v, strip(a)])),
    harmony: harmonyForExport(r.harmony),
    skin: r.skin ? { findings: r.skin.findings, suggestions: r.skin.suggestions, disclaimers: r.skin.disclaimers } : null,
  };
}
