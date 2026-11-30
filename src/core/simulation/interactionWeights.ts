/**
 * Pesos das interações anatômicas (fonte ÚNICA). Sem importações: usado pelos operadores e pela
 * camada de interações (interactions.ts). Cada peso é a fração do efeito do operador de origem que é
 * transmitida à região relacionada. Documentação e racional: interactions.ts e docs/missao-02.
 */
export const INTERACTION_WEIGHTS = {
  /** volume malar → atenuação de sombra do sulco lacrimal/olheira (continuidade infraorbital) */
  malarToInfraorbitalShadow: 0.25,
  /** volume malar → suavização do sulco nasolabial (suporte do terço médio) */
  malarToNasolabialShadow: 0.12,
} as const;
