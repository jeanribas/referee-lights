import type { AppLocale } from '@/lib/i18n/config';

/*
 * Textos das três páginas de guia (/powerlifting-light-system, /obs-overlay,
 * /small-meets) e dos blocos que apontam para elas. Ficam fora de messages.ts:
 * são textos longos, só destas páginas.
 *
 * Regra de conteúdo: só fato verificável no repositório (README, FAQ, código,
 * LICENSE) ou regra básica da IPF que o próprio app aplica. Nada de número de
 * usuário, campeonato atendido, depoimento, comparação, preço ou latência.
 */

export const GUIDE_SLUGS = ['powerlifting-light-system', 'obs-overlay', 'small-meets'] as const;
export type GuideSlug = (typeof GUIDE_SLUGS)[number];

export const GUIDE_PATHS: Record<GuideSlug, string> = {
  'powerlifting-light-system': '/powerlifting-light-system',
  'obs-overlay': '/obs-overlay',
  'small-meets': '/small-meets',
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
          'Most meets need very little. The app runs in the browser, so the list is about screens and connections, not software to buy.',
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
          'Decide the roles before the day. In a small crew, one person can take more than one of them.',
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
          'The online version needs internet on the computer and on the phones. The Windows package runs the whole system on the local Wi-Fi network without internet, so it is the backup to plan for. The install steps are on the Windows page, and the plan for small meets with a minimal kit is on its own page.',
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
  'small-meets': {
    navLabel: 'Small meets',
    metaTitle: 'Small Powerlifting Meets: Minimum Setup',
    metaDescription:
      'Running a small powerlifting meet on a tight budget? The minimum equipment, the roles, and a backup plan for when the internet goes down.',
    h1: 'Referee lights for a small powerlifting meet',
    subtitle:
      'For organizers with a small crew and a small budget: what you really need, who does what, and a plan that still works without internet.',
    sections: [
      {
        id: 'kit',
        title: 'The minimum kit',
        table: {
          head: ['Item', 'What it is for'],
          rows: [
            ['One computer with a browser', 'Runs the admin panel: session, timer and intervals, and shows the lights as they come.'],
            ['One screen for the display', 'A TV, projector or monitor, with the display page in full screen.'],
            ['Phones for the referees', 'Three devices with a browser. The referees can use their own phones.'],
            ['A Wi-Fi network', 'Connects the phones. The online version needs internet; the Windows package only needs the local network.'],
            ['A spare phone', 'Keeps a second browser ready if a referee’s phone fails.'],
          ],
        },
      },
      {
        id: 'roles',
        title: 'Who does what with few people',
        paragraphs: [
          'With a small crew, one person can run the panel and the timer. The display should sit on its own screen, so nobody has to touch it during an attempt.',
        ],
        bullets: [
          'Operator: creates the session, keeps the room code and PIN, and runs the timer and the intervals from the admin panel.',
          'Three referees: one phone each, at the left, center and right consoles. The center referee can also start, pause and reset the time.',
          'Display: a screen that stays on the display page, in full screen.',
          'Timekeeper: optional. It can be the operator, or someone on the timer page on a second device.',
        ],
      },
      {
        id: 'online',
        title: 'Online plan, step by step',
        steps: [
          'Create the session in the admin panel and write down the room code and the PIN.',
          'On the panel, click Open Display and set it to full screen. If the TV is on another computer, copy that address to it.',
          'Show each referee their QR code, and test each phone before the meet starts.',
          'Run one test attempt: the three referees vote, and the lights appear together on the display.',
          'Click once on the display page so the sound can play.',
        ],
        image: {
          src: '/screenshots/guides/display-en.jpg',
          width: 1280,
          height: 720,
          alt: 'Display screen with two white lights and one red light with its card after three votes',
        },
      },
      {
        id: 'offline',
        title: 'Backup plan: no internet',
        paragraphs: [
          'If the venue has no reliable internet, use the Windows package. One computer in the hall serves every screen over Wi-Fi, so an outage does not stop the lights.',
          'Use a router, or any Wi-Fi network the computer and the phones can join. Test with the real devices before the day: a network that works in the office can behave differently in the hall.',
          'On the computer, install following the Windows guide: download the file, open it, and allow access on private networks when the firewall asks. The referees then scan the QR codes on that same network.',
          'Check the address before you share it: when the usual port is taken, the app starts on another one. The panel always shows the current address.',
        ],
      },
      {
        id: 'before',
        title: 'Before the day',
        bullets: [
          'Rehearse with the real phones, the real Wi-Fi and the real screen, using volunteers as referees.',
          'Charge the phones and the computer, and bring the chargers.',
          'Keep the room code and the PIN in two places.',
          'Open the referee address on each phone before the meet, and check that it shows Connected.',
          'Write down the referee addresses, in case a QR code cannot be scanned.',
        ],
      },
      {
        id: 'license',
        title: 'Using it for free',
        paragraphs: [
          'Referee Lights is free for clubs, federations, associations and non-profit organizations running competitions, and for personal and educational use. Selling the system or offering it as a paid service needs written permission: contato@assist.com.br.',
        ],
      },
    ],
    questions: [
      {
        q: 'Can one person run the whole meet?',
        a: 'The admin panel shows the lights and runs the timer and the intervals, so one operator can handle them from one computer. The display still needs a screen of its own, and it is worth having a second person watch the phones.',
      },
      {
        q: 'A referee cannot scan the QR code. What now?',
        a: 'Each QR code carries a link. If the scan fails, the operator sends that link, shown under the QR code, and the referee taps it.',
      },
      {
        q: 'What stays on the computer after the meet?',
        a: 'On Windows, the rooms are stored in a data folder for your user, and they survive updates. To remove them, use “Remove data and quit” in the icon next to the clock, then delete the program file.',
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
          'A maioria dos campeonatos precisa de pouco. O app roda no navegador, então a lista é sobre telas e conexões, não sobre software para comprar.',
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
          'Defina os papéis antes do dia. Em equipe pequena, uma pessoa pode acumular mais de um.',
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
          'A versão online precisa de internet no computador e nos celulares. O pacote do Windows roda o sistema inteiro na rede Wi-Fi local, sem internet, então é o plano de contingência. Os passos de instalação estão na página do Windows, e o plano para campeonatos pequenos, com o kit mínimo, tem página própria.',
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
  'small-meets': {
    navLabel: 'Campeonatos pequenos',
    metaTitle: 'Campeonatos pequenos: o mínimo necessário',
    metaDescription:
      'Campeonato pequeno, com pouca gente e pouco dinheiro? O equipamento mínimo, os papéis e um plano B com as luzes de arbitragem para quando faltar internet.',
    h1: 'Luzes de arbitragem para um campeonato pequeno',
    subtitle:
      'Para quem organiza com poucas pessoas e pouco orçamento: o que é realmente necessário, quem faz o quê e um plano que funciona mesmo sem internet.',
    sections: [
      {
        id: 'kit',
        title: 'O kit mínimo',
        table: {
          head: ['Item', 'Para que serve'],
          rows: [
            ['Um computador com navegador', 'Roda o painel administrativo: sessão, cronômetro e intervalos, e mostra as luzes que chegam.'],
            ['Uma tela para a exibição', 'TV, projetor ou monitor, com a tela de exibição em tela cheia.'],
            ['Celulares para os árbitros', 'Três aparelhos com navegador. Os próprios árbitros podem usar os seus.'],
            ['Uma rede Wi-Fi', 'Liga os celulares. A versão online precisa de internet; o pacote do Windows só precisa da rede local.'],
            ['Um celular reserva', 'Deixa outro navegador pronto caso o celular de um árbitro falhe.'],
          ],
        },
      },
      {
        id: 'papeis',
        title: 'Quem faz o quê com pouca gente',
        paragraphs: [
          'Com equipe pequena, uma pessoa pode operar o painel e o cronômetro. A tela de exibição deve ficar numa tela própria, para ninguém precisar mexer nela durante a tentativa.',
        ],
        bullets: [
          'Operador: cria a sessão, guarda o código da sala e o PIN e controla o cronômetro e os intervalos pelo painel.',
          'Três árbitros: um celular cada, nos consoles da esquerda, do centro e da direita. O árbitro central também inicia, pausa e zera o tempo.',
          'Exibição: uma tela fixa na página de exibição, em tela cheia.',
          'Cronometrista: opcional. Pode ser o próprio operador, ou alguém na página de cronômetro em outro aparelho.',
        ],
      },
      {
        id: 'online',
        title: 'Versão online, passo a passo',
        steps: [
          'Crie a sessão no painel e anote o código da sala e o PIN.',
          'No painel, clique em “Ir para Display” e coloque em tela cheia. Se a TV está em outro computador, copie esse endereço para ele.',
          'Mostre o QR Code a cada árbitro e teste cada celular antes do início.',
          'Faça uma tentativa de teste: os três árbitros votam e as luzes aparecem juntas na tela de exibição.',
          'Clique uma vez na tela de exibição para liberar o som.',
        ],
        image: {
          src: '/screenshots/guides/display-pt.jpg',
          width: 1280,
          height: 720,
          alt: 'Tela de exibição com duas luzes brancas e uma vermelha com o cartão, depois dos três votos',
        },
      },
      {
        id: 'plano-b',
        title: 'Plano B: sem internet',
        paragraphs: [
          'Se o local não tem internet confiável, use o pacote do Windows. Um computador no ginásio atende todas as telas pelo Wi-Fi, então a queda da internet não apaga as luzes.',
          'Use um roteador, ou qualquer rede Wi-Fi à qual o computador e os celulares consigam se conectar. Teste com os aparelhos reais antes do dia: uma rede que funciona no escritório pode se comportar de outro jeito no ginásio.',
          'No computador, instale seguindo o guia do Windows: baixe o arquivo, abra e permita o acesso nas redes privadas quando o firewall perguntar. Os árbitros então leem os QR Codes dentro da mesma rede.',
          'Confira o endereço antes de passar adiante: com a porta de sempre ocupada, o programa abre em outra. O painel mostra sempre o endereço atual.',
        ],
      },
      {
        id: 'antes',
        title: 'Antes do dia',
        bullets: [
          'Faça um ensaio com os celulares, o Wi-Fi e a tela reais, com voluntários fazendo o papel de árbitros.',
          'Carregue os celulares e o computador, e leve os carregadores.',
          'Guarde o código da sala e o PIN em dois lugares.',
          'Abra o endereço de cada árbitro em cada celular antes do campeonato e confira se aparece Conectado.',
          'Anote os endereços dos árbitros, caso algum QR Code não consiga ser lido.',
        ],
      },
      {
        id: 'licenca',
        title: 'Uso gratuito',
        paragraphs: [
          'O Referee Lights é gratuito para clubes, federações, associações e entidades sem fins lucrativos que organizam competições, e para uso pessoal e educacional. Vender o sistema ou oferecê-lo como serviço pago exige autorização por escrito: contato@assist.com.br.',
        ],
      },
    ],
    questions: [
      {
        q: 'Uma pessoa sozinha consegue conduzir o campeonato inteiro?',
        a: 'O painel mostra as luzes e controla o cronômetro e os intervalos, então um operador pode conduzir tudo a partir de um computador. A tela de exibição continua precisando de uma tela própria, e vale ter outra pessoa de olho nos celulares.',
      },
      {
        q: 'Um árbitro não consegue ler o QR Code. E agora?',
        a: 'Cada QR Code leva a um endereço. Se a leitura falhar, o operador envia esse mesmo endereço ao árbitro, que toca no link para abrir.',
      },
      {
        q: 'O que fica no computador depois do campeonato?',
        a: 'No Windows, as salas ficam numa pasta de dados do seu usuário e sobrevivem às atualizações. Para apagar tudo, use “Remover dados e sair” no ícone ao lado do relógio e depois exclua o arquivo do programa.',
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
          'La mayoría de las competencias necesita poco. La app se ejecuta en el navegador, así que la lista trata de pantallas y conexiones, no de software para comprar.',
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
          'Define los roles antes del día. En un equipo pequeño, una persona puede cumplir más de uno.',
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
          'La versión en línea necesita internet en la computadora y en los celulares. El paquete de Windows ejecuta el sistema completo en la red Wi-Fi local, sin internet, así que es el plan de contingencia. Los pasos de instalación están en la página de Windows, y el plan para competencias pequeñas, con el kit mínimo, tiene página propia.',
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
  'small-meets': {
    navLabel: 'Competencias pequeñas',
    metaTitle: 'Competencias pequeñas: lo mínimo necesario',
    metaDescription:
      '¿Competencia pequeña, con poca gente y poco presupuesto? El equipo mínimo, los roles y un plan B con luces de arbitraje para cuando falle internet.',
    h1: 'Luces de arbitraje para una competencia pequeña',
    subtitle:
      'Para quien organiza con pocas personas y poco presupuesto: lo que realmente hace falta, quién hace qué y un plan que funciona aunque no haya internet.',
    sections: [
      {
        id: 'kit',
        title: 'El kit mínimo',
        table: {
          head: ['Elemento', 'Para qué sirve'],
          rows: [
            ['Una computadora con navegador', 'Ejecuta el panel de administración: sesión, cronómetro e intervalos, y muestra las luces que llegan.'],
            ['Una pantalla para la exhibición', 'TV, proyector o monitor, con la pantalla de exhibición a pantalla completa.'],
            ['Celulares para los jueces', 'Tres equipos con navegador. Los jueces pueden usar los suyos.'],
            ['Una red Wi-Fi', 'Conecta los celulares. La versión en línea necesita internet; el paquete de Windows solo necesita la red local.'],
            ['Un celular de repuesto', 'Deja otro navegador listo si falla el celular de un juez.'],
          ],
        },
      },
      {
        id: 'roles',
        title: 'Quién hace qué con poca gente',
        paragraphs: [
          'Con un equipo pequeño, una persona puede manejar el panel y el cronómetro. La pantalla de exhibición debe estar en una pantalla propia, para que nadie tenga que tocarla durante el intento.',
        ],
        bullets: [
          'Operador: crea la sesión, guarda el código de sala y el PIN y controla el cronómetro y los intervalos desde el panel.',
          'Tres jueces: un celular cada uno, en las consolas izquierda, centro y derecha. El juez central también inicia, pausa y reinicia el tiempo.',
          'Exhibición: una pantalla fija en la página de exhibición, a pantalla completa.',
          'Cronometrador: opcional. Puede ser el propio operador, o alguien en la página de cronómetro desde otro equipo.',
        ],
      },
      {
        id: 'online',
        title: 'Versión en línea, paso a paso',
        steps: [
          'Crea la sesión en el panel y anota el código de sala y el PIN.',
          'En el panel, haz clic en “Abrir display” y ponlo a pantalla completa. Si la TV está en otra computadora, copia allí esa dirección.',
          'Muestra el código QR a cada juez y prueba cada celular antes del inicio.',
          'Haz un intento de prueba: los tres jueces votan y las luces aparecen juntas en la pantalla.',
          'Haz clic una vez en la pantalla de exhibición para habilitar el sonido.',
        ],
        image: {
          src: '/screenshots/guides/display-es.jpg',
          width: 1280,
          height: 720,
          alt: 'Pantalla de exhibición con dos luces blancas y una roja con su tarjeta, después de los tres votos',
        },
      },
      {
        id: 'plan-b',
        title: 'Plan B: sin internet',
        paragraphs: [
          'Si el lugar no tiene internet confiable, usa el paquete de Windows. Una computadora en el gimnasio atiende todas las pantallas por Wi-Fi, así que un corte de internet no apaga las luces.',
          'Usa un router, o cualquier red Wi-Fi a la que la computadora y los celulares puedan conectarse. Prueba con los equipos reales antes del día: una red que funciona en la oficina puede comportarse distinto en el gimnasio.',
          'En la computadora, instala siguiendo la guía de Windows: descarga el archivo, ábrelo y permite el acceso en redes privadas cuando el firewall lo pida. Después, los jueces escanean los códigos QR dentro de esa misma red.',
          'Revisa la dirección antes de compartirla: si el puerto habitual está ocupado, el programa abre en otro. El panel siempre muestra la dirección actual.',
        ],
      },
      {
        id: 'antes',
        title: 'Antes del día',
        bullets: [
          'Haz un ensayo con los celulares, el Wi-Fi y la pantalla reales, con voluntarios haciendo de jueces.',
          'Carga los celulares y la computadora, y lleva los cargadores.',
          'Guarda el código de sala y el PIN en dos lugares.',
          'Abre la dirección de cada juez en cada celular antes de la competencia y revisa que aparezca Conectado.',
          'Anota las direcciones de los jueces, por si algún código QR no se puede leer.',
        ],
      },
      {
        id: 'licencia',
        title: 'Uso gratuito',
        paragraphs: [
          'Referee Lights es gratuito para clubes, federaciones, asociaciones y entidades sin fines de lucro que organizan competencias, y para uso personal y educativo. Vender el sistema o ofrecerlo como servicio pagado requiere autorización por escrito: contato@assist.com.br.',
        ],
      },
    ],
    questions: [
      {
        q: '¿Una sola persona puede conducir toda la competencia?',
        a: 'El panel muestra las luces y controla el cronómetro y los intervalos, así que un operador puede manejarlos desde una computadora. La pantalla de exhibición sigue necesitando una pantalla propia, y conviene que otra persona vigile los celulares.',
      },
      {
        q: 'Un juez no puede leer el código QR. ¿Qué hago?',
        a: 'Cada código QR lleva a una dirección. Si la lectura falla, el operador envía ese enlace, que aparece debajo del código QR, y el juez lo toca para abrirlo.',
      },
      {
        q: '¿Qué queda en la computadora después de la competencia?',
        a: 'En Windows, las salas se guardan en una carpeta de datos de tu usuario y sobreviven a las actualizaciones. Para borrarlas, usa “Eliminar datos y salir” en el icono junto al reloj y luego borra el archivo del programa.',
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
    guidesDesc: 'Step-by-step pages for the referee lights, the OBS overlay and small meets.',
    guidesDescItems: {
      'powerlifting-light-system': 'Equipment, roles and the check before the first attempt.',
      'obs-overlay': 'Lights and interval countdown as a browser source in your live stream.',
      'small-meets': 'The minimum kit and a backup plan for when the internet fails.',
    },
    questionsTitle: 'More questions',
    cta: 'Create session now',
    relatedTitle: 'Other guides',
    faqGuidesLabel: 'Practical guides:',
    windowsOfflineLinkLabel: 'Meet without internet? Read the backup plan',
  },
  'pt-BR': {
    home: 'Início',
    backHome: 'Voltar ao início',
    guidesTitle: 'Guias para organizadores',
    guidesDesc: 'Passo a passo para montar as luzes, a transmissão no OBS e campeonatos pequenos.',
    guidesDescItems: {
      'powerlifting-light-system': 'Equipamento, papéis e a conferência antes da primeira tentativa.',
      'obs-overlay': 'Luzes e contagem do intervalo como fonte de navegador na sua live.',
      'small-meets': 'Kit mínimo e plano B para quando faltar internet.',
    },
    questionsTitle: 'Mais perguntas',
    cta: 'Criar sessão agora',
    relatedTitle: 'Outros guias',
    faqGuidesLabel: 'Guias práticos:',
    windowsOfflineLinkLabel: 'Campeonato sem internet? Veja o plano B',
  },
  'es-ES': {
    home: 'Inicio',
    backHome: 'Volver al inicio',
    guidesTitle: 'Guías para organizadores',
    guidesDesc: 'Pasos para armar las luces de arbitraje, la transmisión en OBS y competencias pequeñas.',
    guidesDescItems: {
      'powerlifting-light-system': 'Equipo, roles y revisión antes del primer intento.',
      'obs-overlay': 'Luces y cuenta del intervalo como fuente de navegador en tu directo.',
      'small-meets': 'Kit mínimo y plan B para cuando falle internet.',
    },
    questionsTitle: 'Más preguntas',
    cta: 'Crear sesión ahora',
    relatedTitle: 'Otras guías',
    faqGuidesLabel: 'Guías prácticas:',
    windowsOfflineLinkLabel: '¿Competencia sin internet? Mira el plan B',
  },
};

export function getGuide(slug: GuideSlug, locale: AppLocale): Guide {
  return GUIDES[locale][slug];
}

export function getGuideUi(locale: AppLocale): GuideUi {
  return UI[locale];
}
