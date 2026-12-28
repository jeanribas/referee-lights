/**
 * Consentimento do Clarity nas telas React. A regra de carga está em
 * public/compat/clarity.js (embutido pelo _document); a marcação de sala e tela
 * está em lib/session-tags.ts. Sem o script (localhost, pacote, teste sem
 * falso), a chamada vira no-op.
 */

export type ClarityConsent = 'granted' | 'denied';

interface ClarityApi {
  consent: (choice: ClarityConsent) => void;
}

declare global {
  interface Window {
    RLClarity?: ClarityApi;
  }
}

/** Escolha do banner de consentimento vai para o Clarity (consentv2). */
export function clarityConsent(choice: ClarityConsent): void {
  try {
    window.RLClarity?.consent(choice);
  } catch {
    // consentimento nunca quebra a tela
  }
}
