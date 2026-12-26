import type { AppLocale } from '@/lib/i18n/config';

/*
 * Textos das três páginas de guia (/powerlifting-light-system, /obs-overlay,
 * /any-competition) e dos blocos que apontam para elas. Ficam fora de messages.ts:
 * são textos longos, só destas páginas.
 *
 * Regra de conteúdo: só fato verificável no repositório (README, FAQ, código,
 * LICENSE) ou regra básica da IPF que o próprio app aplica. Nada de número de
 * usuário, campeonato atendido, depoimento, comparação, preço ou latência.
 */

export const GUIDE_SLUGS = ['powerlifting-light-system', 'obs-overlay', 'any-competition'] as const;
export type GuideSlug = (typeof GUIDE_SLUGS)[number];

export const GUIDE_PATHS: Record<GuideSlug, string> = {
  'powerlifting-light-system': '/powerlifting-light-system',
  'obs-overlay': '/obs-overlay',
  'any-competition': '/any-competition',
};

export type GuideTable = { head: [string, string]; rows: [string, string][] };

export type GuideImage = {
  src: string;
  width: number;
  height: number;
  alt: string;
  caption?: string;
};

export type GuideSection = {
  id: string;
  title: string;
  paragraphs?: string[];
  steps?: string[];
  bullets?: string[];
  table?: GuideTable;
  image?: GuideImage;
};

export type GuideQuestion = { q: string; a: string };

export type Guide = {
  navLabel: string;
  metaTitle: string;
  metaDescription: string;
  h1: string;
  subtitle: string;
  sections: GuideSection[];
  questions: GuideQuestion[];
};

export type GuideUi = {
  home: string;
  backHome: string;
  guidesTitle: string;
  guidesDesc: string;
  guidesDescItems: Record<GuideSlug, string>;
  questionsTitle: string;
  cta: string;
  relatedTitle: string;
  faqGuidesLabel: string;
  windowsOfflineLinkLabel: string;
};

