/**
 * Relatório individual em PDF (identidade Aesthetic) — DEFINIÇÃO pura do documento (pdfmake).
 * Usa exatamente os mesmos dados do relatório HTML/JSON (nenhum cálculo novo). Sem nota geral, sem
 * "equilíbrio de base": apenas medidas, faixas de referência, origem e confiança.
 * As fotos e os mapas de pontos (dado biométrico) só entram se a pessoa escolher incluí-los.
 */
import type { ViewAnalysis } from '../analysis/analyzeView';
import type { Measurement } from '../analysis/measurements';
import { VIEW_LABEL } from '../capture/pose';
import { CATEGORY_TITLE, type ClinicalCategory } from '../harmony/catalog';
import { referenceFor } from '../harmony/references';
import { PROVENANCE_LABEL, VIEW_IDS, type ViewId } from '../types';
import { REPORT_DISCLAIMERS, fmtMeasure, type ReportInput } from './buildReport';

// Tipos mínimos do formato de documento do pdfmake (evita acoplar o núcleo à biblioteca).
type Node = Record<string, unknown> | string | Node[];

export interface PdfAssets {
  /** fotos (JPEG data URL) por vista — só quando a pessoa escolhe incluí-las */
  photos?: Partial<Record<ViewId, string>>;
  /** foto frontal com eixo e terços desenhados (JPEG data URL) — idem */
  analysisMap?: string | null;
  /** monograma da marca (SVG) */
  logoSvg?: string;
}

export interface PdfMeta {
  /** identificador da análise (não identifica a pessoa) */
  analysisId: string;
  includePhotos: boolean;
}

export const PDF_COLORS = {
  ink: '#23201e', ink2: '#51483f', muted: '#6b6159', accent: '#8f5d44', line: '#e8ddd4', nude: '#f6efe9',
  panel: '#fbf7f3', tech: '#15233a', info: '#2b6580', ok: '#2d6e4b', warn: '#83540e', bad: '#a23b3b',
} as const;
const C = PDF_COLORS;

const VERDICT: Record<string, string> = { natural: 'Dentro do natural', leve: 'Leve (comum)', moderada: 'Moderada', evidente: 'Evidente' };
const LEVEL: Record<string, string> = { baixo: 'Baixo', moderado: 'Moderado', evidente: 'Evidente', indisponivel: 'Indisponível' };
const STATUS: Record<string, string> = { ok: 'Boa', warn: 'Com alertas', fail: 'Reprovada' };

const h2 = (text: string, newPage = false): Node => ({ text, style: 'h2', headlineLevel: 1, ...(newPage ? { pageBreak: 'before' } : {}) });
const h3 = (text: string): Node => ({ text, style: 'h3', headlineLevel: 2 });
const cap = (t: string) => t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1);

/** Números no padrão brasileiro (vírgula decimal) em todo texto do documento — imagens e SVG intocados. */
function ptDecimals<T>(node: T): T {
  if (typeof node === 'string') return node.replace(/(\d)\.(\d)/g, '$1,$2') as T;
  if (Array.isArray(node)) return node.map(ptDecimals) as T;
  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) out[k] = k === 'image' || k === 'svg' ? v : ptDecimals(v);
    return out as T;
  }
  return node;
}
const p = (text: string, extra: Record<string, unknown> = {}): Node => ({ text, style: 'p', ...extra });
const small = (text: string): Node => ({ text, style: 'small' });

const lineLayout = {
  hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (i === 0 || i === node.table.body.length ? 0 : 0.6),
  vLineWidth: () => 0,
  hLineColor: () => C.line,
  paddingLeft: (i: number) => (i === 0 ? 0 : 6),
  paddingRight: () => 6,
  paddingTop: () => 5,
  paddingBottom: () => 5,
};

