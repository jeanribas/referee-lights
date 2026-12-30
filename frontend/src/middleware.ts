import { NextResponse, type NextRequest } from 'next/server';

/*
 * /admin sem prefixo de idioma: quem abre direto (favorito, histórico) com o
 * navegador em inglês ou espanhol vê a tela no idioma dele, como a página
 * inicial. Só vale sem cookie NEXT_LOCALE: quem já escolheu não muda.
 *
 * Roda antes da página, então a sala só é criada depois da troca de idioma.
 * Só o caminho cru `/admin` entra, então `/en-US/admin` não volta a redirecionar.
 * A query vai no Location; o hash o navegador mantém sozinho.
 * Redirect 307 (temporário), para o navegador não guardar a escolha.
 */
const ADMIN_LOCALE_BY_LANGUAGE: Record<string, string> = {
  en: 'en-US',
  es: 'es-ES'
};

// Host do cabeçalho: letras, números, ponto, hífen, dois-pontos (porta) e colchetes (IPv6)
const HOST_PATTERN = /^[A-Za-z0-9.\-:[\]]+$/;

export function middleware(request: NextRequest) {
  // Só o caminho cru `/admin`. O matcher do Next ignora o prefixo de idioma,
  // então sem isto `/en-US/admin` casaria e voltaria a redirecionar (loop).
  // request.url vem relativo ("/en-US/admin"): a base só serve para o parse
  const rawPath = new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '');
  if (rawPath !== '/admin') return NextResponse.next();
  if (request.cookies.has('NEXT_LOCALE')) return NextResponse.next();
  // Sala já criada (roomId na query): o painel escolhe o idioma da sala e não
  // pode ser mandado de volta ao idioma do navegador (laço sem cookie)
  if (request.nextUrl.searchParams.has('roomId')) return NextResponse.next();

  const acceptLanguage = request.headers.get('accept-language') ?? '';
  // Primeiro idioma da lista do navegador: "en-US,en;q=0.9" -> "en"
  const primary = acceptLanguage.split(/[,;-]/)[0]?.trim().toLowerCase() ?? '';
  const locale = Object.prototype.hasOwnProperty.call(ADMIN_LOCALE_BY_LANGUAGE, primary)
    ? ADMIN_LOCALE_BY_LANGUAGE[primary]
    : undefined;
  if (!locale) return NextResponse.next();

  // Location absoluto (o Next rejeita relativo), montado com o host que o
  // navegador pediu: IP da rede, TV, celular. Host malformado não derruba a
  // requisição: sem endereço válido, segue sem redirect.
  try {
    const requestHost = request.headers.get('host') ?? '';
    const host = HOST_PATTERN.test(requestHost) ? requestHost : request.nextUrl.host;
    const forwardedProto = (request.headers.get('x-forwarded-proto') ?? '').split(',')[0]?.trim().toLowerCase();
    const protocol = forwardedProto === 'https' || (!forwardedProto && request.nextUrl.protocol === 'https:') ? 'https' : 'http';
    const location = new URL(`${protocol}://${host}/${locale}/admin${request.nextUrl.search}`);
    return NextResponse.redirect(location.toString(), 307);
  } catch {
    return NextResponse.next();
  }
}

export const config = {
  matcher: '/admin'
};
