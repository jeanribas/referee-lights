// Impressão digital do que cada página mostra: o arquivo da página, os extras e
// só o trecho de texto dela em messages.ts / guides.ts (nos três idiomas). A
// data do sitemap muda quando a impressão muda; commit, merge e squash não
// entram na conta.
import { createHash } from 'node:crypto';

import ts from 'typescript';

const propertyName = (node) => (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name) ? node.name.text : null);

/** Texto do(s) nó(s) apontados por `VARIAVEL.propriedade.*`; `*` pega todas. */
function selectText(sourceFile, select) {
  const [variable, ...keys] = select.split('.');
  let nodes = sourceFile.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .filter((declaration) => declaration.name.getText(sourceFile) === variable)
    .map((declaration) => declaration.initializer);
  for (const key of keys) {
    nodes = nodes.flatMap((node) =>
      node && ts.isObjectLiteralExpression(node)
        ? node.properties.filter((p) => ts.isPropertyAssignment(p) && (key === '*' || propertyName(p) === key)).map((p) => p.initializer)
        : []
    );
  }
  if (!nodes.length) throw new Error(`trecho não encontrado em ${sourceFile.fileName}: ${select}`);
  return nodes.map((node) => node.getText(sourceFile)).join('\n');
}

/** `read(caminho)` devolve o conteúdo do arquivo relativo a frontend/. */
export function fingerprint(page, read) {
  const hash = createHash('sha256');
  const add = (label, text) => hash.update(`${label}\0${text.replace(/\r\n/g, '\n')}\0`);
  for (const file of [page.source, ...(page.extraSources ?? [])]) add(file, read(file));
  for (const { file, select } of page.texts ?? []) {
    add(`${file}#${select}`, selectText(ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true), select));
  }
  return hash.digest('hex').slice(0, 16);
}

/** Mantém a data de quem não mudou; quem mudou (ou é nova) recebe `today`. */
export function updateLastmod(current, prints, today) {
  return Object.fromEntries(
    Object.entries(prints).map(([path, hash]) => [path, current[path]?.hash === hash ? current[path] : { hash, date: today }])
  );
}
