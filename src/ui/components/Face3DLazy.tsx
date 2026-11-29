/** Carrega o visualizador 3D (Three.js) sob demanda — reduz o pacote inicial. */
import { lazy, Suspense, type ComponentProps } from 'react';

const Face3DImpl = lazy(() => import('./Face3D').then((m) => ({ default: m.Face3D })));

export function Face3D(props: ComponentProps<typeof Face3DImpl>) {
  return (
    <Suspense fallback={<div className="notice">Carregando visualização 3D…</div>}>
      <Face3DImpl {...props} />
    </Suspense>
  );
}
