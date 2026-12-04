/**
 * Ilustração da POSIÇÃO ESPERADA em cada vista da captura guiada (SVG de linha, sem imagens).
 * Desenhada em visão ESPELHADA — como a pessoa se vê na câmera frontal: girar para a própria direita
 * leva o nariz para a direita da tela. O cabelo varia só conforme a preferência de comunicação
 * (feminino/masculino/neutro) — referência visual, nunca critério de análise.
 */
import { useId } from 'react';
import type { ViewId } from '../../core/types';
import type { Voice } from '../../app/voice';

/** giro em graus na visão espelhada: + = nariz para a direita da tela */
const YAW: Record<ViewId, number> = { frontal: 0, obliqueLeft: 45, obliqueRight: -45, profileLeft: 90, profileRight: -90 };

function hairPath(voice: Voice | null, cx: number, s: number): string | null {
  // s = sen(giro): o volume do cabelo acompanha a cabeça
  const l = cx - 58 + s * 6, r = cx + 58 + s * 6;
  if (voice === 'feminino') return `M${l} 112 C${l - 4} 60 ${cx - 30} 36 ${cx} 36 C${cx + 30} 36 ${r + 4} 60 ${r} 112 C${r + 2} 150 ${r + 8} 178 ${r + 14} 198 L${l - 14} 198 C${l - 8} 178 ${l - 2} 150 ${l} 112 Z`;
  if (voice === 'masculino') return `M${l + 3} 100 C${l} 58 ${cx - 28} 38 ${cx} 38 C${cx + 28} 38 ${r} 58 ${r - 3} 100 C${r - 10} 76 ${cx + 20} 64 ${cx} 64 C${cx - 20} 64 ${l + 10} 76 ${l + 3} 100 Z`;
  return `M${l + 2} 120 C${l - 2} 62 ${cx - 30} 38 ${cx} 38 C${cx + 30} 38 ${r + 2} 62 ${r - 2} 120 C${r - 8} 92 ${cx + 26} 70 ${cx} 70 C${cx - 26} 70 ${l + 8} 92 ${l + 2} 120 Z`;
}

function FaceTurned({ yaw, voice, line }: { yaw: number; voice: Voice | null; line: string }) {
  const t = (yaw * Math.PI) / 180;
  const s = Math.sin(t), c = Math.cos(t);
  const cx = 100 + s * 4, rx = 52 - Math.abs(s) * 4;
  const feat = (off: number) => ({ x: 100 + 46 * Math.sin(t + off), k: Math.max(0, Math.cos(t + off)) });
  const eyes = [feat(-0.62), feat(0.62)];
  const ear = (sign: number) => ({ x: 100 + sign * 52 * c - s * 2, k: Math.abs(sign * c) });
  const hair = hairPath(voice, cx, s);
  return (
    <g fill="none" stroke={line} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {hair && <path d={hair} fill="rgba(var(--accent-rgb), 0.16)" stroke="none" />}
      <path d="M82 178 L78 204 M118 178 L122 204" />
      <path d="M30 236 C40 214 60 206 78 204 M170 236 C160 214 140 206 122 204" />
      {Math.abs(yaw) < 30 && <><ellipse cx={ear(-1).x} cy="114" rx="6" ry="12" /><ellipse cx={ear(1).x} cy="114" rx="6" ry="12" /></>}
      <ellipse cx={cx} cy="112" rx={rx} ry="68" fill="var(--panel)" />
      {eyes.map((e, i) => e.k > 0.3 && (
        <g key={i}>
          <ellipse cx={e.x} cy="106" rx={9 * e.k} ry="4" />
          <circle cx={e.x + s * 1.5} cy="106" r="1.8" fill={line} stroke="none" />
          <path d={`M${e.x - 11 * e.k} 94 Q${e.x} ${88} ${e.x + 11 * e.k} 94`} />
        </g>
      ))}
      {Math.abs(yaw) >= 30 && <ellipse cx={cx - Math.sign(s) * (rx - 5)} cy="114" rx="6" ry="12" fill="var(--panel)" />}
      {Math.abs(yaw) < 5 ? (
        <path d="M97 104 C96 120 93 131 92 137 C96 143 104 143 108 137 C107 131 104 120 103 104" />
      ) : (
        <path d={`M${100 + 30 * s} 102 L${100 + 54 * s} 138 L${100 + 42 * s} 146`} />
      )}
      <path d={`M${100 + 44 * s - 11 * c} 160 Q${100 + 44 * s} ${165} ${100 + 44 * s + 11 * c} 160`} />
    </g>
  );
}

