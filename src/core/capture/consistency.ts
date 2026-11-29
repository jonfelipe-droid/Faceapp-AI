/**
 * Consistência entre ângulos capturados. Verifica se as vistas foram feitas em condições compatíveis
 * (expressão, luz, distância, inclinação) e se a proporção vertical — aproximadamente invariante ao
 * giro da cabeça — concorda entre vistas. NÃO faz reconhecimento de identidade.
 */
import { pt } from '../geometry/vec';
import { LM } from '../landmarks/anatomy';
import type { ViewAnalysis } from '../analysis/analyzeView';
import type { ViewId } from '../types';
import { VIEW_LABEL } from './pose';

export interface ConsistencyItem {
  id: 'vertical' | 'lighting' | 'distance' | 'pitch' | 'expression';
  status: 'ok' | 'warn';
  detail: string;
}

/** Razão (glabela→subnasal)/(subnasal→mento) medida no eixo vertical da imagem corrigido pelo roll. */
export function verticalRatio2D(a: ViewAnalysis): number | null {
  const lm = a.landmarks;
  if (!Number.isFinite(lm[0])) return null;
  const roll = (a.pose.roll * Math.PI) / 180;
  // a convenção FACEFORM: roll > 0 = horário na imagem → desfaz girando no sentido anti-horário
  const c = Math.cos(-roll), s = Math.sin(-roll);
  const y = (i: number) => {
    const p = pt(lm, i);
    return p.x * s + p.y * c;
  };
  const g = y(LM.glabella), sn = y(LM.subnasale), me = y(LM.menton);
  const low = me - sn;
  return low > 0 ? (sn - g) / low : null;
}

export function checkConsistency(views: Partial<Record<ViewId, ViewAnalysis>>): ConsistencyItem[] {
  const entries = (Object.entries(views) as [ViewId, ViewAnalysis][]).filter(([, a]) => a && Number.isFinite(a.landmarks[0]));
  if (entries.length < 2) return [];
  const items: ConsistencyItem[] = [];
  const ref = views.frontal ?? entries[0][1];
  const refR = verticalRatio2D(ref);
  const bad: string[] = [];
  for (const [v, a] of entries) {
    if (a === ref) continue;
    const r = verticalRatio2D(a);
    if (refR && r && Math.abs(r / refR - 1) > 0.12) bad.push(`${VIEW_LABEL[v]} (${((r / refR - 1) * 100).toFixed(0)}%)`);
  }
  items.push(
    bad.length
      ? { id: 'vertical', status: 'warn', detail: `Proporção vertical diverge entre vistas: ${bad.join(', ')}. Possíveis causas: cabeça inclinada, expressão ou boca diferentes.` }
      : { id: 'vertical', status: 'ok', detail: 'Proporções verticais consistentes entre as vistas.' },
  );
  const Ls = entries.map(([, a]) => a.quality.lighting.meanL).filter(Number.isFinite);
  if (Ls.length >= 2) {
    const k = Math.min(...Ls) / Math.max(...Ls);
    items.push(k < 0.75
      ? { id: 'lighting', status: 'warn', detail: 'Iluminação muito diferente entre as vistas — comparações de pele e sombra ficam menos confiáveis.' }
      : { id: 'lighting', status: 'ok', detail: 'Iluminação semelhante entre as vistas.' });
  }
  const ds = entries.map(([, a]) => a.quality.distanceCm).filter((d): d is number => d !== null);
  if (ds.length >= 2) {
    const k = Math.min(...ds) / Math.max(...ds);
    items.push(k < 0.75
      ? { id: 'distance', status: 'warn', detail: 'A distância da câmera variou entre as vistas (estimativa) — a perspectiva altera proporções.' }
      : { id: 'distance', status: 'ok', detail: 'Distância da câmera semelhante entre as vistas (estimativa).' });
  }
  const ps = entries.map(([, a]) => a.pose.pitch);
  items.push(Math.max(...ps) - Math.min(...ps) > 14
    ? { id: 'pitch', status: 'warn', detail: 'A inclinação do queixo mudou entre as vistas — mantenha o queixo nivelado.' }
    : { id: 'pitch', status: 'ok', detail: 'Inclinação da cabeça consistente.' });
  const expr = entries.filter(([, a]) => a.quality.expressionFlags.some((f) => f.status === 'fail')).map(([v]) => VIEW_LABEL[v]);
  items.push(expr.length
    ? { id: 'expression', status: 'warn', detail: `Expressão não neutra em: ${expr.join(', ')}.` }
    : { id: 'expression', status: 'ok', detail: 'Expressão compatível entre as vistas.' });
  return items;
}
