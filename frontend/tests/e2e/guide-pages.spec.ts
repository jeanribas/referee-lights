// Páginas de guia (/powerlifting-light-system, /obs-overlay, /any-competition):
// abrem nos três idiomas, têm um H1 e título/descrição únicos e dentro do
// limite, as seções batem entre idiomas, os links internos existem, a home
// aponta para elas (no rodapé), e o texto não copia a home, a /faq
// nem a /windows (trecho de 8 palavras acima de 5% falha).
import { GUIDE_PATHS, GUIDE_SLUGS, getGuide } from '../../src/lib/content/guides';
import { LOCALES, expect, localePath, test } from './helpers';

const MAX_TITLE = 60;
const MAX_DESCRIPTION = 155;
const MAX_SHARED_SHINGLE_RATIO = 0.05;

const pageTitle = (locale: (typeof LOCALES)[number], slug: (typeof GUIDE_SLUGS)[number]) =>
  `Referee Lights · ${getGuide(slug, locale).metaTitle}`;

function shingles(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const out = new Set<string>();
  for (let i = 0; i + 8 <= words.length; i++) out.add(words.slice(i, i + 8).join(' '));
  return out;
}

async function visibleText(page: import('@playwright/test').Page): Promise<string> {
  return page.evaluate(() => {
    const clone = document.body.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('nav, footer, script, style').forEach((el) => el.remove());
    return clone.innerText;
  });
}