const EN: Record<GuideSlug, Guide> = {
  'powerlifting-light-system': {
    navLabel: 'Powerlifting light system',
    metaTitle: 'Powerlifting Light System: Setup Guide',
    metaDescription:
      'How to set up a powerlifting light system with phones for three referees and a TV or projector: equipment, roles, and a check before the first attempt.',
    h1: 'How to set up a powerlifting light system',
    subtitle:
      'A plan for three referees, one display and a free web app: the equipment, who does what, and the check to run before the first attempt.',
    sections: [
      {
        id: 'how-the-lights-work',
        title: 'How the lights work',
        paragraphs: [
          'Each referee taps GOOD LIFT for a white light, or card 1, 2 or 3 for a red light. There is no separate NO LIFT button: the card gives the red light and its reason. A referee can change the vote until the lights are shown.',
          'The three lights appear together once all three referees have voted. Until then, each vote shows as a pending ring on the admin panel, and its color stays hidden.',
          'Two matching votes decide the result in the app: two white lights are a good lift; two red lights are no lift. The optional automatic key presses (F1 and F10) use this same rule.',
          'A referee can mark up to three numbered cards. The app shows them as colored squares: 1 is red, 2 is blue and 3 is yellow. Cards are recorded only on red lights and shown after the reveal.',
          'The decision clears by itself 10 seconds after it appears, and the next attempt starts with the timer back at 60 seconds.',
        ],
      },
      {
        id: 'equipment',
        title: 'What you need',
        paragraphs: [
          'The app runs in the browser, so the list is about screens and connections, not software to buy.',
        ],
        table: {
          head: ['Item', 'What it is for'],
          rows: [
            ['A computer with a browser', 'Runs the admin panel, where you manage the session and the timer and follow the lights. Any computer with Chrome, Edge or Firefox works.'],
            ['A TV or projector', 'Shows the display page full screen, so the audience and the lifter can see the decision.'],
            ['Three phones', 'One per referee. Each one opens its console from a QR code. Nothing to install.'],
            ['A connection', 'Internet for the online version. A local Wi-Fi network is enough for the Windows package, which runs without internet.'],
          ],
        },
      },
      {
        id: 'roles',
        title: 'Who does what',
        paragraphs: [
          'Decide the roles before the day.',
        ],
        bullets: [
          'Operator: creates the session, watches the admin panel and runs the timer and the intervals.',
          'Three referees: vote on their own phone, from the left, center and right consoles. The center referee can also start, pause and reset the time.',
          'Timekeeper (optional): can use the standalone timer page, /timer, so the operator does not have to watch the clock.',
          'Display: someone who keeps the TV on the display page, in full screen.',
          'Broadcast (optional): whoever sets up the legend page in OBS. See the OBS guide.',
        ],
      },
      {
        id: 'setup',
        title: 'Setup, step by step',
        steps: [
          'Open the admin panel and create a session. It gives you a room code and an admin PIN. Write both down.',
          'On the admin panel, click Open Display and set it to full screen on the TV. If the TV is on another computer, copy that address to it.',
          'Show each referee their QR code. The referee scans it with the phone camera and the console opens in the browser.',
          'Run a test attempt: the three referees vote, the lights appear together on the display, and the decision clears after 10 seconds.',
          'Set the timer on the admin panel. The main timer beeps in the last 10 seconds, and the interval countdown does too.',
          'Click once anywhere on the display page before the competition. Browsers only play sound after a click or a key press.',
        ],
        image: {
          src: '/screenshots/guides/panel-en.jpg',
          width: 1280,
          height: 800,
          alt: 'Admin panel with the room code, the timer, the interval and the buttons for the QR codes, display and legend',
        },
      },
      {
        id: 'check',
        title: 'Check before the first attempt',
        paragraphs: [
          'Run this list on the day, with the real phones and the real screen. A test at your desk is not enough.',
        ],
        bullets: [
          'Each QR code opens the correct console: left, center and right.',
          'Each vote shows as a pending ring on the admin panel, and its color appears only when the three lights are shown.',
          'The display is full screen, and the lights can be read from the platform.',
          'The lights appear on the display once all three have voted, and they clear 10 seconds later on their own.',
          'The timer counts 60 seconds, and the sound plays after the first click.',
          'The room code and PIN are written down, and a second device has the admin panel open.',
        ],
      },
      {
        id: 'placement',
        title: 'Placing the screens',
        paragraphs: [
          'Put the three referees where each one can see the lifter clearly. The display should face the audience and the scoring table.',
          'Keep the phones charged, with a spare charger, and in a position where the referee can press the vote button without looking away from the lifter.',
        ],
      },
      {
        id: 'offline',
        title: 'If the internet fails',
        paragraphs: [
          'The online version needs internet on the computer and on the phones. The Windows package runs the whole system on the local Wi-Fi network without internet, so it is the backup to plan for. The install steps are on the Windows page.',
        ],
      },
    ],
    questions: [
      {
        q: 'Can I use an ordinary TV connected to a laptop as the display?',
        a: 'Yes. The display is a web page, so it works on any screen that a browser can show full screen. Open the page in the browser of the device connected to the TV, then turn on full screen.',
      },
      {
        q: 'Why does the display page stay silent?',
        a: 'Browsers block sound until the page receives a click or a key press. Click once on the display page before the first attempt.',
      },
      {
        q: 'What if the computer restarts in the middle of the competition?',
        a: 'Open the admin panel again and join the existing session with the room code and the PIN. Then reopen the display page, and send the QR codes again to any referee whose page was closed.',
      },
    ],
  },
  'obs-overlay': {
    navLabel: 'OBS overlay',
    metaTitle: 'Powerlifting OBS Overlay: Lights, Countdown',
    metaDescription:
      'Add referee lights and the interval countdown to a live stream: the legend page as an OBS browser source, cropping, background and a delay check.',
    h1: 'Powerlifting OBS overlay: lights and interval countdown on your live stream',
    subtitle:
      'The legend screen is built for broadcast. Set it up once for the room, add it to OBS, then test it with a real vote before the stream goes live.',
    sections: [
      {
        id: 'legend',
        title: 'What the legend screen shows',
        paragraphs: [
          'The legend screen shows the three referee lights and the interval countdown. The 60-second attempt clock appears on the display, not on the legend. The legend is a second view of the same room, so every vote and every countdown change reaches it in real time.',
          'Settings are saved per room. When you click Save on the legend, the look applies to every legend in that room, so a reload or a second source shows the same result.',
          'Before going live, click Hide frames and Hide dashed line, then click Save. The page also has a footer with “Open Source” and “assist.com.br”, so frame the bottom of the source as well as the top bar. Then only the lights and the interval countdown remain. Check that the room code in the address matches your display: a legend from another room shows another meet.',
        ],
      },
      {
        id: 'open',
        title: 'Open the legend for your room',
        steps: [
          'In the admin panel, click Open Legend. The page opens with the room code and the PIN in its address.',
          'Choose the look: background color, countdown color (labelled Timer in the palette), digit format (mm:ss or hh:mm:ss), the dashed line and the frames.',
          'Click Save. The look is stored for the room.',
        ],
      },
      {
        id: 'obs',
        title: 'Add it to OBS',
        steps: [
          'In OBS, add a Browser Source to the scene.',
          'Paste the legend address. Copy it from the browser’s address bar, so the room code and PIN are in it.',
          'Crop the top bar and the footer: hold Alt and drag the top and bottom edges of the source. The bar is the control strip of the app and should stay out of the stream.',
          'Place the source over the video, or in the lower band of the scene where you want the lights and the countdown.',
          'To change the look during the stream, right-click the source, choose Interact, make the change and click Save.',
        ],
      },
      {
        id: 'background',
        title: 'Background: transparent or solid',
        paragraphs: [
          'The legend starts with a transparent background. If the scene already has an image or video behind the lights, keep it that way.',
          'If you need a solid background to key out, click Background color, choose green under Custom color and click Save. Then apply OBS’s Chroma Key filter with that green. Avoid red, white, blue and yellow: the key would erase lights or cards. The capture below uses a green background.',
        ],
        image: {
          src: '/screenshots/guides/legend-en.jpg',
          width: 1280,
          height: 720,
          alt: 'Legend screen on a green background, with two white lights, one red light with its card and the interval countdown',
          caption: 'Legend screen on a green background, ready for Chroma Key.',
        },
      },
      {
        id: 'delay',
        title: 'Test the delay before going live',
        paragraphs: [
          'Open OBS on the computer you will use on the day, with the same scene and the same source. Then run a short private stream or a local recording.',
          'Ask a referee to vote, then compare the moment the light changes on the display with the moment it appears in the recording. That gap is the delay of your setup: the browser, the network and your streaming service all add to it.',
          'Run the test on the connection you will use on the day. A test on a different connection won’t tell you much.',
        ],
      },
      {
        id: 'steady',
        title: 'Keep the stream steady',
        bullets: [
          'You do not need to keep a browser tab open: the Browser Source loads the legend inside OBS.',
          'The legend asks the browser to keep the screen awake while the page is open.',
          'Check the crop again whenever you change the scene or the canvas resolution.',
          'Show the display page to the audience in the room, and use the legend only for the stream.',
        ],
      },
    ],
    questions: [
      {
        q: 'Does the browser source need internet?',
        a: 'In the online version, yes: the legend loads from the server, so the computer running OBS must be able to reach it. With the Windows package, the address is on the local network, so OBS has to run on a machine that can reach that address on the same network.',
      },
      {
        q: 'Can the admin panel stay on the same computer as OBS?',
        a: 'Yes. The admin panel and OBS run in separate windows on the same computer. The lights come from the referees, not from the OBS scene, so both just need to use the same room code.',
      },
      {
        q: 'What do I do if the lights stop updating in the stream?',
        a: 'If the lights stop, open the source properties in OBS, use “Refresh cache of current page” and cast a test vote. To see the connection status, use Interact.',
      },
    ],
  },
  'any-competition': {
    navLabel: 'Any competition',
    metaTitle: 'Any powerlifting meet, attempt by attempt',
    metaDescription: 'Referee Lights serves any powerlifting competition: see the app through every attempt, the intervals, the broadcast and without internet.',
    h1: 'Referee lights for any competition',
    subtitle: 'Referee Lights serves any powerlifting competition. Here is what it does while the meet is running, from the first lifter to the last.',
    sections: [
      {
        id: 'who-operates',
        title: 'Who operates what',
        table: {
          head: ['Station', 'What it does'],
          rows: [
            ['Admin panel', 'Runs the official time and the interval, follows the votes as they arrive and brings up the QR codes when someone needs to reopen their screen.'],
            ['Display', 'The screen facing the audience. It shows the time, the lights and, once the interval is started, its countdown.'],
            ['Center referee', 'Votes on their own phone and can also start, pause and reset the official time.'],
            ['Side referees', 'Vote on their own phones, one on the left and one on the right.'],
            ['Broadcast', 'Looks after the legend page in OBS, added as a Browser Source: transparent background by default, with the lights and the interval countdown.'],
          ],
        },
      },
      {
        id: 'each-attempt',
        title: 'What happens on every attempt',
        steps: [
          'The 60-second clock is started from the panel or by the center referee. The display beeps through the final 10 seconds.',
          'Each referee taps the white light (GOOD LIFT) or a card (1 red, 2 blue, 3 yellow), which counts as a red light. The panel shows who has voted without revealing the color.',
          'On the third vote all three lights come on at once, together with any cards marked.',
          'After 10 seconds the decision goes dark and the clock returns to 1:00, stopped, ready for the next call.',
        ],
        image: {
          src: '/screenshots/guides/display-en.jpg',
          width: 1280,
          height: 720,
          alt: 'Display screen with the decision on an attempt: two white lights, one red light with its card and the clock',
        },
      },
      {
        id: 'intervals',
        title: 'Between blocks: the interval',
        paragraphs: [
          'On the panel, fill in hours, minutes and seconds in the Interval block and click Set. The lights stay on the display until you click Start.',
          'During the interval there are two countdowns: one to the next round and one to the close of attempt changes, which ends three minutes earlier. When the interval reaches zero, the display goes back to the lights by itself.',
        ],
      },
      {
        id: 'before-you-start',
        title: 'Before calling the first lifter',
        bullets: [
          'All three consoles show Connected.',
          'The clock reads 1:00 and any planned interval is set but not started.',
          'Someone has clicked once on the display screen so the browser allows sound.',
          'Whoever is on the panel knows that Generate new links disconnects the referees: leave it alone during the meet unless you mean it.',
        ],
      },
      {
        id: 'phone-drops',
        title: 'If a referee\'s phone drops',
        paragraphs: [
          'The console says it has no connection, locks its buttons and keeps trying on its own. A vote that had already arrived still counts.',
          'If the device does not come back, take another one and scan the same QR code for that position, under Show QR Codes on the panel. The link is unchanged and the other two referees stay connected.',
          'If the console says a tap was not recorded or got no response, the referee checks whether the button is marked before tapping again.',
        ],
      },
      {
        id: 'internet-drops',
        title: 'If the internet drops',
        paragraphs: [
          'The screens report that they have lost the server and reconnect when the network returns. The room is still held there, and a clock that was running keeps counting.',
          'To avoid depending on the internet, run the competition with the Windows package on the venue Wi-Fi. It is a server of its own: create the session on it before you begin and hand out the QR codes from that session.',
        ],
      },
      {
        id: 'online-or-windows',
        title: 'Online or on Windows',
        paragraphs: [
          'Online, each screen opens in the browser with nothing to install. The Windows version, RefereeLights.exe, runs the whole system from one computer on the local network, with no internet. The panel, display, referees and broadcast work from that computer’s address.',
        ],
      },
    ],
    questions: [
      {
        q: 'The lights did not come on. What should we look at first?',
        a: 'They need all three votes. Check on the panel which position has not voted yet and look at that referee’s phone.',
      },
      {
        q: 'Can a referee change a vote?',
        a: 'Yes, as long as the three lights are not showing. After that the color is locked; a referee who gave red can still adjust the card while the decision is on screen.',
      },
      {
        q: 'Can the clock be run from another device?',
        a: 'Yes. The timer page, /timer, opened with the room code and PIN, also starts and stops the time and the interval.',
      },
    ],
  },
};

