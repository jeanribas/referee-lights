// Histórico da sala pelas telas de verdade. Precisa da API com ROOM_LOG=on;
// desligado, os testes provam que o coletor nem é baixado.
import type { BrowserContext, Page } from '@playwright/test';

import { JUDGES, adminSocket, connectedBadge, emitAck, createRoom, expect, msg, open, refButtons, test, urls, type RoomResponse } from './helpers';

type Event = [kind: number, age: number, rev?: number | null, a?: number | null, b?: number | null, c?: number | null, d?: number | null];
interface Batch { n: number; s: number; tab: number; e: Event[] }

/** Um "proxy" no WebSocket de cada página: guarda os lotes, corta e religa a rede. */
async function wire(context: BrowserContext, options: { oldServer?: boolean } = {}) {
  const batches: Array<{ page: Page | null; batch: Batch; raw: string }> = [];
  const registers: Array<Record<string, unknown>> = [];
  const answers: unknown[] = [];
  const links = new Set<{ cut: () => void }>();
  let down = false;
  let logOn = false;
  let scripts = 0;
  context.on('request', (r) => {
    if (r.url().includes('/compat/log.js')) scripts++;
  });
  // sem WebSocket o rl.js cai para o HTTP comum: a rede cortada corta os dois
  await context.route(/\/socket\.io\//, (route) => (down ? route.abort() : route.continue()));
  await context.routeWebSocket(/socket\.io/, (ws) => {
    if (down) {
      void ws.close();
      return;
    }
    const server = ws.connectToServer();
    const waiting = new Set<string>();
    const link = { cut: () => { void ws.close(); void server.close(); } };
    links.add(link);
    ws.onMessage((message) => {
      const found = /^42(\d*)(\[.*\])$/s.exec(String(message));
      if (found) {
        const [name, payload] = JSON.parse(found[2]!) as [string, never];
        if (name === 'screen:log') {
          waiting.add(found[1]!);
          batches.push({ page: null, batch: payload, raw: String(message) });
        }
        if (name === 'client:register') registers.push(payload);
      }
      server.send(message);
    });
    server.onMessage((message) => {
      let text = String(message);
      const ack = /^43(\d+)(\[.*\])$/s.exec(text);
      if (ack) {
        const [body] = JSON.parse(ack[2]!) as [{ log?: boolean }];
        if (body?.log) logOn = true;
        if (waiting.delete(ack[1]!)) answers.push(body);
        if (options.oldServer && body?.log) text = `43${ack[1]}[{"ok":true}]`;
      }
      ws.send(text);
    });
  });
  return {
    batches,
    registers,
    answers,
    events: (kind: number) => batches.flatMap((b) => b.batch.e.filter((e) => e[0] === kind)),
    logOn: () => logOn,
    scripts: () => scripts,
    cut() {
      down = true;
      for (const link of links) link.cut();
      links.clear();
    },
    restore() {
      down = false;
    }
  };
}

async function fiveScreens(context: BrowserContext, room: RoomResponse) {
  const admin = await open(context, urls.admin(room));
  const display = await open(context, urls.display(room));
  const refs: Page[] = [];
  for (const judge of JUDGES) refs.push(await open(context, urls.ref(room, judge)));
  for (const page of [admin, ...refs]) await expect(connectedBadge(page).first()).toBeVisible({ timeout: 20_000 });
  return { admin, display, refs };
}

/** Mostra a decisão (os árbitros só enviam o histórico nessa janela). */
async function decide(room: RoomResponse) {
  const admin = await adminSocket(room);
  await emitAck(admin, 'admin:clear');
  await emitAck(admin, 'admin:release');
  admin.close();
}

async function connectedRef(context: BrowserContext, room: RoomResponse) {
  const page = await open(context, urls.ref(room, 'left'));
  await expect(connectedBadge(page)).toBeVisible({ timeout: 20_000 });
  return page;
}

test('cinco telas contam a página, o que mostraram e os toques; rede cortada e religada', async ({ context, allowIssue }) => {
  allowIssue(/WebSocket|socket\.io|Failed to load resource|access control checks/);
  const net = await wire(context);
  const room = await createRoom();
  const { admin, refs } = await fiveScreens(context, room);
  if (!net.logOn()) {
    await refButtons(refs[0]!).valid.click();
    await expect(refButtons(refs[0]!).valid).toHaveClass(/ring-4/);
    expect(net.scripts()).toBe(0);
    return;
  }
  for (const register of net.registers) {
    expect(typeof register.tab).toBe('number');
    expect(typeof register.s).toBe('number');
  }
  for (const page of refs) await refButtons(page).valid.click();
  await expect.poll(() => new Set(net.events(20).map((e) => e[3])).size, { timeout: 20_000 }).toBe(3);
  // o comando do admin aparece nas cinco telas
  await admin.locator('[data-log="1"]').click();
  await expect.poll(() => new Set(net.batches.filter((b) => b.batch.e.some((e) => e[0] === 21 && e[3] !== null)).map((b) => b.batch.tab)).size, { timeout: 30_000 }).toBe(5);
  await expect.poll(() => net.events(22).filter((e) => e[3] === 40).length, { timeout: 20_000 }).toBe(3);
  await expect.poll(() => net.events(21).some((e) => e[4] === 1), { timeout: 20_000 }).toBe(true);

  net.cut();
  await expect(connectedBadge(refs[0]!)).toBeHidden({ timeout: 20_000 });
  // botão desligado sem conexão: o toque conta, e conta como desligado
  const box = (await refButtons(refs[0]!).valid.boundingBox())!;
  await refs[0]!.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  net.restore();
  await expect(connectedBadge(refs[0]!)).toBeVisible({ timeout: 20_000 });
  for (const page of refs) await expect(connectedBadge(page)).toBeVisible({ timeout: 20_000 });
  // nova decisão: é só com ela na tela que os árbitros mandam o que guardaram
  await decide(room);
  await expect.poll(() => net.events(22).filter((e) => e[3] === 40 && e[6] === 1).length, { timeout: 30_000 }).toBe(1);
  await expect.poll(() => net.events(26).filter((e) => e[3] === 0).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(5);
  for (const answer of net.answers) expect(answer).toEqual({ ok: true });
  for (const { raw, batch } of net.batches) {
    expect(raw.length).toBeLessThanOrEqual(1024);
    // tudo é número: nada de texto, PIN, link ou nome
    for (const event of batch.e) for (const value of event) expect(value === null || typeof value === 'number').toBe(true);
    for (const secret of JUDGES.map((j) => room.joinQRCodes[j].token)) expect(raw).not.toContain(secret);
  }
});

test('PIN digitado na entrada não aparece em lote nenhum', async ({ context }) => {
  const net = await wire(context);
  const room = await createRoom();
  const page = await open(context, '/admin');
  const m = msg('pt-BR').admin.roomSetup.join;
  await page.getByLabel(m.roomLabel).fill(room.roomId);
  await page.getByLabel(m.pinLabel).fill(room.adminPin);
  await page.getByRole('button', { name: m.submit }).click();
  await expect(connectedBadge(page).first()).toBeVisible({ timeout: 20_000 });
  if (!net.logOn()) return;
  await page.locator('[data-log="1"]').click();
  await expect.poll(() => net.events(30).length, { timeout: 20_000 }).toBe(1);
  expect(net.events(30)[0]![3]).toBe(2);
  for (const event of net.events(23)) expect([1, 2, 3, 4]).toContain(event[3]);
  for (const { raw } of net.batches) {
    expect(raw).not.toContain(`"${room.adminPin}"`);
    expect(raw).not.toContain(room.roomId);
  }
});

for (const [name, answer] of [
  ['fora do ar', { status: 500, body: '' }],
  ['com erro', { status: 200, contentType: 'application/javascript', body: 'throw new Error("coletor quebrado")' }],
  ['lento', null]
] as const) {
  test(`log.js ${name}: o voto funciona`, async ({ context, allowIssue }) => {
    allowIssue(/log\.js|500|coletor quebrado/);
    await context.route('**/compat/log.js*', async (route) => {
      if (answer) return route.fulfill(answer);
      await new Promise((resolve) => setTimeout(resolve, 8000));
      await route.continue().catch(() => undefined);
    });
    const room = await createRoom();
    const ref = await connectedRef(context, room);
    await refButtons(ref).valid.click();
    await expect(refButtons(ref).valid).toHaveClass(/ring-4/, { timeout: 2000 });
  });
}

test('servidor sem o histórico: nada é baixado', async ({ context }) => {
  const net = await wire(context, { oldServer: true });
  const room = await createRoom();
  const ref = await connectedRef(context, room);
  await refButtons(ref).valid.click();
  await expect(refButtons(ref).valid).toHaveClass(/ring-4/);
  await ref.waitForTimeout(1000);
  expect(net.scripts()).toBe(0);
  expect(net.batches).toHaveLength(0);
});

test('recarregar mantém a aba; aba duplicada sorteia outra', async ({ context }) => {
  const net = await wire(context);
  const room = await createRoom();
  const first = await connectedRef(context, room);
  await first.reload();
  await expect(connectedBadge(first)).toBeVisible({ timeout: 20_000 });
  const [a, b] = net.registers.map((r) => r.tab);
  expect(b).toBe(a);
  // o que o navegador faz ao duplicar: copia o sessionStorage com a marca "em uso"
  await context.addInitScript((tab) => {
    if (location.protocol.startsWith('http') && !sessionStorage.getItem('rl_tab')) {
      sessionStorage.setItem('rl_tab', String(tab));
      sessionStorage.setItem('rl_tab_held', '1');
    }
  }, a as number);
  await connectedRef(context, room);
  expect(net.registers.at(-1)!.tab).not.toBe(a);
});

test('dois ginásios no mesmo IP gravam sem recusa', async ({ context }) => {
  const net = await wire(context);
  const rooms = [await createRoom(), await createRoom()];
  const pages = [];
  for (const room of rooms) pages.push(await connectedRef(context, room));
  for (const page of pages) await refButtons(page).valid.click();
  if (!net.logOn()) return;
  for (const room of rooms) await decide(room);
  await expect.poll(() => net.events(22).length, { timeout: 30_000 }).toBe(2);
  await expect.poll(() => new Set(net.batches.map((b) => b.batch.tab)).size).toBe(2);
  for (const reply of net.answers) expect(reply).toEqual({ ok: true });
});

// o central comanda o cronômetro na decisão e o vermelho ainda muda cartão
for (const [judge, vote, sends] of [
  ['left', 'white', true],
  ['left', 'red', false],
  ['center', 'white', false]
] as const) {
  test(`HTTP, árbitro ${judge} com voto ${vote}: ${sends ? 'envia' : 'não envia'} na decisão`, async ({ context }) => {
    const net = await wire(context);
    const room = await createRoom();
    const left = await context.newPage();
    // sem WebSocket o rl.js usa o HTTP comum
    await left.addInitScript(() => Object.defineProperty(window, 'WebSocket', { value: undefined }));
    let batches = 0;
    left.on('request', (r) => {
      if (r.postData()?.includes('screen:log')) batches++;
    });
    await left.goto(urls.ref(room, judge));
    await expect(connectedBadge(left)).toBeVisible({ timeout: 20_000 });
    const others: Page[] = [];
    for (const other of JUDGES.filter((j) => j !== judge)) {
      others.push(await open(context, urls.ref(room, other)));
      await expect(connectedBadge(others.at(-1)!)).toBeVisible({ timeout: 20_000 });
    }
    // com o histórico desligado não há o que esperar
    if (!net.logOn()) return;
    // espera o coletor carregar antes da decisão
    await expect.poll(() => net.scripts()).toBeGreaterThanOrEqual(1);
    await left.waitForTimeout(1500);
    for (const page of others) await refButtons(page).valid.click();
    if (vote === 'red') await refButtons(left).card(1).click();
    else await refButtons(left).valid.click();
    await left.waitForTimeout(7500);
    if (sends) expect(batches).toBeGreaterThan(0);
    else expect(batches).toBe(0);
  });
}