function table(head: string[], rows: Node[][], widths: (string | number)[]): Node {
  return {
    table: { headerRows: 1, widths, dontBreakRows: true, body: [head.map((t) => ({ text: t.toUpperCase(), style: 'th' })), ...rows] },
    layout: lineLayout,
    margin: [0, 4, 0, 10],
  };
}

function measuresTable(ms: Measurement[]): Node {
  return table(
    ['Medida', 'Valor', 'Faixa de referência', 'Origem', 'Confiança'],
    ms.map((m) => {
      const ref = referenceFor(m.id);
      const val = m.value === null ? '—' : `${fmtMeasure(m, m.value)}${m.uncertainty !== null ? ` ± ${m.uncertainty.toFixed(m.unit === 'ratio' ? 2 : 1)}` : ''}`;
      return [
        { text: [m.label, m.value === null ? { text: `\n${m.reason ?? 'Não foi possível medir com confiabilidade nesta foto.'}`, style: 'tdMuted' } : ''], style: 'td' },
        { text: [val, m.mm ? { text: `\n≈ ${m.mm.value.toFixed(0)} mm (escala estimada)`, style: 'tdMuted' } : ''], style: 'td' },
        { text: ref ? `${fmtMeasure(m, ref.min)} – ${fmtMeasure(m, ref.max)}` : '—', style: 'td' },
        { text: PROVENANCE_LABEL[m.provenance], style: 'td' },
        { text: m.value === null ? '—' : `${Math.round(m.confidence * 100)}%`, style: 'td' },
      ];
    }),
    ['*', 78, 90, 66, 54],
  );
}

function summary(fr: ViewAnalysis, r: ReportInput): Node {
  const ms = fr.measurements;
  const byId = (id: string) => ms.find((m) => m.id === id);
  const val = (id: string) => {
    const m = byId(id);
    return !m ? '—' : m.value === null ? 'indisponível' : fmtMeasure(m, m.value);
  };
  const prov = { observed: 0, estimated: 0, manual: 0, unavailable: 0 } as Record<string, number>;
  for (const m of ms) prov[m.provenance]++;
  let unc: string = '—';
  if (fr.uncertainty?.length) {
    let s = 0;
    for (let i = 0; i < fr.uncertainty.length; i++) s += fr.uncertainty[i];
    unc = `±${(s / fr.uncertainty.length).toFixed(1)} px`;
  }
  const sym = fr.symmetry;
  const symTxt = sym ? `${(sym.overall.corrected ?? sym.overall.raw).toFixed(1)}% da DIP · ${VERDICT[sym.overall.verdict]}` : 'indisponível';
  const views = VIEW_IDS.filter((v) => r.views[v]).length;
  const rows: [string, string][] = [
    ['Qualidade da foto frontal', STATUS[fr.quality.overall] ?? fr.quality.overall],
    ['Vistas analisadas', `${views} de 5`],
    ['Incerteza média dos pontos', unc],
    ['Origem das medidas', `${prov.observed} observadas · ${prov.estimated} estimadas · ${prov.manual} manuais · ${prov.unavailable} indisponíveis`],
    ['Terços (superior · médio · inferior)', `${val('upperThird')} · ${val('middleThird')} · ${val('lowerThird')}`],
    ['Simetria (média, sem efeito da pose)', symTxt],
    ['Índice facial', val('facialIndex')],
    ['Mandíbula / zigomático', val('jawWidthRatio')],
    ['Inclinação cantal', val('canthalTilt')],
  ];
  return {
    table: { widths: [170, '*'], body: rows.map(([k, v]) => [{ text: k, style: 'kvKey' }, { text: v, style: 'kvVal' }]) },
    layout: lineLayout,
    margin: [0, 4, 0, 6],
  };
}

