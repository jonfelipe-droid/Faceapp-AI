/**
 * Visualização 3D da malha facial (Three.js). A profundidade é INFERIDA pelo modelo a partir da foto —
 * útil para entender volumes e comparar ângulos, mas é uma estimativa (rotulada como tal).
 */
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { FACE_TRIANGLES } from '../../core/landmarks/canonicalMesh';
import type { LandmarkArray } from '../../core/types';

interface Props {
  canvas: HTMLCanvasElement;
  /** landmarks originais (para UV) */
  landmarks: LandmarkArray;
  /** landmarks frontalizados (geometria) — opcionalmente já deformados pela simulação */
  geometry: LandmarkArray;
  height?: number;
}

export function Face3D({ canvas, landmarks, geometry, height = 420 }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<{ renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; mesh: THREE.Mesh; wire: THREE.LineSegments; pivot: THREE.Group; render: () => void } | null>(null);
  const [wire, setWire] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const rot = useRef({ yaw: 0, pitch: 0, dist: 3.2 });

  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    } catch (e) {
      setErr('WebGL indisponível neste navegador — visualização 3D desativada.');
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(1.5, 1.2, 2.5);
    scene.add(key);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.BufferGeometry();
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(FACE_TRIANGLES), 1));
    const uv = new Float32Array(468 * 2);
    for (let i = 0; i < 468; i++) {
      uv[i * 2] = landmarks[i * 3] / canvas.width;
      uv[i * 2 + 1] = 1 - landmarks[i * 3 + 1] / canvas.height;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(468 * 3), 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0, side: THREE.DoubleSide }));
    const wireMat = new THREE.LineBasicMaterial({ color: 0xc9a96e, transparent: true, opacity: 0.45 });
    const wireObj = new THREE.LineSegments(new THREE.WireframeGeometry(geo), wireMat);
    wireObj.visible = false;
    const pivot = new THREE.Group();
    pivot.add(mesh, wireObj);
    scene.add(pivot);
    const render = () => {
      const r = el.getBoundingClientRect();
      renderer.setSize(r.width, r.height, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      camera.aspect = r.width / Math.max(1, r.height);
      camera.updateProjectionMatrix();
      const { yaw, pitch, dist } = rot.current;
      pivot.rotation.set(pitch, yaw, 0, 'YXZ');
      camera.position.set(0, 0, dist);
      camera.lookAt(0, 0, 0);
      renderer.render(scene, camera);
    };
    ctx.current = { renderer, scene, camera, mesh, wire: wireObj, pivot, render };
    const ro = new ResizeObserver(render);
    ro.observe(el);
    return () => {
      ro.disconnect();
      geo.dispose();
      tex.dispose();
      (mesh.material as THREE.Material).dispose();
      wireMat.dispose();
      wireObj.geometry.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      ctx.current = null;
    };
  }, [canvas, landmarks]);

  // atualiza a geometria (normalizada: centro na origem, DIP ≈ 0,62 unidades)
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < 468; i++) {
      cx += geometry[i * 3] / 468;
      cy += geometry[i * 3 + 1] / 468;
      cz += geometry[i * 3 + 2] / 468;
    }
    const ipd = Math.hypot(geometry[468 * 3] - geometry[473 * 3], geometry[468 * 3 + 1] - geometry[473 * 3 + 1]) || 100;
    const k = 0.62 / ipd;
    const pos = c.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < 468; i++) pos.setXYZ(i, (geometry[i * 3] - cx) * k, -(geometry[i * 3 + 1] - cy) * k, -(geometry[i * 3 + 2] - cz) * k);
    pos.needsUpdate = true;
    c.mesh.geometry.computeVertexNormals();
    c.wire.geometry.dispose();
    c.wire.geometry = new THREE.WireframeGeometry(c.mesh.geometry);
    c.render();
  }, [geometry]);

  useEffect(() => {
    if (!ctx.current) return;
    ctx.current.wire.visible = wire;
    ctx.current.render();
  }, [wire]);

  const setView = (yawDeg: number) => {
    rot.current.yaw = (yawDeg * Math.PI) / 180;
    rot.current.pitch = 0;
    ctx.current?.render();
  };
  const drag = useRef<{ x: number; y: number } | null>(null);
  // aproximar/afastar com a roda sem rolar a página (ouvinte nativo não passivo; mesmo passo de antes)
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      rot.current.dist = Math.max(1.6, Math.min(6, rot.current.dist * (e.deltaY > 0 ? 1.08 : 0.92)));
      ctx.current?.render();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [err]);

  if (err) return <div className="notice">{err}</div>;
  return (
    <div className="stack" data-testid="face-3d">
      <div
        ref={host}
        className="stage"
        style={{ aspectRatio: 'auto', height, cursor: 'grab' }}
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture?.(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          rot.current.yaw += (e.clientX - drag.current.x) * 0.01;
          rot.current.pitch = Math.max(-0.8, Math.min(0.8, rot.current.pitch + (e.clientY - drag.current.y) * 0.01));
          drag.current = { x: e.clientX, y: e.clientY };
          ctx.current?.render();
        }}
        onPointerUp={() => (drag.current = null)}
      />
      <div className="row">
        <div className="seg" role="group" aria-label="Ângulo da visualização 3D">
          <button aria-pressed={false} onClick={() => setView(0)}>Frontal</button>
          {/* rotação +Y mostra o lado DIREITO da pessoa (convenção calibrada em tests/unit/capture.test.ts) */}
          <button aria-pressed={false} onClick={() => setView(45)}>45° lado dir.</button>
          <button aria-pressed={false} onClick={() => setView(90)}>Perfil dir.</button>
          <button aria-pressed={false} onClick={() => setView(-45)}>45° lado esq.</button>
          <button aria-pressed={false} onClick={() => setView(-90)}>Perfil esq.</button>
        </div>
        <label className="toggle small">
          <input type="checkbox" checked={wire} onChange={(e) => setWire(e.target.checked)} /> Malha
        </label>
      </div>
      <p className="tiny muted" style={{ margin: 0 }}>
        Profundidade estimada pelo modelo a partir da foto (não é escaneamento 3D). Arraste para girar.
      </p>
    </div>
  );
}
