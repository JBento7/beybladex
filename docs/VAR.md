# VAR — gravação e revisão de lances no placar

"VAR" é o nome da gravação local e do replay do placar. Ficou mais simples, com orientação diagnosticada e replay em tela cheia com todos os controles.

- **Quem usa:** qualquer conta que pode operar o placar.
- **Opcional e só local:** os vídeos ficam no IndexedDB do aparelho, nunca na rede.
- **Funciona nos dois modos:** com telão e sem telão.
- **Arbitragem intacta:** os fluxos de pontuação, pausa, Reduel e descarte não mudaram.

## 1. Tela principal (simplificada)

- **Placar padrão** (barra "VAR"): "📷 Modo câmera", "🎞 Vídeos", "⚙ Ajustes" e "🔦 Lanterna ligada/desligada" (só se a câmera tiver lanterna).
- **Mensagens curtas:**
  - "Câmera pronta";
  - "Gravando 00:12";
  - "Gravação pausada";
  - "Vídeo salvo";
  - "Sem espaço para gravar".
  - O texto completo de um erro aparece em "Ver detalhes".
- **Ações só quando se aplicam:**
  - **Gravando:** Pausar e Parar (secundário).
  - **Pausado:** Retomar, Rever e Reduel.
  - **Depois de salvar:** "Rever lance".
- **Ajustes (um painel para os dois layouts):**
  - Ativar VAR sem modo câmera e desativar câmera;
  - câmera e qualidade;
  - enquadramento, com identificação assistida da arena, zoom e foco;
  - lanterna automática;
  - prévia (placar padrão) ou guia de enquadramento (modo câmera);
  - tela cheia e layout;
  - painel da partida;
  - vídeos e armazenamento;
  - diagnóstico de tela e vídeo;
  - minhas partidas.
- **Nomes antigos → novos:**
  - "Ativar câmera para replay" → "Ativar VAR";
  - "Gravações desta partida" → "Vídeos do VAR";
  - "Rever último lance" → "Rever lance".

## 2. Modo câmera

- **"📷 Modo câmera"** (no toque):
  - pede tela cheia e o bloqueio em paisagem pelo controlador único (`lib/client/fullscreen`);
  - abre o layout VAR e liga a câmera, se estiver desligada;
  - **não** inicia batalha nem gravação.
  - Se a tela cheia ou o bloqueio forem recusados, o layout continua funcionando.
- **Em retrato:** aparece "Gire o celular para usar o VAR em paisagem." Não há `transform: rotate`.
- **Cabeçalho compacto:** "Arena 2 · Set 1", indicador de servidor, "VAR", "⚙ Ajustes" e ✕.
- **Barra por estado:**
  - **antes da batalha:** Iniciar batalha, Lanterna e Vídeos;
  - **gravando:** Pausar e Parar;
  - **pausado:** Retomar, Rever e Reduel;
  - **depois de salvar:** Rever lance e Vídeos;
  - **batalha sem gravação:** Reduel.
- **Mesma câmera e gravador:** são os mesmos do placar padrão, e alternar layout, menu, replay ou tela cheia não os reinicia. O travamento ao girar foi corrigido antes (portal estável, dono único, tela cheia central). No e2e de estresse, a câmera continua sendo aberta uma única vez e não há erros.
- **Falha do layout:** aparece "Voltar ao placar padrão".

## 3. Vídeo vertical: causa e correção

**Causa encontrada:**

1. **Captura em retrato:** a câmera era pedida só com "1280×720 de preferência". No celular, o navegador entrega os quadros na orientação em que a **página** está. O app instalado ficava travado em retrato pelo manifest (`orientation: "portrait"`, corrigido no commit `feec3c0`), então a captura saía 720×1280, ou seja, vertical, mesmo com o celular deitado. Um trecho iniciado com a página em pé também sai vertical.
2. **Tela cheia sem controles:** a tela cheia do replay era pedida só na área do vídeo, e os controles ficavam de fora.

**Correção, sem rotação fixa e sem supor nada:**

