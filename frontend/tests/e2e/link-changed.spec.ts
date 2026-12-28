// Links trocados com o árbitro ligado, e voto/cartão recusado: a tela do
// árbitro precisa dizer o que houve, nunca ficar "Conectado" engolindo voto.
import type { Page } from '@playwright/test';

import {
  API_BASE_URL,
  LOCALES,
  connectedBadge,
  createRoom,
  expect,
  localePath,
  msg,
  open,
  refButtons,
  test,
  urls,
  JUDGES,
  adminSocket,
  type Judge,
  type RoomResponse
} from './helpers';

const banner = (page: Page) => page.locator('[data-connection-lost]');
const votes = (page: Page) => page.locator('[data-rl="votes"]');

/** Aviso fixo de link trocado, com a posição pelo nome que o console usa. */
function linkChanged(locale: (typeof LOCALES)[number], judge: Judge) {
  const { center, side, notices } = msg(locale).referee;
  const title = judge === 'center' ? center.title : judge === 'left' ? side.leftTitle : side.rightTitle;
  return notices.linkChanged.replace('{judge}', title);
}

async function rotate(room: RoomResponse): Promise<RoomResponse> {
  const res = await fetch(`${API_BASE_URL}/rooms/${room.roomId}/refresh-ref-tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adminPin: room.adminPin })
  });
  expect(res.status).toBe(200);
  return (await res.json()) as RoomResponse;
}

for (const locale of LOCALES) {
  test(`links trocados: aviso em até 2 s, botões desligados, QR novo volta a votar (${locale})`, async ({ context }) => {
    const text = linkChanged(locale, 'center');
    const room = await createRoom(locale);
    const oldUrl = localePath(locale, urls.ref(room, 'center'));
    const ref = await context.newPage();
    let connections = 0;
    ref.on('websocket', () => connections++);
    await ref.goto(oldUrl);
    await expect(connectedBadge(ref)).toBeVisible({ timeout: 15_000 });
    const b = refButtons(ref);
    await b.valid.click();
    await expect(b.valid).toHaveClass(/ring-4/);

    const fresh = await rotate(room);

    await expect(banner(ref)).toHaveText(text, { timeout: 2_000, useInnerText: true });
    await expect(connectedBadge(ref)).toHaveCount(0);
    await expect(ref.locator('[data-connection="disconnected"]')).toBeVisible();
    for (const btn of await ref.locator('main button').all()) await expect(btn).toBeDisabled();
    await expect(votes(ref)).toHaveClass(/opacity-30/);
    await expect(b.valid).not.toHaveClass(/ring-4/);
    // não fica reconectando com o código antigo
    await ref.waitForTimeout(3_000);
    expect(connections).toBe(1);
    await expect(banner(ref)).toHaveText(text, { useInnerText: true });

    // recarregar o link antigo: o mesmo aviso, sem "conectando" eterno
    await ref.reload();
    await expect(banner(ref)).toHaveText(text, { timeout: 5_000, useInnerText: true });
    await expect(ref.locator('[data-connection="disconnected"]')).toBeVisible();

    const next = await open(context, localePath(locale, urls.ref(fresh, 'center')));
    await expect(connectedBadge(next)).toBeVisible({ timeout: 15_000 });
    await expect(banner(next)).toHaveCount(0);
    // a troca no meio da tentativa descarta o voto de antes: vota-se de novo
    await expect(refButtons(next).valid).not.toHaveClass(/ring-4/);
    await refButtons(next).valid.click();
    await expect(refButtons(next).valid).toHaveClass(/ring-4/);
  });
}

test('toques demais (rate_limited): aviso curto que some, e o árbitro segue ligado', async ({ context }) => {
  const room = await createRoom();
  const ref = await open(context, urls.ref(room, 'left'));
  await expect(connectedBadge(ref)).toBeVisible({ timeout: 15_000 });

  await refButtons(ref).valid.evaluate((el: HTMLElement) => {
    for (let i = 0; i < 30; i++) el.click();
  });

  await expect(banner(ref)).toHaveText(msg('pt-BR').referee.notices.rateLimited, { timeout: 2_000, useInnerText: true });
  await expect(connectedBadge(ref)).toBeVisible();
  await expect(banner(ref)).toHaveCount(0, { timeout: 10_000 });
  await ref.waitForTimeout(1_100);
  await refButtons(ref).card(2).click();
  await expect(refButtons(ref).card(2)).toHaveText('✓');
});

/** Deixa o servidor real responder tudo, menos o voto/cartão: esses levam `error`. */
async function refuseVotes(page: Page, error: string) {
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      const m = /^42(\d+)\["ref:(?:vote|card)"/.exec(String(message));
      if (m) ws.send(`43${m[1]}${JSON.stringify([{ error }])}`);
      else server.send(message);
    });
  });
}

const notices = msg('pt-BR').referee.notices;
for (const [error, text] of [
  ['not_authorised', notices.notAuthorised],
  ['invalid_payload', notices.refused],
  ['codigo_que_ainda_nao_existe', notices.refused]
] as const) {
  test(`voto recusado (${error}) mostra aviso e a tela segue o servidor`, async ({ context }) => {
    const room = await createRoom();
    const ref = await context.newPage();
    await refuseVotes(ref, error);
    await ref.goto(urls.ref(room, 'left'));
    await expect(connectedBadge(ref)).toBeVisible({ timeout: 15_000 });
    await refButtons(ref).valid.click();
    await expect(banner(ref)).toHaveText(text, { timeout: 2_000, useInnerText: true });
    await expect(refButtons(ref).valid).not.toHaveClass(/ring-4/);
    await expect(connectedBadge(ref)).toBeVisible();
  });
}

// servidor antigo (não manda `ref:revoked`) e sala que sumiu: a recusa basta
for (const [error, text] of [
  ['invalid_token', linkChanged('pt-BR', 'left')],
  ['room_not_found', 'Sessão encerrada ou inexistente']
] as const) {
  test(`voto recusado (${error}) desliga o console`, async ({ context }) => {
    const room = await createRoom();
    const ref = await context.newPage();
    await refuseVotes(ref, error);
    await ref.goto(urls.ref(room, 'left'));
    await expect(connectedBadge(ref)).toBeVisible({ timeout: 15_000 });
    await refButtons(ref).card(1).click();
    await expect(banner(ref)).toHaveText(text, { timeout: 2_000, useInnerText: true });
    await expect(refButtons(ref).valid).toBeDisabled();
    await expect(connectedBadge(ref)).toHaveCount(0);
  });
}

/** Luzes reveladas numa tela (✓ branca, ✕ vermelha). */
const lights = (page: Page) => page.locator('main').getByText(/^[✓✕]$/);

test('troca com voto pendente: os votos de antes não decidem com o novo', async ({ context }) => {
  const room = await createRoom();
  const display = await open(context, urls.display(room));
  for (const judge of ['left', 'center'] as const) {
    const ref = await open(context, urls.ref(room, judge));
    await expect(connectedBadge(ref)).toBeVisible({ timeout: 15_000 });
    await refButtons(ref).valid.click();
    await expect(refButtons(ref).valid).toHaveClass(/ring-4/);
  }
  const fresh = await rotate(room);
  const refs: Page[] = [];
  for (const judge of JUDGES) {
    const ref = await open(context, urls.ref(fresh, judge));
    await expect(connectedBadge(ref)).toBeVisible({ timeout: 15_000 });
    refs.push(ref);
  }
  await refButtons(refs[2]).valid.click();
  await display.waitForTimeout(2_500);
  await expect(lights(display)).toHaveCount(0);
  await refButtons(refs[0]).valid.click();
  await refButtons(refs[1]).valid.click();
  await expect(lights(display)).toHaveCount(3, { timeout: 10_000 });
});

test('troca com decisão na tela: as três luzes ficam até a limpeza normal', async ({ context }) => {
  const room = await createRoom();
  const display = await open(context, urls.display(room));
  const legend = await open(context, urls.legend(room));
  for (const judge of JUDGES) {
    const ref = await open(context, urls.ref(room, judge));
    await expect(connectedBadge(ref)).toBeVisible({ timeout: 15_000 });
    await refButtons(ref).valid.click();
  }
  await expect(lights(display)).toHaveCount(3, { timeout: 10_000 });
  await expect(lights(legend)).toHaveCount(3, { timeout: 10_000 });
  await rotate(room);
  await display.waitForTimeout(3_000);
  await expect(lights(display)).toHaveCount(3);
  await expect(lights(legend)).toHaveCount(3);
  await expect(lights(display)).toHaveCount(0, { timeout: 12_000 });
});

/**
 * Rede do árbitro sob controle: `cut` engole as mensagens sem fechar a conexão;
 * `hold`/`release` segura e depois entrega tudo em ordem, como o TCP; `answers`
 * limita quantas respostas a comandos ainda passam; `delay` atrasa as do
 * servidor; `drop` fecha e perde o que estava retido.
 */
async function controlledNetwork(page: Page) {
  let held: Array<() => void> | null = null;
  const net = {
    cut: false,
    delay: 0,
    answers: Infinity,
    hold: () => {
      held = [];
    },
    release: () => {
      const queue = held ?? [];
      held = null;
      for (const deliver of queue) deliver();
    },
    drop: async () => {}
  };
  const pass = (deliver: () => void) => {
    if (net.cut) return;
    if (held) held.push(deliver);
    else deliver();
  };
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => pass(() => server.send(message)));
    server.onMessage((message) => {
      // "43…" é a resposta a um comando (as do registro também)
      if (String(message).startsWith('43') && net.answers-- <= 0) return;
      pass(() => {
        if (net.delay) setTimeout(() => ws.send(message), net.delay);
        else ws.send(message);
      });
    });
    net.drop = async () => {
      held = null;
      await server.close();
      await ws.close();
    };
  });
  return net;
}

async function openWithNetwork(page: Page) {
  const room = await createRoom();
  const net = await controlledNetwork(page);
  await page.goto(urls.ref(room, 'center'));
  await expect(connectedBadge(page)).toBeVisible({ timeout: 15_000 });
  return net;
}

test.describe('rede muda', () => {
  for (const locale of LOCALES) {
    test(`sem resposta em 3 s o árbitro é avisado; some quando a resposta volta (${locale})`, async ({ page }) => {
      const room = await createRoom(locale);
      const net = await controlledNetwork(page);
      await page.goto(localePath(locale, urls.ref(room, 'left')));
      await expect(connectedBadge(page)).toBeVisible({ timeout: 15_000 });

      net.cut = true;
      await refButtons(page).valid.click();
      await page.waitForTimeout(2_000);
      await expect(banner(page)).toHaveCount(0);
      await expect(banner(page)).toHaveText(msg(locale).referee.notices.noResponse, { timeout: 2_500, useInnerText: true });
      // fica na tela enquanto não houver resposta
      await page.waitForTimeout(6_000);
      await expect(banner(page)).toBeVisible();

      net.cut = false;
      await refButtons(page).valid.click();
      await expect(banner(page)).toHaveCount(0, { timeout: 2_000 });
    });
  }

  test('rede lenta (1,5 s de ida e volta) não gera aviso', async ({ page }) => {
    const net = await openWithNetwork(page);
    net.delay = 1_500;
    await refButtons(page).card(1).click();
    await page.waitForTimeout(4_000);
    await expect(banner(page)).toHaveCount(0);
    await expect(refButtons(page).card(1)).toHaveText('✓');
  });

  test('comando do cronômetro sem resposta avisa; a reconexão limpa o aviso', async ({ page }) => {
    const net = await openWithNetwork(page);
    net.cut = true;
    await page.getByRole('button', { name: msg('pt-BR').referee.center.start }).click();
    await expect(banner(page)).toHaveText(msg('pt-BR').referee.notices.noResponse, { timeout: 4_500, useInnerText: true });
    net.cut = false;
    await net.drop();
    await expect(banner(page)).toHaveCount(0, { timeout: 10_000 });
    await expect(connectedBadge(page)).toBeVisible();
  });

  test('conexão que caiu mostra só o "Sem conexão"', async ({ page, allowIssue }) => {
    allowIssue(/socket\.io|ERR_FAILED|Failed to load resource/);
    const net = await openWithNetwork(page);
    net.cut = true;
    await refButtons(page).valid.click();
    await page.routeWebSocket(/\/socket\.io\//, (ws) => void ws.close());
    // sem o caminho reserva por HTTP
    await page.route(/\/socket\.io\//, (route) => route.abort());
    await net.drop();
    // o RL.lost reconta os 2 s a cada tentativa que falha: aparece quando o atraso entre elas passa disso
    await expect(banner(page)).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(3_000);
    await expect(banner(page)).toContainText('Sem conexão com o servidor');
  });
});

/** Console lateral esquerdo com a rede controlada e o estado visto pelo admin. */
async function openWatched(page: Page) {
  const room = await createRoom();
  const net = await controlledNetwork(page);
  await page.goto(urls.ref(room, 'left'));
  await expect(connectedBadge(page)).toBeVisible({ timeout: 15_000 });
  const admin = await adminSocket(room);
  const seen = { votes: null as string | null, cards: [] as number[], phase: 'idle' };
  admin.on('state:update', (s: { votes: { left: string | null }; cards: { left: number[] }; phase: string }) => {
    seen.votes = s.votes.left;
    seen.cards = s.cards.left;
    seen.phase = s.phase;
  });
  return { room, net, admin, seen };
}

test.describe('cartão com a rede parada', () => {
  test('tocar de novo no mesmo cartão não o desliga quando a rede volta', async ({ page, context }) => {
    const { room, net, admin, seen } = await openWatched(page);
    const card = refButtons(page).card(1);

    net.hold();
    await card.click();
    await expect(banner(page)).toHaveText(msg('pt-BR').referee.notices.noResponse, { timeout: 4_500, useInnerText: true });
    await card.click();
    net.release();

    await expect(card).toHaveText('✓');
    await expect(banner(page)).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(seen).toMatchObject({ votes: 'red', cards: [1] });

    for (const judge of ['center', 'right'] as const) {
      const ref = await open(context, urls.ref(room, judge));
      await expect(connectedBadge(ref)).toBeVisible({ timeout: 15_000 });
      await refButtons(ref).valid.click();
    }
    await expect.poll(() => seen.phase).toBe('revealed');
    expect(seen.cards).toEqual([1]);
    admin.disconnect();
  });

  test('outro cartão segue livre; com a resposta a trava solta', async ({ page }) => {
    const { net, admin, seen } = await openWatched(page);
    const b = refButtons(page);
    net.hold();
    await b.card(1).click();
    await b.card(2).click();
    await b.card(2).click();
    net.release();
    await expect.poll(() => seen.cards).toEqual([1, 2]);
    await expect(b.card(1)).toHaveText('✓');
    await b.card(1).click();
    await expect.poll(() => seen.cards).toEqual([2]);
    admin.disconnect();
  });

  test('GOOD LIFT segue livre e, depois dele, o mesmo cartão vale de novo', async ({ page }) => {
    const { net, admin, seen } = await openWatched(page);
    const b = refButtons(page);
    net.hold();
    await b.card(1).click();
    await b.valid.click();
    await b.card(1).click();
    net.release();
    await expect(b.card(1)).toHaveText('✓');
    await expect.poll(() => seen).toMatchObject({ votes: 'red', cards: [1] });
    admin.disconnect();
  });

  test('queda e reconexão soltam a trava', async ({ page }) => {
    const { net, admin, seen } = await openWatched(page);
    const card = refButtons(page).card(1);
    net.hold();
    await card.click();
    await net.drop();
    await expect(connectedBadge(page)).toHaveCount(0);
    await expect(connectedBadge(page)).toBeVisible({ timeout: 10_000 });
    await expect(card).toHaveText('1');
    await card.click();
    await expect(card).toHaveText('✓');
    await expect.poll(() => seen.cards).toEqual([1]);
    admin.disconnect();
  });

  test('a resposta de um comando não encerra a espera do seguinte', async ({ page }) => {
    const { net, admin } = await openWatched(page);
    // o cartão manda voto e cartão: só a resposta do voto passa
    net.answers = 1;
    await refButtons(page).card(1).click();
    await expect(banner(page)).toHaveText(msg('pt-BR').referee.notices.noResponse, { timeout: 4_500, useInnerText: true });
    admin.disconnect();
  });
});

for (const locale of LOCALES) {
  test(`aviso de link trocado cabe em 320 px em até três linhas (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    for (const judge of JUDGES) {
      const room = await createRoom(locale);
      await page.goto(localePath(locale, `/ref/${judge}?roomId=${room.roomId}&token=antigo`));
      await expect(banner(page)).toHaveText(linkChanged(locale, judge), { timeout: 10_000, useInnerText: true });
      const lines = await page
        .locator('#rl-lost-text')
        .evaluate((el) => Math.round(el.getClientRects().length));
      expect(lines, judge).toBeLessThanOrEqual(3);
    }
  });
}

test('aviso sem texto (página e scripts de versões diferentes) não aparece', async ({ context }) => {
  const room = await createRoom();
  const ref = await open(context, urls.ref(room, 'left'));
  await expect(connectedBadge(ref)).toBeVisible({ timeout: 15_000 });
  await ref.evaluate(() => {
    const rl = (window as unknown as { RL: { notice: (text?: string) => void } }).RL;
    rl.notice(undefined);
    rl.notice('');
  });
  await expect(banner(ref)).toHaveCount(0);
});
