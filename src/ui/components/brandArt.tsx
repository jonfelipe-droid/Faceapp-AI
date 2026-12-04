/**
 * Arte da marca Aesthetic (SVG e imagens locais, sem rede).
 *  - EditorialVisual: composição da entrada. Quando houver fotografias editoriais LICENCIADAS, basta
 *    colocá-las em public/editorial/ e listá-las em EDITORIAL_PHOTOS — a composição vira o fundo delas.
 *  - VoiceAvatar: fotografias editoriais da escolha de comunicação (src/assets/voice/; ilustram a opção, não inferem nada).
 */
import { useId } from 'react';
import { FEATURE_SEGS, HEAD_PATH, JAW_PATH, PUPIL_L, PUPIL_R, landmarkDots, segPath } from './howItWorks/face';
import type { Voice } from '../../app/voice';
import neutroPhoto from '../../assets/voice/neutro.jpg';
import masculinoPhoto from '../../assets/voice/masculino.jpg';
import femininoPhoto from '../../assets/voice/feminino.jpg';

const VOICE_PHOTO: Record<Voice, string> = { neutro: neutroPhoto, masculino: masculinoPhoto, feminino: femininoPhoto };

/** Fotografias editoriais licenciadas (caminhos relativos a public/). Vazio = composição ilustrada. */
export const EDITORIAL_PHOTOS: { src: string; alt: string }[] = [];

/** Etiquetas da composição (coordenadas do rosto; as caixas ficam sempre dentro da moldura). */
const TAGS: { label: string; x: number; y: number; tx: number; ty: number; side: 'l' | 'r' }[] = [
  { label: 'Proporções', x: 180, y: 140, tx: 290, ty: 70, side: 'r' },
  { label: 'Simetria', x: 139, y: 157, tx: 68, ty: 128, side: 'l' },
  { label: 'Pele', x: 252, y: 232, tx: 290, ty: 300, side: 'r' },
  { label: 'Contorno', x: 140, y: 336, tx: 68, ty: 372, side: 'l' },
];
const TAG_W = 84;

export function EditorialVisual() {
  const id = useId().replace(/:/g, '');
  const photo = EDITORIAL_PHOTOS[0];
  const dots = landmarkDots();
  return (
    <figure className="editorial" data-testid="entry-visual">
      {photo ? (
        <img src={photo.src} alt={photo.alt} className="editorial-photo" />
      ) : (
        <svg viewBox="0 0 420 470" role="img" aria-label="Ilustração de um rosto com pontos de referência e etiquetas de análise: proporções, simetria, pele e contorno">
          <defs>
            <linearGradient id={`line-${id}`} x1="0" y1="0" x2="0.4" y2="1">
              <stop offset="0" stopColor="#d9ad8f" />
              <stop offset="1" stopColor="#8f5d44" />
            </linearGradient>
            <linearGradient id={`scan-${id}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#6f86a0" stopOpacity="0" />
              <stop offset="0.5" stopColor="#6f86a0" stopOpacity="0.55" />
              <stop offset="1" stopColor="#6f86a0" stopOpacity="0" />
            </linearGradient>
          </defs>
          <g transform="translate(30 36)">
            <ellipse cx="180" cy="196" rx="132" ry="186" fill="none" stroke="#6f86a0" strokeOpacity="0.35" strokeWidth="1" strokeDasharray="3 7" className="ed-ring" />
            <g fill="none" stroke={`url(#line-${id})`} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d={HEAD_PATH} />
              <path d={JAW_PATH} />
              {FEATURE_SEGS.map((s, i) => <path key={i} d={segPath(s)} />)}
            </g>
            <circle cx={PUPIL_L[0]} cy={PUPIL_L[1]} r="3" fill="#8f5d44" />
            <circle cx={PUPIL_R[0]} cy={PUPIL_R[1]} r="3" fill="#8f5d44" />
            {dots.map((d, i) => <circle key={i} cx={d.p[0]} cy={d.p[1]} r="1.7" fill="#b9876a" opacity="0.55" />)}
            <line x1="180" y1="20" x2="180" y2="372" stroke="#6f86a0" strokeOpacity="0.45" strokeDasharray="2 5" />
            <rect x="60" y="0" width="240" height="2.5" rx="1.25" fill={`url(#scan-${id})`} className="ed-scan" />
            {TAGS.map((t) => (
              <g key={t.label} className="ed-tag">
                <line x1={t.x} y1={t.y} x2={t.tx} y2={t.ty} stroke="#6f86a0" strokeOpacity="0.5" strokeWidth="1" />
                <circle cx={t.x} cy={t.y} r="3.2" fill="#fff" stroke="#6f86a0" strokeWidth="1.2" />
                <rect x={t.side === 'r' ? t.tx : t.tx - TAG_W} y={t.ty - 12} width={TAG_W} height="24" rx="12" fill="#ffffff" stroke="#e5d6ca" />
                <text x={t.side === 'r' ? t.tx + TAG_W / 2 : t.tx - TAG_W / 2} y={t.ty + 4} textAnchor="middle" className="ed-tag-text">{t.label}</text>
              </g>
            ))}
          </g>
        </svg>
      )}
    </figure>
  );
}

/** Retrato abstrato de linha para a escolha de comunicação. */
export function VoiceAvatar({ voice }: { voice: Voice }) {
  // fotografias editoriais da escolha de comunicação (ilustram a opção; não são fotos da pessoa nem inferem nada)
  return <img className="voice-avatar" src={VOICE_PHOTO[voice]} alt="" width={96} height={96} loading="eager" decoding="async" draggable={false} />;
}