const PT: Record<GuideSlug, Guide> = {
  'powerlifting-light-system': {
    navLabel: 'Sistema de luzes',
    metaTitle: 'Sistema de luzes para powerlifting: guia',
    metaDescription:
      'Como montar luzes de arbitragem com celulares para três árbitros e uma TV ou projetor: equipamento, papéis e conferência antes da primeira tentativa.',
    h1: 'Como montar um sistema de luzes de powerlifting',
    subtitle:
      'Um roteiro para três árbitros, uma tela de exibição e um app web gratuito: o que levar, quem faz o quê e a conferência antes da primeira tentativa.',
    sections: [
      {
        id: 'como-funcionam-as-luzes',
        title: 'Como funcionam as luzes',
        paragraphs: [
          'Cada árbitro toca em GOOD LIFT para a luz branca, ou no cartão 1, 2 ou 3 para a luz vermelha. Não há um botão NO LIFT: o cartão já dá a luz vermelha e mostra o motivo. Enquanto as luzes não forem mostradas, o árbitro pode mudar o voto.',
          'As três luzes aparecem juntas depois que os três votam. Até lá, cada voto aparece como um anel pendente no painel administrativo, e a cor fica oculta.',
          'Dois votos iguais decidem no app: duas luzes brancas validam o movimento; duas vermelhas invalidam. O envio automático de teclas (F1 e F10), opcional, usa a mesma regra.',
          'O árbitro pode marcar até três cartões numerados. O app mostra cada um como um quadrado colorido: 1 é vermelho, 2 é azul e 3 é amarelo. Os cartões são registrados só nas luzes vermelhas e aparecem depois da revelação.',
          'A decisão some sozinha 10 segundos depois de aparecer, e a próxima tentativa começa com o cronômetro de volta em 60 segundos.',
        ],
      },
      {
        id: 'equipamento',
        title: 'O que levar',
        paragraphs: [
          'O app roda no navegador, então a lista é sobre telas e conexões, não sobre software para comprar.',
        ],
        table: {
          head: ['Item', 'Para que serve'],
          rows: [
            ['Um computador com navegador', 'Roda o painel administrativo, onde se controlam a sessão e o cronômetro e se acompanham as luzes. Serve qualquer computador com Chrome, Edge ou Firefox.'],
            ['Uma TV ou projetor', 'Mostra a tela de exibição em tela cheia, para a plateia e o atleta verem a decisão.'],
            ['Três celulares', 'Um para cada árbitro. Cada um abre o seu console pelo QR Code. Não precisa instalar nada.'],
            ['Uma conexão', 'Internet para a versão online. Para o pacote do Windows basta uma rede Wi-Fi local, que funciona sem internet.'],
          ],
        },
      },
      {
        id: 'papeis',
        title: 'Quem faz o quê',
        paragraphs: [
          'Defina os papéis antes do dia.',
        ],
        bullets: [
          'Operador: cria a sessão, acompanha as luzes no painel administrativo e controla o cronômetro e os intervalos.',
          'Três árbitros: votam no próprio celular, nos consoles da esquerda, do centro e da direita. O árbitro central também inicia, pausa e zera o tempo.',
          'Cronometrista (opcional): pode usar a tela de cronômetro independente, em /timer, para o operador não precisar acompanhar o relógio.',
          'Responsável pela tela: garante que a TV continue na tela de exibição, em tela cheia.',
          'Transmissão (opcional): quem monta a legenda no OBS. Veja o guia de OBS.',
        ],
      },
      {
        id: 'montagem',
        title: 'Montagem passo a passo',
        steps: [
          'Abra o painel e crie a sessão. Ele gera o código da sala e o PIN administrativo. Anote os dois.',
          'No painel, clique em “Ir para Display” e coloque em tela cheia na TV. Se a TV está em outro computador, copie esse endereço para ele.',
          'Mostre a cada árbitro o seu QR Code. Ele aponta a câmera do celular e o console abre no navegador.',
          'Faça uma tentativa de teste: os três árbitros votam, e as luzes aparecem juntas na tela de exibição.',
          'Ajuste o cronômetro no painel. O principal emite bipes nos últimos 10 segundos, e a contagem do intervalo também.',
          'Clique uma vez na tela de exibição antes da competição. Os navegadores só tocam som depois de um clique ou de uma tecla.',
        ],
        image: {
          src: '/screenshots/guides/panel-pt.jpg',
          width: 1280,
          height: 800,
          alt: 'Painel administrativo com o código da sala, o cronômetro, o intervalo e os botões de QR Code, display e legenda',
        },
      },
      {
        id: 'conferencia',
        title: 'Conferência antes da primeira tentativa',
        paragraphs: [
          'Faça esta lista no dia, com os celulares e a tela reais. Testar na mesa do escritório não basta.',
        ],
        bullets: [
          'Cada QR Code abre o console certo: esquerda, centro e direita.',
          'Cada voto aparece como um anel pendente no painel, e a cor só aparece quando as três luzes são mostradas.',
          'A tela de exibição está em tela cheia e as luzes podem ser lidas da plataforma.',
          'As luzes aparecem na tela depois que os três votam, e somem sozinhas 10 segundos depois.',
          'O cronômetro conta 60 segundos, e o som toca depois do primeiro clique.',
          'O código da sala e o PIN estão anotados, e há um segundo aparelho com o painel aberto.',
        ],
      },
      {
        id: 'posicionamento',
        title: 'Posicionamento das telas',
        paragraphs: [
          'Coloque os três árbitros onde cada um enxerga bem o atleta. A tela de exibição deve ficar de frente para a plateia e para a mesa de arbitragem.',
          'Deixe os celulares carregados, com um carregador reserva, em uma posição que permita apertar o botão de voto sem tirar os olhos do atleta.',
        ],
      },
      {
        id: 'sem-internet',
        title: 'Se a internet cair',
        paragraphs: [
          'A versão online precisa de internet no computador e nos celulares. O pacote do Windows roda o sistema inteiro na rede Wi-Fi local, sem internet, então é o plano de contingência. Os passos de instalação estão na página do Windows.',
        ],
      },
    ],
    questions: [
      {
        q: 'Posso usar uma TV comum ligada a um notebook como tela de exibição?',
        a: 'Pode. A tela de exibição é uma página web, então funciona em qualquer tela que um navegador consiga mostrar em tela cheia. Abra a página no navegador do aparelho ligado à TV e ative a tela cheia.',
      },
      {
        q: 'Por que a tela de exibição não toca nenhum som?',
        a: 'Porque o navegador bloqueia o som até a página receber um clique ou uma tecla. Clique uma vez na tela de exibição antes da primeira tentativa.',
      },
      {
        q: 'E se o computador reiniciar no meio da competição?',
        a: 'Abra o painel de novo e entre na sessão existente com o código da sala e o PIN. Depois reabra a tela de exibição e, se alguma página de árbitro foi fechada, envie o QR Code de novo para aquele árbitro.',
      },
    ],
  },
  'obs-overlay': {
    navLabel: 'Overlay no OBS',
    metaTitle: 'Overlay OBS powerlifting: luzes e intervalo',
    metaDescription:
      'Leve as luzes e a contagem do intervalo para a live: a legenda como fonte de navegador no OBS, recorte, fundo e teste de atraso.',
    h1: 'Overlay de powerlifting no OBS: luzes e contagem do intervalo na sua live',
    subtitle:
      'A tela de legenda foi feita para transmissão. Configure uma vez por sala, adicione no OBS e teste com um voto real antes de entrar no ar.',
    sections: [
      {
        id: 'legenda',
        title: 'O que a legenda mostra',
        paragraphs: [
          'A tela de legenda mostra as três luzes dos árbitros e a contagem do intervalo. O minuto da tentativa aparece no display, não na legenda. A legenda é uma segunda visão da mesma sala: cada voto e cada mudança no intervalo chegam a ela em tempo real.',
          'As configurações ficam salvas por sala. Ao clicar em Salvar na legenda, o visual vale para todas as legendas daquela sala, então um recarregamento ou uma segunda fonte mostram o mesmo resultado.',
          'Antes de entrar no ar, clique em “Ocultar Molduras” e “Ocultar Linha” e depois em Salvar. A página também tem um rodapé com “Open Source” e “assist.com.br”, então enquadre a parte de baixo da fonte, além da barra de cima. Assim só ficam as luzes e a contagem do intervalo. Confira se o código da sala no endereço é o mesmo da sua tela de exibição: uma legenda de outra sala mostra outra competição.',
        ],
      },
      {
        id: 'abrir',
        title: 'Abra a legenda da sua sala',
        steps: [
          'No painel administrativo, clique no botão Legenda. A página abre com o código da sala e o PIN no endereço.',
          'Escolha o visual: cor de fundo, cor da contagem (na paleta, “Cronômetro”), formato dos dígitos (mm:ss ou hh:mm:ss), linha tracejada e molduras.',
          'Clique em Salvar. O visual fica gravado para a sala.',
        ],
      },
      {
        id: 'obs',
        title: 'Adicione no OBS',
        steps: [
          'No OBS, adicione uma Fonte de Navegador à cena.',
          'Cole o endereço da legenda. Copie-o da barra de endereço do navegador, para que o código da sala e o PIN estejam nele.',
          'Recorte a barra superior e o rodapé: segure Alt e arraste as bordas de cima e de baixo da fonte. A barra é o painel de controle do app e deve ficar fora da transmissão.',
          'Posicione a fonte sobre o vídeo, ou na faixa inferior da cena, onde as luzes e a contagem devem aparecer.',
          'Para mudar o visual durante a live, clique com o botão direito na fonte, escolha Interagir, faça a mudança e clique em Salvar.',
        ],
      },
      {
        id: 'fundo',
        title: 'Fundo: transparente ou sólido',
        paragraphs: [
          'A legenda começa com fundo transparente. Se a cena já tem imagem ou vídeo por baixo das luzes, mantenha assim.',
          'Se você precisar de um fundo sólido para recortar, clique em “Cor de Fundo”, escolha verde em “Cor custom” e clique em Salvar. Depois aplique o filtro Chroma Key do OBS com esse verde. Evite vermelho, branco, azul e amarelo: o filtro apagaria luzes ou cartões. A captura abaixo usa fundo verde.',
        ],
        image: {
          src: '/screenshots/guides/legend-pt.jpg',
          width: 1280,
          height: 720,
          alt: 'Tela de legenda sobre fundo verde, com duas luzes brancas, uma vermelha com o cartão e a contagem do intervalo',
          caption: 'Tela de legenda sobre fundo verde, pronta para o Chroma Key.',
        },
      },
      {
        id: 'atraso',
        title: 'Teste o atraso antes de entrar no ar',
        paragraphs: [
          'Abra o OBS no computador que será usado no dia, com a mesma cena e a mesma fonte. Faça uma transmissão privada curta ou uma gravação local.',
          'Peça um voto a um árbitro e compare o momento em que a luz muda na tela de exibição com o momento em que ela aparece na gravação. Essa diferença é o atraso da sua montagem: o navegador, a rede e o serviço de transmissão somam tempo.',
          'Faça o teste com a conexão que será usada no dia. Um teste em outra conexão não diz nada sobre a sua.',
        ],
      },
      {
        id: 'estavel',
        title: 'Para a transmissão ficar estável',
        bullets: [
          'Não é preciso deixar aba aberta no navegador: a Fonte de Navegador carrega a legenda dentro do OBS.',
          'A legenda pede ao navegador que mantenha a tela acesa enquanto a página estiver aberta.',
          'Confira o recorte de novo sempre que mudar a cena ou a resolução da tela do OBS.',
          'Mostre a tela de exibição para a plateia na sala, e use a legenda só para a transmissão.',
        ],
      },
    ],
    questions: [
      {
        q: 'A fonte de navegador precisa de internet?',
        a: 'Na versão online, sim: a legenda carrega do servidor, então o computador com o OBS precisa alcançá-lo. No pacote do Windows, o endereço fica na rede local, e o OBS precisa estar numa máquina que alcance esse endereço na mesma rede.',
      },
      {
        q: 'Posso deixar o painel administrativo no mesmo computador do OBS?',
        a: 'Pode. O painel e o OBS rodam em janelas separadas no mesmo computador. As luzes vêm dos árbitros, e não da cena do OBS, então os dois só precisam usar o mesmo código de sala.',
      },
      {
        q: 'O que faço se as luzes pararem de mudar na transmissão?',
        a: 'Se as luzes pararem, abra as propriedades da fonte no OBS, use “Atualizar cache da página atual” e faça um voto de teste. Para ver o status da conexão, use Interagir.',
      },
    ],
  },
  'any-competition': {
    navLabel: 'Qualquer competição',
    metaTitle: 'Qualquer competição, tentativa a tentativa',
    metaDescription: 'O Referee Lights atende qualquer competição de powerlifting: veja o app em cada tentativa, nos intervalos, na transmissão e sem internet.',
    h1: 'Luzes de arbitragem para qualquer competição',
    subtitle: 'O Referee Lights atende qualquer competição de powerlifting. Veja o que ele faz com a prova em andamento, do primeiro atleta ao último.',
    sections: [
      {
        id: 'quem-opera',
        title: 'Quem opera o quê',
        table: {
          head: ['Posto', 'O que faz'],
          rows: [
            ['Painel', 'Comanda o tempo oficial e o intervalo, acompanha os votos que chegam e mostra os QR Codes quando alguém precisa reabrir a própria tela.'],
            ['Exibição', 'A tela voltada para o público. Mostra o tempo, as luzes e, quando o intervalo é iniciado, a contagem dele.'],
            ['Árbitro central', 'Vota no próprio celular e também inicia, pausa e reseta o tempo oficial.'],
            ['Árbitros laterais', 'Votam no próprio celular, um à esquerda e outro à direita.'],
            ['Transmissão', 'Cuida da legenda no OBS, adicionada como Fonte de Navegador: fundo transparente por padrão, com as luzes e a contagem do intervalo.'],
          ],
        },
      },
      {
        id: 'cada-tentativa',
        title: 'O que acontece em cada tentativa',
        steps: [
          'O tempo de 60 segundos é iniciado pelo painel ou pelo árbitro central. A exibição bipa nos 10 segundos finais.',
          'Cada árbitro toca na luz branca (GOOD LIFT) ou em um cartão (1 vermelho, 2 azul, 3 amarelo), que vale luz vermelha. No painel aparece quem já votou, sem revelar a cor.',
          'Com o terceiro voto, as três luzes se acendem de uma vez, junto com os cartões marcados.',
          'Depois de 10 segundos a decisão se apaga e o tempo volta para 1:00, parado, à espera da próxima chamada.',
        ],
        image: {
          src: '/screenshots/guides/display-pt.jpg',
          width: 1280,
          height: 720,
          alt: 'Tela de exibição com a decisão de uma tentativa: duas luzes brancas, uma vermelha com o cartão e o tempo',
        },
      },
      {
        id: 'intervalos',
        title: 'Entre um bloco e outro: o intervalo',
        paragraphs: [
          'No painel, preencha horas, minutos e segundos no bloco Intervalo e clique em Definir. As luzes continuam na exibição até você clicar em Iniciar.',
          'Durante o intervalo aparecem duas contagens: a do próximo round e a da troca das pedidas, que termina três minutos antes. Quando o intervalo chega a zero, a exibição volta sozinha para as luzes.',
        ],
      },
      {
        id: 'antes-de-comecar',
        title: 'Antes de chamar o primeiro atleta',
        bullets: [
          'Os três consoles mostram Conectado.',
          'O tempo está em 1:00 e o intervalo, se já houver um previsto, está definido mas não iniciado.',
          'Alguém clicou uma vez na tela de exibição, para o navegador liberar o som.',
          'Quem está no painel sabe que o botão Gerar novos links desconecta os árbitros: não é para usar no meio da prova sem motivo.',
        ],
      },
      {
        id: 'celular-caiu',
        title: 'Se o celular de um árbitro cair',
        paragraphs: [
          'O console avisa que está sem conexão, trava os botões e tenta voltar sozinho. Um voto que já tinha chegado continua valendo.',
          'Se o aparelho não voltar, pegue outro e leia o mesmo QR Code daquela posição, no botão Mostrar QR Codes do painel. O link não muda, e os outros dois árbitros seguem conectados.',
          'Se o console disser que o toque não foi registrado ou ficou sem resposta, o árbitro confere se o botão está marcado antes de tocar de novo.',
        ],
      },
      {
        id: 'internet-caiu',
        title: 'Se a internet cair',
        paragraphs: [
          'As telas avisam que perderam o servidor e reconectam quando a rede volta. A sala continua guardada nele, e o tempo que estava correndo segue contando.',
          'Para não depender de internet, rode a competição com o pacote do Windows, na rede Wi-Fi do local. Ele é um servidor próprio: crie a sessão nele antes de começar e distribua os QR Codes dessa sessão.',
        ],
      },
      {
        id: 'online-ou-windows',
        title: 'Online ou no Windows',
        paragraphs: [
          'Na versão online, cada tela abre no navegador, sem nada para instalar. A versão para Windows, o RefereeLights.exe, roda o sistema inteiro a partir de um computador na rede local, sem internet. Painel, exibição, árbitros e transmissão passam a usar o endereço dele.',
        ],
      },
    ],
    questions: [
      {
        q: 'As luzes não apareceram. O que olhar primeiro?',
        a: 'Elas dependem dos três votos. Veja no painel qual posição ainda não votou e confira o celular daquele árbitro.',
      },
      {
        q: 'Um árbitro pode mudar o voto?',
        a: 'Enquanto as três luzes não apareceram, sim. Depois disso a cor fica travada; quem deu vermelho ainda consegue ajustar o cartão enquanto a decisão está na tela.',
      },
      {
        q: 'Dá para controlar o tempo de outro aparelho?',
        a: 'Sim. A página de cronômetro, em /timer, aberta com o código e o PIN da sala, também inicia e para o tempo e o intervalo.',
      },
    ],
  },
};

