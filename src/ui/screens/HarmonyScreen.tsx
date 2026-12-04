import { useState } from 'react';
import { CATEGORY_TITLE, DEPENDENCIES, type ClinicalCategory } from '../../core/harmony/catalog';
import type { Opportunity } from '../../core/harmony/engine';
import { REGION_LABEL, type RegionId } from '../../core/landmarks/anatomy';
import { PROVENANCE_LABEL } from '../../core/types';
import { go } from '../../app/router';
import { useApp } from '../../app/store';
import { fmtValue } from './ProportionsScreen';
import { NeedFrontal } from './NeedFrontal';

const NODE_POS: Partial<Record<RegionId, [number, number]>> = {
  forehead: [200, 40], brows: [200, 92], glabella: [200, 120], orbital: [110, 130], infraorbital: [120, 175], malar: [72, 205],
  nose: [200, 190], nasolabial: [140, 245], cheek: [70, 270], lips: [200, 285], perioral: [270, 260], chin: [200, 350],
  jaw: [100, 330], cervical: [200, 410], face: [320, 150], marionette: [290, 320],
};

export function DependencyMap({ highlight }: { highlight?: RegionId | null }) {
  const [sel, setSel] = useState<RegionId | null>(highlight ?? null);
  const active = sel ?? highlight ?? null;
  const nodes = Object.entries(NODE_POS) as [RegionId, [number, number]][];
  const edges = DEPENDENCIES.filter((e) => NODE_POS[e.from] && NODE_POS[e.to]);
  return (
    <div className="card stack" data-testid="dependency-map">
      <div className="card-title">
        <h3>Mapa de dependências entre regiões</h3>
        <span className="tiny muted">toque em uma região</span>
      </div>
      <svg viewBox="0 0 400 440" className="depmap" role="img" aria-label="Mapa de relações entre regiões faciais">
        <ellipse cx="200" cy="210" rx="150" ry="200" fill="none" style={{ stroke: 'var(--line)' }} />
        {edges.map((e, k) => {
          const [x1, y1] = NODE_POS[e.from]!, [x2, y2] = NODE_POS[e.to]!;
          const on = active && (e.from === active || e.to === active);
          return <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} style={{ stroke: on ? 'var(--accent)' : 'var(--line-2)' }} strokeWidth={on ? 2 : 1} strokeDasharray={e.basis === 'percepção' ? '4 4' : undefined} />;
        })}
        {nodes.map(([r, [x, y]]) => (
          <g key={r} onClick={() => setSel(sel === r ? null : r)} style={{ cursor: 'pointer' }}>
            <circle cx={x} cy={y} r={active === r ? 9 : 6} style={{ fill: active === r ? 'var(--accent)' : 'var(--panel-2)', stroke: 'var(--accent)' }} strokeOpacity={0.6} />
            <text x={x} y={y - 12} textAnchor="middle" fontSize="11" style={{ fill: 'var(--text-2)' }}>{REGION_LABEL[r].split(' (')[0]}</text>
          </g>
        ))}
      </svg>
      <div className="tiny muted">Linha contínua: relação geométrica (simulada). Tracejada: relação perceptiva (documentada).</div>
      {active && (
        <div className="stack" style={{ gap: 4 }}>
          {edges.filter((e) => e.from === active || e.to === active).map((e, k) => (
            <div key={k} className="small"><strong>{REGION_LABEL[e.from]}</strong> → {REGION_LABEL[e.to]}: <span className="muted">{e.relation}</span>{e.weight !== undefined && <span className="chip tiny info" style={{ marginLeft: 6 }} title="Fração do efeito do procedimento de origem transmitida a esta região">peso {e.weight.toFixed(2).replace('.', ',')} · {e.mechanism}</span>}</div>
          ))}
        </div>
      )}
    </div>
  );
}

function OpportunityCard({ o }: { o: Opportunity }) {
  const apply = useApp((s) => s.applySimParams);
  return (
    <details className="opp" data-testid={`opp-${o.procedureId}`}>
      <summary>
        <div style={{ flex: 1 }}>
          <div className="eyebrow" style={{ color: 'var(--muted)' }}>{REGION_LABEL[o.region]}</div>
          <div style={{ fontSize: 17, fontWeight: 600 }}>{o.title}</div>
          <div className="small muted">{o.objective}</div>
        </div>
        <span className="chip accent num">confiança {(o.confidence * 100).toFixed(0)}%</span>
      </summary>
      <div className="body">
        <dl className="kv">
          <dt>1 · Característica observada</dt>
          <dd>
            {o.observed.map((f) => (
              <div key={f.measurementId}>
                {f.label}: <strong>{fmtValue({ unit: f.unit as never }, f.value)}</strong> ({f.status} da faixa {fmtValue({ unit: f.unit as never }, f.reference.min)}–{fmtValue({ unit: f.unit as never }, f.reference.max)}) · <span className="tiny">{PROVENANCE_LABEL[f.provenance]}</span>
              </div>
            ))}
          </dd>
          <dt>2 · Por que influencia</dt>
          <dd>{o.why}</dd>
          <dt>3 · Alternativas</dt>
          <dd>
            {o.alternatives.map((a) => (
              <div key={a.name} className="alt">
                <span className="chip tiny">{CATEGORY_TITLE[a.category].replace('Possibilidades de ', '').replace('Oportunidades de ', '')}</span>{' '}
                <strong>{a.name}</strong> — {a.detail}
                {a.reversible !== null && <span className="tiny muted"> · {a.reversible ? 'reversível' : 'não reversível'}</span>}
                {a.risks.length > 0 && <div className="tiny muted">Riscos relevantes: {a.risks.join('; ')}.</div>}
              </div>
            ))}
          </dd>
          <dt>4 · Regiões afetadas</dt>
          <dd>
            {o.affectedRegions.map((r) => (
              <div key={r.region}>
                <strong>{r.label}</strong> — {r.effect} {r.measured && <span className="chip tiny info">simulado</span>}
              </div>
            ))}
          </dd>
          <dt>5 · Benefícios potenciais</dt>
          <dd>{o.benefits.map((b, k) => <div key={k}>{b}</div>)}</dd>
          <dt>6 · Limitações</dt>
          <dd>{o.limitations.map((b, k) => <div key={k}>{b}</div>)}</dd>
          <dt>7 · Avaliação profissional</dt>
          <dd>{o.professional}</dd>
        </dl>
        <div className="row">
          <button className="btn primary sm" onClick={() => { apply(o.previewParams); go('simulador'); }} data-testid={`preview-${o.procedureId}`}>
            Pré-visualizar no simulador
          </button>
          <span className="tiny muted">Intensidade de pré-visualização escolhida pelo critério conservador — não é dose nem indicação.</span>
        </div>
      </div>
    </details>
  );
}

