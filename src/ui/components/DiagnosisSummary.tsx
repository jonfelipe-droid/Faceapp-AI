/**
 * Resumo do diagnóstico facial (zona técnica). SEM nota geral de beleza ou harmonia: cada cartão mostra
 * indicadores realmente calculados — com origem (observado/estimado/manual/indisponível) — e leva ao
 * módulo completo. Quando um valor não existe, o cartão diz por quê, em vez de preencher.
 */
import { dec } from '../../core/format';
import { Fragment } from 'react';
import { VIEW_IDS } from '../../core/types';
import type { Measurement } from '../../core/analysis/measurements';
import { PROVENANCE_LABEL } from '../../core/types';
import { go } from '../../app/router';
import { useApp } from '../../app/store';
import { fmtValue } from '../screens/ProportionsScreen';

export type DiagTab = 'estrutura' | 'simetria' | 'pele' | '3d';

const VERDICT: Record<string, string> = { natural: 'Dentro do natural', leve: 'Leve (comum)', moderada: 'Moderada', evidente: 'Evidente' };
const LEVEL: Record<string, string> = { baixo: 'Baixo', moderado: 'Moderado', evidente: 'Evidente', indisponivel: 'Indisponível' };

function Val({ m }: { m: Measurement | undefined }) {
  if (!m) return <span className="muted">—</span>;
  if (m.value === null) return <span className="muted" title={m.reason}>indisponível</span>;
  return <span className="num">{fmtValue(m, m.value)}</span>;
}