const ES: Record<GuideSlug, Guide> = {
  'powerlifting-light-system': {
    navLabel: 'Sistema de luces',
    metaTitle: 'Sistema de luces para powerlifting: guía',
    metaDescription:
      'Cómo armar un sistema de luces de arbitraje con celulares para tres jueces y una TV o proyector: equipo, roles y revisión antes del primer intento.',
    h1: 'Cómo armar un sistema de luces para powerlifting',
    subtitle:
      'Un plan para tres jueces, una pantalla de exhibición y una app web gratuita: qué llevar, quién hace qué y la revisión antes del primer intento.',
    sections: [
      {
        id: 'como-funcionan-las-luces',
        title: 'Cómo funcionan las luces',
        paragraphs: [
          'Cada juez toca GOOD LIFT para la luz blanca, o la tarjeta 1, 2 o 3 para la luz roja. No hay un botón NO LIFT: la tarjeta ya da la luz roja e indica el motivo. Mientras las luces no se hayan mostrado, el juez puede cambiar su voto.',
          'Las tres luces aparecen juntas cuando los tres han votado. Hasta entonces, cada voto aparece como un anillo pendiente en el panel de administración, y el color queda oculto.',
          'Dos votos iguales deciden en la app: dos luces blancas dan el levantamiento por válido, y dos rojas lo dan por no válido. El envío automático de teclas (F1 y F10), opcional, usa esta misma regla.',
          'El juez puede marcar hasta tres tarjetas numeradas. La app las muestra como cuadrados de color: 1 es rojo, 2 es azul y 3 es amarillo. Las tarjetas solo se registran en las luces rojas y aparecen después de la revelación.',
          'La decisión desaparece sola 10 segundos después de aparecer, y el siguiente intento empieza con el cronómetro de nuevo en 60 segundos.',
        ],
      },
      {
        id: 'equipo',
        title: 'Qué necesitas',
        paragraphs: [
          'La app se ejecuta en el navegador, así que la lista trata de pantallas y conexiones, no de software para comprar.',
        ],
        table: {
          head: ['Elemento', 'Para qué sirve'],
          rows: [
            ['Una computadora con navegador', 'Ejecuta el panel de administración, desde donde se controlan la sesión y el cronómetro y se siguen las luces. Sirve cualquier equipo con Chrome, Edge o Firefox.'],
            ['Una TV o un proyector', 'Muestra la pantalla de exhibición a pantalla completa, para que el público y el atleta vean la decisión.'],
            ['Tres celulares', 'Uno por juez. Cada uno abre su consola con el código QR. No hay nada que instalar.'],
            ['Una conexión', 'Internet para la versión en línea. Para el paquete de Windows basta una red Wi-Fi local, que funciona sin internet.'],
          ],
        },
      },
      {
        id: 'roles',
        title: 'Quién hace qué',
        paragraphs: [
          'Define los roles antes del día.',
        ],
        bullets: [
          'Operador: crea la sesión, sigue las luces en el panel de administración y controla el cronómetro y los intervalos.',
          'Tres jueces: votan desde su propio celular, en las consolas izquierda, centro y derecha. El juez central también inicia, pausa y reinicia el tiempo.',
          'Cronometrador (opcional): puede usar la página de cronómetro independiente, en /timer, para que el operador no tenga que mirar el reloj.',
          'Responsable de la pantalla: se asegura de que la TV siga en la pantalla de exhibición, a pantalla completa.',
          'Transmisión (opcional): quien arma la leyenda en OBS. Mira la guía de OBS.',
        ],
      },
      {
        id: 'montaje',
        title: 'Montaje paso a paso',
        steps: [
          'Abre el panel y crea la sesión. Te dará un código de sala y un PIN de administrador. Anota los dos.',
          'En el panel, haz clic en “Abrir display” y ponlo a pantalla completa en la TV. Si la TV está en otra computadora, copia allí esa dirección.',
          'Muestra a cada juez su código QR. Lo escanea con la cámara del celular y la consola se abre en el navegador.',
          'Haz un intento de prueba: los tres jueces votan y las luces aparecen juntas en la pantalla de exhibición.',
          'Ajusta el cronómetro en el panel. El principal emite pitidos en los últimos 10 segundos, y la cuenta del intervalo también.',
          'Haz clic una vez en la pantalla de exhibición antes de la competencia. Los navegadores solo reproducen sonido después de un clic o de una tecla.',
        ],
        image: {
          src: '/screenshots/guides/panel-es.jpg',
          width: 1280,
          height: 800,
          alt: 'Panel de administración con el código de sala, el temporizador, el intervalo y los botones de códigos QR, display y leyenda',
        },
      },
      {
        id: 'revision',
        title: 'Revisión antes del primer intento',
        paragraphs: [
          'Haz esta lista el día de la competencia, con los celulares y la pantalla reales. Probar solo en la oficina no basta.',
        ],
        bullets: [
          'Cada código QR abre la consola correcta: izquierda, centro y derecha.',
          'Cada voto aparece como un anillo pendiente en el panel, y el color solo se ve cuando aparecen las tres luces.',
          'La pantalla de exhibición está a pantalla completa y las luces se pueden leer desde la plataforma.',
          'Las luces aparecen en la pantalla cuando los tres han votado, y desaparecen solas 10 segundos después.',
          'El cronómetro cuenta 60 segundos, y el sonido se oye después del primer clic.',
          'El código de sala y el PIN están anotados, y hay un segundo dispositivo con el panel abierto.',
        ],
      },
      {
        id: 'ubicacion',
        title: 'Ubicación de las pantallas',
        paragraphs: [
          'Pon a los tres jueces donde cada uno vea bien al atleta. La pantalla de exhibición debe mirar hacia el público y hacia la mesa de arbitraje.',
          'Mantén los celulares cargados, con un cargador de repuesto, en una posición que permita pulsar el botón de voto sin apartar la vista del atleta.',
        ],
      },
      {
        id: 'sin-internet',
        title: 'Si falla internet',
        paragraphs: [
          'La versión en línea necesita internet en la computadora y en los celulares. El paquete de Windows ejecuta el sistema completo en la red Wi-Fi local, sin internet, así que es el plan de contingencia. Los pasos de instalación están en la página de Windows.',
        ],
      },
    ],
    questions: [
      {
        q: '¿Puedo usar una TV común conectada a una laptop como pantalla de exhibición?',
        a: 'Sí. La pantalla de exhibición es una página web, así que funciona en cualquier pantalla que un navegador pueda mostrar a pantalla completa. Abre la página en el navegador del equipo conectado a la TV y activa la pantalla completa.',
      },
      {
        q: '¿Por qué la pantalla de exhibición no reproduce ningún sonido?',
        a: 'Porque el navegador bloquea el sonido hasta que la página recibe un clic o una tecla. Haz clic una vez en la pantalla de exhibición antes del primer intento.',
      },
      {
        q: '¿Y si la computadora se reinicia en medio de la competencia?',
        a: 'Vuelve a abrir el panel y entra en la sesión existente con el código de sala y el PIN. Luego reabre la pantalla de exhibición y, si alguna página de juez se cerró, envía de nuevo el código QR a ese juez.',
      },
    ],
  },
  'obs-overlay': {
    navLabel: 'Overlay en OBS',
    metaTitle: 'Overlay OBS powerlifting: luces y intervalo',
    metaDescription:
      'Lleva las luces y la cuenta del intervalo al directo: la leyenda como fuente de navegador en OBS, recorte, fondo y prueba de retardo.',
    h1: 'Overlay de powerlifting en OBS: luces y cuenta del intervalo en tu directo',
    subtitle:
      'La pantalla de leyenda está pensada para transmisión. Configúrala una vez por sala, agrégala a OBS y prueba con un voto real antes de salir al aire.',
    sections: [
      {
        id: 'leyenda',
        title: 'Qué muestra la leyenda',
        paragraphs: [
          'La pantalla de leyenda muestra las tres luces de los jueces y la cuenta del intervalo. El minuto del intento aparece en la pantalla de exhibición, no en la leyenda. La leyenda es una segunda vista de la misma sala: cada voto y cada cambio del intervalo llegan en tiempo real.',
          'La configuración queda guardada por sala. Al hacer clic en Guardar en la leyenda, el aspecto vale para todas las leyendas de esa sala, así que una recarga o una segunda fuente muestran el mismo resultado.',
          'Antes de salir al aire, haz clic en “Ocultar marcos” y “Ocultar línea” y después en Guardar. La página también tiene un pie con “Open Source” y “assist.com.br”, así que encuadra la parte de abajo de la fuente, además de la barra de arriba. Así solo quedan las luces y la cuenta del intervalo. Revisa que el código de sala de la dirección coincida con tu pantalla de exhibición: una leyenda de otra sala muestra otra competencia.',
        ],
      },
      {
        id: 'abrir',
        title: 'Abre la leyenda de tu sala',
        steps: [
          'En el panel de administración, haz clic en “Abrir leyenda”. La página se abre con el código de sala y el PIN en la dirección.',
          'Elige el aspecto: color de fondo, color de la cuenta (en la paleta, “Cronómetro”), formato de los dígitos (mm:ss o hh:mm:ss), línea punteada y marcos.',
          'Haz clic en Guardar. El aspecto queda grabado para la sala.',
        ],
      },
      {
        id: 'obs',
        title: 'Agrégala en OBS',
        steps: [
          'En OBS, agrega una Fuente de navegador a la escena.',
          'Pega la dirección de la leyenda. Cópiala de la barra de direcciones del navegador, para que el código de sala y el PIN estén incluidos.',
          'Recorta la barra superior y el pie: mantén Alt y arrastra los bordes de arriba y de abajo de la fuente. La barra es el panel de control de la app y debe quedar fuera de la transmisión.',
          'Coloca la fuente sobre el video, o en la franja inferior de la escena, donde deben aparecer las luces y la cuenta.',
          'Para cambiar el aspecto durante el directo, haz clic derecho en la fuente, elige Interactuar, haz el cambio y pulsa Guardar.',
        ],
      },
      {
        id: 'fondo',
        title: 'Fondo: transparente o sólido',
        paragraphs: [
          'La leyenda empieza con fondo transparente. Si la escena ya tiene una imagen o un video detrás de las luces, déjalo así.',
          'Si necesitas un fondo sólido para recortar, haz clic en “Color de fondo”, elige verde en “Color personalizado” y haz clic en Guardar. Después aplica el filtro Chroma Key de OBS con ese verde. Evita rojo, blanco, azul y amarillo: el filtro borraría luces o tarjetas. La captura de abajo usa fondo verde.',
        ],
        image: {
          src: '/screenshots/guides/legend-es.jpg',
          width: 1280,
          height: 720,
          alt: 'Pantalla de leyenda sobre fondo verde, con dos luces blancas, una roja con su tarjeta y la cuenta del intervalo',
          caption: 'Pantalla de leyenda sobre fondo verde, lista para el Chroma Key.',
        },
      },
      {
        id: 'retardo',
        title: 'Prueba el retardo antes de salir al aire',
        paragraphs: [
          'Abre OBS en la computadora que usarás el día de la competencia, con la misma escena y la misma fuente. Haz una transmisión privada corta o una grabación local.',
          'Pide un voto a un juez y compara el momento en que la luz cambia en la pantalla de exhibición con el momento en que aparece en la grabación. Esa diferencia es el retardo de tu montaje: el navegador, la red y el servicio de transmisión suman tiempo.',
          'Haz la prueba con la conexión que usarás el día. Una prueba con otra conexión no dice nada sobre la tuya.',
        ],
      },
      {
        id: 'estable',
        title: 'Para que la transmisión sea estable',
        bullets: [
          'No hace falta dejar una pestaña abierta en el navegador: la Fuente de navegador carga la leyenda dentro de OBS.',
          'La leyenda pide al navegador que mantenga la pantalla encendida mientras la página esté abierta.',
          'Revisa el recorte cada vez que cambies la escena o la resolución del lienzo.',
          'Muestra la pantalla de exhibición al público de la sala, y usa la leyenda solo para el directo.',
        ],
      },
    ],
    questions: [
      {
        q: '¿La fuente de navegador necesita internet?',
        a: 'En la versión en línea, sí: la leyenda se carga desde el servidor, así que la computadora con OBS debe poder alcanzarlo. Con el paquete de Windows, la dirección está en la red local, y OBS tiene que funcionar en un equipo que llegue a esa dirección dentro de la misma red.',
      },
      {
        q: '¿Puedo tener el panel de administración en la misma computadora que OBS?',
        a: 'Sí. El panel y OBS funcionan en ventanas separadas en la misma computadora. Las luces vienen de los jueces y no de la escena de OBS, así que ambos solo necesitan usar el mismo código de sala.',
      },
      {
        q: '¿Qué hago si las luces dejan de cambiar en la transmisión?',
        a: 'Si las luces se detienen, abre las propiedades de la fuente en OBS, usa “Actualizar caché de la página actual” y haz un voto de prueba. Para ver el estado de la conexión, usa Interactuar.',
      },
    ],
  },
  'any-competition': {
    navLabel: 'Cualquier competencia',
    metaTitle: 'Cualquier competencia, intento a intento',
    metaDescription: 'Referee Lights sirve para cualquier competencia de powerlifting: mira la app en cada intento, en los intervalos, en la transmisión y sin internet.',
    h1: 'Luces de arbitraje para cualquier competencia',
    subtitle: 'Referee Lights sirve para cualquier competencia de powerlifting. Esto es lo que hace con la prueba en marcha, del primer atleta al último.',
    sections: [
      {
        id: 'quien-opera',
        title: 'Quién maneja qué',
        table: {
          head: ['Puesto', 'Qué hace'],
          rows: [
            ['Panel', 'Gobierna el tiempo oficial y el intervalo, sigue los votos que llegan y muestra los códigos QR cuando alguien necesita reabrir su pantalla.'],
            ['Exhibición', 'La pantalla de cara al público. Muestra el tiempo, las luces y, cuando se inicia el intervalo, su cuenta.'],
            ['Juez central', 'Vota desde su celular y además inicia, pausa y reinicia el tiempo oficial.'],
            ['Jueces laterales', 'Votan desde sus celulares, uno a la izquierda y otro a la derecha.'],
            ['Transmisión', 'Se ocupa de la leyenda en OBS, agregada como Fuente de navegador: fondo transparente por defecto, con las luces y la cuenta del intervalo.'],
          ],
        },
      },
      {
        id: 'cada-intento',
        title: 'Qué pasa en cada intento',
        steps: [
          'El reloj de 60 segundos se inicia desde el panel o lo inicia el juez central. La exhibición pita durante los 10 segundos finales.',
          'Cada juez toca la luz blanca (GOOD LIFT) o una tarjeta (1 roja, 2 azul, 3 amarilla), que equivale a luz roja. El panel muestra quién ya votó sin revelar el color.',
          'Con el tercer voto se encienden las tres luces a la vez, junto con las tarjetas marcadas.',
          'Pasados 10 segundos la decisión se apaga y el reloj vuelve a 1:00, detenido, a la espera del siguiente llamado.',
        ],
        image: {
          src: '/screenshots/guides/display-es.jpg',
          width: 1280,
          height: 720,
          alt: 'Pantalla de exhibición con la decisión de un intento: dos luces blancas, una roja con su tarjeta y el reloj',
        },
      },
      {
        id: 'intervalos',
        title: 'Entre un bloque y otro: el intervalo',
        paragraphs: [
          'En el panel, completa horas, minutos y segundos en el bloque Intervalo y haz clic en Fijar. Las luces siguen en la exhibición hasta que hagas clic en Iniciar.',
          'Durante el intervalo hay dos cuentas: la del próximo round y la del cierre de cambios de intento, que termina tres minutos antes. Cuando el intervalo llega a cero, la exhibición vuelve sola a las luces.',
        ],
      },
      {
        id: 'antes-de-empezar',
        title: 'Antes de llamar al primer atleta',
        bullets: [
          'Las tres consolas muestran Conectado.',
          'El reloj marca 1:00 y el intervalo previsto, si lo hay, está fijado pero sin iniciar.',
          'Alguien hizo clic una vez en la pantalla de exhibición, para que el navegador permita el sonido.',
          'Quien está en el panel sabe que Generar nuevos enlaces desconecta a los jueces: no se toca en plena competencia sin motivo.',
        ],
      },
      {
        id: 'celular-falla',
        title: 'Si se cae el celular de un juez',
        paragraphs: [
          'La consola avisa que está sin conexión, bloquea los botones e intenta volver sola. Un voto que ya había llegado sigue valiendo.',
          'Si el equipo no vuelve, toma otro y escanea el mismo código QR de esa posición, en Mostrar códigos QR del panel. El enlace no cambia y los otros dos jueces siguen conectados.',
          'Si la consola dice que el toque no se registró o quedó sin respuesta, el juez mira si el botón está marcado antes de tocar otra vez.',
        ],
      },
      {
        id: 'internet-falla',
        title: 'Si se cae internet',
        paragraphs: [
          'Las pantallas avisan que perdieron el servidor y se reconectan cuando vuelve la red. La sala sigue guardada allí, y un reloj que estaba corriendo continúa contando.',
          'Para no depender de internet, lleva la competencia con el paquete de Windows, en la red Wi-Fi del lugar. Es un servidor propio: crea la sesión en él antes de empezar y reparte los códigos QR de esa sesión.',
        ],
      },
      {
        id: 'online-o-windows',
        title: 'En línea o en Windows',
        paragraphs: [
          'En la versión en línea, cada pantalla se abre en el navegador, sin nada que instalar. La versión para Windows, RefereeLights.exe, ejecuta el sistema completo desde una computadora en la red local, sin internet. Panel, exhibición, jueces y transmisión pasan a usar su dirección.',
        ],
      },
    ],
    questions: [
      {
        q: 'Las luces no aparecieron. ¿Qué mirar primero?',
        a: 'Necesitan los tres votos. Mira en el panel qué posición no ha votado todavía y revisa el celular de ese juez.',
      },
      {
        q: '¿Un juez puede cambiar su voto?',
        a: 'Mientras no se muestren las tres luces, sí. Después el color queda fijo; quien dio rojo aún puede ajustar la tarjeta mientras la decisión está en pantalla.',
      },
      {
        q: '¿Se puede controlar el reloj desde otro equipo?',
        a: 'Sí. La página de cronómetro, en /timer, abierta con el código y el PIN de la sala, también inicia y detiene el tiempo y el intervalo.',
      },
    ],
  },
};