export function reportPdfDefinition(r: ReportInput, assets: PdfAssets, meta: PdfMeta): Record<string, unknown> {
  const fr = r.views.frontal;
  const date = r.generatedAt.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
  const time = r.generatedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const content: Node[] = [];

  // --- capa / identificação ---
  content.push({
    columns: [
      assets.logoSvg ? { svg: assets.logoSvg, width: 30, height: 30 } : { text: '' },
      { text: 'Aesthetic', style: 'brand', margin: [8, 2, 0, 0] },
    ],
    columnGap: 0,
  });
  content.push({ text: 'Relatório individual de análise facial', style: 'title', margin: [0, 22, 0, 4] });
  content.push(p('Resumo das medidas, da simetria, da pele e das possibilidades a conversar com uma médica ou profissional de estética.', { color: C.ink2 }));
  content.push({
    table: {
      widths: [150, '*'],
      body: [
        ['Data da avaliação', `${date}, ${time}`],
        ['Identificação da análise', meta.analysisId],
        ['Vistas analisadas', VIEW_IDS.filter((v) => r.views[v]).map((v) => VIEW_LABEL[v]).join(', ') || '—'],
        ['Fotografias neste arquivo', meta.includePhotos ? 'incluídas (dado pessoal sensível)' : 'não incluídas'],
        ['Processamento', 'no aparelho da pessoa, sem envio a servidores'],
      ].map(([k, v]) => [{ text: k, style: 'kvKey' }, { text: v, style: 'kvVal' }]),
    },
    layout: lineLayout,
    margin: [0, 14, 0, 14],
  });
  content.push({
    table: { widths: ['*'], body: [[{ stack: REPORT_DISCLAIMERS.map((d) => ({ text: d, style: 'notice' })), fillColor: C.nude, margin: [10, 8, 10, 8] }]] },
    layout: 'noBorders',
    margin: [0, 0, 0, 6],
  });

  // --- resumo ---
  if (fr) {
    content.push(h2('Resumo do diagnóstico'));
    content.push(small('Sem nota geral: cada indicador é uma medida real, com origem e confiança. Diferenças individuais não são defeitos.'));
    content.push(summary(fr, r));
  }

  // --- visualizações (opcionais) ---
  if (meta.includePhotos && (assets.analysisMap || assets.photos)) {
    content.push(h2('Visualizações', true));
    if (assets.analysisMap) {
      content.push({ image: assets.analysisMap, fit: [320, 360], alignment: 'center', margin: [0, 6, 0, 4] });
      content.push({ text: 'Foto frontal com o eixo de simetria e os terços faciais calculados.', style: 'caption' });
    }
    const ph = (Object.entries(assets.photos ?? {}) as [ViewId, string][]).filter(([, u]) => !!u);
    if (ph.length) {
      const cells = ph.map(([v, u]) => ({ stack: [{ image: u, fit: [150, 190], alignment: 'center' }, { text: VIEW_LABEL[v], style: 'caption' }], margin: [0, 6, 0, 0] }));
      const rows: Node[][] = [];
      for (let i = 0; i < cells.length; i += 3) rows.push([...cells.slice(i, i + 3), ...Array(Math.max(0, 3 - cells.slice(i, i + 3).length)).fill({ text: '' })]);
      content.push({ table: { widths: ['*', '*', '*'], body: rows }, layout: 'noBorders', margin: [0, 10, 0, 0] });
    }
  } else {
    content.push(small('Fotografias e mapas de pontos não foram incluídos neste arquivo (escolha da pessoa).'));
  }

  // --- medidas ---
  if (fr) {
    content.push(h2('Estrutura e proporções — vista frontal', true));
    content.push(measuresTable(fr.measurements));
    if (fr.symmetry) {
      const s = fr.symmetry;
      content.push(h2('Simetria por região'));
      if (s.notes.length) content.push(small(s.notes.join(' ')));
      content.push(table(
        ['Região', 'Medida', 'Sem efeito da pose', 'Leitura'],
        [s.overall, ...s.regions].map((x) => [
          { text: cap(x.region), style: 'td' },
          { text: `${x.raw.toFixed(1)}% DIP`, style: 'td' },
          { text: x.corrected !== null ? `${x.corrected.toFixed(1)}% DIP` : '—', style: 'td' },
          { text: [VERDICT[x.verdict] ?? x.verdict, ...[x.expressionNote, x.lightingNote, x.poseNote].filter(Boolean).map((n) => ({ text: `\n${n}`, style: 'tdMuted' }))], style: 'td' },
        ]),
        ['*', 70, 90, 150],
      ));
    }
  }
  for (const v of ['obliqueLeft', 'obliqueRight', 'profileLeft', 'profileRight'] as ViewId[]) {
    const a = r.views[v];
    if (a && a.measurements.length) {
      content.push(h2(`Medidas — ${VIEW_LABEL[v]}`));
      content.push(measuresTable(a.measurements));
    }
  }

  // --- pele ---
  if (r.skin) {
    content.push(h2('Pele (indicadores visuais)'));
    content.push(table(
      ['Indicador', 'Nível', 'Confiança', 'Observação'],
      r.skin.findings.map((f) => [
        { text: f.label, style: 'td' },
        { text: LEVEL[f.level] ?? f.level, style: 'td' },
        { text: f.level === 'indisponivel' ? '—' : `${Math.round(f.confidence * 100)}%`, style: 'td' },
        { text: f.reason ?? f.explanation, style: 'tdMuted' },
      ]),
      [110, 60, 56, '*'],
    ));
    if (r.skin.suggestions.length) {
      content.push(h3(CATEGORY_TITLE.dermatologico));
      content.push({ ul: r.skin.suggestions.map((s) => ({ text: [{ text: `${s.title}. `, bold: true }, s.detail], style: 'p' })), margin: [0, 2, 0, 8] });
    }
  }

  // --- possibilidades (educativo) ---
  if (r.harmony) {
    const h = r.harmony;
    content.push(h2('Possibilidades para conversar com um profissional', true));
    content.push(small('Informação educativa geral — não é prescrição, dose nem indicação. A avaliação presencial decide.'));
    if (h.notes.length) content.push(p(h.notes.join(' ')));
    const cats: ClinicalCategory[] = ['minimamenteInvasivo', 'naoInvasivo', 'cirurgico'];
    for (const c of cats) {
      const list = h.opportunities.filter((o) => o.primaryCategory === c);
      if (!list.length) continue;
      content.push(h3(CATEGORY_TITLE[c]));
      for (const o of list) {
        content.push({
          unbreakable: true,
          margin: [0, 2, 0, 8],
          stack: [
            { text: [{ text: o.title, bold: true }, { text: `  ·  confiança da evidência ${Math.round(o.confidence * 100)}%`, style: 'tdMuted' }], style: 'p' },
            { text: o.observed.map((f) => `${f.label}: ${fmtMeasure({ unit: f.unit as Measurement['unit'] }, f.value)} (${f.status} da faixa)`).join(' · '), style: 'tdMuted' },
            { text: `Por que influencia: ${o.why}`, style: 'p' },
            { text: `Alternativas: ${o.alternatives.map((a) => a.name).join('; ')}.`, style: 'p' },
            { text: `Limitações: ${o.limitations.join(' ')}`, style: 'tdMuted' },
          ],
        });
      }
    }
    if (h.preserve.length) {
      content.push(h3(CATEGORY_TITLE.semIntervencao));
      content.push({ ul: h.preserve.map((x) => ({ text: [{ text: `${x.label} — `, bold: true }, x.detail], style: 'p' })), margin: [0, 2, 0, 8] });
    }
  }

  // --- método, limitações e privacidade ---
  content.push(h2('Método e limitações'));
  content.push(p('Pontos faciais detectados localmente (MediaPipe Face Landmarker, 478 pontos) com múltiplas passagens para estimar a incerteza. Medidas “observadas” vêm de coordenadas 2D numa vista adequada; “estimadas” usam profundidade inferida, escala pela íris (≈11,7 mm) ou indicadores de imagem; “manuais” foram marcadas pela pessoa; “indisponíveis” não puderam ser medidas com confiabilidade. A malha não cobre linha do cabelo, orelhas e pescoço. As simulações são ilustrativas e não preveem resultados.'));
  content.push(h2('Privacidade'));
  content.push({
    ul: [
      'Análise feita no aparelho da pessoa; nenhuma foto ou resultado foi enviado a servidores.',
      'Este arquivo foi gerado no próprio aparelho. Quem o compartilha decide com quem e por qual aplicativo — depois de enviado, passa a seguir as regras desse aplicativo e de quem o recebe.',
      meta.includePhotos ? 'Contém fotografias e mapas de pontos do rosto (dados pessoais sensíveis, LGPD art. 11). Guarde e compartilhe com cuidado.' : 'Não contém fotografias nem mapas de pontos do rosto.',
      'Direitos (LGPD, art. 18): acesso, correção, eliminação, portabilidade e revogação do consentimento estão disponíveis no próprio app.',
    ].map((t) => ({ text: t, style: 'p' })),
  });

  return {
    pageSize: 'A4',
    pageMargins: [44, 60, 44, 56],
    info: { title: 'Relatório individual — Aesthetic', author: 'Aesthetic', subject: 'Análise facial (informativa, não médica)', creator: 'Aesthetic', producer: 'Aesthetic' },
    header: (page: number) =>
      page === 1
        ? null
        : { columns: [{ text: 'Aesthetic', style: 'hdrBrand' }, { text: `Relatório individual · ${date}`, style: 'hdr', alignment: 'right' }], margin: [44, 26, 44, 0] },
    footer: (page: number, pages: number) => ({
      columns: [{ text: 'Informativo — não é avaliação médica. Gerado localmente.', style: 'ftr' }, { text: `Página ${page} de ${pages}`, style: 'ftr', alignment: 'right' }],
      margin: [44, 18, 44, 0],
    }),
    content: ptDecimals(content),
    // título nunca fica sozinho no pé da página
    pageBreakBefore: (n: { headlineLevel?: number; startPosition: { verticalRatio: number } }) =>
      !!n.headlineLevel && n.startPosition.verticalRatio > (n.headlineLevel === 1 ? 0.8 : 0.88),
    defaultStyle: { font: 'Inter', fontSize: 9.5, color: C.ink, lineHeight: 1.25 },
    styles: {
      brand: { font: 'InterLight', fontSize: 22, color: C.ink },
      title: { font: 'InterLight', fontSize: 24, color: C.ink, lineHeight: 1.1 },
      h2: { fontSize: 13.5, bold: true, color: C.ink, margin: [0, 16, 0, 4] },
      h3: { fontSize: 10.5, bold: true, color: C.accent, margin: [0, 10, 0, 3] },
      p: { fontSize: 9.5, color: C.ink, margin: [0, 2, 0, 2] },
      small: { fontSize: 8.5, color: C.muted, margin: [0, 2, 0, 4] },
      notice: { fontSize: 8.5, color: C.ink2, margin: [0, 1, 0, 1] },
      th: { fontSize: 7.5, bold: true, color: C.muted, characterSpacing: 0.6 },
      td: { fontSize: 9, color: C.ink },
      tdMuted: { fontSize: 8, color: C.muted },
      kvKey: { fontSize: 9, color: C.muted },
      kvVal: { fontSize: 9.5, color: C.ink },
      caption: { fontSize: 8, color: C.muted, alignment: 'center', margin: [0, 3, 0, 0] },
      hdrBrand: { font: 'InterLight', fontSize: 11, color: C.accent },
      hdr: { fontSize: 8, color: C.muted },
      ftr: { fontSize: 7.5, color: C.muted },
    },
  };
}
