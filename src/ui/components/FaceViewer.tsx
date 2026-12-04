import { dec } from '../../core/format';
import { useRef, useState } from 'react';
import type { CaptureEntry } from '../../app/pipeline';
import { useApp } from '../../app/store';
import { PROVENANCE_LABEL, type Vec2 } from '../../core/types';
import { drawOverlays, hitKeyPoint, KEY_POINTS } from '../render/overlays';
import { ImageStage } from './ImageStage';
import { faceFocus } from '../render/focus';

interface Props {
  entry: CaptureEntry;
  showAnalysis: boolean;
  editHairline?: boolean;
  testId?: string;
  compact?: boolean;
}

export function FaceViewer({ entry, showAnalysis, editHairline, testId, compact }: Props) {
  const layers = useApp((s) => s.layers);
  const selectedId = useApp((s) => s.selectedMeasurement);
  const skin = useApp((s) => s.skin);
  const [pt, setPt] = useState<number | null>(null);
  /** cartão na metade oposta ao ponto, para nunca cobri-lo */
  const [cardTop, setCardTop] = useState(false);
  const [showLabels] = useState(true);
  const a = entry.analysis;
  const selected = a.measurements.find((m) => m.id === selectedId) ?? null;
  const drag = useRef(false);
  const info = pt !== null ? KEY_POINTS.find((k) => k.i === pt) : null;
  const u = entry.detection?.uncertainty?.[pt ?? 0];
  return (
    <ImageStage
      imgW={entry.canvas.width}
      imgH={entry.canvas.height}
      testId={testId ?? 'face-viewer'}
      focus={faceFocus(entry.detection ? a.landmarks : null, a.trichion?.point)}
      ariaLabel={`Foto ${entry.view} com camadas de análise`}
      draw={(g, v) => {
        g.drawImage(entry.canvas, 0, 0);
        if (showAnalysis) drawOverlays(g, a, { scale: v.scale, layers, selected, skin, selectedPoint: pt, showLabels: showLabels && !compact });
      }}
      onTap={(p, v) => {
        if (!showAnalysis || !Number.isFinite(a.landmarks[0])) return;
        const hit = hitKeyPoint(a, p, 16 / v.scale);
        setPt(hit);
        if (hit !== null) setCardTop(a.landmarks[hit * 3 + 1] * v.scale + v.ty > v.cssH / 2);
      }}
      onDrag={(p: Vec2, phase) => {
        if (!editHairline || entry.view !== 'frontal') return false;
        if (phase === 'start') {
          drag.current = true;
          return true;
        }
        if (drag.current) {
          const pts = { ...entry.manualPoints, trichion: { point: p, provenance: 'manual' as const, confidence: 0.8 } };
          if (phase === 'end') {
            drag.current = false;
            useApp.getState().setManualPoints(entry.view, pts);
          } else {
            // pré-visualização imediata durante o arrasto
            entry.analysis.trichion = pts.trichion;
          }
        }
      }}
    >
      {info && showAnalysis && (
        <div className="point-card" style={cardTop ? { top: 10, bottom: 'auto' } : undefined} data-testid="point-card" onPointerDown={(e) => e.stopPropagation()}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{info.name}</strong>
            <button className="btn sm ghost" onClick={() => setPt(null)} aria-label="Fechar">×</button>
          </div>
          <div className="muted num">
            Ponto #{info.i} · x {a.landmarks[info.i * 3].toFixed(0)} px, y {a.landmarks[info.i * 3 + 1].toFixed(0)} px
            {u !== undefined && u > 0 && ` · incerteza ±${dec(u, 1)} px`}
          </div>
          <div className="tiny" style={{ marginTop: 4 }}>
            <span className="chip ok">{PROVENANCE_LABEL.observed}</span> coordenada detectada na foto
            {info.i === 10 && <div className="muted" style={{ marginTop: 4 }}>Atenção: este é o limite superior da malha, não a linha do cabelo.</div>}
          </div>
        </div>
      )}
    </ImageStage>
  );
}