- **Proporção horizontal:** a captura pede `aspectRatio` horizontal **como preferência**. O aparelho ainda pode entregar quadros em pé.
- **Conferência antes de gravar:** se a câmera estiver entregando quadros em pé (`getSettings()` com altura > largura), aparece "A câmera está na vertical":
  - "Gravar na vertical mesmo" grava o original, como alternativa explícita;
  - "Iniciar sem gravação";
  - "Fechar", para deitar o celular e tocar de novo.
  - Nada é reconfigurado no meio de um trecho. A imagem ao vivo também mostra "⚠ Câmera na vertical: deite o celular".
- **Normalização local** (girar via canvas): **não foi ativada**. Exigiria regravar quadro a quadro, com custo de CPU e bateria e risco de rotação dupla quando o navegador já aplica os metadados. Só deve ser considerada depois de medir num celular real.
- **Metadados de cada trecho** (`ClipMeta.capture`):
  - câmera no início e no fim (`getSettings`);
  - tamanho da prévia (`loadedmetadata`);
  - orientação da tela no início e no fim;
  - MIME;
  - tamanho do arquivo salvo (`videoWidth × videoHeight`, medido ao abrir).
- **Diagnóstico** ("Ajustes → Diagnóstico"): mostra esses dados e uma conclusão (`orientationVerdict`), que separa câmera vertical, rotação no meio do trecho e metadados de rotação aplicados pelo reprodutor.
- **Reprodução:** o arquivo é mostrado como está (`object-fit: contain`, fundo preto, quadro inteiro). Um vídeo vertical aparece com "· vídeo vertical" no cabeçalho do replay. Vídeos antigos não são girados nem alterados.

## 4. Replay ("VAR · REPLAY")

- **Cabeçalho:** "VAR · REPLAY", "Set 1 · Batalha 2 · Tentativa 1", "⛶ Tela cheia"/"⤡ Sair da tela cheia" e "● Voltar ao vivo".
- **Rodapé:**
  - barra de progresso com tempo atual e duração;
  - −1 s, −0,2 s, ▶/❚❚, +0,2 s, +1 s;
  - velocidade 0,25× (câmera lenta), 0,5×, 0,75×, 1× (normal), 1,5× ou 2× (acelerado);
  - "✓ Tudo certo — descartar vídeo" e "Manter".
- **Tela cheia:** amplia o **player inteiro** (vídeo e controles), dentro do mesmo portal do placar, e pede a tela cheia do navegador pelo controlador único. O `<video>` não é remontado: tempo, velocidade e reprodução se mantêm. Ao sair, só a tela cheia que o próprio replay pediu é liberada.
- **Busca:** fica desativada até o arquivo estar pronto. Duração ausente ou inválida (WebM) é descoberta ao abrir.
- **Passos:** são aproximados, não quadro a quadro, e a câmera lenta repete os quadros gravados.
- **"Voltar ao vivo":** fecha o replay e volta à imagem ao vivo, sem reabrir a câmera, sem iniciar batalha e sem mexer em pontos.

## 5. Validação feita

- **E2E no Chromium, com uma câmera simulada horizontal (640×360) e outra vertical (360×640):**
  - tela inicial com só Modo câmera, Vídeos e Ajustes;
  - Modo câmera com tela cheia;
  - cabeçalho "Arena 2 · Set 1";
  - ações por estado;
  - aviso de câmera vertical antes de gravar;
  - gravação, ponto e "Rever lance";
  - velocidade 0,5× sem voltar ao início;
  - tela cheia do player cobrindo a tela com a barra visível, o mesmo `<video>`, a mesma velocidade e o mesmo tempo;
  - barra arrastada;
  - "Voltar ao vivo" com `getUserMedia` chamado uma vez e pontos intactos;
  - replay sem internet;
  - diagnóstico (horizontal: "Arquivo horizontal"; vertical: "A câmera entregou imagem vertical");
  - nenhum envio de vídeo e nenhum erro de JavaScript.
- **Estresse de rotação** (tablet cruzando `lg` e juiz em quiosque): o placar continuou visível, com a gravação, sem erros.
- **Ainda não testado no celular real** do usuário. Em especial: o que `getSettings()` informa ao gravar com o celular deitado no navegador e no app instalado, e se o reprodutor aplica metadados de rotação.

