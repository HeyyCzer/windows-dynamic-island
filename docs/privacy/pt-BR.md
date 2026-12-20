# Política de Privacidade — Island for Windows

*Última atualização: 20 de dezembro de 2026*

Island for Windows ("o app") é um app de desktop gratuito e de código aberto, publicado em [github.com/HeyyCzer/windows-island](https://github.com/HeyyCzer/windows-island). Esta política explica quais dados o app acessa, para onde eles vão e como removê-los.

Esta é uma tradução da [versão em inglês](https://island.heyyczer.com/privacy/). Se houver qualquer diferença entre as duas, vale a versão em inglês.

## Resumo

- O app roda inteiramente no seu computador. **Não existe servidor nosso**: sem conta, sem analytics, sem telemetria, sem anúncios, sem relatórios de falha.
- Nós (os desenvolvedores) **nunca recebemos nenhum dado seu**.
- Quando um recurso precisa de um serviço online (Google Agenda, Spotify, GitHub, Anthropic, YouTube, LRCLIB, Open-Meteo, OpenStreetMap, verificação de atualizações, novidades), o app fala com esse serviço direto do seu computador, e só depois que você liga esse recurso (a verificação de atualizações e as novidades vêm ligadas).
- Não vendemos, alugamos nem compartilhamos seus dados com ninguém.

## O que fica no seu computador

| Dado | Onde | Por quê |
| --- | --- | --- |
| Configurações | `%APPDATA%\com.heyyczer.dynamicisland\settings.json` | Lembrar suas preferências |
| Tokens e links privados (refresh tokens do Google Agenda e do Spotify, token do GitHub, URLs de feeds de agenda privados) | Gerenciador de Credenciais do Windows | Manter segredos fora de arquivos de texto |
| Itens da prateleira (caminhos dos arquivos que você soltou, não os arquivos) | `%APPDATA%\com.heyyczer.dynamicisland\shelf.json` | Manter a prateleira entre reinícios |
| Prints e anexos do Pergunte ao Claude, imagens da área de transferência | `%APPDATA%\com.heyyczer.dynamicisland\` e, quando você escolhe guardar uma imagem, *Imagens\Capturas de Tela* | Anexar a uma pergunta ou deixar você arrastar para fora |
| Eventos da agenda, texto da área de transferência, notificações espelhadas, o que está tocando, estatísticas do sistema, o texto lido da tela pelo Procurar na tela | Só na memória | Mostrar na ilha; somem quando o app fecha |

O app lê, sem enviar para lugar nenhum, informações que o Windows e outros apps já guardam no seu computador: dados de reprodução de mídia, notificações do Windows (só depois que você ativa o módulo Notificações), a área de transferência (o que é copiado por gerenciadores de senha é ignorado), bateria, volume, dispositivos Bluetooth, contadores de desempenho e as transcrições e configurações locais do Claude Code em `~/.claude`.

## Como seus dados são protegidos

Como o app não tem servidor, nenhum dado seu chega até nós, então não existe banco de dados nosso que possa vazar. No seu computador e no caminho até os serviços que você conecta, o app protege seus dados assim:

- **Criptografia em trânsito.** Toda requisição para Google, GitHub, Anthropic, YouTube, LRCLIB, Open-Meteo e OpenStreetMap usa HTTPS (TLS). Dados de usuário do Google nunca trafegam por conexão sem criptografia.
- **Criptografia em repouso.** Segredos (o refresh token do Google, o token do GitHub e as URLs de feeds de agenda privados) ficam só no Gerenciador de Credenciais do Windows, que os criptografa com a Proteção de Dados do Windows (DPAPI), vinculada à sua conta de usuário do Windows. Eles nunca são gravados em arquivos de configuração, logs ou qualquer outro arquivo de texto, e outros usuários do Windows no mesmo computador não conseguem lê-los.
- **Login seguro.** O login do Google acontece na própria página do Google; o app nunca vê sua senha. Ele usa OAuth com PKCE (S256) e um valor `state` aleatório, e o navegador volta para um servidor de uso único em `127.0.0.1` (porta aleatória, acessível só do seu computador), que é fechado assim que o login termina ou após três minutos.
- **Privilégio mínimo.** O app pede só o escopo somente leitura `calendar.readonly`, então não consegue alterar nem apagar nada na sua conta Google.
- **Acesso curto e só em memória.** Os access tokens do Google expiram em cerca de uma hora e ficam só na memória. Os eventos da agenda ficam só na memória, nunca são gravados em disco, logs ou caches, e são descartados quando o app fecha ou você desconecta.
- **Só local.** Os servidores internos do app (a API local, a ponte do Claude Code e o retorno do login) escutam só em `127.0.0.1` e não podem ser acessados pela sua rede nem pela internet.
- **Área de transferência sensível ignorada.** O que gerenciadores de senha marcam como privado nunca é lido, e as imagens da área de transferência salvas para arrastar são apagadas toda vez que o app inicia.
- **Revogação.** **Desconectar** revoga o token junto ao Google e o apaga do seu computador.
- **Código aberto.** Todo o código do app é público em [github.com/HeyyCzer/windows-island](https://github.com/HeyyCzer/windows-island), então qualquer pessoa pode conferir como os dados são tratados. Problemas de segurança podem ser relatados pelas issues do repositório.

## Serviços online

Cada um só é usado quando o módulo correspondente está ativado.

### Google Agenda

Se você clica em **Conectar Google Agenda**, você entra na própria página do Google e concede ao app o escopo somente leitura `https://www.googleapis.com/auth/calendar.readonly`.

- **O que é acessado:** sua lista de agendas (nome, cor, se está selecionada/é a principal) e os eventos numa janela curta em torno de hoje (título, início/fim, local, descrição, status, links de reunião).
- **Como é usado:** só para mostrar seus próximos eventos e links de reunião dentro da ilha. O app não pode criar, alterar nem apagar nada na sua agenda.
- **Para onde vai:** as requisições vão direto do seu computador para o Google (`accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com`). Os dados dos eventos ficam só na memória e nunca são gravados em disco nem enviados a mais ninguém, inclusive nós.
- **Armazenamento:** só o refresh token OAuth é guardado, no Gerenciador de Credenciais do Windows.
- **Desconectar:** **Desconectar** no app revoga o token junto ao Google e o apaga do seu computador. Você também pode revogar o acesso a qualquer momento em [myaccount.google.com/permissions](https://myaccount.google.com/permissions).

O uso e a transferência, pelo app, de informações recebidas das APIs do Google seguem a [Política de Dados do Usuário dos Serviços de API do Google](https://developers.google.com/terms/api-services-user-data-policy), incluindo os requisitos de Uso Limitado. Os dados de usuário do Google não são usados para publicidade, não são vendidos, não são transferidos a terceiros, não são usados para treinar modelos de IA e não são lidos por pessoas.

### Spotify

Se o Spotify toca em outro aparelho (celular, caixa de som, outro computador), você pode conectar sua conta do Spotify nas configurações de Música para que a barra de volume da ilha controle esse aparelho. Você cria o seu próprio app no Spotify, cola o Client ID dele e entra na própria página do Spotify, concedendo os escopos `user-read-playback-state` e `user-modify-playback-state`.

- **O que é acessado:** o aparelho em que sua conta está tocando (nome e volume), lido a cada poucos segundos enquanto o painel de música mostra o Spotify tocando em outro lugar.
- **Como é usado:** só para mostrar esse volume ao lado da engrenagem da ilha e mudá-lo quando você move a barra. Nada mais na sua conta é lido ou alterado.
- **Para onde vai:** as requisições vão direto do seu computador para o Spotify (`accounts.spotify.com`, `api.spotify.com`) por HTTPS. O login usa OAuth com PKCE (S256) e um `state` aleatório; o navegador volta para `127.0.0.1:43821` (porta fixa, porque o Spotify exige um redirect registrado), acessível só do seu computador e fechado quando o login termina ou após três minutos.
- **Armazenamento:** o Client ID e o refresh token ficam no Gerenciador de Credenciais do Windows. Os access tokens ficam só na memória.
- **Desconectar:** **Desconectar** apaga o token do seu computador (o Spotify não tem como revogá-lo pela API). Você pode remover o acesso do app a qualquer momento em [spotify.com/account/apps](https://www.spotify.com/account/apps/).

### Feeds de agenda (iCal)

Os links de agenda que você adiciona são baixados direto do servidor que os hospeda. Os links são guardados no Gerenciador de Credenciais do Windows.

### GitHub

Para contar as issues abertas dos repositórios que você acompanha, o app chama `api.github.com`, de forma anônima ou com o seu login do GitHub CLI ou um token que você fornecer (guardado no Gerenciador de Credenciais do Windows).

### Claude Code e Anthropic

- **Limites do plano:** o app envia o token OAuth que o Claude Code já guarda em `~/.claude/.credentials.json` somente para `api.anthropic.com`, para ler seus limites de uso.
- **Pergunte ao Claude:** as perguntas, e qualquer print ou arquivo que você anexar, são passados para o Claude Code CLI (`claude -p`) instalado no seu computador, que os envia à Anthropic na sua própria conta do Claude. A [política de privacidade da Anthropic](https://www.anthropic.com/legal/privacy) se aplica a isso.
- **Integração:** quando você a ativa, o app adiciona hooks e uma ponte de statusline em `~/.claude/settings.json` (com backup). Eles enviam o status das sessões só para o próprio app, em `127.0.0.1`.

### YouTube

Para tocar uma cópia sem som de um vídeo do YouTube que você está vendo no navegador, o app pesquisa no `youtube.com` o título e o artista da faixa atual. A política de privacidade do YouTube se aplica a essa requisição.

### Letra sincronizada (LRCLIB)

Quando você liga a **Letra sincronizada** (**Configurações → Módulos → Música**, desligada por padrão), o app busca a faixa atual no LRCLIB (`lrclib.net`), um banco de letras gratuito: ele envia o título, o artista, o álbum e a duração da faixa. Cada faixa é buscada uma vez por sessão. Os termos do próprio LRCLIB se aplicam a essa requisição.

### Tempo (Open-Meteo)

Quando você liga o módulo **Tempo** (desligado por padrão) e escolhe uma cidade, o app busca a previsão no Open-Meteo (`open-meteo.com`). A cidade é encontrada pelo nome que você digita (enviado ao serviço de busca de cidades do Open-Meteo), nunca pelo seu endereço IP; depois disso, só as coordenadas dela são enviadas, a cada 15 minutos, enquanto o módulo está ligado. A cidade escolhida fica no arquivo de configurações do app, no seu computador. Os termos do próprio Open-Meteo se aplicam a essas requisições.

Se, em vez disso, você ligar **Usar a localização deste PC** (desligado por padrão), o app pergunta ao Windows onde o computador está, pelos serviços de localização do Windows, que você precisa permitir no próprio Windows (**Configurações → Privacidade e segurança → Localização**). A posição é arredondada em cerca de um quilômetro antes de ser usada, e só essas coordenadas arredondadas vão para o Open-Meteo. Para mostrar o nome do lugar, elas também são enviadas uma vez por lugar ao serviço Nominatim do OpenStreetMap (`nominatim.openstreetmap.org`); a política de uso do Nominatim e a política de privacidade da OpenStreetMap Foundation se aplicam a essa requisição. O app não guarda a posição.

### Atualizações

O app verifica no GitHub Releases se há versões novas. No canal de atualização beta (**Configurações → Sobre**), ele antes pede à API do GitHub (`api.github.com`) a lista de versões, para achar o pré-lançamento mais novo. O GitHub vê uma requisição de download comum (como o seu endereço IP), como em qualquer site.

### Novidades

Depois de uma atualização, o app abre a janela "Novidades" com as notas daquela versão (dá para desligar isso em **Configurações → Geral** e abrir quando quiser pelo menu da bandeja ou em **Configurações → Sobre**). O texto das notas vem junto com o app; enquanto a janela está aberta, ela carrega as imagens e vídeos curtos das notas do site do projeto (`island.heyyczer.com`, hospedado no GitHub Pages) ou, quando uma nota aponta para outro site, como o GitHub, de lá, e as miniaturas dos vídeos do YouTube de `i.ytimg.com`. Esses servidores veem uma requisição comum (como o seu endereço IP), como em qualquer site; nós não recebemos os logs deles. Um vídeo do YouTube só toca quando você clica nele, no seu navegador.

### API local

O app escuta em `127.0.0.1:5199`, acessível só do seu próprio computador, para que seus scripts possam enviar alertas a ele.

## Serviços de terceiros

Quando o app fala com Google, Spotify, GitHub, Anthropic, YouTube, LRCLIB, Open-Meteo ou OpenStreetMap, essas empresas processam a requisição sob suas próprias políticas de privacidade. Nós não temos acesso a esses dados.

## Apagando seus dados

- Desconecte o Google Agenda ou o Spotify, ou remova tokens do GitHub e feeds, em **Configurações**.
- Desinstale o app e apague `%APPDATA%\com.heyyczer.dynamicisland`.
- Desativar a integração com o Claude Code em **Configurações** restaura o seu `~/.claude/settings.json` anterior.

## Crianças

O app não é direcionado a menores de 13 anos e não coleta dados deles conscientemente.

## Alterações

Alterações nesta política são publicadas neste arquivo, com a data no topo atualizada. O histórico completo está no log de commits do repositório.

## Contato

Dúvidas ou pedidos: abra uma issue em [github.com/HeyyCzer/windows-island/issues](https://github.com/HeyyCzer/windows-island/issues).
