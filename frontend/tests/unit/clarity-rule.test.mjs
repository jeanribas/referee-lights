// Regra do Clarity (public/compat/clarity.js): só o host de produção carrega,
// nunca o pacote offline. Consentimento v2 vem da escolha salva.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = readFileSync(path.join(root, 'public/compat/clarity.js'), 'utf8');

function makeEnv({ hostname = 'refereelights.app', stored = null } = {}) {
  const appended = [];
  const store = new Map(stored ? [['aa_consent', stored]] : []);
  const doc = {
    head: { appendChild: (el) => appended.push(el) },
    body: { appendChild: (el) => appended.push(el) },
    createElement: (tag) => ({ tagName: tag }),
    getElementById: (id) => appended.find((el) => el.id === id) ?? null,
    getElementsByTagName: () => []
  };
  const win = {
    location: { hostname },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null) },
    clarity: undefined
  };
  return { win, doc, appended };
}

// vm cria objetos de outro realm; normaliza para comparar com deepEqual
function fake(env, seen) {
  env.win.clarity = (...args) => seen.push(JSON.parse(JSON.stringify(args)));
}

function load(env) {
  const sandbox = { window: env.win, document: env.doc };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return env.win.RLClarity;
}

test('clarity.js é ES5 (sem sintaxe nova)', () => {
  const acorn = createRequire(import.meta.url)('acorn');
  assert.doesNotThrow(() => acorn.parse(source, { ecmaVersion: 5, sourceType: 'script' }));
});

test('vai embutido no <head>: nada no arquivo fecha a tag antes da hora', () => {
  assert.doesNotMatch(source, /<\/script|<!--/i);
});

test('regra: só o host de produção; pacote em IP de rede local não carrega', () => {
  const C = load(makeEnv());
  assert.equal(C.allowed('refereelights.app'), true);
  assert.equal(C.allowed('REFEREELIGHTS.APP'), true);
  assert.equal(C.allowed('192.168.0.20'), false, 'pacote offline');
  assert.equal(C.allowed('localhost'), false);
  assert.equal(C.allowed('127.0.0.1'), false);
  assert.equal(C.allowed('algo.vercel.app'), false);
  assert.equal(C.allowed('www.refereelights.app'), false);
  assert.equal(C.allowed('evil-refereelights.app'), false);
});

test('fora da regra nada é carregado nem criado (pacote, localhost, vercel)', () => {
  for (const hostname of ['localhost', '192.168.0.20', 'algo.vercel.app']) {
    const env = makeEnv({ hostname });
    const C = load(env);
    C.start();
    assert.equal(env.appended.length, 0, `nenhum script em ${hostname}`);
    assert.equal(env.win.clarity, undefined, `sem stub em ${hostname}`);
  }
});

test('em produção instala o stub e o script do Clarity uma vez só', () => {
  const env = makeEnv();
  const C = load(env);
  C.start();
  C.start();
  const tags = env.appended.filter((el) => el.id === 'microsoft-clarity');
  assert.equal(tags.length, 1);
  assert.equal(tags[0].src, 'https://www.clarity.ms/tag/w1gy8xnf5m');
  assert.equal(typeof env.win.clarity, 'function');
});

test('consentimento: aceite e recusa mandam consentv2; sem escolha, nada', () => {
  const env = makeEnv({ hostname: 'localhost' });
  const seen = [];
  fake(env, seen);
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

test('escolha salva em aa_consent vale ao carregar', () => {
  const env = makeEnv({ hostname: 'localhost', stored: 'denied' });
  const seen = [];
  fake(env, seen);
  const C = load(env);
  seen.length = 0;
  C.start();
  assert.deepEqual(seen.filter((a) => a[0] === 'consentv2'), [['consentv2', { ad_Storage: 'denied', analytics_Storage: 'denied' }]]);
});

test('sem escolha salva, start não manda consentimento', () => {
  const env = makeEnv({ hostname: 'localhost' });
  const seen = [];
  fake(env, seen);
  const C = load(env);
  C.start();
  assert.deepEqual(seen.filter((a) => a[0] === 'consentv2'), []);
});

test('sem window.clarity, consentimento é no-op (não quebra a tela)', () => {
  const env = makeEnv({ hostname: 'localhost', stored: 'granted' });
  const C = load(env);
  assert.doesNotThrow(() => {
    C.start();
    C.consent('granted');
  });
});
