# Placar mais claro e VAR em retrato ou paisagem

## 1. Pontuação

Continua sendo **um toque para pontuar**, sem confirmação a cada lançamento. A clareza vem do texto e do retorno, e o Desfazer é seguro (só remove o lançamento indicado).

| Botão | Texto de apoio |
| --- | --- |
| **Spin · +1** | Parou de girar |
| **Over · +2** | Saiu da arena |
| **Burst · +2** | Desmontou |
| **Xtreme · +3** | Saída pela zona Xtreme |
| **Misslaunch · +1** | Erro de lançamento de *adversário* → +1 para *jogador* |

- **Valores das regras:** os pontos vêm sempre de `lib/scoring` (`FINISH_TYPE_POINTS`). Os textos ficam em `lib/finishGuide`, que não define valor nenhum.
- **Misslaunch:** pela regra existente, o botão na coluna de um jogador dá o ponto **a ele**, porque o **adversário** errou o lançamento. O texto diz isso com os dois nomes.
- **Nome e lado sempre visíveis:** cada coluna tem no topo o nome, a cor e B SIDE / X SIDE, nos dois layouts. O nome acessível do botão também diz para quem é, por exemplo: "+2 Over para Dominic — saiu da arena".
- **Retorno explícito:** quando o servidor confirma, aparece "✓ +2 Over para Dominic", e a coluna desse jogador fica destacada por cerca de 2 s, com "✓ +2 Over".
- **Desfazer com o lançamento escrito:** o botão mostra "↩ Desfazer último — Dominic · Over · +2". No layout padrão ele **também fica disponível entre batalhas**. Antes, só aparecia durante a batalha, e corrigir um ponto errado exigia iniciar a batalha seguinte.
- **Reduel separado:** fica numa área própria, "**Repetir lançamento**": "lançamento inválido: a batalha recomeça; pontos e sets não mudam". No layout de câmera, o botão se chama "↺ Repetir lançamento".
- **Preparação separada da batalha:** VAR, orientação, lados e deck ficam nas etapas de abertura (`docs/ABERTURA-PLACAR.md`). Durante a batalha aparecem nomes, pontos, finalizações e as ações essenciais.

## 2. VAR em retrato ou paisagem

Fluxo: **Arbitrar → Usar VAR? → Retrato ou Paisagem → Lado B → Iniciar batalha**.

- **Retrato:** câmera acima, jogadores e pontuação abaixo.
- **Paisagem:** câmera no centro, jogadores e pontuação nas laterais.
- **As duas são VAR completo:** gravação, replay, "Baixar vídeo", play/pausa, progresso, velocidade e tela cheia com controles.
- **A escolha não muda porque o aparelho girou** (`lib/varOrientation`).
  - **Retrato com o aparelho deitado:** continua em retrato, com o aviso "segure o aparelho em pé".
  - **Paisagem com o aparelho em pé:** uma tela vertical não comporta três colunas usáveis. Por isso a tela fica empilhada **só até o aparelho ser deitado**, com a instrução "deite o aparelho". A preferência continua sendo paisagem.
- **Tela cheia e travamento:** a página pede tela cheia e tenta travar na orientação escolhida (`screen.orientation.lock("portrait"|"landscape")`). Se o navegador recusar, aparece a instrução. Ela some sozinha quando o aparelho fica na posição pedida.
- **Ajustes → "Orientação do VAR":** troca **só entre gravações**. Durante a gravação aparece "Disponível entre gravações".
  - A troca mantém a mesma captura da câmera, os vídeos, os pontos e as ações pendentes, porque só a classe do layout muda.
- **Preferência no aparelho** (`localStorage lbl:var:orientacao`). Na próxima partida a pergunta aparece de novo, com a última escolha marcada como "Usada da última vez".
- **O arquivo gravado nunca é girado nem recortado** para acompanhar o layout.
- **"Desativar VAR (desligar câmera)"** em Ajustes desliga a câmera e volta ao placar padrão desta partida.
- **Partidas antigas ou VAR ligado pelo botão "Modo câmera":** usam a orientação salva. Sem nenhuma salva, usam paisagem.

## 3. Validação (Chromium, câmera simulada, 412×915 e 915×412)

- **Retrato:**
  - layout VAR em retrato com a câmera ativa;
  - ao girar para 915×412, continuou em retrato, só com o aviso;
  - gravação começou ao iniciar a batalha;
  - durante a gravação, a troca de orientação ficou bloqueada.
- **Botões:** "Over · +2 / Saiu da arena" e "Spin · +1 / Parou de girar". O Misslaunch explica quem errou e quem recebe o ponto.
- **Retorno:** "✓ +2 Over para Tartaruga Cansada" e a coluna correta destacada. O Desfazer mostrou "Tartaruga Cansada · Over · +2".
- **Troca para paisagem pelos Ajustes:** preferência salva; em pé, a instrução para deitar; deitado, três colunas. Mesma captura da câmera, pontos mantidos.
- **Replay em paisagem:** play/pausa, progresso, velocidade e tela cheia com controles.
- **Sem VAR (placar padrão):**
  - nome e lado no topo de cada coluna;
  - "Xtreme · +3 / Saída pela zona Xtreme" e "+3 Xtreme para …" depois de confirmar;
  - Desfazer disponível entre batalhas e removendo o lançamento indicado;
  - Reduel em "Repetir lançamento".
- **Regressão da abertura** (com e sem VAR, permissão negada, falha ao salvar lados, reabertura, com e sem telão): passando. Com VAR, a gravação continua começando só ao iniciar a batalha.

## 4. Limitações e o que falta validar

- **Paisagem num celular baixo** (cerca de 412 px de altura): os botões ficam em grade 2×2. Nome e valor aparecem inteiros, mas a descrição longa ganha reticências. O texto completo continua no nome acessível do botão.
- **Aparelhos reais:** o travamento de orientação depende do navegador (Chrome no Android aceita em tela cheia; Samsung Internet e iPhone variam). Só foi testado de forma simulada.
- **Precisa ser validado com quem relatou dificuldade.** O código mostra possíveis fontes de confusão, mas não confirma sozinho qual delas causou os erros de uso. Sugestão: pedir que a pessoa arbitre uma partida de teste nos dois layouts e anotar onde hesitou.