## 6. Limitações dos navegadores

- **iPhone:** não há bloqueio de orientação nem tela cheia de elemento. A paisagem depende da rotação automática do aparelho. O replay "ampliado" funciona dentro da página.
- **Android Chrome:** a orientação dos quadros da câmera segue a da página, então um trecho iniciado com a página em pé sai vertical. O bloqueio em paisagem só funciona em tela cheia ou no app instalado.
- **Formato:** o Chrome grava MP4/H.264 ou WebM (o WebM às vezes não traz a duração); o Safari, MP4.

## 7. S25 funciona, S20 FE e A53 não (investigação)

**Os aparelhos não estavam disponíveis para teste.** Nada aqui confirma o funcionamento neles. O que foi feito: análise do código, correções das causas plausíveis e um diagnóstico comparável para apontar a etapa que falha.

**Causas plausíveis**, todas independentes do modelo:

1. **Padrão fixado na sessão:** "Restaurar visualização padrão" e o botão do erro do modo câmera fixavam o layout padrão (`forceStandard`) até fechar a página. Depois disso, nem girar nem tocar em "Modo câmera" voltava para a paisagem.
   - **Correção:** "Modo câmera" sempre desfaz esse bloqueio. Quando ele está ativo, aparece "Layout padrão fixado nesta sessão", com "Voltar ao automático". Em Ajustes ficam "Restaurar preferência de layout (automático)" e "Restaurar visualização".
2. **App instalado com configuração antiga:** se o ícone foi instalado quando o manifest dizia `orientation: "portrait"` (antes do commit `feec3c0`), o Android mantém esse app em retrato até atualizá-lo por conta própria, e o site não consegue forçar isso. O S25 pode ter sido instalado depois da correção, ou estar sendo usado pelo navegador.
   - **Correção:** quando o sensor de movimento indica celular deitado e a página continua em pé, aparece "Ative a rotação automática do celular e gire o aparelho.". No app instalado, também a dica de abrir pelo navegador ou reinstalar o ícone. O sensor só explica a situação, nunca decide o layout.
3. **Rotação do navegador ou do sistema travada:** o Samsung Internet pode ter a rotação travada no próprio navegador, além da rotação automática do Android. Os sintomas e o aviso são os mesmos do item 2.
4. **Dimensões atrasadas:** alguns navegadores atualizam `innerWidth`/`innerHeight` só depois do último evento de rotação.
   - **Correção:** a área é lida de novo quando o tamanho estabiliza, e mais uma vez cerca de 0,9 s depois de `orientationchange`.
5. **Paisagem muito baixa:** com as barras do navegador visíveis em paisagem, a altura cai para uns 300 px.
   - **Correção:** com altura ≤ 380 px, a célula "Último:" sai, a barra de ações rola de lado em vez de quebrar a linha, o nome do jogador fica em uma linha com reticências (tocar mostra o nome completo) e todos os botões mantêm 44 px.

**Sem dependência de modelo, tela cheia ou bloqueio:** o layout depende só da área real da página (`innerWidth > innerHeight`). Não depende de `screen.width`, do ângulo do aparelho, da tela cheia, do `lock("landscape")` nem do modelo.

**Diagnóstico** ("Ajustes → Diagnóstico", com "Copiar diagnóstico"):

- navegador e versão (Samsung Internet, Chrome, WebView…) e Android, quando o navegador informa (o Chrome oculta: "Android 10; K");
- `innerWidth×innerHeight`, `documentElement`, `visualViewport` com a escala;
- posição física pelo sensor;
- `matchMedia(orientation)` e `screen.orientation` (tipo e ângulo);
- tela cheia e elemento;
- se `requestFullscreen` e `lock` existem;
- se é app instalado;
- layout escolhido, preferência salva e se o padrão está fixado;
- versão;
- último erro;
- histórico de eventos.

**Teste no Chromium com o user agent do Samsung Internet 23 e as dimensões do S20 FE e do A53** (412×915 → 915×412 e paisagem baixa com 300 ou 340 px):

