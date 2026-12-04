import { dec } from '../../core/format';
import type { SymmetryReport } from '../../core/analysis/symmetry';
import { useApp } from '../../app/store';

const VERDICT: Record<string, { label: string; cls: string }> = {
  natural: { label: 'Dentro do natural', cls: 'ok' },
  leve: { label: 'Leve (comum)', cls: 'ok' },
  moderada: { label: 'Moderada', cls: 'warn' },
  evidente: { label: 'Evidente', cls: 'warn' },
};

export function SymmetryPanel({ report }: { report: SymmetryReport }) {
  const setLayer = useApp((s) => s.setLayer);
  const sign = (v: number, pos: string, neg: string) => (Math.abs(v) < 0.5 ? 'nivelados' : `${dec(Math.abs(v), 1)}% da DIP, ${v > 0 ? pos : neg}`);
  return (
    <div className="card stack" data-testid="symmetry-panel">
      <div className="card-title">
        <h3>Simetria</h3>
        <button className="btn sm" onClick={() => setLayer('symmetry', { on: true })}>Mostrar na foto</button>
      </div>
      {report.notes.map((n, k) => (
        <div key={k} className="notice">{n}</div>
      ))}
      <div className="scroll-x">
      <table className="data num">
        <thead>
          <tr>
            <th>Região</th>
            <th>Medida</th>
            <th>Sem pose</th>
            <th>Leitura</th>
          </tr>
        </thead>
        <tbody>
          {[report.overall, ...report.regions].map((r) => (
            <tr key={r.region}>
              <td>
                {r.region}
                {(r.expressionNote || r.lightingNote || r.poseNote) && (
                  <div className="tiny muted">{[r.expressionNote, r.lightingNote, r.poseNote].filter(Boolean).join(' · ')}</div>
                )}
              </td>
              <td>{dec(r.raw, 1)}%</td>
              <td>{r.corrected !== null ? `${dec(r.corrected, 1)}%` : '—'}</td>
              <td>
                <span className={`chip ${VERDICT[r.verdict].cls}`}>{VERDICT[r.verdict].label}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p className="tiny muted" style={{ margin: 0 }}>
        Valores: deslocamento médio entre cada ponto refletido no eixo e seu par, em % da distância interpupilar (DIP). “Sem pose” remove a parcela explicada pela posição da cabeça (estimativa com profundidade inferida). Piso de ruído da detecção ≈ {dec(report.overall.noiseFloor, 1)}%.
      </p>
      <hr className="divider" />
      <div className="small" style={{ display: 'grid', gap: 4, color: 'var(--text-2)' }}>
        <div>Altura dos olhos: {sign(report.vertical.eyes, 'olho esquerdo mais alto', 'olho direito mais alto')}</div>
        <div>Altura das sobrancelhas: {sign(report.vertical.brows, 'esquerda mais alta', 'direita mais alta')}</div>
        <div>Comissuras labiais: {sign(report.vertical.mouthCorners, 'esquerda mais alta', 'direita mais alta')}</div>
        <div>Ponta do nariz em relação ao eixo: {sign(report.deviation.noseTip, 'desviada para a esquerda', 'desviada para a direita')}</div>
        <div>Mento em relação ao eixo: {sign(report.deviation.chin, 'desviado para a esquerda', 'desviado para a direita')}</div>
        <div>Razão entre semifaces (esq./dir.): {dec(report.halfFaceRatio, 2)}</div>
      </div>
      <p className="tiny muted" style={{ margin: 0 }}>Direita/esquerda referem-se aos lados da própria pessoa.</p>
    </div>
  );
}
