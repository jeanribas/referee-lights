// Clarity (marcação de sala/tela/alvo, consentimento, regra de carga) e SEO
// técnico (x-default, títulos, 404, sitemap, versão no JSON-LD).
import packageJson from '../../package.json';
import { getMessages } from '../../src/lib/i18n/messages';
import { API_BASE_URL, JUDGES, adminSocket, connectedBadge, createRoom, emitAck, expect, localePath, test, urls, type RoomResponse } from './helpers';
import type { BrowserContext, Page } from '@playwright/test';

type ClarityCall = unknown[];

/** Falso do window.clarity: só anota as chamadas, em cada página aberta. */
async function fakeClarity(context: BrowserContext) {
  await context.addInitScript(() => {
    const w = window as unknown as { __clarity: unknown[][]; clarity: (...args: unknown[]) => void };
    w.__clarity = [];
    w.clarity = (...args: unknown[]) => {
      w.__clarity.push(args);
    };
  });
}

const calls = (page: Page): Promise<ClarityCall[]> =>
  page.evaluate(() => (window as unknown as { __clarity: unknown[][] }).__clarity ?? []);

const hasSet = (list: ClarityCall[], key: string, value: string) =>
  list.some((args) => args[0] === 'set' && args[1] === key && args[2] === value);

test.describe('Clarity: marcação por sala, tela e alvo', () => {
  test('sala com admin, display, legend, timer e três árbitros: cada tela marca a sala e o papel certos', async ({ context }) => {
    await fakeClarity(context);
    const room: RoomResponse = await createRoom();
    const screens: Array<{ url: string; role: string }> = [
      { url: urls.admin(room), role: 'admin' },
      { url: urls.display(room), role: 'display' },
      { url: urls.legend(room), role: 'legend' },
      { url: urls.timer(room), role: 'timer' },
      { url: urls.ref(room, 'left'), role: 'left' },
      { url: urls.ref(room, 'center'), role: 'center' },
      { url: urls.ref(room, 'right'), role: 'right' }
    ];
    for (const screen of screens) {
      const page = await context.newPage();
      await page.goto(screen.url);
      await expect
        .poll(async () => hasSet(await calls(page), 'role', screen.role), { message: `papel ${screen.role}` })
        .toBe(true);
      const list = await calls(page);
      expect(hasSet(list, 'room', room.roomId), `sala em ${screen.role}`).toBe(true);
      expect(hasSet(list, 'target', 'web'), `alvo web em ${screen.role}`).toBe(true);
      await page.close();
    }
  });

  test('consentimento: recusa manda os dois denied; aceite só analytics', async ({ context }) => {
    await fakeClarity(context);
    const page = await context.newPage();
    await page.goto('/');
    const m = getMessages('pt-BR').consent;
    await page.getByRole('button', { name: m.reject }).click();
    await expect.poll(async () => (await calls(page)).some((a) => a[0] === 'consentv2')).toBe(true);
    expect(await calls(page)).toContainEqual(['consentv2', { ad_Storage: 'denied', analytics_Storage: 'denied' }]);
    await page.close();

    // a recusa acima gravou a escolha: limpa e recarrega para a barra voltar
    const second = await context.newPage();
    await second.goto('/');
    await second.evaluate(() => window.localStorage.removeItem('aa_consent'));
    await second.goto('/');
    await second.getByRole('button', { name: m.accept }).click();
    await expect.poll(async () => (await calls(second)).some((a) => a[0] === 'consentv2' && JSON.stringify(a[1]).includes('granted'))).toBe(true);
    expect(await calls(second)).toContainEqual(['consentv2', { ad_Storage: 'denied', analytics_Storage: 'granted' }]);
    await second.close();
  });

  test('escolha gravada vale na tela de operação; sem escolha, nada é mandado', async ({ context }) => {
    await fakeClarity(context);
    const room = await createRoom();
    const page = await context.newPage();
    await page.goto(urls.admin(room));
    await expect.poll(async () => hasSet(await calls(page), 'role', 'admin')).toBe(true);
    expect((await calls(page)).filter((a) => a[0] === 'consentv2')).toEqual([]);

    await page.evaluate(() => window.localStorage.setItem('aa_consent', 'denied'));
    await page.goto(urls.display(room));
    await expect.poll(async () => (await calls(page)).some((a) => a[0] === 'consentv2')).toBe(true);
    expect(await calls(page)).toContainEqual(['consentv2', { ad_Storage: 'denied', analytics_Storage: 'denied' }]);
    await page.close();
  });

  test('fora da regra (localhost, sem falso) nada do Clarity é carregado', async ({ context }) => {
    const clarityRequests: string[] = [];
    context.on('request', (r) => {
      if (/clarity\.ms/.test(r.url())) clarityRequests.push(r.url());
    });
    const room = await createRoom();
    const page = await context.newPage();
    await page.goto('/');
    await page.goto(urls.admin(room));
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => typeof (window as unknown as { clarity?: unknown }).clarity)).toBe('undefined');
    expect(clarityRequests).toEqual([]);
    await page.close();
  });
});

