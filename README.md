# Callmont

Aplicativo Electron para Windows 10 e 11 de 64 bits, com contas, amigos, conversas e chamadas de voz.

## Conversar com amigos

O Callmont abre em **Conversas** após o login. Em **Amigos**, selecione uma amizade aceita e clique em **Abrir conversa**. Envie uma mensagem ou clique em **Ligar**. Em **Conversas → Novo grupo**, selecione os amigos que vão participar. O grupo e o histórico ficam salvos no serviço de contas. Os membros entram na chamada pelo chat e podem conversar por texto enquanto usam a voz. O último a sair encerra a chamada e o grupo fica disponível para a próxima conversa.

Para usar um convite antigo, abra o link recebido. A opção **Abrir sala no Callmont** mostra a entrada da chamada dentro de **Conversas**.

O instalador vem configurado com o [serviço hospedado de contas e salas](https://callmont-convites.workspace-de-2878.chatgpt.site). Contas já configuradas conservam o endereço salvo. O [endereço anterior](https://telemont-convites-6r4k.workspace-de-2878.chatgpt.site) também atende o serviço hospedado.

## Testar contas neste computador

Em um terminal, instale as dependências de desenvolvimento e inicie o serviço de contas com Node.js 24.

```powershell
npm ci
npm run accounts
```

Em outro terminal, abra o aplicativo.

```powershell
npm start
```

O serviço de teste escuta em http://127.0.0.1:8788 e grava os dados em `data/accounts.sqlite`. Para usá-lo, informe `http://127.0.0.1:8788` em **Serviço de contas** ou defina `CALLMONT_ACCOUNTS_URL` antes de abrir o desenvolvimento. Se o Electron ainda não estiver disponível após `npm ci`, execute `node node_modules/electron/install.js`.

## Usar contas em computadores diferentes

Execute `npm run accounts` em um host com Node.js 24, disco persistente e um endereço HTTPS acessível aos participantes. Na tela **Entrar** ou **Criar conta**, abra **Serviço de contas** e informe o mesmo endereço HTTPS em cada computador. Para definir o endereço inicial em uma sessão de desenvolvimento, use `CALLMONT_ACCOUNTS_URL`.

Configure um proxy HTTPS para encaminhar ao serviço Node. Em um proxy Caddy no mesmo host, o bloco do domínio pode encaminhar com `reverse_proxy 127.0.0.1:8788`. Confirme que `/v1/health` retorna `Callmont Accounts` antes de criar contas.

| Variável | Uso |
| --- | --- |
| `CALLMONT_ACCOUNTS_DB` | Caminho do banco SQLite. O padrão é `data/accounts.sqlite`. |
| `CALLMONT_ACCOUNTS_HOST` | Interface do serviço. O padrão é `127.0.0.1`. |
| `CALLMONT_ACCOUNTS_PORT` | Porta do serviço. O padrão é `8788`. |
| `CALLMONT_ACCOUNTS_TRUST_PROXY` | Use `1` quando somente um proxy confiável puder conectar ao serviço e o proxy controlar `X-Forwarded-For`. |

Use um único banco para todas as contas da mesma instalação e faça backups com o mecanismo de backup do SQLite. O serviço usa scrypt para guardar hashes das senhas, e o aplicativo protege o token da sessão no armazenamento do Windows.

Para habilitar conversas em uma instalação existente deste serviço Node, faça backup e inicie a nova versão apontando `CALLMONT_ACCOUNTS_DB` para o mesmo arquivo SQLite. A inicialização acrescenta as tabelas de conversas, mensagens e chamadas ao banco em uso, preservando as contas, amizades e sessões. Os clientes devem continuar usando o mesmo endereço HTTPS. O proxy deve aceitar requisições aos endpoints `/v1/conversations` que aguardam atualizações por até 18 segundos.

Configure também `LIVEKIT_URL`, `LIVEKIT_API_KEY` e `LIVEKIT_API_SECRET` no processo do serviço de contas para habilitar voz nas conversas. Use LiveKit com WSS e TURN para usuários em redes diferentes. O segredo fica no servidor. O serviço autoriza cada entrada na chamada antes de emitir a credencial de mídia. Para testes na própria máquina, use um LiveKit WS no loopback. O broker dos convites antigos pode continuar configurado como antes.

## Validar contas e amizades

```powershell
npm test
npm run test:desktop
npm run test:chats
```

O teste desktop usa dois perfis Electron independentes. Ele valida cadastro, atualização de foto, busca pelo @, solicitações, amizade nas duas sessões, reabertura do aplicativo, logout e login. O teste de conversas usa três perfis Electron e o LiveKit local de `vendor/` para validar mensagens, chamadas e grupos, além de uma conta de teste externa para verificar o controle de acesso.

## Salas de voz existentes

Abra um convite da versão anterior ou use `npm start -- --salas` para acessar a tela anterior de salas. O serviço de contas usa uma porta própria e atende cadastro, sessões, perfis e amizades.

## Criar uma sala na rede local

1. Instale `Callmont-Setup-1.2.0-x64.exe`.
2. Abra a tela anterior de salas, informe seu nome e clique em **Criar sala**.
3. Clique em **Copiar convite** e envie o link para as pessoas conectadas à mesma rede. O convite abre a página da sala, onde elas podem abrir o app. Também podem colar o link em **Entrar com convite**.
4. Para oferecer o instalador nessa página, selecione o arquivo em **Opções de conexão → Adicionar instalador ao convite**.
5. Mantenha o Callmont aberto no computador anfitrião. Se o Windows solicitar acesso à rede, permita na rede privada. O anfitrião usa TCP 17879–17881 e UDP 17882.

## Compartilhar tela

Durante a chamada em **Conversas**, escolha **Compartilhar tela**, selecione a fonte e confirme. O modo **Movimento** usa 1080p com alvo de 60 fps. Quando a transmissão usa camadas espaciais, o LiveKit pode reduzir de 1080p para 720p a 60 fps conforme a banda disponível. A transmissão visível solicita a melhor camada disponível em qualquer tamanho de janela. Use **Nitidez** para documentos e texto, com limite de 30 fps. 1440p e 4K são tetos de captura e dependem da fonte, do computador e da conexão. O painel exibe a resolução, os FPS recebidos e o bitrate quando disponíveis. Em tela cheia, mostra também os FPS exibidos. Quem estiver assistindo pode ajustar o volume, ampliar o vídeo ou usar tela cheia. Na janela menor, use **Ver chat** ou **Ver transmissão** para alternar os painéis.

Em chamadas individuais, **Movimento** pode usar HEVC por hardware com uma única codificação. Se o receptor precisar de H.264, o LiveKit troca para esse formato. Nos grupos, as camadas espaciais permitem adaptar a transmissão à conexão de cada pessoa.

Para medir a transmissão em duas sessões do Electron, execute `$env:CALLMONT_QA_SHARE='synthetic'; npm run test:chats`. Use `windows` para medir uma janela capturada pelo Windows. As linhas `METRICA` registram a captura, a codificação e a recepção. O cenário sintético limita a banda do receptor a 650 kb/s no LiveKit local e depois restaura a capacidade inicial. Configure `CALLMONT_QA_SHARE_CAPACITY` em bits por segundo para medir com uma capacidade inicial controlada.

Para medir somente a tela cheia com captura real, use `$env:CALLMONT_QA_SHARE='windows'; $env:CALLMONT_QA_FULLSCREEN='1'; $env:CALLMONT_QA_MIN_FPS='50'; npm run test:chats`. O teste exige 1920 × 1080 e pelo menos 50 quadros por segundo decodificados e exibidos.

O áudio do monitor usa a captura do dispositivo de saída do Windows. Ele pode incluir outras fontes que toquem na mesma saída, inclusive a própria chamada. Se houver retorno de voz, escolha uma saída física separada para as vozes em **Configurações → Saída de áudio** ou desative o áudio da transmissão. Guarde o link da sala para quem você quer convidar.

No Windows 11, selecione uma janela e marque **Compartilhar áudio do aplicativo** para enviar o som do processo escolhido. Janelas que compartilham o mesmo processo podem enviar áudio juntas. No Windows 10, o áudio fica disponível no compartilhamento de monitor.

## Servidor para chamadas entre redes

O aplicativo aceita um endereço HTTPS em **Criar sala → Opções de conexão**. Nesse endereço, publique o serviço de convites `src/server.cjs` atrás de um proxy HTTPS. O serviço cria salas e assina tokens. A mídia passa por um projeto LiveKit Cloud ou por um LiveKit hospedado com WebRTC, TLS e TURN.

Em um servidor com Node.js 24, configure estas variáveis antes de executar `node src/server.cjs`.

| Variável | Valor |
| --- | --- |
| `LIVEKIT_URL` | Endpoint WSS fornecido pelo LiveKit |
| `LIVEKIT_API_KEY` | Chave do projeto LiveKit |
| `LIVEKIT_API_SECRET` | Segredo do projeto LiveKit, guardado no servidor |
| `TELEMONT_PUBLIC_URL` | Endereço HTTPS público do serviço de convites |
| `TELEMONT_INSTALLER` | Caminho do instalador no servidor, se for servido pela rota `/download` |
| `TELEMONT_INSTALLER_URL` | Alternativa opcional com uma URL pública HTTPS para o instalador |
| `BIND` e `PORT` | Interface e porta internas. Os valores padrão são `127.0.0.1` e `8787` |

Encaminhe requisições HTTPS do domínio para `127.0.0.1:8787`. Por exemplo, para um proxy Caddy no mesmo computador, configure o domínio e `reverse_proxy 127.0.0.1:8787`. Confirme que `/api/health` retorna `Callmont` e que `/` oferece o download. Restrinja a criação de salas no proxy se a instância for exclusiva de uma organização. Convites duram até 24 horas e são mantidos em memória até o serviço reiniciar.

## Compilar o instalador

Em Windows x64 com Node.js 24 e acesso ao npm e ao GitHub, execute no diretório do projeto:

```powershell
npm ci
node node_modules/electron/install.js
npm run media
npm run dist -- --publish never
```

O instalador aparece em `dist/Callmont-Setup-1.2.0-x64.exe`. A compilação inclui o runtime do Electron e o LiveKit para salas locais. O executável gerado por este projeto é distribuído sem assinatura Authenticode. Para emitir uma versão assinada, configure o certificado de publicação no Electron Builder e habilite a assinatura da distribuição. As licenças das dependências ficam junto dos componentes correspondentes.
