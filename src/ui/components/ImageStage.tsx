/**
 * Palco de imagem com zoom (roda/pinça/botões), arrasto e toque. O desenho é feito por callback em
 * coordenadas da imagem; o palco cuida da transformação tela↔imagem e da densidade de pixels.
 */
import { useCallback, useEffect, useImperativeHandle, useRef, type ReactNode, type Ref } from 'react';
import type { Vec2 } from '../../core/types';
import { IconExpand, IconMinus, IconPlus } from './Icons';

export interface StageView {
  scale: number;
  tx: number;
  ty: number;
  cssW: number;
  cssH: number;
  dpr: number;
}

export interface StageHandle {
  redraw(): void;
  reset(): void;
  toImage(clientX: number, clientY: number): Vec2;
}

interface Props {
  imgW: number;
  imgH: number;
  draw: (g: CanvasRenderingContext2D, v: StageView) => void;
  /** toque/clique (sem arrasto) em coordenadas da imagem */
  onTap?: (p: Vec2, v: StageView) => void;
  /** arrasto customizado; retorne true no 'start' para capturar (em vez de mover a imagem) */
  onDrag?: (p: Vec2, phase: 'start' | 'move' | 'end', v: StageView) => boolean | void;
  children?: ReactNode;
  testId?: string;
  ariaLabel?: string;
  stageRef?: Ref<StageHandle>;
  aspect?: string;
  /** retângulo [x0, y0, x1, y1] (px da imagem) enquadrado ao abrir/reenquadrar — ex.: o rosto */
  focus?: [number, number, number, number] | null;
  /**
   * Em telas de toque, um dedo sobre a imagem NÃO ampliada rola a página (touch-action: pan-y) em vez de
   * agarrar a imagem; a pinça segue sendo da imagem, e o arrasto só move a imagem quando há zoom.
   * Não usar quando o palco tem arrasto próprio (marcação de pontos, divisão antes/depois).
   */
  pageScroll?: boolean;
}

