import { readFileSync } from 'node:fs';
import path from 'node:path';

import { Head, Html, Main, NextScript } from 'next/document';

/**
 * Regra de carga da medição (public/compat/clarity.js, fonte única), lida no
 * servidor e embutida no <head>: sem pedido de rede, ela nunca segura uma tela
 * ao vivo. O _document só existe no servidor. Na Vercel o arquivo entra na
 * função pelo outputFileTracingIncludes do next.config.js.
 */
const CLARITY_SOURCE = readFileSync(path.join(process.cwd(), 'public', 'compat', 'clarity.js'), 'utf8');

/**
 * Igual ao documento padrão do Next, mais uma detecção de recursos que roda
 * antes de tudo, em ES3: marca o <html> com `no-flexgap` / `no-cssvars` em
 * navegador antigo. O CSS de compatibilidade (postcss-compat.js) só vale com
 * essas classes — em navegador novo elas nunca aparecem e nada muda.
 */
const FEATURE_DETECT = `(function(d){try{var h=d.documentElement,c=[],w=window;
if(!(w.CSS&&w.CSS.supports&&w.CSS.supports('--a','0')))c.push('no-cssvars');
var b=d.createElement('div'),s=b.style;s.display='flex';s.flexDirection='column';s.rowGap='1px';s.position='absolute';s.visibility='hidden';
b.appendChild(d.createElement('div'));b.appendChild(d.createElement('div'));h.appendChild(b);
if(b.scrollHeight!==1)c.push('no-flexgap');h.removeChild(b);
if(c.length)h.className=(h.className?h.className+' ':'')+c.join(' ');}catch(e){}})(document);`;

export default function Document() {
  return (
    <Html>
      <Head>
        <script dangerouslySetInnerHTML={{ __html: FEATURE_DETECT }} />
        {/* Antes do rl.js e do React. Não é next/script: nas telas universais
            (runtimeJS: false) o Next não emite os scripts dele. */}
        <script id="rl-clarity" dangerouslySetInnerHTML={{ __html: CLARITY_SOURCE }} />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
