// Coletor do histórico da sala (compat-src/log.js, servido em /compat/log.js) num navegador de mentira,
// com relógio controlado: limites do lote, silêncio depois do toque, reenvio.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { test } from 'node:test';
import vm from 'node:vm';
import { parse } from 'acorn';

const source = readFileSync(new URL('../../public/compat/log.js', import.meta.url), 'utf8');

function page({ path = '/admin', pointer = true, raf = true, storage = true, ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 12_4 like Mac OS X)' } = {}) {
  let time = 0;
  const timers = [];
  const listeners = {};
  const nodes = { '[data-log-win]': [], '[data-log-field]': [] };
  const listen = (name, fn) => (listeners[name] ??= []).push(fn);
  const store = () => {
    const data = new Map();
    return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
  };
  const document = { hidden: false, addEventListener: listen, querySelectorAll: (q) => nodes[q] };
  const window = {
    document,
    navigator: { userAgent: ua },
    location: { pathname: path },
    innerWidth: 400,
    innerHeight: 800,
    performance: { now: () => time },
    addEventListener: listen,
    setTimeout: (fn, ms) => timers.push({ fn, at: time + ms }),
    clearTimeout() {},
    setInterval: (fn, ms) => timers.push({ fn, at: time + ms, every: ms })
  };
  if (pointer) window.PointerEvent = function () {};
  if (raf) window.requestAnimationFrame = (fn) => window.setTimeout(fn, 16);
  if (storage) Object.assign(window, { localStorage: store(), sessionStorage: store() });
  let asleep = 0;
  vm.runInNewContext(source, { window, document, Date: class { getTime() { return 1_000_000 + time + asleep; } } });

  const sent = [];
  let reply = () => ({ ok: true });
  let online = true;
  const host = {
    room: 'ABCD', tab: 9, up: true, rev: null, phase: null, buffered: 0, pendingVote: false,
    link() { return host.buffered; },
    busy() { return host.pendingVote; },
    send(batch, done) {
      if (!online) return false;
      sent.push({ at: time, batch: structuredClone(batch), done });
      const response = reply(batch);
      if (response) window.setTimeout(() => done(response), 40);
      return true;
    }
  };

  function advance(ms) {
    const end = time + ms;
    for (;;) {
      const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      time = next.at;
      if (next.every) next.at += next.every;
      else timers.splice(timers.indexOf(next), 1);
      next.fn();
    }
    time = end;
  }

  const button = (code, disabled = false) => ({ disabled, getAttribute: (n) => (n === 'data-log' ? String(code) : null), parentNode: null });
  const fire = (name, event = {}) => (listeners[name] ?? []).forEach((fn) => fn({ type: name, ...event }));
  return {
    window, document, sent, host, nodes, advance, fire, listeners,
    attach: () => window.RLLog.attach(host),
    tap: (target = button(40)) => fire(pointer ? 'pointerdown' : 'touchstart', { target, clientX: 100, clientY: 600 }),
    button,
    reply: (fn) => (reply = fn),
    link(up) {
      online = up;
      window.RLLog.status(up);
    },
    events: () => sent.flatMap((s) => s.batch.e),
    time: () => time,
    sleep: (ms) => (asleep += ms),
    wall: () => 1_000_000 + time + asleep
  };
}

test('lote nunca passa de 1 KB e tudo acaba entregue', () => {
  const p = page();
  p.attach();
  for (let i = 0; i < 300; i++) p.tap();
  p.advance(120_000);
  assert.ok(p.sent.length > 3);
  for (const { batch } of p.sent) {
    assert.ok(`42999["screen:log",${JSON.stringify(batch)}]`.length <= 1024, `${JSON.stringify(batch).length}`);
    assert.ok(batch.e.length <= 120);
  }
  assert.equal(p.events().filter((e) => e[0] === 22).length, 300);
  const numbers = p.sent.map((s) => s.batch.n);
  assert.deepEqual(numbers, [...numbers].sort((a, b) => a - b));
  assert.equal(new Set(numbers).size, numbers.length);
});

test('nada sai nos 1,5 s depois de um toque', () => {
  const p = page();
  p.attach();
  const taps = [];
  for (let i = 0; i < 40; i++) {
    p.advance(700 + (i % 5) * 600);
    p.tap();
    taps.push(p.time());
  }
  p.advance(20_000);
  assert.ok(p.sent.length > 2);
  for (const { at } of p.sent) for (const t of taps) assert.ok(at < t || at - t >= 1500, `${at} ${t}`);
});

