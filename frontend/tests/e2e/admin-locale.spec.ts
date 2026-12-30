import { expect, test } from '@playwright/test';
import { createRoom, urls } from './helpers';

/*
 * /admin sem prefixo de idioma usa o idioma do navegador (en/es) quando não há
 * cookie NEXT_LOCALE. O redirect é do middleware, antes da página: a sala só
 * é criada depois da troca de idioma. Os casos de request testam o redirect;
 * o caso de navegador usa a API de salas (E2E_API_URL).
 */

const ADMIN = '/admin';

test.describe('/admin escolhe o idioma antes da página', () => {
  test('inglês sem cookie vai para /en-US/admin mantendo a query', async ({ request }) => {
    const res = await request.get(`${ADMIN}?x=1&y=2`, {
      headers: { 'accept-language': 'en-US,en;q=0.9' },
      maxRedirects: 0
    });
    expect(res.status()).toBe(307);
    const location = new URL(res.headers()['location'] ?? '', res.url());
    expect(location.pathname).toBe('/en-US/admin');
    expect(location.searchParams.get('x')).toBe('1');
    expect(location.searchParams.get('y')).toBe('2');
  });

  test('espanhol sem cookie vai para /es-ES/admin', async ({ request }) => {
    const res = await request.get(ADMIN, {
      headers: { 'accept-language': 'es-ES,es;q=0.9' },
      maxRedirects: 0
    });
    expect(res.status()).toBe(307);
    expect(new URL(res.headers()['location'] ?? '', res.url()).pathname).toBe('/es-ES/admin');
  });

  test('português ou idioma sem cobertura fica em /admin', async ({ request }) => {
    for (const acceptLanguage of ['pt-BR,en;q=0.8', 'fr-FR,en;q=0.5']) {
      const res = await request.get(ADMIN, { headers: { 'accept-language': acceptLanguage }, maxRedirects: 0 });
      expect(res.status(), acceptLanguage).toBe(200);
    }
  });

  test('quem já escolheu (cookie NEXT_LOCALE) não muda', async ({ request }) => {
    const res = await request.get(ADMIN, {
      headers: { 'accept-language': 'en-US', cookie: 'NEXT_LOCALE=pt-BR' },
      maxRedirects: 0
    });
    expect(res.status()).toBe(200);
  });

  test('/en-US/admin e /es-ES/admin não voltam a redirecionar (sem loop)', async ({ request }) => {
    for (const path of ['/en-US/admin', '/es-ES/admin']) {
      const res = await request.get(path, { headers: { 'accept-language': 'en-US' }, maxRedirects: 0 });
      expect(res.status(), path).toBe(200);
    }
  });

  test('sem cabeçalho de idioma fica em /admin', async ({ request }) => {
    const res = await request.get(ADMIN, { maxRedirects: 0 });
    expect(res.status()).toBe(200);
  });

  test('sala já criada (roomId na query) em inglês sem cookie responde 200', async ({ request }) => {
    const res = await request.get(`${ADMIN}?roomId=ABC123&pin=1234`, {
      headers: { 'accept-language': 'en-US' },
      maxRedirects: 0
    });
    expect(res.status()).toBe(200);
  });
});

test('sala pt, navegador en-US, cookie que não grava: sem laço', async ({ browser }) => {
  const room = await createRoom('pt-BR');
  const context = await browser.newContext({ locale: 'en-US' });
  await context.addInitScript(() => Object.defineProperty(document, 'cookie', { get: () => '', set: () => undefined }));
  const page = await context.newPage();
  let access = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith(`/rooms/${room.roomId}/access`)) access += 1;
  });
  await page.goto(urls.admin(room));
  await page.waitForTimeout(4000);
  expect(access).toBe(1);
  await expect(page.locator('[data-connection="connected"]').first()).toBeVisible();
  await context.close();
});
