import type { Strings } from "./en";

const ptBr: Strings = {
  htmlLang: "pt-BR",
  otherLang: { lang: "en", label: "English" },
  meta: {
    title: "Island for Windows",
    description:
      "Uma ilha no estilo do iPhone para a área de trabalho do Windows, no topo da tela ou na barra de tarefas: música, agentes de IA, previsão do tempo, notificações e mais.",
    privacyTitle: "Política de Privacidade · Island for Windows",
  },
  island: {
    waiting: "Esperando você",
    request: "O Claude Code quer executar",
    command: "bun run build",
    project: "windows-island",
    allow: "Permitir",
    always: "Sempre permitir",
    deny: "Negar",
    working: "Compilando",
    denied: "Negado",
    done: "Build concluído",
    track: "Midnight City",
    artist: "M83",
    album: "Hurry Up, We're Dreaming",
    nextTrack: "Blinding Lights",
    nextArtist: "The Weeknd",
    nextAlbum: "After Hours",
    app: "WhatsApp",
    sender: "Ana",
    message: "Ainda está de pé hoje à noite?",
    now: "agora",
    meeting: "Daily",
    soon: "em 5 min",
    join: "Entrar",
    pause: "Pausar a demonstração",
    play: "Continuar a demonstração",
    captions: {
      music: "O que está tocando, no Spotify, no navegador ou em qualquer outro player.",
      notify: "Notificações do WhatsApp, Teams, Outlook e outros apps.",
      track: "Uma música nova aparece por um instante, e a ilha volta a encolher.",
      calendar: "Um aviso antes da próxima reunião, com um botão para entrar.",
      request: "Experimente os botões. No app, é assim que você responde ao Claude Code sem largar o que está fazendo.",
      working: "O Claude volta ao trabalho, e a ilha sai do seu caminho.",
    },
  },
  hero: {
    title: "Uma ilha para a área de trabalho do Windows",
    lead: "No topo da tela ou na barra de tarefas, ela mostra o que está tocando, o que seus agentes de IA estão fazendo, o tempo e suas notificações, e fica fora do caminho no resto do tempo.",
    download: "Baixar de graça",
    store: "Baixe na Microsoft",
    storeBadge: "pt-br",
    github: "Ver o código-fonte",
    note: "O download pelo GitHub é gratuito e de código aberto. A versão da Microsoft Store é paga: compre se quiser apoiar o projeto. Para Windows 10 e 11.",
  },
  demo: {
    title: "Um minuto com a ilha",
    alt: "A ilha em uso: chega uma mensagem do WhatsApp, começa a próxima música, o Claude Code pede para executar um comando, o volume muda, e depois as abas de música e notificações",
  },
  features: {
    agents: {
      title: "Seus agentes de IA, ao vivo",
      body: "Claude Code, Codex e Antigravity, cada um na sua aba. Veja qual sessão está trabalhando, qual está esperando você e quanto do seu plano ainda resta. Os pedidos de permissão do Claude Code aparecem na ilha com o comando, arquivo ou URL, e você permite ou nega por ali mesmo.",
      alt: "Painel de Agentes de IA com as abas Claude, Codex e Antigravity, limites do plano, tokens usados hoje, gráfico de 7 dias e as sessões ativas",
    },
    alerts: {
      title: "Avisos rápidos, não pop-ups",
      body: "Um pedido de permissão, um agente que terminou, um pull request novo, um print copiado, chuva chegando: a ilha mostra uma linha curta em vez de abrir o painel inteiro. Clique nela, ou passe o mouse na ilha, para ver o resto.",
      alt: "Um aviso de uma linha na ilha: novo pull request em HeyyCzer/windows-island",
    },
    music: {
      title: "Música de qualquer player",
      body: "Spotify, navegadores, Apple Music, VLC: tudo que aparece nos controles de mídia do Windows. Faixa, capa, uma barra de progresso clicável, um visualizador e a letra sincronizada. Um vídeo do YouTube toca sem som dentro da ilha, e Fixar abre ele numa janelinha flutuante.",
      alt: "Painel de música expandido com capa do álbum, faixa, uma linha da letra sincronizada, barra de progresso e controles",
    },
    weather: {
      title: "O tempo, e um aviso antes da chuva",
      body: "A temperatura de hoje, as próximas horas e os próximos 7 dias. Uma bolhinha ao lado da ilha mostra o céu, e a ilha avisa quando é provável chover nas próximas duas horas.",
      alt: "Painel do tempo: 27° e parcialmente nublado em São Paulo, com as próximas horas",
    },
    taskbar: {
      title: "No topo, ou na barra de tarefas",
      body: "Pendure no topo da tela, ou coloque na barra de tarefas, onde ela abre para cima e nunca atrapalha. Ligue o vidro fosco e ela desfoca a área de trabalho por trás.",
      alt: "A ilha aberta para cima a partir da barra de tarefas, no relógio e calendário, com vidro fosco",
      altClosed: "A ilha fechada na barra de tarefas, à esquerda do botão Iniciar: bolhas do tempo e do GitHub e uma sessão do Claude Code pensando",
    },
    ask: {
      title: "Pergunte ao Claude de qualquer lugar",
      body: "Aperte Ctrl+Alt+Space e digite. Usa o login do Claude Code, então não precisa de chave de API, e pode anexar um print da janela em que você estava.",
      alt: "Pergunte ao Claude dentro da aba de Agentes de IA, com uma resposta chegando",
    },
    launcher: {
      title: "Muitos módulos, pouca bagunça",
      body: "Fixe na barra de abas os módulos que você mais usa e deixe o resto a um clique, no launcher. Arraste para reordenar, desligue os que você não precisa, ou troque a barra de abas por pontinhos.",
      alt: "Launcher mostrando todos os módulos como blocos",
    },
    plugins: {
      title: "Mais módulos com plugins",
      body: "Instale plugins pelo marketplace nas configurações. Eles rodam isolados, só fazem o que você permitir e se atualizam sozinhos. Para criar um, basta um pouco de HTML e JavaScript.",
      alt: "Marketplace de plugins nas configurações, com os exemplos Counter, Pomodoro e Water",
    },
    shelf: {
      title: "Uma prateleira e um histórico de cópias",
      body: "Solte arquivos na ilha e ela guarda até você arrastar para outro app. O que você copia aparece por um instante, e os últimos 20 itens ficam numa lista.",
      alt: "Prateleira com um PDF, uma pasta e uma imagem",
    },
  },
  looks: {
    title: "Um entalhe preto ou uma pílula brilhante",
    body: "Deixe como um entalhe preto pendurado na borda de cima, ou troque por uma pílula flutuante com borda em um de sete gradientes, ou com duas cores suas.",
    items: ["Notch", "Windows Island, clássica", "Windows Island, mono fina", "Windows Island, Aurora com brilho"],
  },
  more: {
    title: "E também",
    items: [
      ["Notificações", "WhatsApp, Teams, Outlook, Discord e outros apps, espelhados do Windows."],
      ["Agenda", "Suas próximas reuniões do Google Agenda ou de qualquer link iCal, com botão para entrar."],
      ["GitHub", "Issues, pull requests, commits e releases dos repositórios que você acompanha."],
      ["Procurar na tela", "Ctrl+Alt+F encontra qualquer texto nos seus monitores, até dentro de imagens, e leva o mouse até cada resultado."],
      ["Hidratação", "Um lembrete para beber água que conta os copos até a sua meta do dia."],
      ["Monitor do sistema", "CPU, memória, GPU e rede, com aviso quando algo fica no máximo."],
      ["Atividades ao vivo", "Volume, bateria, fones Bluetooth e o que seus scripts mandarem para a API local."],
      ["Horário de silêncio", "Escolha os dias e horários em que nada abre a ilha sozinho."],
      ["Fora do caminho", "Some em jogos e vídeos em tela cheia, expande ao passar o mouse e troca de aba com a rodinha."],
    ],
  },
  privacy: {
    title: "Seus dados ficam no seu computador",
    body: "Sem conta, sem analytics, sem telemetria. Quando um módulo precisa de um serviço online, como o Google Agenda, o GitHub ou a previsão do tempo, o app fala direto com ele, e só depois que você liga esse módulo.",
    link: "Ler a política de privacidade",
  },
  footer: {
    version: "Versão mais recente",
    license: "Licenciado sob GPL-3.0",
    privacy: "Política de privacidade",
    issues: "Relatar um problema",
  },
  policy: {
    back: "Voltar para a página inicial",
  },
};

export default ptBr;