function Profile({ dir, voice, line }: { dir: 1 | -1; voice: Voice | null; line: string }) {
  const X = (x: number) => (dir === 1 ? x : 200 - x);
  const p = (pts: [number, number][]) => pts.map(([x, y]) => `${X(x)} ${y}`).join(' ');
  const head = `M${X(98)} 44 C${p([[128, 42], [144, 62], [144, 88]])} C${p([[144, 96], [141, 100], [142, 104]])} C${p([[146, 114], [154, 124], [158, 132]])} C${p([[152, 136], [146, 138], [144, 140]])} C${p([[148, 146], [146, 150], [143, 152]])} C${p([[147, 156], [146, 162], [142, 164]])} C${p([[142, 172], [140, 180], [132, 184]])} C${p([[118, 186], [104, 180], [96, 172]])} C${p([[70, 172], [52, 150], [50, 116]])} C${p([[48, 70], [68, 44], [98, 44]])} Z`;
  const hair =
    voice === 'feminino' ? `M${X(100)} 40 C${p([[64, 40], [40, 70], [42, 120]])} C${p([[44, 160], [50, 190], [60, 206]])} L${X(104)} 206 C${p([[90, 180], [72, 150], [74, 110]])} Z`
      : voice === 'masculino' ? `M${X(100)} 40 C${p([[70, 40], [48, 62], [50, 104]])} C${p([[60, 92], [72, 70], [106, 62]])} C${p([[124, 58], [136, 60], [140, 70]])} C${p([[136, 52], [120, 40], [100, 40]])} Z`
        : `M${X(100)} 40 C${p([[66, 40], [44, 66], [46, 118]])} C${p([[50, 140], [58, 152], [66, 158]])} C${p([[64, 120], [76, 80], [112, 64]])} C${p([[128, 58], [138, 62], [142, 72]])} C${p([[136, 50], [120, 40], [100, 40]])} Z`;
  return (
    <g fill="none" stroke={line} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={hair} fill="rgba(var(--accent-rgb), 0.16)" stroke="none" />
      <path d={`M${X(84)} 178 L${X(82)} 206 M${X(116)} 182 L${X(122)} 206`} />
      <path d={`M${X(26)} 236 C${p([[40, 214], [62, 206], [82, 206]])} M${X(176)} 236 C${p([[164, 214], [142, 206], [122, 206]])}`} />
      <path d={head} fill="var(--panel)" />
      <ellipse cx={X(86)} cy="112" rx="7" ry="13" />
      <path d={`M${X(128)} 104 L${X(136)} 104`} />
      <path d={`M${X(124)} 92 Q${X(132)} 88 ${X(140)} 92`} />
    </g>
  );
}

export function CaptureGuideArt({ view, voice }: { view: ViewId; voice: Voice | null }) {
  const id = useId().replace(/:/g, '');
  const yaw = YAW[view];
  const line = `url(#cg-${id})`;
  const arrowDir = Math.sign(yaw);
  return (
    <svg viewBox="0 0 200 240" className="capture-guide" role="img" aria-label={`Posição esperada: ${view === 'frontal' ? 'de frente para a câmera' : Math.abs(yaw) === 45 ? 'rosto girado cerca de 45°' : 'de perfil, 90°'}, expressão neutra`}>
      <defs>
        <linearGradient id={`cg-${id}`} gradientUnits="userSpaceOnUse" x1="60" y1="20" x2="130" y2="240">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--accent-2)" />
        </linearGradient>
      </defs>
      <ellipse cx="100" cy="112" rx="74" ry="96" fill="none" stroke="var(--info)" strokeOpacity="0.55" strokeWidth="1.4" strokeDasharray="5 6" className="cg-oval" />
      {Math.abs(yaw) === 90 ? <Profile dir={yaw > 0 ? 1 : -1} voice={voice} line={line} /> : <FaceTurned yaw={yaw} voice={voice} line={line} />}
      {arrowDir !== 0 && (
        <g fill="none" stroke="var(--info)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="cg-arrow">
          <path d={arrowDir > 0 ? 'M70 22 Q100 10 130 22' : 'M130 22 Q100 10 70 22'} />
          <path d={arrowDir > 0 ? 'M122 14 L130 22 L120 27' : 'M78 14 L70 22 L80 27'} />
        </g>
      )}
    </svg>
  );
}
