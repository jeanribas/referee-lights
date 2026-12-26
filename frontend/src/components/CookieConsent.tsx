import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import { clarityConsent } from '@/lib/clarity';
import { getMessages } from '@/lib/i18n/messages';
import type { AppLocale } from '@/lib/i18n/config';

/**
 * Barra de consentimento própria, trilíngue.
 *
 * O script de terceiros (`/_a/s.js`) traz um banner de fallback com texto
 * fixo em português, sem atributo de idioma. Num site trilíngue isso não serve, então `_app.tsx` passa
 * data-banner="0" e a barra passa a ser esta.
 *
 * O estado continua sendo do script: gravamos pela API pública
 * `window.aa("consent", ...)` e lemos a mesma chave que ele lê, para que quem
 * já escolheu não veja a barra de novo. Nada de duplicar a regra de decisão.
 */

const CONSENT_KEY = 'aa_consent';

declare global {
  interface Window {
    aa?: (cmd: string, a?: unknown, b?: unknown) => void;
  }
}

function storedConsent(): string | null {
  try {
    return window.localStorage.getItem(CONSENT_KEY);
  } catch {
    // Safari em modo privado lança ao tocar em localStorage. Sem leitura não há
    // como saber se já houve escolha; não mostrar a barra é o lado seguro.
    return 'unavailable';
  }
}

export function CookieConsent() {
  const router = useRouter();
  const locale = (router.locale ?? 'pt-BR') as AppLocale;
  const messages = getMessages(locale).consent;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Só depois da montagem: o estado de consentimento é por navegador, então
    // renderizar no servidor daria divergência de hidratação.
    if (storedConsent() === null) setVisible(true);
  }, []);

  if (!visible) return null;

  const decide = (choice: 'granted' | 'denied') => {
    // O script pode ainda não ter carregado (strategy="afterInteractive").
    // Nesse caso grava direto na mesma chave: quando ele subir, lê e respeita.
    if (typeof window.aa === 'function') window.aa('consent', choice);
    else {
      try {
        window.localStorage.setItem(CONSENT_KEY, choice);
      } catch {
        /* modo privado: a escolha vale só para esta sessão */
      }
    }
    // Clarity: aceite libera só a análise; recusa nega os dois (consentv2)
    clarityConsent(choice);
    setVisible(false);
  };

  const focusRing =
    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8ab8ff]';

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[9999] px-3 pb-3 sm:px-6 sm:pb-6">
      <div
        role="dialog"
        aria-label={messages.ariaLabel}
        className="pointer-events-auto mx-auto flex max-w-4xl flex-col gap-4 rounded-2xl border border-white/10 bg-[#111318] p-4 text-[#f7f8fa] shadow-2xl shadow-black/40 sm:flex-row sm:items-center sm:gap-5 sm:p-5"
      >
        <div className="flex min-w-0 flex-1 items-start gap-4">
          <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-[#8ab8ff] sm:flex">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5" />
              <path d="M8.5 8.5v.01" />
              <path d="M16 15.5v.01" />
              <path d="M12 12v.01" />
              <path d="M11 17v.01" />
              <path d="M7 14v.01" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-base font-semibold leading-snug text-white">{messages.title}</p>
            <p className="mt-1 text-sm leading-relaxed text-[#c3c9d4]">{messages.text}</p>
          </div>
        </div>
        <div className="flex w-full shrink-0 gap-2 sm:w-auto">
          <button
            type="button"
            onClick={() => decide('denied')}
            className={`min-h-[44px] flex-1 rounded-lg border border-white/35 px-4 text-sm font-semibold text-[#f7f8fa] hover:bg-white/10 sm:flex-none ${focusRing}`}
          >
            {messages.reject}
          </button>
          <button
            type="button"
            onClick={() => decide('granted')}
            className={`min-h-[44px] flex-1 rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-[#1857d8] sm:flex-none ${focusRing}`}
          >
            {messages.accept}
          </button>
        </div>
      </div>
    </div>
  );
}
