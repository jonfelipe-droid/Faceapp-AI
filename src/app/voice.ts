/**
 * Preferência de COMUNICAÇÃO (como o app fala com a pessoa): feminino, masculino ou neutro/diverso.
 *
 * Serve EXCLUSIVAMENTE para linguagem e ilustrações. Nunca é inferida da foto, não é orientação sexual,
 * não identifica ninguém e NÃO entra em nenhum cálculo: nenhum módulo de src/core importa este arquivo
 * (verificado em tests/unit/voice.test.ts). Fica só neste aparelho e é apagada em "Excluir todos os meus dados".
 */
export type Voice = 'feminino' | 'masculino' | 'neutro';

export const VOICE_LABEL: Record<Voice, string> = {
  feminino: 'Feminino',
  masculino: 'Masculino',
  neutro: 'Neutro / diverso',
};

const KEY = 'faceform.voice.v1';

export function readVoice(): Voice | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'feminino' || v === 'masculino' || v === 'neutro' ? v : null;
  } catch {
    return null;
  }
}

export function writeVoice(v: Voice) {
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* navegação privada: vale só nesta sessão */
  }
}

export function clearVoice() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** Escolhe a forma do texto conforme a preferência (sem preferência = neutra). */
export function voiceText(v: Voice | null, forms: { f: string; m: string; n: string }): string {
  return v === 'feminino' ? forms.f : v === 'masculino' ? forms.m : forms.n;
}