test.describe('páginas de guia', () => {
  test('as nove páginas abrem com 200, H1 único, título e descrição no limite e únicos', async ({ page }) => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();

    for (const locale of LOCALES) {
      for (const slug of GUIDE_SLUGS) {
        const guide = getGuide(slug, locale);
        const res = await page.goto(localePath(locale, GUIDE_PATHS[slug]));
        expect(res?.status(), `${locale} ${slug}`).toBe(200);
        await expect(page.locator('h1')).toHaveCount(1);
        await expect(page.locator('h1')).toHaveText(guide.h1);
        await expect(page.locator('html')).toHaveAttribute('lang', locale);

        const title = await page.title();
        expect(title).toBe(pageTitle(locale, slug));
        expect(title.length, `título ${locale} ${slug}`).toBeLessThanOrEqual(MAX_TITLE);
        expect(title.split('Referee Lights').length - 1, `marca repetida ${locale} ${slug}`).toBe(1);

        const description = await page.locator('meta[name="description"]').getAttribute('content');
        expect(description, `descrição ${locale} ${slug}`).toBe(guide.metaDescription);
        expect(description!.length, `descrição ${locale} ${slug}`).toBeLessThanOrEqual(MAX_DESCRIPTION);

        titles.add(title);
        descriptions.add(description!);
      }
    }

    expect(titles.size).toBe(LOCALES.length * GUIDE_SLUGS.length);
    expect(descriptions.size).toBe(LOCALES.length * GUIDE_SLUGS.length);
  });

  test('os três idiomas têm o mesmo número de seções, com título em cada uma', async ({ page }) => {
    for (const slug of GUIDE_SLUGS) {
      const counts: number[] = [];
      for (const locale of LOCALES) {
        await page.goto(localePath(locale, GUIDE_PATHS[slug]));
        const sections = page.locator('article > section');
        const headings = page.locator('article > section h2');
        const n = await sections.count();
        expect(await headings.count(), `h2 ${locale} ${slug}`).toBe(n);
        expect(n, `seções ${locale} ${slug}`).toBe(getGuide(slug, locale).sections.length);
        counts.push(n);
        for (let i = 0; i < n; i++) {
          expect((await headings.nth(i).innerText()).trim().length).toBeGreaterThan(0);
        }
      }
      expect(new Set(counts).size, `seções diferem entre idiomas em ${slug}`).toBe(1);
    }
  });

  test('cada seção tem a mesma quantidade de parágrafos, passos, itens e linhas nos três idiomas', () => {
    for (const slug of GUIDE_SLUGS) {
      const shape = (locale: (typeof LOCALES)[number]) =>
        getGuide(slug, locale).sections.map((s) => [
          s.paragraphs?.length ?? 0,
          s.steps?.length ?? 0,
          s.bullets?.length ?? 0,
          s.cards?.length ?? 0,
        ]);
      for (const locale of LOCALES) expect(shape(locale), `${slug} ${locale}`).toEqual(shape('pt-BR'));
    }
  });

  test('as capturas originais do projeto aparecem só em dois guias, com o mesmo arquivo nos três idiomas', async ({ request }) => {
    const expected: Partial<Record<(typeof GUIDE_SLUGS)[number], string>> = {
      'powerlifting-light-system': '/screenshots/admin.jpg',
      'any-competition': '/screenshots/display.jpg',
    };
    for (const slug of GUIDE_SLUGS) {
      for (const locale of LOCALES) {
        const guide = getGuide(slug, locale);
        const want = expected[slug];
        if (!want) {
          expect(guide.image, `${slug} ${locale} não tem captura`).toBeUndefined();
          continue;
        }
        expect(guide.image?.src, `${slug} ${locale}`).toBe(want);
        expect(guide.image!.alt.length).toBeGreaterThan(20);
        const res = await request.get(want);
        expect(res.status(), want).toBe(200);
        expect((await res.body()).length, want).toBeLessThanOrEqual(150 * 1024);
      }
    }
  });

  test('links internos das páginas de guia respondem 200 e a página cabe no celular', async ({ page }) => {
    for (const locale of LOCALES) {
      for (const slug of GUIDE_SLUGS) {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(localePath(locale, GUIDE_PATHS[slug]));
        const hrefs = await page
          .locator('a[href^="/"]')
          .evaluateAll((els) => [...new Set(els.map((el) => el.getAttribute('href') ?? ''))]);
        for (const href of hrefs) {
          if (!href || href.startsWith('/_next') || href.includes('#')) continue;
          const res = await page.request.get(new URL(href, page.url()).toString());
          expect(res.status(), `${locale} ${slug} -> ${href}`).toBe(200);
        }
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `rolagem lateral ${locale} ${slug}`).toBeLessThanOrEqual(0);
      }
    }
  });

  test('a home aponta para as três páginas nos três idiomas (no rodapé)', async ({ page }) => {
    for (const locale of LOCALES) {
      await page.goto(localePath(locale, '/'));
      for (const slug of GUIDE_SLUGS) {
        await expect(page.locator(`a[href$="${GUIDE_PATHS[slug]}"]`).first()).toBeAttached();
      }
    }
  });

  test('trechos de 8 palavras não repetem a home, a /faq nem a /windows (até 5%)', async ({ page }) => {
    for (const locale of LOCALES) {
      const reference = new Set<string>();
      for (const path of ['/', '/faq', '/windows']) {
        await page.goto(localePath(locale, path));
        for (const gram of shingles(await visibleText(page))) reference.add(gram);
      }
      for (const slug of GUIDE_SLUGS) {
        await page.goto(localePath(locale, GUIDE_PATHS[slug]));
        const grams = [...shingles(await visibleText(page))];
        expect(grams.length, `trechos ${locale} ${slug}`).toBeGreaterThan(0);
        const shared = grams.filter((g) => reference.has(g)).length;
        const ratio = shared / grams.length;
        expect(ratio, `trechos iguais ${locale} ${slug}: ${shared}/${grams.length}`).toBeLessThanOrEqual(MAX_SHARED_SHINGLE_RATIO);
      }
    }
  });
  test('sem estouro horizontal de 360 a 1920 px, e o conteúdo alinhado com o cabeçalho em 1440', async ({ page }) => {
    test.setTimeout(180_000);
    for (const locale of LOCALES) {
      for (const slug of GUIDE_SLUGS) {
        await page.goto(localePath(locale, GUIDE_PATHS[slug]));
        for (const width of [360, 390, 768, 1024, 1280, 1440, 1920]) {
          await page.setViewportSize({ width, height: 900 });
          await expect
            .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
              message: `estouro ${locale} ${slug} ${width}`,
            })
            .toBeLessThanOrEqual(0);
          if (width !== 1440) continue;
          const shell = (await page.locator('[data-guide-shell]').boundingBox())!;
          const logo = (await page.locator('nav a[href]').first().boundingBox())!;
          const button = (await page.locator('nav a[href$="/admin"]').first().boundingBox())!;
          expect(Math.abs(shell.x - logo.x), `esquerda ${locale} ${slug}`).toBeLessThanOrEqual(1);
          expect(Math.abs(shell.x + shell.width - (button.x + button.width)), `direita ${locale} ${slug}`).toBeLessThanOrEqual(1);
          // cada seção também, não só a linha do link de voltar
          const sections = await page.locator('article > section > div').evaluateAll((els) =>
            els.map((el) => {
              const { left, right } = el.getBoundingClientRect();
              return { left, right };
            }),
          );
          expect(sections.length, `seções ${locale} ${slug}`).toBe(getGuide(slug, locale).sections.length);
          for (const [i, { left, right }] of sections.entries()) {
            expect(Math.abs(left - shell.x), `esquerda da seção ${i} ${locale} ${slug}`).toBeLessThanOrEqual(1);
            expect(Math.abs(right - (shell.x + shell.width)), `direita da seção ${i} ${locale} ${slug}`).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });
});
