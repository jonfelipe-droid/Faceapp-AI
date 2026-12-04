/**
 * Roteiro da entrada (antes da primeira captura). A ordem é dados, não código espalhado:
 * para incluir no futuro uma etapa de plano/assinatura, basta acrescentar seu id entre 'perfil' e
 * 'consentimento' e registrar a tela em Onboarding.tsx. Nesta fase NÃO há cobrança, bloqueio nem gateway.
 */
export type OnboardingStep = 'inicio' | 'perfil' | 'consentimento';

export const ONBOARDING_FLOW: readonly OnboardingStep[] = [
  'inicio',
  'perfil',
  // (futuro) 'plano' — etapa opcional de assinatura entre a personalização e a captura
  'consentimento',
];

export function nextStep(s: OnboardingStep): OnboardingStep | null {
  const i = ONBOARDING_FLOW.indexOf(s);
  return i >= 0 && i < ONBOARDING_FLOW.length - 1 ? ONBOARDING_FLOW[i + 1] : null;
}

export function prevStep(s: OnboardingStep): OnboardingStep | null {
  const i = ONBOARDING_FLOW.indexOf(s);
  return i > 0 ? ONBOARDING_FLOW[i - 1] : null;
}