test('três toques sem rede chegam depois com a hora certa', () => {
  const p = page();
  p.attach();
  p.advance(6000);
  p.link(false);
  const taps = [];
  for (const wait of [1000, 4000, 9000]) {
    p.advance(wait);
    p.tap();
    taps.push(1_000_000 + p.time());
  }
  p.advance(30_000);
  const before = p.sent.length;
  p.link(true);
  p.advance(10_000);
  const got = p.sent.slice(before).flatMap(({ batch }) => batch.e.filter((e) => e[0] === 22).map((e) => batch.s - e[1]));
  assert.deepEqual(got, taps);
});

test('sem resposta: um lote só, reenviado após reconectar; limit para', () => {
  const p = page();
  p.reply(() => null);
  p.attach();
  p.advance(60_000);
  assert.equal(p.sent.length, 1, 'conexão morta não empilha lotes');
  p.link(false);
  p.link(true);
  p.advance(10_000);
  assert.equal(p.sent.length, 2);
  assert.equal(p.sent[1].batch.n, p.sent[0].batch.n);

  for (const error of ['limit', 'not_authorised']) {
    const q = page();
    q.reply(() => ({ error }));
    q.attach();
    q.advance(8000);
    q.tap();
    q.advance(60_000);
    assert.equal(q.sent.length, 1, error);
  }
});

test('rate_limited e unavailable esperam e reenviam; invalid_payload descarta', () => {
  for (const error of ['rate_limited', 'unavailable']) {
    const p = page();
    let fails = 1;
    p.reply(() => (fails-- > 0 ? { error } : { ok: true }));
    p.attach();
    p.advance(60_000);
    assert.equal(p.sent[1].batch.n, p.sent[0].batch.n);
    assert.ok(p.sent[1].at - p.sent[0].at >= 5000);
  }
  const p = page();
  p.reply(() => ({ error: 'invalid_payload' }));
  p.attach();
  p.advance(60_000);
  assert.equal(p.sent.length, 1);
});

test('toque: botão, posição em milésimos, desligado e fora de botão', () => {
  const p = page();
  p.attach();
  p.tap(p.button(41, true));
  p.tap({ getAttribute: () => null, parentNode: null });
  p.advance(10_000);
  const touches = p.events().filter((e) => e[0] === 22).map((e) => e.slice(3));
  assert.deepEqual(touches, [[41, 250, 750, 1], [0, 250, 750, 0]]);
});

test('tela mostrou: com quadros, escondida e sem requestAnimationFrame', () => {
  const p = page();
  p.attach();
  p.window.RLLog.state(3, 'revealed');
  p.window.RLLog.state(3, 'revealed');
  p.advance(100);
  p.window.RLLog.lit();
  p.advance(100);
  p.document.hidden = true;
  p.window.RLLog.state(4);
  p.advance(10_000);
  const shown = p.events().filter((e) => e[0] === 21);
  assert.equal(shown.length, 3);
  assert.equal(shown[0][2], 3);
  assert.equal(shown[0][3], 32);
  assert.equal(shown[1][2], 3);
  assert.equal(shown[1][4], 1, 'luzes à parte');
  assert.deepEqual(shown[2].slice(2), [4], 'não desenhou: sem tempo');

  const old = page({ raf: false, pointer: false, storage: false });
  old.attach();
  old.window.RLLog.state(1);
  old.tap();
  old.advance(10_000);
  assert.ok(old.events().some((e) => e[0] === 21 && e[3] !== null));
  assert.ok(old.events().some((e) => e[0] === 22));
});

test('janelas e campos marcados; só sistema e versão do aparelho, sem texto', () => {
  const p = page({ path: '/en-US/admin' });
  p.window.__rlEntry = { a: 1, b: 2500, c: 0 };
  const attrs = (map) => ({ getAttribute: (n) => map[n] ?? null });
  p.nodes['[data-log-field]'] = [{ ...attrs({ 'data-log-field': '1' }), value: '1.5' }];
  p.attach();
  p.nodes['[data-log-win]'] = [attrs({ 'data-log-win': '2', 'data-log-confirm': '1' })];
  p.advance(1000);
  p.nodes['[data-log-win]'] = [];
  p.advance(10_000);
  const events = p.events();
  assert.deepEqual(events.filter((e) => e[0] === 23).map((e) => e.slice(3)), [[1, 150]]);
  assert.deepEqual(events.filter((e) => e[0] === 24).map((e) => e.slice(3)), [[2, 1, 1], [2, 0, 1]]);
  assert.deepEqual(events.find((e) => e[0] === 20).slice(3), [1, 0, 400, 800]);
  assert.deepEqual(events.find((e) => e[0] === 30).slice(3), [1, 2500, 0]);
  const [{ batch }] = p.sent;
  assert.deepEqual([batch.os, batch.osv], [1, 12]);
  assert.ok(!/Mozilla|iPhone|ABCD|admin/.test(JSON.stringify(p.sent.map((s) => s.batch))));
});