const CATS: ClinicalCategory[] = ['baixoImpacto', 'naoInvasivo', 'minimamenteInvasivo', 'cirurgico'];

export function HarmonyScreen() {
  const harmony = useApp((s) => s.harmony);
  const skin = useApp((s) => s.skin);
  const fr = useApp((s) => s.captures.frontal);
  if (!fr) return <NeedFrontal what="O motor de harmonização" />;
  if (!harmony) return <div className="notice">A captura frontal não permite avaliação (reprovada no controle de qualidade ou perfil sem detecção).</div>;
  const lowImpact = harmony.opportunities.flatMap((o) => o.alternatives.filter((a) => a.category === 'baixoImpacto').map((a) => ({ o, a })));
  return (
    <div>
      <div className="page-head">
        <div>
          <div className="eyebrow">Harmonização</div>
          <h1 className="display">Oportunidades de equilíbrio</h1>
          <p className="lede">
            Cada possibilidade foi testada por simulação sobre o rosto inteiro: só aparece quando melhora o equilíbrio do conjunto mais do que altera sua identidade. Não há índice de beleza nem lista padrão de procedimentos.
          </p>
        </div>
      </div>
      {harmony.notes.map((n, k) => (
        <div key={k} className="notice" style={{ marginBottom: 8 }}>{n}</div>
      ))}
      <div className="grid-2" style={{ marginTop: 12 }}>
        <div className="stack">
          {CATS.map((c) => {
            const list = harmony.opportunities.filter((o) => o.primaryCategory === c);
            if (c === 'baixoImpacto') {
              return (
                <section key={c} className="stack" style={{ gap: 8 }}>
                  <h2 className="display" style={{ fontSize: 22 }}>{CATEGORY_TITLE[c]}</h2>
                  {lowImpact.length ? lowImpact.map(({ o, a }) => (
                    <div key={o.id + a.name} className="card flat small"><strong>{a.name}</strong> <span className="muted">({o.title})</span> — {a.detail}</div>
                  )) : <p className="small muted">Nenhuma oportunidade específica identificada.</p>}
                </section>
              );
            }
            return (
              <section key={c} className="stack" style={{ gap: 8 }}>
                <h2 className="display" style={{ fontSize: 22 }}>{CATEGORY_TITLE[c]}</h2>
                {list.length ? list.map((o) => <OpportunityCard key={o.id} o={o} />) : <p className="small muted">Nenhuma possibilidade com ganho de equilíbrio suficiente nesta categoria.</p>}
              </section>
            );
          })}
          <section className="stack" style={{ gap: 8 }}>
            <h2 className="display" style={{ fontSize: 22 }}>{CATEGORY_TITLE.dermatologico}</h2>
            {(skin?.suggestions ?? []).map((s) => (
              <div key={s.title} className="card flat small"><strong>{s.title}.</strong> <span className="muted">{s.detail}</span></div>
            ))}
          </section>
          <section className="stack" style={{ gap: 8 }} data-testid="preserve">
            <h2 className="display" style={{ fontSize: 22 }}>{CATEGORY_TITLE.semIntervencao}</h2>
            {harmony.preserve.map((p) => (
              <div key={p.measurementId} className="small">
                <span className={`chip ${p.kind === 'dentroDaFaixa' ? 'ok' : p.kind === 'semGanho' ? 'accent' : ''}`}>{p.kind === 'dentroDaFaixa' ? 'Equilibrado' : p.kind === 'semGanho' ? 'Característica individual' : 'Estrutural'}</span>{' '}
                <strong>{p.label}</strong> — <span className="muted">{p.detail}</span>
              </div>
            ))}
          </section>
        </div>
        <div className="stack sticky">
          <DependencyMap />
          <div className="card small">
            <h3>Como o motor decide</h3>
            <ol className="muted" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>
              <li>Mede o rosto e compara com faixas (não com um ideal único), ponderando pela confiança de cada medida.</li>
              <li>Simula cada alternativa sobre a malha 3D e recalcula todas as medidas — inclusive das regiões vizinhas.</li>
              <li>Desconta o quanto a alteração muda a geometria (identidade) e o grau de invasividade.</li>
              <li>Escolhe a menor intensidade que entrega a maior parte do ganho.</li>
            </ol>
            <p className="tiny muted" data-testid="harmony-counts">Medidas comparadas com faixas de referência: {harmony.baseline.considered} · fora da faixa: {harmony.baseline.outOfRange}. Diferenças individuais não são defeitos.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
