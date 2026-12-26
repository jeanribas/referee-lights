// Data do sitemap: muda só quando muda o que a página mostra (arquivo da
// página e o trecho de texto dela), sem depender de commit.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fingerprint, updateLastmod } from '../../scripts/seo/lastmod.mjs';

const page = { path: '/faq', source: 'faq.tsx', texts: [{ file: 'messages.ts', select: 'MESSAGES.*.faq' }] };
const messages = ({ ptFaq = 'pergunta', enFaq = 'question', admin = 'painel' } = {}) =>
  `const MESSAGES = { 'pt-BR': { faq: { q: '${ptFaq}' }, admin: { t: '${admin}' } }, 'en-US': { faq: { q: '${enFaq}' } } };`;
const reader = (files) => (rel) => files[rel];
const print = (over = {}, source = '<Faq />') => fingerprint(page, reader({ 'faq.tsx': source, 'messages.ts': messages(over) }));

test('mudar texto de outra tela não muda a impressão da página', () => {
  assert.equal(print(), print({ admin: 'outro texto' }));
});

test('mudar o texto da página em qualquer idioma muda a impressão', () => {
  assert.notEqual(print(), print({ ptFaq: 'outra' }));
  assert.notEqual(print(), print({ enFaq: 'other' }));
});

test('mudar o arquivo da página muda a impressão; fim de linha do Windows não', () => {
  assert.notEqual(print(), print({}, '<Faq outra />'));
  assert.equal(print({}, 'a\nb'), print({}, 'a\r\nb'));
});

test('arquivo extra da página entra na impressão', () => {
  const withExtra = { ...page, extraSources: ['c.tsx'] };
  const files = (c) => reader({ 'faq.tsx': 'x', 'c.tsx': c, 'messages.ts': messages() });
  assert.notEqual(fingerprint(withExtra, files('1')), fingerprint(withExtra, files('2')));
});

test('trecho que não existe é erro, não impressão vazia', () => {
  const broken = { ...page, texts: [{ file: 'messages.ts', select: 'MESSAGES.*.nada' }] };
  assert.throws(() => fingerprint(broken, reader({ 'faq.tsx': 'x', 'messages.ts': messages() })), /nada/);
});

test('a data só muda na página cuja impressão mudou', () => {
  const current = { '/': { hash: 'a', date: '2026-01-01' }, '/faq': { hash: 'b', date: '2026-01-02' } };
  assert.deepEqual(updateLastmod(current, { '/': 'a', '/faq': 'c', '/nova': 'd' }, '2026-12-25'), {
    '/': { hash: 'a', date: '2026-01-01' },
    '/faq': { hash: 'c', date: '2026-12-25' },
    '/nova': { hash: 'd', date: '2026-12-25' }
  });
});
