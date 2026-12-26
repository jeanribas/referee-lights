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
          'Two matching votes decide the result in the app: two white lights are a good lift; two red lights are no lift.',
          'A referee can mark up to three numbered cards. The app shows them as colored squares: 1 is red, 2 is blue and 3 is yellow. Cards are recorded only on red lights and shown after the reveal.',
          'The decision clears by itself 10 seconds after it appears, and the next attempt starts with the timer back at 60 seconds.',
        ],
      },
      {
        id: 'equipment',
        title: 'What you need',
        paragraphs: [
          'The app runs in the browser. You need screens, phones and a connection.',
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
          'Run a test attempt with all three referees.',
          'Set the timer in the panel. It beeps during the last 10 seconds of the attempt, and so does the interval countdown.',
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
          'Run this list on the day, with the real phones and the real screen.',
        ],
        bullets: [
          'Each QR code opens the correct console: left, center and right.',
          'A vote from each of the three positions reaches the panel.',
          'The display is full screen, and the lights can be read from the platform.',
          'The test decision shows on the display.',
          'The timer counts 60 seconds and the sound comes out of the display.',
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
        q: 'What if the computer restarts in the middle of the competition?',
        a: 'Open the admin panel again and join the existing session with the room code and the PIN. Then reopen the display page, and send the QR codes again to any referee whose page was closed.',
      },
    ],
  },
  'obs-overlay': {
    navLabel: 'OBS overlay',
    metaTitle: 'Powerlifting OBS Overlay: Lights, Countdown',
    metaDescription: 'Add referee lights and the interval countdown to your stream: the legend page as an OBS Browser Source with a transparent background, step by step.',
    h1: 'Powerlifting OBS overlay: lights and interval countdown on your live stream',
    subtitle: 'The legend is the screen made for the stream. Add it to OBS once and test it with a real vote before going live.',
    sections: [
      {
        id: 'legend',
        title: 'What the legend shows',
        paragraphs: [
          'The legend shows the three referee lights, with their cards, and the interval countdown, on a transparent background.',
          'The display screen is for the audience in the room and also shows the 60-second attempt clock. The legend does not show that clock: it is only for the stream.',
          'In a regular browser, the page shows a dark blue background so you can see the controls. Inside OBS that background disappears on its own. Just keep the custom CSS that OBS already fills in for the Browser Source.',
        ],
        image: {
          src: '/screenshots/guides/legend-en.jpg',
          width: 1280,
          height: 720,
          alt: 'Legend with transparent background over a sample image: two white lights, one red light with its card and the interval countdown',
          caption: 'The legend with a transparent background over a sample image: only the lights and the countdown show.',
        },
      },
      {
        id: 'obs',
        title: 'Add it to OBS, step by step',
        steps: [
          'In the admin panel, click Open Legend. Copy the address from the browser’s address bar: it carries the room code and the PIN. The address carries the room PIN: do not show it on the stream.',
          'In OBS, add a Browser Source to the scene and paste that address.',
          'Trim the edges: hold Alt and drag the top and bottom of the source, to leave out the control bar and the “Open Source” footer.',
          'Place the source over the video. The background is transparent, so there is nothing else to cut out.',
        ],
      },
      {
        id: 'look',
        title: 'Adjust the look',
        steps: [
          'Click “Hide frames” and “Hide dashed line” to hide the empty frames before the decision. The interval countdown stays visible, even at zero.',
          'To change the countdown color, open Background color and use the field labelled Timer. The Digits button switches between mm:ss and hh:mm:ss.',
          'Click Save. The look is stored for the room. Inside OBS, the same buttons are reached by right-clicking the source and choosing Interact.',
        ],
      },
      {
        id: 'test',
        title: 'Test before going live',
        steps: [
          'On the computer you will use on the day, start a local recording in OBS.',
          'Ask the referees to vote and check that the lights show up in the recording.',
          'Compare the moment they light on the display with the moment in the recording: that is the delay of your setup.',
        ],
      },
    ],
    questions: [
      {
        q: 'Does the Browser Source need internet?',
        a: 'In the online version, yes: the legend loads from the server. With the Windows package, the address is on the local network, so the computer running OBS has to be on that network.',
      },
      {
        q: 'Can OBS run on the same computer as the admin panel?',
        a: 'Yes. They run in separate windows on the same computer.',
      },
      {
        q: 'What if the lights stop updating in the stream?',
        a: 'Open the source properties in OBS, use “Refresh cache of current page” and cast a test vote. To see the connection status, use Interact.',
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
        title: 'Between flights: the interval',
        paragraphs: [
          'On the panel, fill in hours, minutes and seconds in the Interval block and click Set. The lights stay on the display until you click Start and then Confirm start.',
          'During the interval there are two countdowns: one to “Flight begins” and one to the close of attempt changes, which, in intervals longer than three minutes, ends three minutes earlier. When the interval reaches zero, the display goes back to the lights by itself.',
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
        a: 'They need all three votes. Check on the panel which position has not voted yet and look at that referee’s phone. If a referee’s phone has dropped, that position’s mark disappears from the panel, but a vote already cast still counts.',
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
          'Dois votos iguais decidem no app: duas luzes brancas validam o movimento; duas vermelhas invalidam.',
          'O árbitro pode marcar até três cartões numerados. O app mostra cada um como um quadrado colorido: 1 é vermelho, 2 é azul e 3 é amarelo. Os cartões são registrados só nas luzes vermelhas e aparecem depois da revelação.',
          'A decisão some sozinha 10 segundos depois de aparecer, e a próxima tentativa começa com o cronômetro de volta em 60 segundos.',
        ],
      },
      {
        id: 'equipamento',
        title: 'O que levar',
        paragraphs: [
          'O app roda no navegador. Você precisa de telas, celulares e conexão.',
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
          'Faça uma tentativa de teste com os três árbitros.',
          'Ajuste o cronômetro no painel. Ele emite bipes nos últimos 10 segundos da tentativa, e a contagem do intervalo também.',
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
          'Faça esta lista no dia, com os celulares e a tela reais.',
        ],
        bullets: [
          'Cada QR Code abre o console certo: esquerda, centro e direita.',
          'O voto das três posições chega ao painel.',
          'A tela de exibição está em tela cheia e as luzes podem ser lidas da plataforma.',
          'A decisão do teste aparece na tela de exibição.',
          'O cronômetro conta 60 segundos e o som sai pela tela de exibição.',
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
        q: 'E se o computador reiniciar no meio da competição?',
        a: 'Abra o painel de novo e entre na sessão existente com o código da sala e o PIN. Depois reabra a tela de exibição e, se alguma página de árbitro foi fechada, envie o QR Code de novo para aquele árbitro.',
      },
    ],
  },
  'obs-overlay': {
    navLabel: 'Overlay no OBS',
    metaTitle: 'Overlay OBS powerlifting: luzes e intervalo',
    metaDescription: 'Leve as luzes e a contagem do intervalo para a live: a legenda como Fonte de Navegador no OBS, com fundo transparente, passo a passo.',
    h1: 'Overlay de powerlifting no OBS: luzes e contagem do intervalo na sua live',
    subtitle: 'A legenda é a tela feita para a transmissão. Adicione no OBS uma vez e teste com um voto real antes de entrar no ar.',
    sections: [
      {
        id: 'legenda',
        title: 'O que a legenda mostra',
        paragraphs: [
          'A legenda mostra as três luzes dos árbitros, com os cartões, e a contagem do intervalo, sobre fundo transparente.',
          'A tela de exibição é para o público do local e mostra também o cronômetro de 60 segundos da tentativa. A legenda não mostra esse cronômetro: ela serve só para a transmissão.',
          'No navegador comum, a página aparece com fundo azul-escuro, para você enxergar os controles. Dentro do OBS esse fundo some sozinho. Só não apague o CSS personalizado que o OBS já traz preenchido na Fonte de Navegador.',
        ],
        image: {
          src: '/screenshots/guides/legend-pt.jpg',
          width: 1280,
          height: 720,
          alt: 'Legenda com fundo transparente sobre uma imagem de exemplo: duas luzes brancas, uma vermelha com o cartão e a contagem do intervalo',
          caption: 'A legenda com fundo transparente sobre uma imagem de exemplo: só aparecem as luzes e a contagem.',
        },
      },
      {
        id: 'obs',
        title: 'Coloque no OBS, passo a passo',
        steps: [
          'No painel, clique em “Legenda”. Copie o endereço da barra do navegador, que leva o código da sala. O endereço leva o PIN da sala: não o mostre na transmissão.',
          'No OBS, adicione uma Fonte de Navegador à cena e cole esse endereço.',
          'Apare as bordas: segure Alt e arraste o topo e a base da fonte, para deixar de fora a barra de controles e o rodapé “Open Source”.',
          'Posicione a fonte sobre o vídeo. O fundo é transparente, então não há mais nada para recortar.',
        ],
      },
      {
        id: 'aparencia',
        title: 'Ajuste a aparência',
        steps: [
          'Clique em “Ocultar Molduras” e “Ocultar Linha” para esconder os quadros vazios antes da decisão. A contagem do intervalo continua visível, mesmo zerada.',
          'Para mudar a cor da contagem, abra “Cor de Fundo” e use o campo “Cronômetro”. O botão “Dígitos” alterna entre mm:ss e hh:mm:ss.',
          'Clique em “Salvar”. A aparência fica gravada na sala. Dentro do OBS, os mesmos botões aparecem com o botão direito na fonte, em Interagir.',
        ],
      },
      {
        id: 'teste',
        title: 'Teste antes de entrar no ar',
        steps: [
          'No computador que será usado no dia, comece uma gravação local no OBS.',
          'Peça o voto dos árbitros e confira se as luzes aparecem na gravação.',
          'Compare o momento em que elas acendem na exibição com o momento na gravação: essa é a diferença da sua montagem.',
        ],
      },
    ],
    questions: [
      {
        q: 'A Fonte de Navegador precisa de internet?',
        a: 'Na versão online, sim: a legenda carrega do servidor. No pacote do Windows, o endereço fica na rede local, então o computador do OBS precisa estar nessa rede.',
      },
      {
        q: 'O OBS pode ficar no mesmo computador do painel?',
        a: 'Pode. Os dois ficam em janelas separadas no mesmo computador.',
      },
      {
        q: 'E se as luzes pararem de mudar na transmissão?',
        a: 'Abra as propriedades da fonte no OBS, use “Atualizar cache da página atual” e faça um voto de teste. Para ver o status da conexão, use Interagir.',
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
            ['Árbitro central', 'Vota no próprio celular e também inicia, pausa e zera o tempo oficial.'],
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
          'No painel, preencha horas, minutos e segundos no bloco Intervalo e clique em Definir. As luzes continuam na exibição até você clicar em Iniciar e em Confirmar início.',
          'Durante o intervalo aparecem duas contagens: a do “Próximo Round” e a da troca das pedidas, que, em intervalos com mais de três minutos, termina três minutos antes. Quando o intervalo chega a zero, a exibição volta sozinha para as luzes.',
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
        a: 'Elas dependem dos três votos. Veja no painel qual posição ainda não votou e confira o celular daquele árbitro. Se o celular do árbitro caiu, a marca dele some do painel, mas o voto já dado continua valendo.',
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
      'Cómo armar un sistema de luces de arbitraje con celulares para tres árbitros y una TV o proyector: equipo, roles y revisión antes del primer intento.',
    h1: 'Cómo armar un sistema de luces para powerlifting',
    subtitle:
      'Un plan para tres árbitros, una pantalla de exhibición y una app web gratuita: qué llevar, quién hace qué y la revisión antes del primer intento.',
    sections: [
      {
        id: 'como-funcionan-las-luces',
        title: 'Cómo funcionan las luces',
        paragraphs: [
          'Cada árbitro toca GOOD LIFT para la luz blanca, o la tarjeta 1, 2 o 3 para la luz roja. No hay un botón NO LIFT: la tarjeta ya da la luz roja e indica el motivo. Mientras las luces no se hayan mostrado, el árbitro puede cambiar su voto.',
          'Las tres luces aparecen juntas cuando los tres han votado. Hasta entonces, cada voto aparece como un anillo pendiente en el panel de administración, y el color queda oculto.',
          'Dos votos iguales deciden en la app: dos luces blancas dan el levantamiento por válido, y dos rojas lo dan por no válido.',
          'El árbitro puede marcar hasta tres tarjetas numeradas. La app las muestra como cuadrados de color: 1 es rojo, 2 es azul y 3 es amarillo. Las tarjetas solo se registran en las luces rojas y aparecen después de la revelación.',
          'La decisión desaparece sola 10 segundos después de aparecer, y el siguiente intento empieza con el cronómetro de nuevo en 60 segundos.',
        ],
      },
      {
        id: 'equipo',
        title: 'Qué necesitas',
        paragraphs: [
          'La app se ejecuta en el navegador. Necesitas pantallas, celulares y conexión.',
        ],
        table: {
          head: ['Elemento', 'Para qué sirve'],
          rows: [
            ['Una computadora con navegador', 'Ejecuta el panel de administración, desde donde se controlan la sesión y el cronómetro y se siguen las luces. Sirve cualquier equipo con Chrome, Edge o Firefox.'],
            ['Una TV o un proyector', 'Muestra la pantalla de exhibición a pantalla completa, para que el público y el atleta vean la decisión.'],
            ['Tres celulares', 'Uno por árbitro. Cada uno abre su consola con el código QR. No hay nada que instalar.'],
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
          'Tres árbitros: votan desde su propio celular, en las consolas izquierda, centro y derecha. El árbitro central también inicia, pausa y reinicia el tiempo.',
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
          'Muestra a cada árbitro su código QR. Lo escanea con la cámara del celular y la consola se abre en el navegador.',
          'Haz un intento de prueba con los tres árbitros.',
          'Ajusta el cronómetro en el panel. Emite pitidos en los últimos 10 segundos del intento, y la cuenta del intervalo también.',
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
          'Haz esta lista el día de la competencia, con los celulares y la pantalla reales.',
        ],
        bullets: [
          'Cada código QR abre la consola correcta: izquierda, centro y derecha.',
          'El voto de las tres posiciones llega al panel.',
          'La pantalla de exhibición está a pantalla completa y las luces se pueden leer desde la plataforma.',
          'La decisión de la prueba aparece en la pantalla de exhibición.',
          'El cronómetro cuenta 60 segundos y el sonido sale por la pantalla de exhibición.',
          'El código de sala y el PIN están anotados, y hay un segundo dispositivo con el panel abierto.',
        ],
      },
      {
        id: 'ubicacion',
        title: 'Ubicación de las pantallas',
        paragraphs: [
          'Pon a los tres árbitros donde cada uno vea bien al atleta. La pantalla de exhibición debe mirar hacia el público y hacia la mesa de arbitraje.',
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
        q: '¿Y si la computadora se reinicia en medio de la competencia?',
        a: 'Vuelve a abrir el panel y entra en la sesión existente con el código de sala y el PIN. Luego reabre la pantalla de exhibición y, si alguna página de árbitro se cerró, envía de nuevo el código QR a ese árbitro.',
      },
    ],
  },
  'obs-overlay': {
    navLabel: 'Overlay en OBS',
    metaTitle: 'Overlay OBS powerlifting: luces e intervalo',
    metaDescription: 'Lleva las luces y la cuenta del intervalo al directo: la leyenda como Fuente de navegador en OBS, con fondo transparente, paso a paso.',
    h1: 'Overlay de powerlifting en OBS: luces y cuenta del intervalo en tu directo',
    subtitle: 'La leyenda es la pantalla hecha para la transmisión. Agrégala a OBS una vez y prueba con un voto real antes de salir al aire.',
    sections: [
      {
        id: 'leyenda',
        title: 'Qué muestra la leyenda',
        paragraphs: [
          'La leyenda muestra las tres luces de los árbitros, con las tarjetas, y la cuenta del intervalo, sobre fondo transparente.',
          'La pantalla de exhibición es para el público del lugar y muestra además el reloj de 60 segundos del intento. La leyenda no muestra ese reloj: sirve solo para la transmisión.',
          'En un navegador común, la página aparece con fondo azul oscuro, para que veas los controles. Dentro de OBS ese fondo desaparece solo. Solo no borres el CSS personalizado que OBS ya trae en la Fuente de navegador.',
        ],
        image: {
          src: '/screenshots/guides/legend-es.jpg',
          width: 1280,
          height: 720,
          alt: 'Leyenda con fondo transparente sobre una imagen de ejemplo: dos luces blancas, una roja con su tarjeta y la cuenta del intervalo',
          caption: 'La leyenda con fondo transparente sobre una imagen de ejemplo: solo aparecen las luces y la cuenta.',
        },
      },
      {
        id: 'obs',
        title: 'Agrégala a OBS, paso a paso',
        steps: [
          'En el panel, haz clic en “Abrir leyenda”. Copia la dirección de la barra del navegador: lleva el código de sala y el PIN. La dirección lleva el PIN de la sala: no la muestres en la transmisión.',
          'En OBS, agrega una Fuente de navegador a la escena y pega esa dirección.',
          'Recorta los bordes: mantén Alt y arrastra la parte de arriba y la de abajo de la fuente, para dejar fuera la barra de controles y el pie “Open Source”.',
          'Coloca la fuente sobre el video. El fondo es transparente, así que no hay nada más que recortar.',
        ],
      },
      {
        id: 'aspecto',
        title: 'Ajusta el aspecto',
        steps: [
          'Haz clic en “Ocultar marcos” y “Ocultar línea” para ocultar los cuadros vacíos antes de la decisión. La cuenta del intervalo sigue visible, aunque esté en cero.',
          'Para cambiar el color de la cuenta, abre “Color de fondo” y usa el campo “Cronómetro”. El botón “Dígitos” alterna entre mm:ss y hh:mm:ss.',
          'Haz clic en “Guardar”. El aspecto queda grabado en la sala. Dentro de OBS, los mismos botones aparecen con clic derecho en la fuente, en Interactuar.',
        ],
      },
      {
        id: 'prueba',
        title: 'Prueba antes de salir al aire',
        steps: [
          'En la computadora que usarás ese día, inicia una grabación local en OBS.',
          'Pide el voto de los árbitros y revisa que las luces aparezcan en la grabación.',
          'Compara el momento en que se encienden en la exhibición con el momento en la grabación: esa es la demora de tu montaje.',
        ],
      },
    ],
    questions: [
      {
        q: '¿La Fuente de navegador necesita internet?',
        a: 'En la versión en línea, sí: la leyenda se carga desde el servidor. Con el paquete de Windows, la dirección está en la red local, así que la computadora con OBS tiene que estar en esa red.',
      },
      {
        q: '¿OBS puede estar en la misma computadora que el panel?',
        a: 'Sí. Funcionan en ventanas separadas en la misma computadora.',
      },
      {
        q: '¿Y si las luces dejan de cambiar en la transmisión?',
        a: 'Abre las propiedades de la fuente en OBS, usa “Actualizar caché de la página actual” y haz un voto de prueba. Para ver el estado de la conexión, usa Interactuar.',
      },
    ],
  },
  'any-competition': {
    navLabel: 'Cualquier competencia',
    metaTitle: 'Cualquier competencia, intento a intento',
    metaDescription: 'Referee Lights sirve para cualquier competencia de powerlifting: mira la app en cada intento, en los intervalos, en la transmisión y sin internet.',
    h1: 'Luces de arbitraje para cualquier competencia',
    subtitle: 'Referee Lights sirve para cualquier competencia de powerlifting. Esto es lo que hace con la competencia en marcha, del primer atleta al último.',
    sections: [
      {
        id: 'quien-opera',
        title: 'Quién maneja qué',
        table: {
          head: ['Puesto', 'Qué hace'],
          rows: [
            ['Panel', 'Controla el tiempo oficial y el intervalo, sigue los votos que llegan y muestra los códigos QR cuando alguien necesita reabrir su pantalla.'],
            ['Exhibición', 'La pantalla de cara al público. Muestra el tiempo, las luces y, cuando se inicia el intervalo, su cuenta.'],
            ['Árbitro central', 'Vota desde su celular y además inicia, pausa y reinicia el tiempo oficial.'],
            ['Árbitros laterales', 'Votan desde sus celulares, uno a la izquierda y otro a la derecha.'],
            ['Transmisión', 'Se ocupa de la leyenda en OBS, agregada como Fuente de navegador: fondo transparente por defecto, con las luces y la cuenta del intervalo.'],
          ],
        },
      },
      {
        id: 'cada-intento',
        title: 'Qué pasa en cada intento',
        steps: [
          'El reloj de 60 segundos se inicia desde el panel o lo inicia el árbitro central. La exhibición pita durante los 10 segundos finales.',
          'Cada árbitro toca la luz blanca (GOOD LIFT) o una tarjeta (1 roja, 2 azul, 3 amarilla), que equivale a luz roja. El panel muestra quién ya votó sin revelar el color.',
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
          'En el panel, completa horas, minutos y segundos en el bloque Intervalo y haz clic en Fijar. Las luces siguen en la exhibición hasta que hagas clic en Iniciar y luego en Confirmar inicio.',
          'Durante el intervalo hay dos cuentas: la de “Inicio del flight” y la del cierre de cambios de intento, que, en intervalos de más de tres minutos, termina tres minutos antes. Cuando el intervalo llega a cero, la exhibición vuelve sola a las luces.',
        ],
      },
      {
        id: 'antes-de-empezar',
        title: 'Antes de llamar al primer atleta',
        bullets: [
          'Las tres consolas muestran Conectado.',
          'El reloj marca 1:00 y el intervalo previsto, si lo hay, está fijado pero sin iniciar.',
          'Alguien hizo clic una vez en la pantalla de exhibición, para que el navegador permita el sonido.',
          'Quien está en el panel sabe que Generar nuevos enlaces desconecta a los árbitros: no se toca en plena competencia sin motivo.',
        ],
      },
      {
        id: 'celular-falla',
        title: 'Si se cae el celular de un árbitro',
        paragraphs: [
          'La consola avisa que está sin conexión, bloquea los botones e intenta volver sola. Un voto que ya había llegado sigue valiendo.',
          'Si el equipo no vuelve, toma otro y escanea el mismo código QR de esa posición, en Mostrar códigos QR del panel. El enlace no cambia y los otros dos árbitros siguen conectados.',
          'Si la consola dice que el toque no se registró o quedó sin respuesta, el árbitro mira si el botón está marcado antes de tocar otra vez.',
        ],
      },
      {
        id: 'internet-falla',
        title: 'Si se cae internet',
        paragraphs: [
          'Las pantallas avisan que perdieron el servidor y se reconectan cuando vuelve la red. La sala sigue guardada allí, y un reloj que estaba corriendo continúa contando.',
          'Para no depender de internet, usa en la competencia el paquete de Windows, en la red Wi-Fi del lugar. Es un servidor propio: crea la sesión en él antes de empezar y reparte los códigos QR de esa sesión.',
        ],
      },
      {
        id: 'online-o-windows',
        title: 'En línea o en Windows',
        paragraphs: [
          'En la versión en línea, cada pantalla se abre en el navegador, sin nada que instalar. La versión para Windows, RefereeLights.exe, ejecuta el sistema completo desde una computadora en la red local, sin internet. Panel, exhibición, árbitros y transmisión pasan a usar su dirección.',
        ],
      },
    ],
    questions: [
      {
        q: 'Las luces no aparecieron. ¿Qué mirar primero?',
        a: 'Necesitan los tres votos. Mira en el panel qué posición no ha votado todavía y revisa el celular de ese árbitro. Si se cayó el celular del árbitro, su marca desaparece del panel, pero el voto que ya dio sigue valiendo.',
      },
      {
        q: '¿Un árbitro puede cambiar su voto?',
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
