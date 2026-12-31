// Cartão que reage ao mouse ou ao teclado precisa ser link de verdade. Quem não
// leva a lugar nenhum fica parado: sem efeito, sem transição, sem cursor de link.
// O efeito do cartão com link fica em CSS (sem JavaScript de foco).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = readFileSync(path.join(root, 'src/pages/index.tsx'), 'utf8');
const messages = readFileSync(path.join(root, 'src/lib/i18n/messages.ts'), 'utf8');

function functionRange(name) {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `função ${name} não encontrada em src/pages/index.tsx`);
  const end = src.indexOf('\n}\n', start);
  assert.ok(end > start, `fim de ${name} não encontrado`);
  return { start, end: end + 3 };
}

// Regras CSS da página: [seletor, corpo]. Não entra o JSX, só o bloco de estilo.
function cssRules() {
  const css = src.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...css.matchAll(/([^{}`]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }));
}

test('ScreenLink: o cartão sem destino não tem efeito nem transição', () => {
  const { start, end } = functionRange('ScreenLink');
  const body = src.slice(start, end);
  const linkAt = body.indexOf('<Link');
  assert.ok(linkAt > 0, 'ScreenLink precisa renderizar <Link> para o cartão com destino');
  const plainBranch = body.slice(body.indexOf('return <div'), linkAt);
  assert.ok(plainBranch.length > 0, 'ramo sem destino não encontrado');
  assert.doesNotMatch(plainBranch, /transition|:hover|:focus/, 'cartão sem destino com efeito ou transição');
});

test('a página não tem handler de mouse nem de foco em JavaScript', () => {
  assert.doesNotMatch(src, /onMouseEnter|onMouseLeave|onFocus|onBlur/, 'handler de mouse ou foco em JS');
  assert.doesNotMatch(src, /matches\(\s*['"`]:focus-visible/, ':focus-visible checado em JavaScript');
});

test('o cartão com destino usa a classe, com :hover e :focus-visible em regras separadas', () => {
  const rules = cssRules();
  const hover = rules.find((r) => /^\.screen-link-card:hover$/.test(r.selector));
  const focus = rules.find((r) => /^\.screen-link-card:focus-visible$/.test(r.selector));
  assert.ok(hover, 'regra .screen-link-card:hover separada não encontrada');
  assert.ok(focus, 'regra .screen-link-card:focus-visible separada não encontrada');
  for (const r of [hover, focus]) {
    assert.match(r.body, /border-color:\s*#ef4444/);
    assert.match(r.body, /translateY\(-2px\)/);
  }
  const base = rules.find((r) => r.selector === '.screen-link-card');
  assert.ok(base, 'regra base .screen-link-card não encontrada');
  assert.match(base.body, /transition:\s*border-color 0\.2s,\s*transform 0\.2s/);
});

test('o cartão /admin tem href nas três línguas', () => {
  const hrefs = messages.match(/\{ path: '\/admin', title: '[^']*', desc: '[^']*', href: '\/admin' \}/g) ?? [];
  assert.equal(hrefs.length, 3, `esperado 3 cartões /admin com href, achei ${hrefs.length}`);
});

test('nenhuma regra :hover da página aponta para imagem ou cartão sem link', () => {
  const hovers = cssRules().filter((r) => r.selector.includes(':hover'));
  for (const r of hovers) {
    assert.match(r.selector, /^(a|\.screen-link-card):hover$/, `:hover em seletor que não é link: ${r.selector}`);
  }
});
