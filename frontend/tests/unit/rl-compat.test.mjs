// rl.js (main, telas universais) com a marcação do Clarity e o caminho do
// pacote simulados: sessionTags ligado marca sala/papel; sessionScript
// 'inline-css' chama RL.bundleSessionScript, que carrega o script de sessão.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = readFileSync(path.join(root, 'public/compat/rl.js'), 'utf8');

function setup() {
  const appended = [];
  const seen = [];
  const element = () => ({ style: {}, setAttribute() {}, appendChild() {}, insertBefore() {}, parentNode: null });
  const doc = {
    documentElement: { className: '', appendChild() {}, removeChild() {} },
    body: { appendChild: (el) => appended.push(el), removeChild() {} },
    head: { appendChild: (el) => appended.push(el) },
    createElement: (tag) => ({ tagName: tag, ...element() }),
    createTextNode: (t) => ({ text: t }),
    getElementById: (id) => appended.find((el) => el.id === id) ?? null,
    getElementsByTagName: () => [],
    addEventListener() {},
    visibilityState: 'visible',
    referrer: ''
  };
  const win = {
    location: { hostname: 'refereelights.app', protocol: 'https:', host: 'refereelights.app', pathname: '/ref/left', search: '', port: '' },
    CSS: { supports: () => true },
    navigator: { userAgent: 'test' },
    innerWidth: 390,
    addEventListener() {},
    clarity: (...args) => seen.push(JSON.parse(JSON.stringify(args)))
  };
  const sandbox = { window: win, document: doc, navigator: win.navigator };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return { RL: win.RL, win, appended, seen };
}

test('rl.js mantém RL.tagSession e RL.bundleSessionScript (API do main)', () => {
  const { RL } = setup();
  assert.equal(typeof RL.tagSession, 'function');
  assert.equal(typeof RL.bundleSessionScript, 'function');
});

test('com sessionTags ligado, RL.tagSession marca sala, papel e alvo', () => {
  const { RL, seen } = setup();
  RL.data.sessionTags = true;
  RL.tagSession('ABC123', 'left');
  assert.deepEqual(seen, [
    ['set', 'room', 'ABC123'],
    ['set', 'role', 'left'],
    ['set', 'target', 'web']
  ]);
});

test('sem sessionTags, RL.tagSession não marca nada', () => {
  const { RL, seen } = setup();
  RL.tagSession('ABC123', 'left');
  assert.deepEqual(seen, []);
});

test('com sessionScript inline-css simulado, RL.bundleSessionScript carrega o script de sessão do pacote', () => {
  const { RL, appended } = setup();
  RL.bundleSessionScript();
  const session = appended.find((el) => el.id === 'microsoft-clarity');
  assert.ok(session, 'script de sessão inserido');
  assert.match(session.text, /clarity\.ms\/tag\//);
});