const GUIDES: Record<AppLocale, Record<GuideSlug, Guide>> = {
  'en-US': EN,
  'pt-BR': PT,
  'es-ES': ES,
};

const UI: Record<AppLocale, GuideUi> = {
  'en-US': {
    home: 'Home',
    backHome: 'Back to Home',
    guidesTitle: 'Guides for organizers',
    guidesDesc: 'Step-by-step pages for the referee lights, the OBS overlay and the app in any competition.',
    guidesDescItems: {
      'powerlifting-light-system': 'Equipment, roles and the check before the first attempt.',
      'obs-overlay': 'Lights and interval countdown as a browser source in your live stream.',
      'any-competition': 'The app on every attempt, during intervals and when something fails.',
    },
    questionsTitle: 'More questions',
    cta: 'Create session now',
    relatedTitle: 'Other guides',
    faqGuidesLabel: 'Practical guides:',
    windowsOfflineLinkLabel: 'What if the internet drops during the competition?',
  },
  'pt-BR': {
    home: 'Início',
    backHome: 'Voltar ao início',
    guidesTitle: 'Guias para organizadores',
    guidesDesc: 'Passo a passo para montar as luzes, a transmissão no OBS e o app em qualquer competição.',
    guidesDescItems: {
      'powerlifting-light-system': 'Equipamento, papéis e a conferência antes da primeira tentativa.',
      'obs-overlay': 'Luzes e contagem do intervalo como fonte de navegador na sua live.',
      'any-competition': 'O app em cada tentativa, nos intervalos e quando algo falha.',
    },
    questionsTitle: 'Mais perguntas',
    cta: 'Criar sessão agora',
    relatedTitle: 'Outros guias',
    faqGuidesLabel: 'Guias práticos:',
    windowsOfflineLinkLabel: 'E se a internet cair no meio da competição?',
  },
  'es-ES': {
    home: 'Inicio',
    backHome: 'Volver al inicio',
    guidesTitle: 'Guías para organizadores',
    guidesDesc: 'Pasos para armar las luces de arbitraje, la transmisión en OBS y la app en cualquier competencia.',
    guidesDescItems: {
      'powerlifting-light-system': 'Equipo, roles y revisión antes del primer intento.',
      'obs-overlay': 'Luces y cuenta del intervalo como fuente de navegador en tu directo.',
      'any-competition': 'La app en cada intento, en los intervalos y cuando algo falla.',
    },
    questionsTitle: 'Más preguntas',
    cta: 'Crear sesión ahora',
    relatedTitle: 'Otras guías',
    faqGuidesLabel: 'Guías prácticas:',
    windowsOfflineLinkLabel: '¿Y si se cae internet en plena competencia?',
  },
};

export function getGuide(slug: GuideSlug, locale: AppLocale): Guide {
  return GUIDES[locale][slug];
}

export function getGuideUi(locale: AppLocale): GuideUi {
  return UI[locale];
}
