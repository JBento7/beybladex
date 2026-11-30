# Abertura do placar: VAR e lados

Ao tocar em "Arbitrar", o placar abre com até duas etapas por cima (`OpeningSteps.tsx`, regras em `lib/openingSteps`). A batalha só é liberada depois delas. Responder **não inicia batalha, gravação, PRONTOS, contagem nem comando ao telão**, e não muda pontos, sets, jogadores ou resultado. Enquanto as etapas estão na tela, o placar por baixo fica `inert`: não aceita toque nem foco e não é lido pelo leitor de tela.

## 1 de 2 · VAR

- Pergunta: "Deseja usar o VAR nesta partida?".
- **Sim, ativar VAR:** primeiro pergunta **Retrato ou Paisagem** (`docs/PLACAR-CLAREZA.md` §2). Depois pede a câmera (permissão do navegador quando preciso), entra no layout escolhido pelo mesmo `enterVar` e mostra a prévia, com "Conferir enquadramento" e "Continuar →".
- **Câmera falhou ou permissão negada:** "Tentar novamente" ou "Continuar sem VAR".
- **Não, continuar sem VAR:** placar padrão, câmera desligada. "Ativar VAR" continua no menu para depois.
- A escolha não depende do modo com ou sem telão Arena.

## 2 de 2 · Lados dos jogadores

- Pergunta: "Quem ficará no lado B?". Dois botões grandes com os nomes. O outro jogador fica automaticamente no X Side.
- Prévia dos lados vista pelo operador. "Confirmar lados" salva no servidor (`POST /api/matches/:id/sides`, regras de `lib/matchSides`).
- Se salvar falhar, o erro aparece e a etapa não avança ("Tentar novamente").
- "← Voltar ao VAR" mantém o jogador escolhido e a câmera já ligada.

## Depois das etapas

- Aparece o placar escolhido. As outras exigências continuam: ordem de deck, trio etc.
- Então "Iniciar batalha" (ou PRONTOS, com telão) é liberado.
- Com VAR, a gravação começa só ao iniciar a batalha.

## Reabertura e compatibilidade

| Situação | O que acontece |
| --- | --- |
| Primeira preparação (nenhuma batalha, sem escolha salva) | As duas perguntas |
| Escolha do VAR salva por partida e aparelho (`localStorage lbl:var:partida:<id>`) = "on", câmera desligada | "Continuar com VAR" / "Continuar sem VAR". A câmera nunca liga sem toque |
| Escolha salva = "off" | Nenhuma pergunta de VAR |
| Lados já salvos | Não pergunta o lado B de novo |
| Partida antiga já em andamento | Sem perguntas. O seletor de lados de antes, para o momento seguro, continua valendo |
| Partida finalizada | Sem perguntas |

- Ligar o VAR pelo menu ("Modo câmera") também grava "on" para a partida. "Desativar câmera" continua em Ajustes (bloqueado durante a gravação).
- As restrições para mudar lados depois do início continuam no servidor.

## Testado (e2e, Chromium com câmera simulada)

- Com VAR em paisagem (prévia, enquadramento, voltar ao VAR mantendo a escolha). Lado B salvo no servidor, partida continua PENDING, nenhuma gravação até "Iniciar batalha". Ao iniciar, a gravação começa.
- Reabertura: lados recuperados, VAR perguntado de novo sem ligar a câmera. "Sem VAR" fica lembrado.
- Com telão, sem VAR: falha simulada ao salvar mostra o erro sem avançar, e "Tentar novamente" salva. PRONTOS só aparece depois. Nenhum comando enviado.
- Permissão de câmera negada: aviso, "Tentar novamente" e "Continuar sem VAR", que leva ao lado B.
- Qualquer jogador pode ser escolhido para o B: Tartaruga num teste, Maximiliano no outro.