test.describe('QR do árbitro com idioma da sala', () => {
  async function openQr(page: Page, screen: 'admin' | 'timer' | 'display', locale: 'en-US' | 'es-ES') {
    const m = getMessages(locale);
    if (screen === 'display') {
      await page.getByRole('button', { name: m.display.menu.toggleButton }).click();
      await page.getByRole('button', { name: m.display.menu.showQr }).click();
    } else {
      await page.getByRole('button', { name: m.admin.preview.showQr }).click();
    }
    const dialog = page.getByRole('dialog', { name: m.admin.qrMenu.ariaLabel });
    await expect(dialog.locator('[data-qr-target]')).toHaveCount(3);
    return dialog;
  }

  /** Abre o endereço numa aba nova e devolve quantas cargas houve. */
  async function openCounting(context: BrowserContext, href: string) {
    const ref = await context.newPage();
    let loads = 0;
    ref.on('load', () => {
      loads += 1;
    });
    await ref.goto(href);
    await expect(connectedBadge(ref)).toBeVisible({ timeout: 15_000 });
    await ref.waitForTimeout(1500);
    return { ref, loads: () => loads };
  }

  for (const locale of ['en-US', 'es-ES'] as const) {
    for (const screen of ['admin', 'timer', 'display'] as const) {
      test(`o QR mostrado no ${screen} de sala ${locale} leva prefixo e carrega uma vez só`, async ({ page, context }) => {
        const room = await createRoom(locale);
        await page.goto(localePath(locale, urls[screen](room)));
        const dialog = await openQr(page, screen, locale);
        const hrefs: string[] = [];
        for (const judge of JUDGES) {
          const text = (await dialog.locator(`[data-qr-target="${judge}"]`).getByText(/\/ref\//).textContent()) ?? '';
          expect(new URL(text).pathname).toBe(`/${locale}/ref/${judge}`);
          hrefs.push(text);
        }
        const { ref, loads } = await openCounting(context, hrefs[0]);
        expect(loads()).toBe(1);
        expect(new URL(ref.url()).pathname).toBe(`/${locale}/ref/left`);
      });
    }
  }

  test('link antigo, sem prefixo, em sala en-US chega ao idioma da sala e vota', async ({ context }) => {
    const room = await createRoom('en-US');
    const { ref } = await openCounting(context, urls.ref(room, 'left'));
    await expect(ref).toHaveURL(/\/en-US\/ref\/left\?/);
    await expect(ref.getByRole('button', { name: 'GOOD LIFT' })).toBeEnabled();
  });
});

test.describe('medição não segura as telas ao vivo', () => {
  test('pedido externo (e o arquivo da medição) com 8 s de atraso: árbitro, display e painel prontos no tempo normal, com a sala marcada', async ({
    context,
    baseURL
  }) => {
    await fakeClarity(context);
    const own = [new URL(baseURL ?? '').host, new URL(API_BASE_URL).host];
    await context.route(
      (url) => /^https?:$/.test(url.protocol) && (!own.includes(url.host) || url.pathname === '/compat/clarity.js'),
      async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 8000));
        await route.fulfill({ status: 204, body: '' }).catch(() => undefined);
      }
    );
    const asked: string[] = [];
    context.on('request', (r) => {
      if (r.url().includes('/compat/clarity.js')) asked.push(r.url());
    });
    const room = await createRoom();
    // tempo da sala diferente do que vem no HTML: só aparece se a tela conectou
    const admin = await adminSocket(room);
    expect(await emitAck(admin, 'timer:command', { action: 'set', seconds: 125 })).toEqual({ ok: true });
    admin.disconnect();
    for (const [screen, url, role] of [
      ['árbitro', urls.ref(room, 'left'), 'left'],
      ['display', urls.display(room), 'display'],
      ['painel', urls.admin(room), 'admin']
    ]) {
      const page = await context.newPage();
      const start = Date.now();
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      // o display não tem selo de conexão: o sinal de pronto é o estado da sala na tela
      // (o `set` já começa a contar: aceita os primeiros segundos)
      const ready = screen === 'display' ? page.getByText(/^2:0\d$/).first() : connectedBadge(page);
      await expect(ready, screen).toBeVisible({ timeout: 6000 });
      expect(Date.now() - start, `tempo até ficar pronto: ${screen}`).toBeLessThan(5000);
      await expect.poll(async () => hasSet(await calls(page), 'role', role), { message: `papel ${role}` }).toBe(true);
      expect(hasSet(await calls(page), 'room', room.roomId), `sala em ${screen}`).toBe(true);
      await page.close();
    }
    expect(asked).toEqual([]);
  });
});

