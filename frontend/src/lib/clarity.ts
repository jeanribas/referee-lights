/**
 * Ponte para o Clarity nas telas React. A regra de carga, a marcação e o
 * consentimento estão em public/compat/clarity.js (carregado no _document);
 * aqui só se chama essa API. Sem o script (bloqueado, localhost, teste sem
 * falso), tudo vira no-op.
 */

export type ClarityConsent = 'granted' | 'denied';

interface ClarityApi {
  tag: (roomId: string, role: string) => void;
  consent: (choice: ClarityConsent) => void;
}

declare global {
  interface Window {
    RLClarity?: ClarityApi;
  }
}

const ROOM_PAGES = ['admin', 'display', 'legend', 'timer'] as const;

/** Nome da tela pelo caminho: legend e timer conectam como display no socket. */
export function pageRole(pathname: string, socketRole: string): string {
  const parts = pathname.split('/').filter(Boolean);
  const segs = parts[0] && /^[a-z]{2}-[A-Z]{2}$/.test(parts[0]) ? parts.slice(1) : parts;
  if (segs[0] === 'ref' && segs[1]) return segs[1];
  const found = ROOM_PAGES.find((page) => page === segs[0]);
  return found ?? socketRole;
}

/** Marca sala, tela e alvo da gravação depois do client:register aceito. */
export function tagClaritySession(roomId: string, socketRole: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.RLClarity?.tag(roomId, pageRole(window.location.pathname, socketRole));
  } catch {
    // marcação nunca quebra a tela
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
