/*
 * Histórico da sala: o que a tela mostrou, toques, visibilidade e conexão.
 * ES5 à mão (o build só minifica para public/compat/log.js). Só é baixado com o registro ligado; só manda números.
 * O voto vem primeiro: nada sai nos 1,5 s depois de um toque nem com bytes na
 * fila do socket; árbitro (e qualquer tela em HTTP) só envia com a decisão na tela.
 * Eventos e códigos: docs/websocket-events.md.
 */
/* eslint-disable @typescript-eslint/no-unused-vars -- ES5 exige o parâmetro no catch */
(function (w, d) {
  'use strict';
  if (w.RLLog) return;

  var QUIET = 1500, EVERY = 5000, BURST = 1200, BYTES = 990, MAX = 3000, OLD = 7200000;
  var POINTER_OLD = 900000, WINDOW = 8000, IDLE = 120000, SMALL = 300;
  var host = null, room = null, queue = [], pending = null, stopped = false;
  var lastTouch = -QUIET, lastSend = -EVERY, waitUntil = 0, rtt = null, number = 0;
  var rev = null, up = null, open = {}, fields = {}, last = {};
  var perf = w.performance;
  var phase = null, revealRev = null, revealAt = -WINDOW, windowAt = -WINDOW, inWindow = 0, idleAt = 0, lost = 0;
  var offset = null, slept = false;
  // a página já caiu, ou já contou que abriu: o "abriu" dela não é recarregar
  var down = false, told = false;

  function now() {
    return perf && perf.now ? perf.now() : new Date().getTime();
  }

  function safe(fn) {
    return function () {
      try {
        return fn.apply(this, arguments);
      } catch (e) {
        /* o histórico nunca quebra a tela */
      }
    };
  }

  function on(el, name, fn) {
    if (el.addEventListener) el.addEventListener(name, safe(fn), { capture: true, passive: true });
  }

  /** performance.now para com o aparelho dormindo: a diferença para o Date é o sono. */
  function drift() {
    var diff = new Date().getTime() - now() - offset;
    if (offset !== null && slept && diff > 2000) {
      for (var i = 0; i < queue.length; i++) queue[i][1] -= diff;
      for (i = 0; pending && i < pending.items.length; i++) pending.items[i][1] -= diff;
      revealAt -= diff;
      windowAt -= diff;
    }
    if (offset === null || Math.abs(diff) > 2000) offset = new Date().getTime() - now();
    slept = !!d.hidden;
  }

  /** Cheia: sai primeiro mouse e rolagem, depois o resto; toque e conexão por último. */
  function shed() {
    var rank = -1, at = 0;
    for (var i = 0; i < queue.length && rank < 2; i++) {
      var k = queue[i][0];
      var r = k === 27 || k === 28 ? 2 : k === 22 || k === 26 ? 0 : 1;
      if (r > rank) {
        rank = r;
        at = i;
      }
    }
    queue.splice(at, 1);
    lost++;
  }

  function expire(t) {
    var kept = [];
    for (var i = 0; i < queue.length; i++) {
      var k = queue[i][0];
      if (t - queue[i][1] > (k === 27 || k === 28 ? POINTER_OLD : OLD)) lost++;
      else kept.push(queue[i]);
    }
    queue = kept;
  }

  function push(kind, r, a, b, c, e) {
    if (stopped || !host) return;
    drift();
    queue.push([kind, now(), r, a, b, c, e]);
    if (queue.length > MAX) shed();
  }

  function store(name, key, value) {
    try {
      if (value === undefined) return w[name].getItem(key);
      w[name].setItem(key, value);
    } catch (e) {
      return null;
    }
  }

  // só sistema e versão principal
  var os = 0, osv = 0;
  (function (ua) {
    var list = [[1, /(?:iPhone|iPad|iPod).*? OS (\d+)/], [2, /Android (\d+)/], [3, /Windows NT (\d+)/], [4, /Mac OS X (\d+)/], [5, /Linux()/]];
    for (var i = 0; i < list.length; i++) {
      var m = list[i][1].exec(ua);
      if (m) {
        os = list[i][0];
        osv = Math.min(999, Number(m[1]) || 0);
        return;
      }
    }
  })(String((w.navigator || {}).userAgent));

  function encode(item, age) {
    var out = [item[0], age];
    for (var i = 2; i < 7; i++) out.push(typeof item[i] === 'number' && isFinite(item[i]) ? Math.round(item[i]) : null);
    while (out.length > 2 && out[out.length - 1] === null) out.pop();
    return out;
  }

  function body(n) {
    var out = { n: n, s: new Date().getTime(), tab: host.tab };
    if (rtt !== null) out.rtt = rtt;
    out.os = os;
    out.osv = osv;
    out.e = [];
    return out;
  }

  /** Separa o próximo lote contando a maior idade possível: reenvio não cresce. */
  function cut(limit) {
    var size = 110, k = 0;
    while (k < queue.length && k < 120) {
      size += JSON.stringify(encode(queue[k], OLD)).length + 1;
      if (size > limit) break;
      k++;
    }
    number++;
    store('sessionStorage', 'rl_log_n:' + room, number);
    return { n: number, size: Math.min(size, limit), items: queue.splice(0, k), sent: null };
  }

  function answer(batch, res) {
    if (pending !== batch) return;
    var error = res && res.error;
    if (res && res.ok) {
      for (var i = 0; i < batch.items.length; i++) told = told || batch.items[i][0] === 20;
      rtt = Math.min(60000, Math.round(now() - batch.sent));
      pending = null;
    } else if (error === 'invalid_payload') {
      pending = null;
    } else if (error === 'recording_off') {
      // o dono pausou: o que houve nesse tempo não é gravado; tenta de novo depois
      pending = null;
      queue = [];
      // ao religar, o painel precisa saber que tela é esta
      if (screenCode()) opened(screenCode());
      waitUntil = now() + 60000;
    } else if (error === 'limit' || error === 'not_authorised') {
      stopped = true;
      pending = null;
      queue = [];
    } else {
      batch.sent = null;
      waitUntil = now() + (error === 'unavailable' ? 15000 : EVERY);
    }
  }

  /**
   * Pode mandar agora? Nada com bytes na fila do socket. Árbitro, e qualquer tela
   * em HTTP, só com a decisão na tela (o voto não muda), fora os 2 s finais. Quem
   * votou vermelho ainda muda cartão: em HTTP, o rl.js o dá como ocupado.
   */
  function allowed(t) {
    var link = host.link ? host.link() : 0;
    var referee = screenCode() === 5;
    if (link > 0 || (referee && host.busy && host.busy())) return 0;
    if (!referee && link === 0) return BYTES;
    if (phase === 'revealed' && t - windowAt <= WINDOW) return link === 0 || inWindow < 2 ? BYTES : 0;
    // sem decisão há muito tempo: um lote pequeno, só em WebSocket
    return link === 0 && t - Math.max(revealAt, idleAt) > IDLE ? SMALL : 0;
  }

  /** `soon` (tela sendo escondida) só dispensa o intervalo entre lotes. */
  function flush(soon) {
    var t = now();
    if (stopped || !host || !up) return;
    drift();
    // um lote sem resposta por vez; reenvio depois de reconectar
    if (pending && pending.sent !== null && t - pending.sent < 90000) return;
    if (t < waitUntil || t - lastTouch < QUIET) return;
    var limit = allowed(t);
    if (!limit) return;
    var fast = pending || queue.length > 40 || (phase === 'revealed' && screenCode() === 5);
    if (!soon && t - lastSend < (fast ? BURST : EVERY)) return;
    expire(t);
    if (!pending) {
      if (lost) {
        queue.push([32, t, null, lost]);
        lost = 0;
      }
      if (!queue.length) return;
      pending = cut(limit);
    }
    // pendente grande demais para agora espera a decisão
    if (pending.size > limit) return;
    var batch = pending, out = body(batch.n);
    for (var i = 0; i < batch.items.length; i++) {
      var age = Math.max(0, Math.round(t - batch.items[i][1]));
      if (batch.items[i][0] === 20) batch.items[i][2] = down || told ? 1 : null;
      if (age <= OLD) out.e.push(encode(batch.items[i], age));
    }
    if (!out.e.length) {
      pending = null;
      return;
    }
    batch.sent = t;
    if (host.send(out, safe(function (res) { answer(batch, res); }))) {
      lastSend = t;
      inWindow++;
      if (limit === SMALL) idleAt = t;
    } else batch.sent = null;
  }

  /* ---------- o que se vê na tela ---------- */

  function marked(el) {
    while (el && el.getAttribute) {
      if (el.getAttribute('data-log')) return el;
      el = el.parentNode;
    }
    return null;
  }

  function mille(value, total) {
    return Math.max(0, Math.min(1000, Math.round((value * 1000) / (total || 1))));
  }

  function touch(ev) {
    var t = now();
    var point = (ev.changedTouches && ev.changedTouches[0]) || ev;
    // o mousedown que o navegador cria depois do toque não conta de novo
    if (ev.type === 'mousedown' && t - lastTouch < 700) return;
    lastTouch = t;
    var el = marked(ev.target);
    push(22, null, el ? Number(el.getAttribute('data-log')) : 0, mille(point.clientX, w.innerWidth),
      mille(point.clientY, w.innerHeight), el && el.disabled ? 1 : 0);
    w.setTimeout(safe(scan), 60);
  }

  /** Janelas abertas e campos numéricos marcados: só conta o que mudou. */
  function scan() {
    var seen = {}, key, i;
    var list = d.querySelectorAll('[data-log-win]');
    for (i = 0; i < list.length; i++) {
      var c = list[i].getAttribute('data-log-confirm');
      seen[list[i].getAttribute('data-log-win') + ':' + (c || '')] = 1;
    }
    if (d.fullscreenElement || d.webkitFullscreenElement) seen['4:'] = 1;
    for (key in seen) if (!open[key]) overlay(key, 1);
    for (key in open) if (!seen[key]) overlay(key, 0);
    open = seen;
    list = d.querySelectorAll('[data-log-field]');
    for (i = 0; i < list.length; i++) {
      var id = list[i].getAttribute('data-log-field');
      var value = Math.round(Number(list[i].value) * 100);
      if (fields[id] !== value && Math.abs(value) < 2000000000) {
        fields[id] = value;
        push(23, null, Number(id), value);
      }
    }
  }

  function overlay(key, state) {
    var parts = key.split(':');
    push(24, null, Number(parts[0]), state, parts[1] ? Number(parts[1]) : null);
  }

  /**
   * Depois de dois quadros a tela desenhou. `current` é olhado no primeiro: estado
   * já substituído nunca apareceu. Escondida ou apagada, não confirma.
   */
  function drawn(current, done) {
    var finished = false, was = false;
    function end(ok) {
      if (finished) return;
      finished = true;
      done(ok && was && !d.hidden);
    }
    function first() {
      was = current();
    }
    if (d.hidden) return end(false);
    var raf = w.requestAnimationFrame;
    if (!raf) return w.setTimeout(safe(function () { first(); end(true); }), 32);
    raf(safe(function () {
      first();
      raf(safe(function () { end(true); }));
    }));
    w.setTimeout(safe(function () { end(false); }), 1000);
  }

  function shown(r, since, lights) {
    drawn(function () {
      return lights ? phase === 'revealed' && revealRev === r : rev === r;
    }, function (ok) {
      push(21, r, ok ? Math.round(now() - since) : null, lights);
    });
  }

  function state(r, next) {
    if (typeof r !== 'number' || !host) return;
    var was = phase;
    phase = next;
    if (r === rev) return;
    rev = r;
    if (next === 'revealed' && was !== 'revealed') {
      revealRev = r;
      revealAt = now();
      // só quem viu a decisão começar sabe quanto falta dela
      windowAt = was === 'idle' ? revealAt : -WINDOW;
      inWindow = 0;
    }
    shown(r, now(), null);
  }

  function status(next) {
    if (!host || up === next) return;
    up = next;
    if (!next) phase = null;
    if (!next) down = true;
    push(26, null, next ? 1 : 0);
    // o que ficou sem resposta na conexão anterior sai de novo
    if (pending) pending.sent = null;
    if (next) lastSend = -EVERY + BURST;
  }

  function area(el) {
    return Number((el && el.getAttribute && el.getAttribute('data-log-scroll')) || 0);
  }

  function throttled(kind) {
    var t = now();
    if (t - (last[kind] || -250) < 250) return false;
    last[kind] = t;
    return true;
  }

  function opened(screen) {
    var before = null;
    // só 0 (primeira sala deste navegador) ou 1: não conta nem liga salas
    var saved = String(store('localStorage', 'rl_log_uses') || '').split(':');
    var used = saved[1] && (saved[0] === '1' || saved[1] !== room) ? 1 : 0;
    store('localStorage', 'rl_log_uses', used + ':' + room);
    if (store('localStorage', 'rl_log_uses')) before = used;
    push(20, null, screen, before, w.innerWidth, w.innerHeight);
  }

  function screenCode() {
    var m = /\/(admin|display|legend|timer|ref)(\/|$)/.exec(w.location.pathname);
    return m ? { admin: 1, display: 2, legend: 3, timer: 4, ref: 5 }[m[1]] : 0;
  }

  function attach(next) {
    var screen = screenCode();
    if (room !== next.room) {
      room = next.room;
      queue = [];
      pending = null;
      rev = null;
      phase = null;
      revealRev = null;
      revealAt = -WINDOW;
      windowAt = -WINDOW;
      idleAt = now();
      lost = 0;
      up = null;
      down = false;
      told = false;
      open = {};
      fields = {};
      number = Number(store('sessionStorage', 'rl_log_n:' + room)) || 0;
      host = next;
      if (screen) opened(screen);
      var entry = w.__rlEntry;
      if (screen === 1 && entry) push(30, null, entry.a, entry.b, entry.c);
      if (d.hidden) push(25, null, 0);
      if (typeof w.__rlAwake === 'number') push(31, null, w.__rlAwake);
    }
    host = next;
    // reconectou com o registro ligado: volta a mandar
    stopped = false;
    waitUntil = 0;
    status(!!next.up);
    state(next.rev, next.phase);
    scan();
  }

  if (w.PointerEvent) on(d, 'pointerdown', touch);
  else {
    on(d, 'touchstart', touch);
    on(d, 'mousedown', touch);
  }
  on(d, 'visibilitychange', function () {
    push(25, null, d.hidden ? 0 : 1);
    slept = slept || !!d.hidden;
    if (d.hidden) flush(true);
  });
  on(d, 'fullscreenchange', scan);
  on(d, 'webkitfullscreenchange', scan);
  on(w, 'resize', function () {
    w.clearTimeout(last.size);
    last.size = w.setTimeout(safe(function () {
      push(29, null, 0, null, w.innerWidth, w.innerHeight);
    }), 500);
  });
  // rolagem e mouse: só no admin
  on(d, 'scroll', function (ev) {
    var el = ev.target;
    if (screenCode() !== 1 || !throttled(27)) return;
    push(27, null, area(el), Math.round(el.scrollTop || w.pageYOffset || 0));
  });
  on(d, 'mousemove', function (ev) {
    if (screenCode() !== 1 || now() - lastTouch < 700 || !throttled(28)) return;
    push(28, null, 0, mille(ev.clientX, w.innerWidth), mille(ev.clientY, w.innerHeight));
  });

  w.setInterval(safe(function () {
    scan();
    flush();
  }), 500);

  w.RLLog = {
    attach: safe(attach),
    state: safe(state),
    status: safe(status),
    lit: safe(function () {
      if (revealRev !== null) shown(revealRev, revealAt, 1);
    }),
    awake: safe(function (value) {
      push(31, null, value ? 1 : 0);
    })
  };
})(window, document);