test.describe('SEO técnico', () => {
  test('x-default aponta para en-US e o título da home não repete a marca', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute('href', /\/en-US$/);
    await expect(page).toHaveTitle('Referee Lights · Luzes de Arbitragem para Powerlifting IPF');
    await page.goto('/en-US');
    await expect(page).toHaveTitle('Referee Lights: free light system for IPF powerlifting meets');
    expect((await page.title()).length).toBeLessThanOrEqual(60);
  });

  test('JSON-LD traz a versão publicada do app', async ({ page }) => {
    await page.goto('/');
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(blocks.join('\n')).toContain(`"softwareVersion":"${packageJson.version}"`);
  });

  test('404 sem canonical nem hreflang, com noindex', async ({ page, allowIssue }) => {
    // o 404 de propósito gera o erro de recurso não encontrado: é o que o teste quer
    allowIssue(/pagina-que-nao-existe-xyz|status of 404/);
    const response = await page.goto('/pagina-que-nao-existe-xyz');
    expect(response?.status()).toBe(404);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    await expect(page.locator('link[rel="alternate"]')).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });

  test('timer e árbitro têm título no idioma da página', async ({ page }) => {
    const room = await createRoom('es-ES');
    await page.goto(`/es-ES/timer?roomId=${room.roomId}&pin=${room.adminPin}`);
    await expect(page).toHaveTitle(`Referee Lights · ${getMessages('es-ES').admin.timer.title}`);
    await page.goto(`/es-ES/ref/left?roomId=${room.roomId}&token=${room.joinQRCodes.left.token}`);
    await expect(page).toHaveTitle(`Referee Lights · ${getMessages('es-ES').referee.side.leftTitle}`);
    await page.goto('/es-ES/ref');
    await expect(page).toHaveTitle(`Referee Lights · ${getMessages('es-ES').referee.selectorTitle}`);
  });

  test('sitemap servido traz x-default e as três línguas', async ({ request }) => {
    const res = await request.get('/sitemap.xml');
    expect(res.status()).toBe(200);
    const xml = await res.text();
    expect(xml).toContain('hreflang="x-default" href="https://refereelights.app/en-US"');
    expect(xml).toContain('https://refereelights.app/es-ES/faq');
    expect(localePath('en-US', '/faq')).toBe('/en-US/faq');
  });
});

test.describe('barra de consentimento em 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('a barra não cobre a tela toda e cabe na largura', async ({ page }) => {
    await page.goto('/');
    const bar = page.getByRole('dialog');
    await expect(bar).toBeVisible();
    const box = await bar.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeLessThan(844 * 0.4);
    expect(box!.width).toBeLessThanOrEqual(390);
    const m = getMessages('pt-BR').consent;
    await expect(bar.getByRole('button', { name: m.accept, exact: true })).toBeVisible();
    await expect(bar.getByRole('button', { name: m.reject, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Recusar', exact: true })).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath('barra-390.png') });
  });
});
