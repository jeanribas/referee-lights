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
  type RoomResponse
} from './helpers';

const banner = (page: Page) => page.locator('[data-connection-lost]');
const votes = (page: Page) => page.locator('[data-rl="votes"]');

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
    const text = msg(locale).referee.notices.linkChanged;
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
    // o voto de antes da troca continua no servidor; desfazer prova que este aparelho vota
    await expect(refButtons(next).valid).toHaveClass(/ring-4/);
    await refButtons(next).valid.click();
    await expect(refButtons(next).valid).not.toHaveClass(/ring-4/);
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
  ['invalid_token', notices.linkChanged],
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
