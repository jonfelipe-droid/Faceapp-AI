/**
 * Ilustrações animadas da apresentação "Como funciona" (SVG puro + CSS; sem imagens, sem rede, sem scripts).
 * Cada etapa desenha só o que explica. As animações são decorativas e desligam com prefers-reduced-motion
 * (o estado final já é o legível). Rosto estilizado: não é uma pessoa nem uma medida real.
 */
import type { CSSProperties, ReactNode } from 'react';
import { FEATURE_SEGS, HEAD_FILL, HEAD_PATH, JAW_PATH, PUPIL_L, PUPIL_R, landmarkDots, segPath } from './face';

const delay = (ms: number): CSSProperties => ({ ['--d' as string]: `${ms}ms` });

function Svg({ children, label }: { children: ReactNode; label: string }) {
  return (
    <svg viewBox="0 0 360 400" className="hiw-svg" role="img" aria-label={label} preserveAspectRatio="xMidYMid meet">
      {children}
    </svg>
  );
}

function Face({ faint = false, noJaw = false }: { faint?: boolean; noJaw?: boolean }) {
  return (
    <g className={faint ? 'hiw-face faint' : 'hiw-face'}>
      <path d={HEAD_PATH} />
      {!noJaw && <path d={JAW_PATH} />}
      {FEATURE_SEGS.map((s, i) => (
        <path key={i} d={segPath(s)} />
      ))}
      <circle cx={PUPIL_L[0]} cy={PUPIL_L[1]} r="3" className="pupil" />
      <circle cx={PUPIL_R[0]} cy={PUPIL_R[1]} r="3" className="pupil" />
    </g>
  );
}

/** 1 · Capture: moldura de câmera, guia oval e varredura */
export function ArtCapture() {
  const corner = (x: number, y: number, sx: number, sy: number) => `M${x} ${y + sy * 26}V${y}H${x + sx * 26}`;
  return (
    <Svg label="Rosto dentro de uma moldura de câmera, com um guia oval e uma linha de varredura">
      <Face />
      <ellipse className="hiw-guide" cx="180" cy="196" rx="120" ry="178" />
      <g className="hiw-brackets">
        <path d={corner(26, 22, 1, 1)} />
        <path d={corner(334, 22, -1, 1)} />
        <path d={corner(26, 378, 1, -1)} />
        <path d={corner(334, 378, -1, -1)} />
      </g>
      <rect className="hiw-scan" x="40" y="30" width="280" height="3" rx="1.5" />
    </Svg>
  );
}

/** 2 · Meça: pontos de referência, DIP e origem das medidas */
export function ArtLandmarks() {
  const dots = landmarkDots();
  return (
    <Svg label="Rosto com dezenas de pontos de referência e a distância entre os olhos (DIP) marcada">
      <Face faint />
      {dots.map((d, i) => (
        <circle key={i} className="hiw-dot" cx={d.p[0]} cy={d.p[1]} r="2.4" style={delay(i * 16)} />
      ))}
      <g className="hiw-ipd" style={delay(dots.length * 16 + 120)}>
        <path d={`M${PUPIL_L[0]} 138V130H${PUPIL_R[0]}V138`} />
        <text x="180" y="124" textAnchor="middle" className="hiw-label strong">DIP</text>
      </g>
    </Svg>
  );
}

/** 3 · Analise: eixo de simetria, terços e regiões */
export function ArtLayers() {
  const thirds = [34, 140, 232, 356];
  return (
    <Svg label="Rosto com eixo de simetria, linhas de terços e regiões destacadas">
      <Face faint />
      <clipPath id="hiw-left-half"><rect x="0" y="0" width="180" height="400" /></clipPath>
      <path className="hiw-half" d={HEAD_FILL} clipPath="url(#hiw-left-half)" />
      <line className="hiw-axis" x1="180" y1="16" x2="180" y2="378" />
      {thirds.map((y, i) => (
        <g key={y} className="hiw-third" style={delay(900 + i * 220)}>
          <line x1="52" y1={y} x2="308" y2={y} />
          {i < 3 && <text x="322" y={(y + thirds[i + 1]) / 2 + 4} className="hiw-label strong">{i + 1}</text>}
        </g>
      ))}
      <ellipse className="hiw-region" style={delay(2200)} cx="112" cy="222" rx="26" ry="18" />
      <ellipse className="hiw-region" style={delay(2400)} cx="248" cy="222" rx="26" ry="18" />
      <ellipse className="hiw-region alt" style={delay(2700)} cx="180" cy="320" rx="34" ry="20" />
    </Svg>
  );
}

