/**
 * "Analisando seu rosto" — transição entre a captura e o diagnóstico (zona técnica).
 * Mostra as etapas REAIS de app/analysisRun.ts, com tempo medido de cada uma, e a própria foto frontal
 * com os pontos de referência efetivamente detectados aparecendo aos poucos (nada é ilustrativo aqui).
 * Ao terminar, abre o diagnóstico sozinho em alguns segundos — a pessoa pode abrir já ou permanecer.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { go } from '../../app/router';
import { useApp } from '../../app/store';
import { initialSteps, runConsolidatedAnalysis, type RunStep } from '../../app/analysisRun';
import { NeedFrontal } from './NeedFrontal';

const AUTO_MS = 2600;

function LivePoints() {
  const fr = useApp((s) => s.captures.frontal);
  const data = useMemo(() => {
    if (!fr?.detection) return null;
    const c = fr.canvas;
    const k = Math.min(1, 420 / Math.max(c.width, c.height));
    const t = document.createElement('canvas');
    t.width = Math.round(c.width * k);
    t.height = Math.round(c.height * k);
    t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height);
    const lm = fr.detection.landmarks;
    // enquadra o rosto: caixa dos pontos com margem
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < 468; i++) {
      x0 = Math.min(x0, lm[i * 3]); x1 = Math.max(x1, lm[i * 3]);
      y0 = Math.min(y0, lm[i * 3 + 1]); y1 = Math.max(y1, lm[i * 3 + 1]);
    }
    const pad = 0.22 * Math.max(x1 - x0, y1 - y0);
    const box = [Math.max(0, x0 - pad) * k, Math.max(0, y0 - pad) * k, Math.min(c.width, x1 + pad) * k, Math.min(c.height, y1 + pad) * k];
    const pts: [number, number][] = [];
    for (let i = 0; i < 468; i += 3) pts.push([lm[i * 3] * k, lm[i * 3 + 1] * k]);
    return { url: t.toDataURL('image/jpeg', 0.85), w: t.width, h: t.height, box, pts };
  }, [fr]);
  if (!data) return null;
  const [bx0, by0, bx1, by1] = data.box;
  return (
    <svg className="proc-face" viewBox={`${bx0} ${by0} ${bx1 - bx0} ${by1 - by0}`} role="img" aria-label="Sua foto frontal com os pontos de referência detectados">
      <image href={data.url} x="0" y="0" width={data.w} height={data.h} preserveAspectRatio="none" />
      <rect x={bx0} y={by0} width={bx1 - bx0} height={by1 - by0} fill="rgba(8, 18, 32, 0.38)" />
      {data.pts.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={Math.max(1, (bx1 - bx0) / 180)} className="proc-dot" style={{ animationDelay: `${(i % 156) * 9}ms` }} />
      ))}
      <rect x={bx0} y={by0} width={bx1 - bx0} height={(by1 - by0) / 90} className="proc-scan" />
    </svg>
  );
}

export function ProcessingScreen() {
  const hasFrontal = useApp((s) => !!s.captures.frontal?.detection);
  const [steps, setSteps] = useState<RunStep[]>(initialSteps);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stay, setStay] = useState(false);
  const [totalMs, setTotalMs] = useState(0);
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !hasFrontal) return;
    started.current = true;
    const t0 = performance.now();
    runConsolidatedAnalysis(useApp.getState().captures, setSteps, () => import('../components/Face3D'))
      .then((r) => {
        const s = useApp.getState();
        useApp.setState({ harmony: r.harmony ?? s.harmony, skin: r.skin ?? s.skin });
        setTotalMs(performance.now() - t0);
        setDone(true);
      })
      .catch((e) => setError((e as Error).message));
  }, [hasFrontal]);

  useEffect(() => {
    if (!done || stay) return;
    const t = window.setTimeout(() => go('analise'), AUTO_MS);
    return () => window.clearTimeout(t);
  }, [done, stay]);

  if (!hasFrontal) return <NeedFrontal what="A análise" />;
  const finished = steps.filter((s) => s.status === 'done' || s.status === 'failed' || s.status === 'skipped').length;
  const pct = Math.round((finished / steps.length) * 100);
  return (
    <div className="proc" data-testid="processing">
      <div className="proc-visual"><LivePoints /></div>
      <div className="proc-body">
        <div className="eyebrow">Aesthetic · análise</div>
        <h1 className="display" aria-live="polite">{done ? 'Análise concluída' : error ? 'Não foi possível concluir' : 'Analisando seu rosto…'}</h1>
        <p className="lede">{done ? `Etapas concluídas em ${(totalMs / 1000).toFixed(1).replace('.', ',')} s, no seu aparelho.` : 'Tudo acontece no seu aparelho — nenhuma foto é enviada.'}</p>
        <ol className="proc-steps" data-testid="processing-steps">
          {steps.map((s) => (
            <li key={s.id} data-status={s.status} data-testid={`proc-${s.id}`}>
              <span className="ps-icon" aria-hidden="true" />
              <span className="ps-text">
                <strong>{s.label}</strong>
                {s.detail && <span className="tiny muted">{s.detail}</span>}
              </span>
              <span className="ps-ms tiny muted num">{s.ms !== null ? `${Math.max(1, Math.round(s.ms))} ms` : s.status === 'done' ? 'na captura' : ''}</span>
            </li>
          ))}
        </ol>
        <div className="proc-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Progresso da análise">
          <i style={{ width: `${pct}%` }} />
        </div>
        <div className="row proc-actions">
          <span className="small num" data-testid="processing-pct">{pct}%</span>
          <span className="spacer" />
          {error && <button className="btn" onClick={() => go('meu-rosto')}>Voltar à captura</button>}
          {done && !stay && <button className="btn ghost" onClick={() => setStay(true)} data-testid="processing-stay">Ficar nesta tela</button>}
          <button className="btn primary" disabled={!done} onClick={() => go('analise')} data-testid="processing-continue">Ver diagnóstico</button>
        </div>
        {error && <p className="notice bad small">{error}</p>}
      </div>
    </div>
  );
}