export function DiagnosisSummary({ onTab }: { onTab: (t: DiagTab) => void }) {
  const captures = useApp((s) => s.captures);
  const skin = useApp((s) => s.skin);
  const fr = captures.frontal;
  if (!fr) return null;
  const a = fr.analysis;
  const ms = a.measurements;
  const byId = (id: string) => ms.find((m) => m.id === id);
  const nViews = VIEW_IDS.filter((v) => captures[v]).length;
  const prov = { observed: 0, estimated: 0, manual: 0, unavailable: 0 } as Record<string, number>;
  for (const m of ms) prov[m.provenance] = (prov[m.provenance] ?? 0) + 1;
  const unc = fr.detection?.uncertainty;
  let uncMean: number | null = null;
  if (unc?.length) {
    uncMean = 0;
    for (let i = 0; i < unc.length; i++) uncMean += unc[i];
    uncMean /= unc.length;
  }
  const thirds = ['upperThird', 'middleThird', 'lowerThird'].map(byId);
  const tv = thirds.map((m) => (m && m.value !== null ? m.value : null));
  const tSum = tv.reduce<number>((s, v) => s + (v ?? 0), 0);
  const sym = a.symmetry;
  const symVal = sym ? sym.overall.corrected ?? sym.overall.raw : null;
  const skinFindings = (skin?.findings ?? []).filter((f) => f.value !== null);
  const q = a.quality;
  return (
    <section className="dx" data-testid="diagnosis-summary" aria-label="Resumo do diagnóstico">
      <div className="dx-grid">
        <article className="dx-card" data-testid="dx-quality">
          <h3>Qualidade e confiança</h3>
          <div className="dx-big">
            <span className={`chip ${q.overall === 'ok' ? 'ok' : q.overall === 'warn' ? 'warn' : 'bad'}`}><span className="dot" /> {q.overall === 'ok' ? 'Foto frontal boa' : q.overall === 'warn' ? 'Frontal com alertas' : 'Frontal reprovada'}</span>
          </div>
          <dl className="dx-kv">
            <dt>Vistas</dt><dd className="num">{nViews} de 5</dd>
            <dt>Detecção</dt><dd className="num">{fr.detection ? `${fr.detection.passes} passagens${uncMean !== null ? ` · ±${dec(uncMean, 1)} px` : ''}` : 'pontos manuais'}</dd>
          </dl>
          <p className="small dx-prov-line"><span className="muted">Medidas: </span><span className="num" data-testid="dx-provenance">{prov.observed} observadas · {prov.estimated} estimadas · {prov.manual} manuais · {prov.unavailable} indisponíveis</span></p>
          <button className="linkish" onClick={() => go('meu-rosto')}>Ver controle de qualidade</button>
        </article>

        <article className="dx-card" data-testid="dx-thirds">
          <h3>Terços faciais</h3>
          {tSum > 0 && (
            <div className="dx-thirds" aria-hidden="true">
              {tv.map((v, i) => <i key={i} style={{ flexGrow: v ?? 0, opacity: v === null ? 0.25 : 1 }} data-k={i} />)}
            </div>
          )}
          <dl className="dx-kv">
            <dt>Superior</dt><dd><Val m={thirds[0]} /></dd>
            <dt>Médio</dt><dd><Val m={thirds[1]} /></dd>
            <dt>Inferior</dt><dd><Val m={thirds[2]} /></dd>
          </dl>
          {tv[0] === null && <p className="tiny muted dx-note">O terço superior depende da linha do cabelo; ajuste-a na aba Estrutura para medi-lo.</p>}
          <button className="linkish" onClick={() => go('proporcoes')}>Todas as proporções</button>
        </article>

        <article className="dx-card" data-testid="dx-symmetry">
          <h3>Simetria</h3>
          {sym && symVal !== null ? (
            <>
              <div className="dx-big"><span className="num dx-num">{symVal.toFixed(1).replace('.', ',')}%</span><span className="tiny muted"> da distância entre os olhos (média)</span></div>
              <span className="chip tiny">{VERDICT[sym.overall.verdict]}</span>
              <dl className="dx-kv">
                <dt>Ponta do nariz</dt><dd className="num">{Math.abs(sym.deviation.noseTip).toFixed(1).replace('.', ',')}% DIP</dd>
                <dt>Queixo</dt><dd className="num">{Math.abs(sym.deviation.chin).toFixed(1).replace('.', ',')}% DIP</dd>
              </dl>
            </>
          ) : <p className="small muted">Indisponível: a foto frontal não passou no controle de qualidade.</p>}
          <button className="linkish" onClick={() => onTab('simetria')} data-testid="dx-open-simetria">Ver simetria por região</button>
        </article>

        <article className="dx-card" data-testid="dx-structure">
          <h3>Estrutura</h3>
          <dl className="dx-kv">
            {['facialIndex', 'jawWidthRatio', 'canthalTilt', 'intercanthal'].map((id) => {
              const m = byId(id);
              return m ? (<Fragment key={id}><dt>{m.label}</dt><dd><Val m={m} /><span className="tiny muted dx-prov">{PROVENANCE_LABEL[m.provenance].toLowerCase()}</span></dd></Fragment>) : null;
            })}
          </dl>
          <button className="linkish" onClick={() => onTab('estrutura')} data-testid="dx-open-estrutura">Ver camadas sobre a foto</button>
        </article>

        <article className="dx-card" data-testid="dx-skin">
          <h3>Pele</h3>
          {skinFindings.length ? (
            <ul className="dx-list">
              {skinFindings.slice(0, 4).map((f) => (
                <li key={f.id}><span>{f.label}</span><span className="chip tiny">{LEVEL[f.level]}</span></li>
              ))}
            </ul>
          ) : <p className="small muted">Sem indicadores de pele calculáveis nesta foto.</p>}
          <button className="linkish" onClick={() => onTab('pele')} data-testid="dx-open-pele">Ver análise de pele</button>
        </article>

        <article className="dx-card" data-testid="dx-3d">
          <h3>Visualização 3D</h3>
          <p className="small muted" style={{ margin: 0 }}>Malha de 468 pontos com profundidade <strong>estimada</strong> pelo modelo a partir da foto — para visualizar volumes, não para medir em milímetros.</p>
          <button className="linkish" onClick={() => onTab('3d')} data-testid="dx-open-3d">Abrir em 3D</button>
        </article>
      </div>
      <p className="tiny muted dx-foot">Sem nota geral: cada indicador é uma medida real, com origem e confiança. Diferenças individuais não são defeitos — e nada aqui é avaliação médica.</p>
    </section>
  );
}