test('o arquivo servido cabe em 3 KB comprimido e é ES5', () => {
  parse(source, { ecmaVersion: 5, sourceType: 'script' });
  assert.ok(gzipSync(source, { level: 9 }).length <= 3072, `${gzipSync(source, { level: 9 }).length}`);
});

const shownOf = (p) => p.events().filter((e) => e[0] === 21).map((e) => e.slice(2));

test('estados que chegam juntos: só o que foi desenhado confirma', () => {
  const p = page();
  p.attach();
  for (const rev of [10, 11, 12]) p.window.RLLog.state(rev, 'idle');
  p.advance(10_000);
  assert.deepEqual(shownOf(p), [[10], [11], [12, 32]]);
});

test('luzes levam o rev e a hora da revelação, mesmo com outro comando no meio', () => {
  const p = page({ path: '/display' });
  p.attach();
  p.window.RLLog.state(10, 'revealed');
  p.advance(1000);
  p.window.RLLog.state(11, 'revealed');
  p.advance(500);
  p.window.RLLog.lit();
  p.advance(10_000);
  assert.deepEqual(shownOf(p).filter((e) => e[2] === 1), [[10, 1532, 1]]);
});

test('árbitro só envia com a decisão na tela, fora os 2 s finais', () => {
  const p = page({ path: '/ref/left' });
  p.attach();
  p.tap();
  p.advance(100_000);
  assert.equal(p.sent.length, 0);
  p.window.RLLog.state(0, 'idle');
  p.window.RLLog.state(1, 'revealed');
  const reveal = p.time();
  p.advance(30_000);
  assert.ok(p.sent.length >= 1);
  for (const { at } of p.sent) assert.ok(at - reveal <= 8000, `${at - reveal}`);
});

test('árbitro sem decisão há 2 min: um lote pequeno, sem voto pendente nem fila no socket', () => {
  for (const block of ['pendingVote', 'buffered', null]) {
    const p = page({ path: '/ref/left' });
    p.attach();
    if (block) p.host[block] = block === 'buffered' ? 100 : true;
    for (let i = 0; i < 40; i++) p.tap();
    p.advance(130_000);
    assert.equal(p.sent.length, block ? 0 : 1, String(block));
    if (!block) assert.ok(JSON.stringify(p.sent[0].batch).length <= 300);
  }
});

test('HTTP: só na janela da decisão, no máximo 2 lotes, em qualquer tela', () => {
  for (const path of ['/admin', '/ref/left', '/display']) {
    const p = page({ path });
    p.host.buffered = -1;
    p.attach();
    for (let i = 0; i < 200; i++) p.tap();
    p.advance(300_000);
    assert.equal(p.sent.length, 0, path);
    p.window.RLLog.state(0, 'idle');
  p.window.RLLog.state(1, 'revealed');
    p.advance(9000);
    assert.equal(p.sent.length, 2, path);
  }
});

test('pausar e religar volta a gravar sem recarregar nem reconectar', () => {
  const p = page();
  let paused = true;
  p.reply(() => (paused ? { error: 'recording_off' } : { ok: true }));
  p.attach();
  p.advance(8000);
  paused = false;
  p.advance(60_000);
  p.tap();
  p.advance(20_000);
  assert.ok(p.events().slice(-3).some((e) => e[0] === 22));
});

test('30 min sem rede: toque e queda chegam, mouse sai primeiro e a perda é contada', () => {
  const p = page();
  p.attach();
  p.advance(6000);
  p.link(false);
  const before = p.sent.length;
  p.tap();
  for (let i = 0; i < 30 * 60 * 4; i++) {
    p.fire('mousemove', { clientX: i % 400, clientY: 5 });
    p.advance(250);
  }
  p.link(true);
  p.advance(600_000);
  const events = p.sent.slice(before).flatMap((s) => s.batch.e);
  assert.ok(events.some((e) => e[0] === 22), 'toque');
  assert.ok(events.some((e) => e[0] === 26 && e[3] === 0), 'queda');
  const lost = events.filter((e) => e[0] === 32).reduce((n, e) => n + e[3], 0);
  assert.equal(lost + events.filter((e) => e[0] === 28).length, 7197); // 3 logo após o toque não contam
});

test('aparelho dormindo: a hora do que foi antes continua certa', () => {
  const p = page();
  p.attach();
  p.advance(6000);
  const hidden = p.wall();
  p.link(false);
  p.document.hidden = true;
  p.fire('visibilitychange');
  p.sleep(20 * 60_000);
  p.document.hidden = false;
  p.fire('visibilitychange');
  p.link(true);
  p.advance(20_000);
  const found = p.sent.flatMap(({ batch }) => batch.e.filter((e) => e[0] === 25 && e[3] === 0).map((e) => batch.s - e[1]));
  assert.deepEqual(found, [hidden]);
});