- preferência antiga "padrão" respeitada até o toque em "Modo câmera", que passa a valer;
- layout câmera com a barra de ações visível e nenhum botão abaixo de 44 px;
- "Restaurar visualização" seguido de "Modo câmera" volta à paisagem;
- aviso de rotação com o sensor indicando deitado e a página em pé;
- diagnóstico identificando o navegador;
- sem erros de JavaScript;
- regressão (fluxo do VAR e estresse de rotação) passando.

**Para fechar o diagnóstico:** nos três aparelhos, abrir "Ajustes → Diagnóstico" deitado e copiar. Se aparecer "Janela … → vertical" com "Posição física: deitado", o navegador ou o sistema não girou a página (rotação automática, trava do navegador ou ícone antigo). Se a janela estiver horizontal e o layout escolhido for "padrão", veja a preferência salva e o "padrão fixado".

## 8. Exportar o lance: "Baixar vídeo" e "Compartilhar"

São **duas ações separadas**, no player ("VAR · REPLAY", menu ⋯), na lista do placar e em "Vídeos do VAR" dos torneios passados. É **manual e por vídeo**: nada é exportado automaticamente.

- **"⬇ Baixar vídeo" (principal):** só faz o download (`clipExport.downloadFile`, um `<a download>`). **Nunca abre o compartilhamento.** O arquivo vai para onde o navegador salva downloads (normalmente Downloads / Meus Arquivos). O site não consegue gravar direto na Galeria.
- **"Compartilhar" (secundária):** abre o menu nativo do aparelho (`navigator.share`). Só aparece quando o navegador consegue compartilhar arquivos desse tipo (`navigator.canShare`, testado antes de ler o vídeo).
- **Um toque a mais, quando preciso:** se ler o arquivo demorar mais que a permissão do toque, o botão vira **"Vídeo pronto — baixar"** (ou "— compartilhar"). Esse toque usa o **mesmo arquivo já preparado**, sem preparar de novo.
- **Arquivo:** o **original** guardado no aparelho. Sem conversão nem nova gravação, com qualidade, orientação e duração mantidas. Nunca passa pela rede.
  - Nome: `LBL_<Torneio>_Set1_Batalha3_Tentativa1.<ext>`, podendo receber `_Tomada2` ou `_Anulada`.
  - Extensão e MIME do formato real: `.mp4`/`video/mp4` ou `.webm`/`video/webm`. WebM nunca é renomeado para `.mp4`.
  - Vídeos grandes não são convertidos no celular.
  - Para WebM, um aviso explica que algumas Galerias não mostram esse formato, mas que ele abre no navegador ou em apps compatíveis (por exemplo, VLC).
- **Mensagens (só o que se sabe):**
  - download: "Download iniciado. Confira Downloads ou Meus Arquivos." O navegador não confirma o fim do download nem a entrada na Galeria, então nunca aparece "Salvo na Galeria";
  - compartilhar: "Compartilhamento concluído pelo aparelho.";
  - cancelado: "Compartilhamento cancelado. Nada foi enviado." Cancelar não conta como sucesso;
  - falha: "Não foi possível exportar o vídeo.".
- **Metadados separados** (`ClipMeta`): `downloadRequestedAt` (download **solicitado**) e `sharedAt` (compartilhamento concluído). Cancelar, falhar ou esperar um novo toque não grava nada. O campo antigo `exportedAt` aparece como "Exportado … (versão anterior)".
- **Cópia do VAR preservada:** baixar ou compartilhar nunca apaga o original. Depois de uma exportação aparece **"Já conferi o arquivo — descartar cópia do VAR"**, com confirmação. Ele remove só a cópia do site. No player, o descarte é o próprio "✓ Tudo certo — descartar vídeo".
- **Quais vídeos podem ser exportados** (`replayCore.exportable`): os finalizados e com dados. Um trecho interrompido só depois de aberto no player.

**Validação (Chromium emulando S20 FE e S25 com Chrome e A53 com Samsung Internet; compartilhamento simulado):**

