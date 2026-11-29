/**
 * Marcação manual de pontos de perfil. Pontos marcados têm proveniência 'manual' e prevalecem sobre
 * os detectados. Também é o único caminho para medidas fora da malha (ex.: ângulo cervicomentoniano).
 */
import { useEffect, useRef, useState } from 'react';
import type { ManualPoint } from '../../core/analysis/measurements';
import type { Vec2 } from '../../core/types';
import { ImageStage, type StageHandle } from './ImageStage';

export const PROFILE_POINTS: { key: string; label: string; hint: string; optional?: boolean }[] = [
  { key: 'glabella', label: 'Glabela', hint: 'Ponto mais proeminente da testa entre as sobrancelhas.' },
  { key: 'nasion', label: 'Násio', hint: 'Ponto mais fundo entre a testa e o nariz.' },
  { key: 'pronasale', label: 'Ponta do nariz', hint: 'Ponto mais projetado da ponta nasal.' },
  { key: 'columella', label: 'Columela', hint: 'Ponto da parte de baixo do nariz, entre a ponta e a base.' },
  { key: 'subnasale', label: 'Subnasal', hint: 'Junção entre a base do nariz e o lábio superior.' },
  { key: 'alarCrease', label: 'Sulco alar', hint: 'Ponto mais posterior da asa do nariz.' },
  { key: 'labraleSuperius', label: 'Lábio superior', hint: 'Ponto mais projetado do lábio superior.' },
  { key: 'labraleInferius', label: 'Lábio inferior', hint: 'Ponto mais projetado do lábio inferior.' },
  { key: 'pogonion', label: 'Pogônio', hint: 'Ponto mais projetado do queixo.' },
  { key: 'submental', label: 'Submentoniano', hint: 'Ponto sob o queixo onde começa a linha do pescoço.', optional: true },
  { key: 'cervical', label: 'Ponto cervical', hint: 'Ponto mais fundo do ângulo entre queixo e pescoço.', optional: true },
  { key: 'neck', label: 'Pescoço', hint: 'Um ponto na frente do pescoço, abaixo do ponto cervical.', optional: true },
];

interface Props {
  canvas: HTMLCanvasElement;
  initial: Partial<Record<string, ManualPoint>>;
  onSave: (pts: Partial<Record<string, ManualPoint>>) => void;
  onCancel: () => void;
}

export function ProfileAnnotator({ canvas, initial, onSave, onCancel }: Props) {
  const [pts, setPts] = useState<Partial<Record<string, ManualPoint>>>(() => ({ ...initial }));
  const firstMissing = PROFILE_POINTS.findIndex((p) => !initial[p.key]);
  const [cur, setCur] = useState(firstMissing < 0 ? 0 : firstMissing);
  const dragging = useRef<string | null>(null);
  const stage = useRef<StageHandle>(null);
  const root = useRef<HTMLDivElement>(null);
  // abre já visível (o painel aparece abaixo dos espaços de vista)
  // corpo em bloco: em navegadores recentes scrollIntoView() retorna uma Promise, que o React
  // trataria como função de limpeza (erro ao desmontar)
  useEffect(() => {
    root.current?.scrollIntoView({ block: 'start' });
  }, []);
  const place = (p: Vec2) => {
    const key = PROFILE_POINTS[cur].key;
    setPts((s) => ({ ...s, [key]: { point: p, provenance: 'manual', confidence: 0.8 } }));
    const next = PROFILE_POINTS.findIndex((q, i) => i > cur && !pts[q.key]);
    if (next >= 0) setCur(next);
  };
  return (
    <div ref={root} className="card stack" data-testid="profile-annotator">
      <div className="card-title">
        <h3>Marcação manual do perfil</h3>
        <span className="chip accent">Proveniência: manual</span>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Toque na foto para marcar <strong style={{ color: 'var(--accent-2)' }}>{PROFILE_POINTS[cur].label}</strong> — {PROFILE_POINTS[cur].hint} Arraste um ponto para ajustar. Amplie com pinça ou roda do mouse.
      </p>
      <ImageStage
        stageRef={stage}
        imgW={canvas.width}
        imgH={canvas.height}
        testId="annotator-stage"
        draw={(g, v) => {
          g.drawImage(canvas, 0, 0);
          for (const p of PROFILE_POINTS) {
            const mp = pts[p.key];
            if (!mp) continue;
            g.fillStyle = p.key === PROFILE_POINTS[cur].key ? '#e3cc9f' : '#c9a96e';
            g.beginPath();
            g.arc(mp.point.x, mp.point.y, 5 / v.scale, 0, Math.PI * 2);
            g.fill();
            g.font = `${12 / v.scale}px Inter, sans-serif`;
            g.fillStyle = '#fff';
            g.fillText(p.label, mp.point.x + 8 / v.scale, mp.point.y + 4 / v.scale);
          }
        }}
        onTap={(p) => place(p)}
        onDrag={(p, phase, v) => {
          if (phase === 'start') {
            const hit = PROFILE_POINTS.find((q) => {
              const mp = pts[q.key];
              return mp && Math.hypot(mp.point.x - p.x, mp.point.y - p.y) < 14 / v.scale;
            });
            dragging.current = hit?.key ?? null;
            return !!hit;
          }
          if (dragging.current) {
            const k = dragging.current;
            setPts((s) => ({ ...s, [k]: { point: p, provenance: 'manual', confidence: 0.8 } }));
          }
          if (phase === 'end') dragging.current = null;
        }}
      />
      <div className="row">
        {PROFILE_POINTS.map((p, i) => (
          <button key={p.key} className={`chip ${pts[p.key] ? 'ok' : p.optional ? '' : 'warn'}`} style={{ cursor: 'pointer', background: i === cur ? 'rgba(201,169,110,0.15)' : 'transparent' }} onClick={() => setCur(i)}>
            {p.label}
            {p.optional ? ' (opcional)' : ''}
          </button>
        ))}
      </div>
      <div className="row">
        <button className="btn primary" onClick={() => onSave(pts)} data-testid="annotator-save">
          Salvar pontos
        </button>
        <button className="btn ghost" onClick={() => setPts((s) => { const c = { ...s }; delete c[PROFILE_POINTS[cur].key]; return c; })}>
          Remover ponto atual
        </button>
        <button className="btn ghost" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
