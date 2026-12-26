import Link from 'next/link';
import Head from 'next/head';
import Image from 'next/image';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import { FaqList } from '@/components/FaqList';
import { FooterBadges } from '@/components/FooterBadges';
import { Seo } from '@/components/Seo';
import { GUIDE_PATHS, GUIDE_SLUGS, getGuide, getGuideUi, type GuideSection, type GuideSlug } from '@/lib/content/guides';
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

const H2 = { fontSize: 'clamp(1.4rem, 3vw, 2rem)', fontWeight: 700, textAlign: 'center', textWrap: 'balance' } as const;
const CARD = { background: '#0f172a', border: '1px solid #1e293b', borderRadius: 12, padding: 24 } as const;
const CARD_TEXT = { color: '#cbd5e1', fontSize: '0.9rem', lineHeight: 1.6 } as const;
const SHELL = { maxWidth: 1000, margin: '0 auto' } as const;
const GRID_BULLETS = 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))';
const RELATED_LINK = { color: '#cbd5e1', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', minHeight: 24 } as const;

function gridOf(min: number) {
  return { display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))`, gap: 16 } as const;
}

function SectionBody({ section }: { section: GuideSection }) {
  const paragraphs = section.paragraphs ?? [];
  const hasStructure = Boolean(section.steps || section.bullets || section.cards);

  if (hasStructure) {
    return (
      <>
        {paragraphs.length > 0 ? (
          <div style={{ display: 'grid', gap: 12, maxWidth: 480, margin: '0 auto 40px' }}>
            {paragraphs.map((p) => (
              <p key={p} style={{ color: '#94a3b8', textAlign: 'center', textWrap: 'balance', margin: 0 }}>{p}</p>
            ))}
          </div>
        ) : null}
        {section.steps ? (
          <ol style={{ listStyle: 'none', margin: 0, padding: 0, ...gridOf(420) }}>
            {section.steps.map((step, i) => {
              const lastFull = section.steps?.length === i + 1 && i % 2 === 0;
              return (
                <li
                  key={step}
                  style={{ ...CARD, display: 'flex', gap: 16, alignItems: 'flex-start', ...(lastFull ? { gridColumn: '1 / -1' } : {}) }}
                >
                  <span
                    style={{
                      minWidth: 40,
                      height: 40,
                      borderRadius: '50%',
                      background: 'linear-gradient(135deg, #0ea5e9, #6366f1)',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 700,
                      fontSize: '1rem',
                      flexShrink: 0,
                    }}
                  >
                    {i + 1}
                  </span>
                  <span style={CARD_TEXT}>{step}</span>
                </li>
              );
            })}
          </ol>
        ) : null}
        {section.bullets ? (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: GRID_BULLETS, gap: '12px 40px' }}>
            {section.bullets.map((b) => (
              <li key={b} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', ...CARD_TEXT }}>
                <span aria-hidden="true" style={{ color: '#22c55e', fontWeight: 700, fontSize: '1rem', flexShrink: 0 }}>&#10003;</span>
                {b}
              </li>
            ))}
          </ul>
        ) : null}
        {section.cards ? (
          <dl style={{ margin: 0, ...gridOf(section.cards.length === 4 ? 420 : 280) }}>
            {section.cards.map(([term, desc]) => (
              <div key={term} style={CARD}>
                <dt style={{ fontWeight: 600, marginBottom: 4 }}>{term}</dt>
                <dd style={{ color: '#94a3b8', fontSize: '0.9rem', lineHeight: 1.6, margin: 0 }}>{desc}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </>
    );
  }

  if (paragraphs.length === 1) {
    return (
      <p style={{ color: '#94a3b8', fontSize: '1rem', lineHeight: 1.7, maxWidth: 640, margin: '0 auto', textAlign: 'center' }}>
        {paragraphs[0]}
      </p>
    );
  }

  return (
    <div style={gridOf(280)}>
      {paragraphs.map((p) => (
        <div key={p} style={CARD}>
          <p style={{ ...CARD_TEXT, margin: 0 }}>{p}</p>
        </div>
      ))}
    </div>
  );
}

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
  const image = guide.image;
  const otherGuides = GUIDE_SLUGS.filter((s) => s !== slug);
  const questionsIndex = guide.sections.length;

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

        <main>
          {/* Back link */}
          <div style={{ padding: '12px 24px 0' }}>
            <div data-guide-shell style={SHELL}>
              <Link href="/" style={{ color: '#94a3b8', textDecoration: 'none', fontSize: '0.8rem' }}>
                &larr; {messages.faq.backHome}
              </Link>
            </div>
          </div>

          {/* Header */}
          <section style={{ padding: '40px 24px 32px', textAlign: 'center' }}>
            <div style={{ maxWidth: 700, margin: '0 auto' }}>
              <h1 style={{ fontSize: 'clamp(1.8rem, 4vw, 2.5rem)', fontWeight: 800, marginBottom: 12, textWrap: 'balance' }}>
                {guide.h1}
              </h1>
              <p style={{ color: '#94a3b8', fontSize: '1.05rem', maxWidth: 560, margin: '0 auto', textWrap: 'balance' }}>
                {guide.subtitle}
              </p>
            </div>
          </section>

          {image ? (
            <section style={{ padding: '0 24px' }}>
              <div style={SHELL}>
                <Image
                  src={image.src}
                  alt={image.alt}
                  width={image.width}
                  height={image.height}
                  priority
                  unoptimized
                  style={{ width: '100%', height: 'auto', borderRadius: 12, border: '1px solid #1e293b' }}
                />
              </div>
            </section>
          ) : null}

          <article>
            {guide.sections.map((section, i) => {
              const headingId = `${section.id}-title`;
              const paragraphs = section.paragraphs ?? [];
              const hasStructure = Boolean(section.steps || section.bullets || section.cards);
              const titleMargin = hasStructure ? (paragraphs.length > 0 ? 12 : 40) : paragraphs.length === 1 ? 16 : 40;
              return (
                <section
                  key={section.id}
                  id={section.id}
                  aria-labelledby={headingId}
                  style={{ padding: '48px 24px', background: i % 2 === 1 ? '#0a0f1a' : undefined }}
                >
                  <div style={SHELL}>
                    <h2 id={headingId} style={{ ...H2, marginBottom: titleMargin }}>
                      {section.title}
                    </h2>
                    <SectionBody section={section} />
                  </div>
                </section>
              );
            })}
          </article>

          <section
            aria-labelledby="questions-title"
            style={{ padding: '48px 24px', background: questionsIndex % 2 === 1 ? '#0a0f1a' : undefined }}
          >
            <div style={{ maxWidth: 720, margin: '0 auto' }}>
              <h2 id="questions-title" style={{ ...H2, marginBottom: 40 }}>{ui.questionsTitle}</h2>
              <FaqList items={guide.questions} />
            </div>
          </section>

          <section style={{ padding: '48px 24px 24px', textAlign: 'center' }}>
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
          </section>

          <nav aria-label={ui.relatedTitle} style={{ padding: '0 24px 64px' }}>
            <div
              style={{
                ...SHELL,
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'center',
                alignItems: 'center',
                gap: '4px 20px',
                color: '#94a3b8',
                fontSize: '0.85rem',
              }}
            >
              <span>{ui.relatedTitle}:</span>
              {otherGuides.map((s) => (
                <Link key={s} href={GUIDE_PATHS[s]} style={RELATED_LINK}>
                  {getGuide(s, locale).navLabel}
                </Link>
              ))}
              <Link href="/faq" style={RELATED_LINK}>
                {messages.faq.title}
              </Link>
              <Link href="/windows" style={RELATED_LINK}>
                {messages.windows.metaTitle}
              </Link>
            </div>
          </nav>
        </main>

        <footer style={{ borderTop: '1px solid #1e293b', padding: 24, textAlign: 'center' }}>
          <FooterBadges alwaysVisible />
        </footer>
      </div>
    </>
  );
}
