/**
 * Controle deslizante estável para telas de toque.
 *
 * Princípios (causa original dos "saltos" no celular — ver docs/missao-02):
 *  - O polegar segue o dedo usando ESTADO LOCAL durante o arrasto: não depende de o restante da tela
 *    (RBF, render, tabelas) terminar de recalcular.
 *  - A prévia visual é atualizada no máximo UMA vez por quadro (requestAnimationFrame): eventos extras
 *    entre quadros são coalescidos.
 *  - O registro no histórico acontece só ao FINAL do gesto (soltar o dedo/mouse, soltar a tecla ou
 *    perder o foco), nunca a cada evento.
 *  - Teclado preservado: o elemento é um <input type="range"> nativo (setas, Home/End, PageUp/Down).
 *  - `touch-action: pan-y`: gestos horizontais pertencem ao controle; rolagem vertical continua livre.
 *  - Memoizado: só re-renderiza quando seus próprios valores mudam.
 */
import { memo, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';

interface Props {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** atualização contínua da prévia (no máximo 1 por quadro) */
  onLive: (v: number) => void;
  /** fim do gesto: registrar no histórico */
  onCommit: () => void;
  format: (v: number) => string;
  testId: string;
  hint?: string;
}

function RangeControlImpl({ id, label, value, min, max, step, onLive, onCommit, format, testId, hint }: Props) {
  const [draft, setDraft] = useState<number | null>(null);
  const draftRef = useRef<number | null>(null);
  const raf = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const live = useRef(onLive);
  const commit = useRef(onCommit);
  live.current = onLive;
  commit.current = onCommit;

  const flush = useCallback(() => {
    if (raf.current) {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    }
    if (draftRef.current !== null) live.current(draftRef.current);
  }, []);

  const end = useCallback(() => {
    if (draftRef.current === null) return;
    flush();
    commit.current();
    draftRef.current = null;
    setDraft(null);
  }, [flush]);

  const onInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = Number(e.target.value);
    draftRef.current = v;
    setDraft(v);
    if (!raf.current) {
      raf.current = requestAnimationFrame(() => {
        raf.current = 0;
        if (draftRef.current !== null) live.current(draftRef.current);
      });
    }
  };

  // o evento nativo "change" marca o fim do gesto em todos os navegadores (inclusive o toque no iOS)
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.addEventListener('change', end);
    return () => el.removeEventListener('change', end);
  }, [end]);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const shown = draft ?? value;
  const pct = ((shown - min) / (max - min)) * 100;
  return (
    <div className="slider-row">
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{format(shown)}</output>
      <input
        ref={input}
        id={id}
        className="range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={shown}
        style={{ '--p': `${pct}%` } as CSSProperties}
        onChange={onInput}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onKeyUp={end}
        onBlur={end}
        data-testid={testId}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      {hint && (
        <span id={`${id}-hint`} className="tiny muted" style={{ gridColumn: '1 / -1' }}>
          {hint}
        </span>
      )}
    </div>
  );
}

export const RangeControl = memo(RangeControlImpl);
