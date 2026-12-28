import Link from 'next/link';
import { useRouter } from 'next/router';
import { Fragment, useEffect, useState } from 'react';

import { getMessages } from '@/lib/i18n/messages';
import { APP_LOCALES, type AppLocale } from '@/lib/i18n/config';
import { Seo } from '@/components/Seo';

const STATEMENT_URL = 'https://privacy.microsoft.com/privacystatement';
const REPO_URL = 'https://github.com/jeanribas/referee-lights';

function LanguageSelector() {
  const router = useRouter();
  const current = (router.locale ?? 'pt-BR') as AppLocale;
  const messages = getMessages(current);
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const check = () => setCompact(window.innerWidth < 640);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  return (
    <div style={{ display: 'flex', gap: compact ? 2 : 4, background: '#0f172a', borderRadius: 8, padding: 2 }}>
      {APP_LOCALES.map((loc) => (
        <button
          key={loc}
          onClick={() => {
            // Mesmo padrão das outras páginas: o cookie mantém a escolha entre visitas.
            document.cookie = `NEXT_LOCALE=${loc}; path=/; max-age=31536000`;
            void router.push(router.asPath, undefined, { locale: loc });
          }}
          style={{
            padding: compact ? '4px 8px' : '4px 10px',
            border: 'none',
            background: loc === current ? '#1C64F2' : 'transparent',
            color: loc === current ? '#fff' : '#94a3b8',
            cursor: 'pointer',
            borderRadius: 6,
            fontSize: compact ? '0.7rem' : '0.8rem',
            fontWeight: 600,
          }}
        >
          {compact ? loc.split('-')[0].toUpperCase() : messages.common.languages[loc]}
        </button>
      ))}
    </div>
  );
}

const linkStyle = { color: '#60a5fa', textDecoration: 'underline' } as const;

export default function PrivacyPage() {
  const router = useRouter();
  const locale = (router.locale ?? 'pt-BR') as AppLocale;
  const t = getMessages(locale).privacy;

  // {statement} e {repo} viram links; o resto do texto segue como veio do dicionário.
  const parts = t.body.split(/(\{statement\}|\{repo\})/);

  return (
    <>
      <Seo title={`Referee Lights · ${t.title}`} canonicalPath="/privacy" noIndex />
      <div style={{ minHeight: '100vh', background: '#020617', color: '#f1f5f9' }}>
        <nav
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 100,
            background: 'rgba(2,6,23,0.85)',
            backdropFilter: 'blur(12px)',
            borderBottom: '1px solid #1e293b',
            padding: '0 12px',
          }}
        >
          <div style={{ maxWidth: 1000, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 56, gap: 8 }}>
            <Link href="/" style={{ color: '#fff', fontWeight: 700, textDecoration: 'none' }}>
              Referee <span style={{ color: '#ef4444', fontWeight: 900 }}>Lights</span>
            </Link>
            <LanguageSelector />
          </div>
        </nav>
        <main style={{ maxWidth: 700, margin: '0 auto', padding: '32px 24px' }}>
          <h1 style={{ fontSize: 'clamp(1.6rem, 4vw, 2.2rem)', fontWeight: 800, marginBottom: 16 }}>{t.title}</h1>
          <p style={{ color: '#94a3b8', fontSize: '1.05rem', lineHeight: 1.6 }}>
            {parts.map((part, i) => {
              if (part === '{statement}') {
                return (
                  <a key={i} href={STATEMENT_URL} target="_blank" rel="noopener noreferrer" style={linkStyle}>
                    {t.statementLabel}
                  </a>
                );
              }
              if (part === '{repo}') {
                return (
                  <a key={i} href={REPO_URL} target="_blank" rel="noopener noreferrer" style={linkStyle}>
                    {t.repoLabel}
                  </a>
                );
              }
              return <Fragment key={i}>{part}</Fragment>;
            })}
          </p>
        </main>
      </div>
    </>
  );
}
