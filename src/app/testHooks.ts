/**
 * Ganchos de teste — carregados SOMENTE com ?testhooks=1 na URL. Manipulam apenas o estado local
 * (nenhum dado sai do dispositivo). Permitem criar casos de controle conhecidos (ex.: queixo retraído)
 * a partir de uma foto real para testar a interface do motor de harmonização.
 */
import { analyzeView } from '../core/analysis/analyzeView';
import { deformFrontalized3D, makeViewGeom, toViewOrientation } from '../core/simulation/deformation';
import type { SimParams } from '../core/simulation/operators';
import { imageDataOf } from './imageIO';
import { useApp } from './store';

export function installTestHooks() {
  const w = window as unknown as { __faceform: Record<string, unknown> };
  w.__faceform.debug = {
    modifyFrontal(params: SimParams) {
      const s = useApp.getState();
      const e = s.captures.frontal;
      if (!e?.detection || !e.analysis.rotation) throw new Error('sem captura frontal detectada');
      const g = makeViewGeom(e.detection.landmarks, e.analysis.rotation, e.analysis.frontalized ?? undefined);
      const lm = toViewOrientation(deformFrontalized3D(params, g), g);
      const detection = { ...e.detection, landmarks: lm, uncertainty: null };
      const analysis = analyzeView({ detection, image: imageDataOf(e.canvas), targetView: 'frontal' });
      s.setCapture({ ...e, id: `${e.id}-mod`, detection, analysis });
    },
  };
}