const NODES: { id: string; x: number; y: number; label: string; side: 'l' | 'r' | 'c' | 't' }[] = [
  { id: 'testa', x: 180, y: 76, label: 'Testa', side: 'c' },
  { id: 'olhos', x: 180, y: 162, label: 'Olhos', side: 't' },
  { id: 'nariz', x: 180, y: 226, label: 'Nariz', side: 'c' },
  { id: 'labios', x: 180, y: 284, label: 'Lábios', side: 'c' },
  { id: 'queixo', x: 180, y: 340, label: 'Queixo', side: 'c' },
  { id: 'malarE', x: 108, y: 226, label: 'Malar', side: 'l' },
  { id: 'malarD', x: 252, y: 226, label: 'Malar', side: 'r' },
  { id: 'mandE', x: 120, y: 318, label: 'Mandíbula', side: 'l' },
  { id: 'mandD', x: 240, y: 318, label: 'Mandíbula', side: 'r' },
];
const EDGES: [string, string][] = [
  ['testa', 'olhos'], ['olhos', 'nariz'], ['nariz', 'labios'], ['labios', 'queixo'], ['malarE', 'nariz'], ['malarD', 'nariz'],
  ['queixo', 'mandE'], ['queixo', 'mandD'], ['malarE', 'mandE'], ['malarD', 'mandD'],
];

/** 4 · Entenda: mapa de dependências entre regiões */
export function ArtGraph() {
  const at = (id: string) => NODES.find((n) => n.id === id)!;
  return (
    <Svg label="Mapa de regiões do rosto ligadas por linhas, mostrando como uma região influencia a outra">
      <Face faint />
      {EDGES.map(([a, b], i) => (
        <line key={i} className="hiw-edge" style={delay(i * 140)} x1={at(a).x} y1={at(a).y} x2={at(b).x} y2={at(b).y} />
      ))}
      {NODES.map((n, i) => (
        <g key={n.id} className="hiw-node" style={delay(i * 120)}>
          <circle cx={n.x} cy={n.y} r="6" />
          <text
            x={n.side === 't' ? n.x : n.side === 'l' ? n.x - 12 : n.x + 12}
            y={n.side === 't' ? n.y - 13 : n.y + 4}
            textAnchor={n.side === 't' ? 'middle' : n.side === 'l' ? 'end' : 'start'}
            className="hiw-label halo"
          >{n.label}</text>
        </g>
      ))}
    </Svg>
  );
}

/** 5 · Simule: queixo antes (tracejado) × depois (animado) */
export function ArtSimulate() {
  return (
    <Svg label="Rosto cujo queixo se alonga suavemente, comparado ao contorno original tracejado">
      <Face noJaw />
      <path className="hiw-before" d={JAW_PATH} />
      <g className="hiw-jaw-after"><path d={JAW_PATH} /></g>
      <g className="hiw-legend">
        <line x1="96" y1="384" x2="122" y2="384" className="hiw-before-line" />
        <text x="128" y="388" className="hiw-label">antes</text>
        <line x1="196" y1="384" x2="222" y2="384" className="hiw-after-line" />
        <text x="228" y="388" className="hiw-label">depois</text>
      </g>
    </Svg>
  );
}

/** 6 · Leve com você: tudo no aparelho, sem envio */
export function ArtPrivacy() {
  return (
    <Svg label="Um aparelho com o rosto dentro e um escudo, uma nuvem cortada e um relatório: nada é enviado para fora">
      <rect className="hiw-device" x="100" y="104" width="200" height="236" rx="22" />
      <rect className="hiw-device-notch" x="182" y="116" width="36" height="5" rx="2.5" />
      <g transform="translate(110 124) scale(0.5)" className="hiw-mini">
        <Face />
      </g>
      <g className="hiw-shield" transform="translate(264 306) scale(0.62)">
        <path d="M0-34 26-24V4c0 18-12 30-26 38C-14 34-26 22-26 4V-24z" />
        <path d="M-9 4l7 7 14-16" />
      </g>
      <g className="hiw-cloud">
        <path d="M268 62a22 22 0 0 1 42-6 18 18 0 0 1 4 36h-52a18 18 0 0 1 6-30z" />
      </g>
      <path className="hiw-cut" d="M252 104Q262 88 280 90" />
      <g className="hiw-x"><path d="M278 54l24 24M302 54l-24 24" /></g>
      <text x="288" y="26" className="hiw-label" textAnchor="middle">sem envio</text>
      <g className="hiw-sheet">
        <path d="M16 262h38l14 14v62H16z" />
        <path d="M54 262v14h14M26 292h32M26 306h32M26 320h20" />
      </g>
      <text x="42" y="358" className="hiw-label" textAnchor="middle">relatório</text>
    </Svg>
  );
}
