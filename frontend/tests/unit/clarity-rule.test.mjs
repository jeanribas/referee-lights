// Regra única do Clarity (public/compat/clarity.js): quando grava, o que marca
// e o que manda de consentimento. Roda o arquivo ES5 num contexto isolado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = readFileSync(path.join(root, 'public/compat/clarity.js'), 'utf8');

function makeEnv({ hostname = 'refereelights.app', stored = null, bundleAttr = null } = {}) {
  const calls = [];
  const appended = [];
  const store = new Map(stored ? [['aa_consent', stored]] : []);
  const doc = {
    head: { appendChild: (el) => appended.push(el) },
    body: { appendChild: (el) => appended.push(el) },
    createElement: (tag) => ({ tagName: tag }),
    getElementById: (id) => {
      if (id === 'rl-clarity') return bundleAttr === null ? null : { getAttribute: () => bundleAttr };
      return appended.find((el) => el.id === id) ?? null;
    },
    getElementsByTagName: () => []
  };
  const win = {
    location: { hostname },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null) },
    clarity: undefined
  };
  return { win, doc, calls, appended };
}

function load(env) {
  const sandbox = { window: env.win, document: env.doc };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return env.win.RLClarity;
}

test('clarity.js é ES5 (sem sintaxe nova)', () => {
  const require = createRequire(import.meta.url);
  const acorn = require('acorn');
  assert.doesNotThrow(() => acorn.parse(source, { ecmaVersion: 5, sourceType: 'script' }));
});

test('grava só em produção ou no pacote', () => {
  const env = makeEnv();
  const C = load(env);
  assert.equal(C.allowed('refereelights.app', false), true);
  assert.equal(C.allowed('refereelights.app', true), true);
  assert.equal(C.allowed('192.168.0.20', true), true, 'pacote em rede local');
  assert.equal(C.allowed('localhost', false), false);
  assert.equal(C.allowed('127.0.0.1', false), false);
  assert.equal(C.allowed('algo.vercel.app', false), false);
  assert.equal(C.allowed('192.168.0.20', false), false);
  assert.equal(C.allowed('evil-refereelights.app', false), false);
});

test('nada é carregado fora da regra (localhost, vercel, testes)', () => {
  const env = makeEnv({ hostname: 'localhost' });
  load(env);
  assert.equal(env.appended.length, 0, 'nenhum script inserido');
  assert.equal(env.win.clarity, undefined, 'sem stub do Clarity');
});

test('em produção instala o stub e o script do Clarity uma vez só', () => {
  const env = makeEnv({ hostname: 'refereelights.app' });
  const C = load(env);
  C.start(false);
  C.start(false);
  const tags = env.appended.filter((el) => el.id === 'microsoft-clarity');
  assert.equal(tags.length, 1);
  assert.equal(tags[0].src, 'https://www.clarity.ms/tag/w1gy8xnf5m');
  assert.equal(typeof env.win.clarity, 'function');
});

test('tags: sala, papel e alvo (web e bundle)', () => {
  const env = makeEnv({ hostname: 'localhost' });
  const seen = [];
  env.win.clarity = (...args) => seen.push(JSON.parse(JSON.stringify(args))); // normaliza o realm do vm
  const C = load(env);
  seen.length = 0; // o carregamento já marcou o alvo da página; medimos a partir daqui
  C.start(false);
  C.tag('ABC123', 'left');
  C.start(true);
  C.tag('ABC123', 'display');
  assert.deepEqual(seen.filter((a) => a[0] === 'set' && a[1] === 'room'), [['set', 'room', 'ABC123'], ['set', 'room', 'ABC123']]);
  assert.deepEqual(seen.filter((a) => a[1] === 'role').map((a) => a[2]), ['left', 'display']);
  // start() também marca o alvo da página; por isso web/web e bundle/bundle
  assert.deepEqual(seen.filter((a) => a[1] === 'target').map((a) => a[2]), ['web', 'web', 'bundle', 'bundle']);
});

test('consentimento: aceite e recusa mandam consentv2; sem escolha, nada', () => {
  const env = makeEnv({ hostname: 'localhost' });
  const seen = [];
  env.win.clarity = (...args) => seen.push(JSON.parse(JSON.stringify(args))); // normaliza o realm do vm
  const C = load(env);
  C.consent('granted');
  C.consent('denied');
  C.consent(null);
  C.applyStored();
  assert.deepEqual(seen.filter((a) => a[0] === 'consentv2'), [
    ['consentv2', { ad_Storage: 'denied', analytics_Storage: 'granted' }],
    ['consentv2', { ad_Storage: 'denied', analytics_Storage: 'denied' }]
  ]);
});

test('escolha gravada em aa_consent é aplicada ao carregar', () => {
  const env = makeEnv({ hostname: 'localhost', stored: 'denied' });
  const seen = [];
  env.win.clarity = (...args) => seen.push(JSON.parse(JSON.stringify(args))); // normaliza o realm do vm
  const C = load(env);
  seen.length = 0; // o carregamento já aplicou a escolha; repetimos a chamada explícita
  C.start(false);
  assert.deepEqual(seen.filter((a) => a[0] === 'consentv2'), [['consentv2', { ad_Storage: 'denied', analytics_Storage: 'denied' }]]);
});

test('sem escolha gravada, start não manda consentimento', () => {
  const env = makeEnv({ hostname: 'localhost', stored: null });
  const seen = [];
  env.win.clarity = (...args) => seen.push(JSON.parse(JSON.stringify(args))); // normaliza o realm do vm
  const C = load(env);
  C.start(false);
  assert.deepEqual(seen.filter((a) => a[0] === 'consentv2'), []);
});

test('sem window.clarity, tag e consentimento são no-op (não quebram a tela)', () => {
  const env = makeEnv({ hostname: 'localhost', stored: 'granted' });
  const C = load(env);
  assert.doesNotThrow(() => {
    C.start(false);
    C.tag('ABC123', 'admin');
    C.consent('granted');
  });
});
