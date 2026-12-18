# Callmont

Aplicativo de voz em grupo para Windows 10 e 11 de 64 bits. Uma sala aceita até 24 participantes. As transmissões podem incluir a imagem de um monitor ou de uma janela e o áudio do sistema quando a fonte é um monitor.

## Criar uma sala na rede local

1. Instale `Callmont-Setup-1.0.1-x64.exe`.
2. Abra o Callmont, informe seu nome e clique em **Criar sala**.
3. Clique em **Copiar convite** e envie o link para as pessoas conectadas à mesma rede. O convite abre a página da sala, onde elas podem abrir o app. Também podem colar o link em **Entrar com convite**.
4. Para oferecer o instalador nessa página, selecione o arquivo em **Opções de conexão → Adicionar instalador ao convite**.
5. Mantenha o Callmont aberto no computador anfitrião. Se o Windows solicitar acesso à rede, permita na rede privada. O anfitrião usa TCP 17879–17881 e UDP 17882.

## Compartilhar tela

Escolha **Compartilhar tela**, selecione a fonte e confirme. O nível padrão é 1080p com teto de 60 fps. Use **Nitidez** para documentos e texto e **Movimento** para jogos e vídeos. 1440p e 4K são tetos de captura e dependem da fonte, do computador e da conexão. Quem estiver assistindo pode ajustar o volume da transmissão e ampliar o vídeo.

O áudio do monitor usa a captura do dispositivo de saída do Windows. Ele pode incluir outras fontes que toquem na mesma saída, inclusive a própria chamada. Se houver retorno de voz, escolha uma saída física separada para as vozes em **Configurações → Saída de áudio** ou desative o áudio da transmissão. Guarde o link da sala para quem você quer convidar.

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

O instalador aparece em `dist/Callmont-Setup-1.0.1-x64.exe`. A compilação inclui o runtime do Electron e o LiveKit para salas locais. O executável gerado por este projeto é distribuído sem assinatura Authenticode. Para emitir uma versão assinada, configure o certificado de publicação no Electron Builder e habilite a assinatura da distribuição. As licenças das dependências ficam junto dos componentes correspondentes.