test('dois dedos: vale o dedo que acabou de tocar; uses é 0 ou 1', () => {
  const p = page({ pointer: false });
  p.attach();
  p.fire('touchstart', { target: p.button(40), touches: [{ clientX: 0, clientY: 0 }], changedTouches: [{ clientX: 200, clientY: 400 }] });
  p.advance(6000);
  assert.deepEqual(p.events().find((e) => e[0] === 22).slice(3), [40, 500, 500, 0]);
  p.window.RLLog.attach({ ...p.host, room: 'EFGH' });
  p.window.RLLog.attach({ ...p.host, room: 'IJKL' });
  p.advance(20_000);
  p.window.RLLog.attach({ ...p.host, room: 'MNOP' });
  p.advance(20_000);
  assert.deepEqual(p.events().filter((e) => e[0] === 20).map((e) => e[4]), [0, 1, 1]);
});

test('entrou no meio da decisão: não sabe quanto falta, não envia nela', () => {
  for (const first of ['revealed', 'reconnect']) {
    const p = page({ path: '/ref/left' });
    p.attach();
    if (first === 'reconnect') {
      p.window.RLLog.state(0, 'idle');
      p.link(false);
      p.link(true);
    }
    p.window.RLLog.state(5, 'revealed');
    p.advance(30_000);
    assert.equal(p.sent.length, 0, first);
    p.window.RLLog.state(6, 'idle');
    p.window.RLLog.state(7, 'revealed');
    p.advance(3000);
    assert.equal(p.sent.length, 1, first);
  }
});

test('reconectar na mesma decisão mantém o tempo que falta', () => {
  const p = page({ path: '/ref/left' });
  p.attach();
  p.window.RLLog.state(0, 'idle');
  p.window.RLLog.state(1, 'revealed');
  const reveal = p.time();
  p.link(false);
  p.advance(5000);
  p.link(true);
  p.window.RLLog.state(1, 'revealed');
  p.advance(30_000);
  assert.ok(p.sent.length >= 1);
  for (const { at } of p.sent) assert.ok(at - reveal <= 8000, `${at - reveal}`);
});

test('caiu numa decisão e voltou na seguinte: as luzes são da seguinte', () => {
  const p = page({ path: '/display' });
  p.attach();
  p.window.RLLog.state(0, 'idle');
  p.window.RLLog.state(10, 'revealed');
  p.link(false);
  p.advance(90_000);
  p.link(true);
  p.window.RLLog.state(30, 'revealed');
  p.advance(1500);
  p.window.RLLog.lit();
  p.advance(20_000);
  assert.deepEqual(shownOf(p).filter((e) => e[2] === 1), [[30, 1532, 1]]);
});

test('pausada antes do primeiro lote: ao religar, o "abriu" sai', () => {
  const p = page();
  let paused = true;
  p.reply(() => (paused ? { error: 'recording_off' } : { ok: true }));
  p.attach();
  p.advance(8000);
  paused = false;
  const before = p.sent.length;
  p.advance(70_000);
  assert.ok(p.sent.slice(before).some((s) => s.batch.e.some((e) => e[0] === 20)));
});

test('sem decisão, nem o lote que ficou pendente passa de 300 B', () => {
  const p = page({ path: '/ref/left' });
  p.attach();
  p.reply(() => ({ error: 'rate_limited' }));
  p.window.RLLog.state(0, 'idle');
  for (let i = 0; i < 40; i++) p.tap();
  p.window.RLLog.state(1, 'revealed');
  p.advance(2000);
  assert.ok(JSON.stringify(p.sent[0].batch).length > 300);
  p.reply(() => ({ ok: true }));
  p.window.RLLog.state(2, 'idle');
  const before = p.sent.length;
  p.advance(200_000);
  for (const s of p.sent.slice(before)) assert.ok(JSON.stringify(s.batch).length <= 300);
});

const opens = (p) => p.events().filter((e) => e[0] === 20).map((e) => e[2] ?? null);

test('"abriu" sai sem marca na página nova e marcado depois de queda ou de já entregue', () => {
  const fresh = page();
  fresh.attach();
  fresh.advance(8000);
  assert.deepEqual(opens(fresh), [null]);

  const dropped = page();
  dropped.attach();
  dropped.link(false);
  dropped.link(true);
  dropped.advance(8000);
  assert.deepEqual(opens(dropped), [1]);

  let paused = false;
  fresh.reply(() => (paused ? { error: 'recording_off' } : { ok: true }));
  paused = true;
  fresh.tap();
  fresh.advance(10_000);
  paused = false;
  fresh.advance(70_000);
  assert.equal(opens(fresh).at(-1), 1);
});