- Baixar iniciou o download sem chamar o compartilhamento. O arquivo baixado tem os mesmos bytes do original (`ffprobe`: VP9 640×360, toca). Nome `LBL_Copa-Passada-LBL_Set1_Batalha2_Tentativa1.webm`.
- MP4 continuou `.mp4`, sem o aviso de formato.
- Compartilhar entregou o arquivo original (nome, tipo `video/webm`, tamanho). Cancelado: mensagem de cancelamento, nada registrado. Concluído: `sharedAt` registrado.
- Sem suporte a compartilhar arquivos (perfil A53): "Compartilhar" fica oculto e "Baixar vídeo" funciona.
- Toque expirado: "Vídeo pronto — baixar" baixou no toque seguinte.
- O original continuou no VAR. O descarte pede confirmação. Funciona no player e nos torneios passados. Nenhum erro de JavaScript.

**Pendente em aparelho real:** S20 FE, A53 e S25 não estavam disponíveis. Falta conferir em cada um a pasta onde o navegador grava o download, o menu nativo de verdade e se a Galeria lista o arquivo. Isso varia com o navegador (Chrome ou Samsung Internet) e o formato (MP4 ou WebM).

## 9. Replay em tela cheia: vídeo maior (S20 FE)

**Causa:** no S20 FE deitado, em tela cheia (915×412), quem consumia a altura era o próprio player. O arquivo é horizontal (640×360).

- O cabeçalho tinha informações que podiam quebrar a linha.
- Os controles ocupavam **três linhas** (−1 s, −0,2 s, ▶, +0,2 s, +1 s, velocidade, descartar, manter e salvar).
- Havia um texto de ajuda fixo.

Resultado: a área do vídeo ficava com **48% da altura**, e a imagem aparecia com **352×198 px**.

**Correção:**

- **Três regiões:**
  - cabeçalho de uma linha (44 px);
  - área de vídeo flexível (`flex-1`, `min-h-0`, `min-w-0`), com o vídeo em `width/height: 100%` e `object-fit: contain` sobre fundo preto;
  - controles em **duas linhas no máximo**.
- **Container em tela cheia:** `100dvh` (com recuo para `100vh`), largura total e áreas seguras respeitadas. O replay não herda o `max-width` do placar.
- **Cabeçalho:** em paisagem baixa mostra só "VAR · REPLAY", com "⤡ Sair" e "● Voltar ao vivo". Set, batalha e tentativa ficam em "⋯ → Informações".
- **Linha 1:** tempo, barra de progresso e duração.
- **Linha 2:** −0,2 s, ▶/❚❚, +0,2 s, velocidade, "🔍 Ampliar" e "⋯". Todos com 44 px no mínimo.
- **Menu "⋯":**
  - −1 s e +1 s;
  - "Manter vídeo para conferir depois";
  - "⬇ Baixar vídeo" e "Compartilhar" (quando suportado);
  - "✓ Tudo certo — descartar vídeo";
  - Informações (set, batalha, tentativa, tamanho do arquivo e formato);
  - Ajuda (câmera lenta, passos aproximados, zoom).
  - O menu abre **sobre a área do vídeo**, nunca sobre o cabeçalho ou os controles.
- **"🔍 Ampliar":**
  - zoom só de exibição: pinça, arrastar, ＋/－ e "Restaurar enquadramento", com o aviso de que parte da imagem pode ficar fora da tela;
  - "Ajustar" volta ao quadro inteiro, que é o padrão;
  - o arquivo e a exportação não mudam.

**Medição com o mesmo vídeo** (Chromium, câmera simulada):

| Tela (deitado, tela cheia) | Antes | Depois |
|---|---|---|
| 915×412 (dimensões do S20 FE/A53) | vídeo 48% da altura, imagem 352×198, 3 linhas | vídeo **69%**, imagem **507×285** (~2× a área), **2 linhas** |
| 780×360 (dimensões do S25) | — | vídeo 65%, imagem 414×233, 2 linhas |

**Comportamento conferido:**

- velocidade (0,25×) e tempo mantidos ao entrar em tela cheia;
- zoom aplicado e restaurado;
- "Voltar ao vivo" sem reabrir a câmera e com os pontos preservados;
- exportação pelo menu "⋯" igual à de antes;
- sem erros.
- **Ainda não testado** nos aparelhos reais.
