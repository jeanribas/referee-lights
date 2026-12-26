import Link from 'next/link';
import Head from 'next/head';
import Image from 'next/image';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import { FaqList } from '@/components/FaqList';
import { FooterBadges } from '@/components/FooterBadges';
import { Seo } from '@/components/Seo';
import { GUIDE_PATHS, GUIDE_SLUGS, getGuide, getGuideUi, type GuideSlug } from '@/lib/content/guides';
import { APP_LOCALES, DEFAULT_LOCALE, type AppLocale } from '@/lib/i18n/config';
import { getMessages } from '@/lib/i18n/messages';
import { SITE_URL } from '@/lib/seo/config';

function LanguageSelector() {
  const router = useRouter();
  const current = (router.locale ?? DEFAULT_LOCALE) as AppLocale;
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
            // Mesmo critério das outras páginas públicas: o cookie grava a escolha.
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

const linkStyle = {
  color: '#cbd5e1',
  textDecoration: 'none',
  borderBottom: '1px solid #334155',
  paddingBottom: 2,
  fontWeight: 600,
} as const;

/** Título numa coluna e conteúdo na outra em tela larga; uma coluna abaixo disso. */
const ROW = 'grid gap-x-10 gap-y-4 border-t border-slate-800 py-8 lg:grid-cols-[240px_minmax(0,1fr)]';
/** Linha de texto corrido até cerca de 75 caracteres. */
const TEXT = 'max-w-[36rem]';
const HEADING = { fontSize: '1.25rem', fontWeight: 700, lineHeight: 1.3, margin: 0 } as const;

export function GuidePage({ slug }: { slug: GuideSlug }) {
  const router = useRouter();
  const locale = (router.locale ?? DEFAULT_LOCALE) as AppLocale;
  const guide = getGuide(slug, locale);
  const ui = getGuideUi(locale);
  const messages = getMessages(locale);
  const canonicalPath = GUIDE_PATHS[slug];
  const localePrefix = locale === DEFAULT_LOCALE ? '' : `/${locale}`;
  const homeUrl = `${SITE_URL}${localePrefix || '/'}`;
  const pageUrl = `${SITE_URL}${localePrefix}${canonicalPath}`;
  // a captura do guia abre a página, ao lado do título
  const image = guide.sections.find((section) => section.image)?.image;
  const otherGuides = GUIDE_SLUGS.filter((s) => s !== slug);

  return (
    <>
      <Seo
        title={`Referee Lights · ${guide.metaTitle}`}
        description={guide.metaDescription}
        canonicalPath={canonicalPath}
      />
      <Head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': 'WebPage',
                  '@id': `${pageUrl}#webpage`,
                  url: pageUrl,
                  name: guide.h1,
                  description: guide.metaDescription,
                  inLanguage: locale,
                  isPartOf: { '@type': 'WebSite', name: 'Referee Lights', url: SITE_URL },
                  breadcrumb: { '@id': `${pageUrl}#breadcrumb` },
                },
                {
                  '@type': 'BreadcrumbList',
                  '@id': `${pageUrl}#breadcrumb`,
                  itemListElement: [
                    { '@type': 'ListItem', position: 1, name: ui.home, item: homeUrl },
                    { '@type': 'ListItem', position: 2, name: guide.h1, item: pageUrl },
                  ],
                },
              ],
            }),
          }}
        />
      </Head>

      <div
        style={{
          minHeight: '100vh',
          background: '#020617',
          color: '#f1f5f9',
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
        }}
      >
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
          <div
            style={{
              maxWidth: 1000,
              margin: '0 auto',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              height: 56,
              gap: 8,
            }}
          >
            <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, textDecoration: 'none' }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                <div style={{ display: 'flex', gap: 5 }}>
                  <div style={{ width: 28, height: 28, borderRadius: 4, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                  </div>
                  <div style={{ width: 28, height: 28, borderRadius: 4, background: '#ef4444', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round"><line x1="18" x2="6" y1="6" y2="18" /><line x1="6" x2="18" y1="6" y2="18" /></svg>
                  </div>
                  <div style={{ width: 28, height: 28, borderRadius: 4, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 4, alignItems: 'baseline', fontFamily: "'Inter', sans-serif", letterSpacing: '-0.02em', textTransform: 'uppercase' as const, fontSize: '0.7rem', lineHeight: 1 }}>
                  <span style={{ fontWeight: 700, color: '#fff' }}>Referee</span>
                  <span style={{ fontWeight: 900, color: '#ef4444' }}>Lights</span>
                </div>
              </div>
            </Link>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 1, minWidth: 0 }}>
              <LanguageSelector />
              <Link
                href="/admin"
                style={{
                  background: 'linear-gradient(to right, #0ea5e9, #6366f1, #3b82f6)',
                  color: '#fff',
                  padding: '6px 14px',
                  borderRadius: 16,
                  textDecoration: 'none',
                  fontWeight: 600,
                  fontSize: '0.75rem',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {messages.home.ctaAdmin}
              </Link>
            </div>
          </div>
        </nav>

        {/* mesmo contêiner do cabeçalho: até 1000 px, com 12 px de margem */}
        <div className="px-3">
          <main data-guide-shell className="mx-auto max-w-[1000px]">
            <div className="pt-3">
              <Link href="/" style={{ color: '#94a3b8', textDecoration: 'none', fontSize: '0.8rem' }}>
                &larr; {ui.backHome}
              </Link>
            </div>

            <header className="grid gap-8 py-10 lg:grid-cols-2 lg:items-center">
              <div className="min-w-0">
                <h1 style={{ fontSize: 'clamp(1.8rem, 3.6vw, 2.4rem)', fontWeight: 800, marginBottom: 12, lineHeight: 1.15, textWrap: 'balance' }}>
                  {guide.h1}
                </h1>
                <p className="max-w-[36rem]" style={{ color: '#94a3b8', fontSize: '1.05rem', lineHeight: 1.6 }}>{guide.subtitle}</p>
              </div>
              {image ? (
                <figure className="m-0 min-w-0">
                  <Image
                    src={image.src}
                    alt={image.alt}
                    width={image.width}
                    height={image.height}
                    priority
                    unoptimized
                    style={{ width: '100%', height: 'auto', borderRadius: 12, border: '1px solid #1e293b' }}
                  />
                  {image.caption ? (
                    <figcaption style={{ color: '#94a3b8', fontSize: '0.85rem', marginTop: 8 }}>{image.caption}</figcaption>
                  ) : null}
                </figure>
              ) : null}
            </header>

            <article>
              {guide.sections.map((section) => (
                <section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`} className={ROW}>
                  <h2 id={`${section.id}-title`} style={HEADING}>
                    {section.title}
                  </h2>
                  <div className="min-w-0">
                    {section.paragraphs?.map((p) => (
                      <p key={p} className={TEXT} style={{ color: '#cbd5e1', fontSize: '1rem', lineHeight: 1.7, margin: '0 0 14px' }}>
                        {p}
                      </p>
                    ))}
                    {section.table ? (
                      <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.92rem', color: '#cbd5e1' }}>
                          <thead>
                            <tr>
                              {section.table.head.map((h) => (
                                <th
                                  key={h}
                                  scope="col"
                                  style={{ textAlign: 'left', padding: '0 12px 10px 0', borderBottom: '1px solid #334155', color: '#f1f5f9' }}
                                >
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {section.table.rows.map(([a, b]) => (
                              <tr key={a}>
                                <th scope="row" style={{ textAlign: 'left', padding: '10px 12px 10px 0', borderBottom: '1px solid #1e293b', fontWeight: 600, verticalAlign: 'top', width: '32%' }}>{a}</th>
                                <td style={{ padding: '10px 0', borderBottom: '1px solid #1e293b', verticalAlign: 'top', lineHeight: 1.6 }}>{b}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                    {section.steps ? (
                      <ol className={TEXT} style={{ listStyle: 'decimal', margin: 0, paddingLeft: 22, color: '#cbd5e1', lineHeight: 1.7 }}>
                        {section.steps.map((s) => (
                          <li key={s} style={{ marginBottom: 8 }}>{s}</li>
                        ))}
                      </ol>
                    ) : null}
                    {section.bullets ? (
                      <ul className={TEXT} style={{ listStyle: 'disc', margin: 0, paddingLeft: 22, color: '#cbd5e1', lineHeight: 1.7 }}>
                        {section.bullets.map((b) => (
                          <li key={b} style={{ marginBottom: 8 }}>{b}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </section>
              ))}
            </article>

            <section className={ROW}>
              <h2 style={HEADING}>{ui.questionsTitle}</h2>
              <div className="min-w-0">
                <FaqList items={guide.questions} />
              </div>
            </section>

            <div className={ROW}>
              <div className="lg:col-start-2">
                <Link
                  href="/admin"
                  style={{
                    background: 'linear-gradient(to right, #0ea5e9, #6366f1, #3b82f6)',
                    color: '#fff',
                    padding: '14px 32px',
                    borderRadius: 16,
                    textDecoration: 'none',
                    fontWeight: 600,
                    fontSize: '1rem',
                    display: 'inline-block',
                  }}
                >
                  {ui.cta}
                </Link>
              </div>
            </div>

            <nav aria-label={ui.relatedTitle} className={`${ROW} pb-14`}>
              <h2 style={{ ...HEADING, fontSize: '1rem', color: '#94a3b8' }}>{ui.relatedTitle}</h2>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexWrap: 'wrap', gap: '12px 24px' }}>
                {otherGuides.map((s) => (
                  <li key={s}>
                    <Link href={GUIDE_PATHS[s]} style={linkStyle}>
                      {getGuide(s, locale).navLabel}
                    </Link>
                  </li>
                ))}
                <li>
                  <Link href="/faq" style={linkStyle}>
                    {messages.faq.title}
                  </Link>
                </li>
                <li>
                  <Link href="/windows" style={linkStyle}>
                    {messages.windows.metaTitle}
                  </Link>
                </li>
              </ul>
            </nav>
          </main>
        </div>

        <footer style={{ borderTop: '1px solid #1e293b', padding: 24, textAlign: 'center' }}>
          <FooterBadges alwaysVisible />
        </footer>
      </div>
    </>
  );
}
