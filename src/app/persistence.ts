/**
 * Persistência opcional (consentimento separado). Fotos e análises são cifradas (AES-GCM) no
 * IndexedDB deste dispositivo. Sem consentimento, nada é gravado: tudo some ao fechar a página.
 */
import { analyzeView } from '../core/analysis/analyzeView';
import type { ManualPoint } from '../core/analysis/measurements';
import { deleteSecure, getSecure, getSecureBytes, listSecure, putSecure, putSecureBytes, wipeAll } from '../core/privacy/secureStore';
import type { FaceDetection, ViewId } from '../core/types';
import { blobToCanvas, canvasToBlob, imageDataOf } from './imageIO';
import { manualProfileAnalysis, type CaptureEntry, type CaptureSource } from './pipeline';
import type { Scenario } from './store';

const FLAG = 'faceform.persist';

export function persistenceEnabled(): boolean {
  try {
    return localStorage.getItem(FLAG) === '1';
  } catch {
    return false;
  }
}

export function setPersistenceFlag(on: boolean) {
  try {
    if (on) localStorage.setItem(FLAG, '1');
    else localStorage.removeItem(FLAG);
  } catch {
    /* navegação privada: sem persistência */
  }
}

interface StoredCapture {
  id: string;
  view: ViewId;
  source: CaptureSource;
  createdAt: number;
  manualPoints: Partial<Record<string, ManualPoint>>;
  detection: (Omit<FaceDetection, 'landmarks' | 'uncertainty'> & { landmarks: number[]; uncertainty: number[] | null }) | null;
}

export async function saveCapture(e: CaptureEntry): Promise<void> {
  const blob = await canvasToBlob(e.canvas, 'image/jpeg', 0.93);
  await putSecureBytes(`img:${e.view}`, new Uint8Array(await blob.arrayBuffer()));
  const meta: StoredCapture = {
    id: e.id,
    view: e.view,
    source: e.source,
    createdAt: e.createdAt,
    manualPoints: e.manualPoints,
    detection: e.detection
      ? { ...e.detection, landmarks: Array.from(e.detection.landmarks), uncertainty: e.detection.uncertainty ? Array.from(e.detection.uncertainty) : null }
      : null,
  };
  await putSecure(`cap:${e.view}`, meta);
}

export async function deleteCapture(v: ViewId): Promise<void> {
  await deleteSecure(`img:${v}`);
  await deleteSecure(`cap:${v}`);
}

export async function saveScenarios(s: Scenario[]): Promise<void> {
  await putSecure('scenarios', s);
}

export async function restoreSession(): Promise<{ captures: CaptureEntry[]; scenarios: Scenario[] }> {
  const keys = await listSecure();
  const captures: CaptureEntry[] = [];
  for (const k of keys.filter((x) => x.startsWith('cap:'))) {
    const meta = await getSecure<StoredCapture>(k);
    const bytes = await getSecureBytes(`img:${k.slice(4)}`);
    if (!meta || !bytes) continue;
    const canvas = await blobToCanvas(new Blob([bytes as BlobPart], { type: 'image/jpeg' }));
    if (!meta.detection) {
      captures.push({ id: meta.id, view: meta.view, source: meta.source, canvas, detection: null, analysis: manualProfileAnalysis(meta.view, meta.manualPoints), manualPoints: meta.manualPoints, createdAt: meta.createdAt });
      continue;
    }
    const detection: FaceDetection = {
      ...meta.detection,
      landmarks: new Float64Array(meta.detection.landmarks),
      uncertainty: meta.detection.uncertainty ? new Float64Array(meta.detection.uncertainty) : null,
    };
    const analysis = analyzeView({ detection, image: imageDataOf(canvas), targetView: meta.view, manualPoints: meta.manualPoints });
    captures.push({ id: meta.id, view: meta.view, source: meta.source, canvas, detection, analysis, manualPoints: meta.manualPoints, createdAt: meta.createdAt });
  }
  const scenarios = (await getSecure<Scenario[]>('scenarios')) ?? [];
  return { captures, scenarios };
}

export async function wipeEverything(): Promise<void> {
  setPersistenceFlag(false);
  await wipeAll();
}