export function ImageStage({ imgW, imgH, draw, onTap, onDrag, children, testId, ariaLabel, stageRef, aspect, focus, pageScroll }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const view = useRef<StageView>({ scale: 1, tx: 0, ty: 0, cssW: 1, cssH: 1, dpr: 1 });
  const fitted = useRef(false);
  const fitScale = useRef(1);
  const isZoomed = () => view.current.scale > fitScale.current * 1.04;
  /** touch-action dinâmico: com zoom a imagem recebe todos os gestos; sem zoom a página rola */
  const syncTouchAction = () => {
    const w = wrap.current;
    if (w) w.style.touchAction = pageScroll && !isZoomed() ? 'pan-y' : 'none';
  };
  const raf = useRef(0);
  const drawRef = useRef(draw);
  drawRef.current = draw;

  const paint = useCallback(() => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const c = cv.current;
      if (!c) return;
      const g = c.getContext('2d')!;
      const v = view.current;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
      g.setTransform(v.dpr * v.scale, 0, 0, v.dpr * v.scale, v.dpr * v.tx, v.dpr * v.ty);
      g.imageSmoothingQuality = 'high';
      drawRef.current(g, v);
      // transformação exposta (verificação de alinhamento em testes; sem dados pessoais)
      const w = wrap.current;
      if (w) {
        w.dataset.scale = String(v.scale);
        w.dataset.tx = String(v.tx);
        w.dataset.ty = String(v.ty);
      }
    });
  }, []);

  const focusKey = focus ? focus.map((n) => Math.round(n)).join(',') : '';
  const fit = useCallback(() => {
    const v = view.current;
    const full = Math.min(v.cssW / imgW, v.cssH / imgH);
    if (focus) {
      const [x0, y0, x1, y1] = focus;
      const s = Math.max(full, Math.min(v.cssW / (x1 - x0), v.cssH / (y1 - y0)));
      v.scale = s;
      v.tx = v.cssW / 2 - ((x0 + x1) / 2) * s;
      v.ty = v.cssH / 2 - ((y0 + y1) / 2) * s;
    } else {
      v.scale = full;
      v.tx = (v.cssW - imgW * full) / 2;
      v.ty = (v.cssH - imgH * full) / 2;
    }
    fitted.current = true;
    fitScale.current = v.scale;
    syncTouchAction();
    paint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imgW, imgH, paint, focusKey, pageScroll]);

  useEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const v = view.current;
      v.dpr = Math.min(2.5, window.devicePixelRatio || 1);
      v.cssW = Math.max(1, r.width);
      v.cssH = Math.max(1, r.height);
      cv.current!.width = Math.round(v.cssW * v.dpr);
      cv.current!.height = Math.round(v.cssH * v.dpr);
      fit();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  useEffect(() => {
    fitted.current = false;
    fit();
  }, [imgW, imgH, fit]);

  useEffect(() => {
    paint();
  });

  const toImage = useCallback((clientX: number, clientY: number): Vec2 => {
    const r = wrap.current!.getBoundingClientRect();
    const v = view.current;
    return { x: (clientX - r.left - v.tx) / v.scale, y: (clientY - r.top - v.ty) / v.scale };
  }, []);

  useImperativeHandle(stageRef, () => ({ redraw: paint, reset: fit, toImage }), [paint, fit, toImage]);

  const zoomAt = (k: number, sx: number, sy: number) => {
    const v = view.current;
    const min = Math.min(v.cssW / imgW, v.cssH / imgH) * 0.8;
    const ns = Math.max(min, Math.min(v.scale * k, min * 16));
    const kk = ns / v.scale;
    v.tx = sx - (sx - v.tx) * kk;
    v.ty = sy - (sy - v.ty) * kk;
    v.scale = ns;
    syncTouchAction();
    paint();
  };
  // Roda do mouse = zoom da foto, sem rolar a página junto. O onWheel do React é passivo (não pode
  // cancelar a rolagem), por isso o ouvinte é nativo com passive:false. Mesmo cálculo de zoom de antes.
  const zoomRef = useRef(zoomAt);
  zoomRef.current = zoomAt;
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomRef.current(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // ponteiros: arrasto, pinça e toque
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; custom: boolean; startDist: number; startScale: number; last: { x: number; y: number } } | null>(null);

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size === 1) {
      const p = toImage(e.clientX, e.clientY);
      const custom = !!onDrag?.(p, 'start', view.current);
      gesture.current = { moved: false, custom, startDist: 0, startScale: view.current.scale, last: { x: e.clientX, y: e.clientY } };
    } else if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()];
      gesture.current = { moved: true, custom: false, startDist: Math.hypot(a.x - b.x, a.y - b.y), startScale: view.current.scale, last: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!ptrs.current.has(e.pointerId) || !gesture.current) return;
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const gst = gesture.current;
    const r = wrap.current!.getBoundingClientRect();
    if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const k = (gst.startScale * (d / (gst.startDist || d))) / view.current.scale;
      zoomAt(k, c.x - r.left, c.y - r.top);
      view.current.tx += c.x - gst.last.x;
      view.current.ty += c.y - gst.last.y;
      gst.last = c;
      paint();
      return;
    }
    const dx = e.clientX - gst.last.x, dy = e.clientY - gst.last.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) gst.moved = true;
    gst.last = { x: e.clientX, y: e.clientY };
    if (gst.custom) {
      onDrag?.(toImage(e.clientX, e.clientY), 'move', view.current);
      paint();
      return;
    }
    // sem zoom (modo pageScroll) um dedo não move a imagem: o gesto é da rolagem da página
    if (gst.moved && (!pageScroll || isZoomed())) {
      view.current.tx += dx;
      view.current.ty += dy;
      paint();
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const gst = gesture.current;
    ptrs.current.delete(e.pointerId);
    if (ptrs.current.size > 0) return;
    if (gst?.custom) onDrag?.(toImage(e.clientX, e.clientY), 'end', view.current);
    else if (gst && !gst.moved) onTap?.(toImage(e.clientX, e.clientY), view.current);
    gesture.current = null;
  };

  return (
    <div
      ref={wrap}
      className="stage"
      style={aspect ? { aspectRatio: aspect } : undefined}
      data-testid={testId}
      aria-label={ariaLabel}
      role="group"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={fit}
    >
      <canvas ref={cv} />
      {children}
      <div className="tools no-print">
        <button className="btn icon sm" aria-label="Ampliar" onClick={() => zoomAt(1.3, view.current.cssW / 2, view.current.cssH / 2)} onPointerDown={(e) => e.stopPropagation()}>
          <IconPlus />
        </button>
        <button className="btn icon sm" aria-label="Reduzir" onClick={() => zoomAt(1 / 1.3, view.current.cssW / 2, view.current.cssH / 2)} onPointerDown={(e) => e.stopPropagation()}>
          <IconMinus />
        </button>
        <button className="btn icon sm" aria-label="Enquadrar" onClick={fit} onPointerDown={(e) => e.stopPropagation()}>
          <IconExpand />
        </button>
      </div>
    </div>
  );
}
