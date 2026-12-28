// Lista única de páginas indexáveis (src/lib/seo/pages.json) convertida em URLs.
// Quem usa: scripts/seo-sitemap.mjs (sitemap no build), tools/seo/indexnow-ping.mjs
// e o app (MARKETING_ROUTES e x-default, via o mesmo JSON).
//
// Locale padrão (pt-BR) sai SEM prefixo: é a forma que o next/link gera.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function localizedPath(locale, pagePath, defaultLocale) {
  if (locale === defaultLocale) return pagePath;
  return pagePath === '/' ? `/${locale}` : `/${locale}${pagePath}`;
}

export function localizedUrl(config, locale, pagePath) {
  return `${config.siteUrl}${localizedPath(locale, pagePath, config.defaultLocale)}`;
}

/** Uma URL por página × idioma. */
export function allIndexableUrls(config) {
  return config.pages.flatMap((page) => config.locales.map((locale) => localizedUrl(config, locale, page.path)));
}

const xmlEscape = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Sitemap completo: cada idioma é uma <url> própria, com o conjunto inteiro de
 * alternates (inclusive o auto-referente) e x-default. O hreflang precisa ser
 * recíproco, senão o Google descarta o grupo.
 */
export function buildSitemapXml(config, lastmod) {
  const blocks = [];
  for (const page of config.pages) {
    const date = lastmod[page.path]?.date;
    if (!DATE_RE.test(date ?? '')) {
      throw new Error(`lastmod inválido para ${page.path}: rode node scripts/seo-lastmod.mjs`);
    }
    const alternates = config.locales.map(
      (code) => `    <xhtml:link rel="alternate" hreflang="${code}" href="${xmlEscape(localizedUrl(config, code, page.path))}" />`
    );
    alternates.push(
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${xmlEscape(localizedUrl(config, config.xDefaultLocale, page.path))}" />`
    );
    for (const locale of config.locales) {
      blocks.push(
        ['  <url>', `    <loc>${xmlEscape(localizedUrl(config, locale, page.path))}</loc>`, `    <lastmod>${date}</lastmod>`, ...alternates, '  </url>'].join('\n')
      );
    }
  }
  const header = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!--',
    '  GERADO por frontend/scripts/seo-sitemap.mjs a partir de src/lib/seo/pages.json',
    '  e src/lib/seo/lastmod.json. Não edite à mão: mude a lista e rode o script.',
    '-->',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">'
  ];
  return `${[...header, ...blocks, '</urlset>'].join('\n')}\n`;
}
