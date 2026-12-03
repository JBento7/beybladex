# Decks salvos ("Meus decks") e inscrição com deck salvo

## 1. Modelo de dados (migração `20261203000000_saved_decks`, só aditiva)

| Entidade | Campos |
| --- | --- |
| `SavedDeck` | id, dono (`userId`), nome (1–40), formato (`SOLO`, `THREE_ON_THREE`, `THREE_ON_THREE_PLUS_ONE`, os mesmos de `Tournament.deckType`), `version` (incrementa a cada alteração), `createdAt`, `updatedAt` |
| `SavedDeckItem` | deck, `beybladeId` (pode ficar `null` se o Beyblade for excluído), `label` (nome guardado), `position` (só organização), `role` (`MAIN` ou `RESERVE`) |
| `User.featuredDeckId` | deck destaque: referência única, então no máximo um por jogador |
| `TournamentParticipant.deckSource / deckSourceId / deckSourceVersion` | origem da composição inscrita: `SAVED` (deck e versão), `MANUAL`, `ADMIN`; `null` = inscrição antiga (legado) |

- **Integridade:**
  - um Beyblade só pode aparecer uma vez em cada deck (`@@unique(deckId, beybladeId)`);
  - excluir o deck apaga só os itens dele (cascata), nunca os Beyblades;
  - excluir um Beyblade deixa o item sem referência (`SET NULL`), com o nome guardado, e o deck passa a "Precisa de revisão";
  - excluir o deck destaque limpa a referência no usuário (`SET NULL`).
- **Propriedade:** toda operação filtra pelo dono (`lib/savedDecks.loadOwnDeck`). O deck de outra conta responde **404** em ver, editar, excluir, duplicar e destacar.
- **Migração do destaque antigo** (`User.featuredBey1..3`): o deploy automático recusa `UPDATE` em migrações, por isso ela é feita em código (`ensureLegacyFeatured`), no primeiro acesso de cada jogador:
  - é idempotente: id `feat_<usuário>`, itens com `skipDuplicates`, e o usuário só é preenchido enquanto está vazio;
  - copia só os Beyblades que existem e pertencem ao jogador;
  - o formato vem de quantas posições estavam preenchidas, então um destaque com Beyblade excluído ou repetido vira "Precisa de revisão" e **nunca** um deck pronto inventado;
  - as colunas antigas ficam preservadas até o jogador escolher ou remover o destaque (aí são limpas, para a migração não ressuscitar um deck que ele trocou).

## 2. Regras (`lib/deckFormat`, puro e testado)

- **Deck estruturalmente válido** (`validateDeckStructure`):
  - quantidade certa para o formato (Solo 1; 3on3 3; 3on3 + 1 3 principais e 1 reserva);
  - sem repetição;
  - reserva distinta dos principais;
  - no servidor, também: nome válido e Beyblades da conta.
- **Deck compatível com um torneio** (`deckCompatibility`): formato **igual** ao do torneio (nada é convertido: a reserva nunca é retirada e nada é acrescentado). Depois, a **mesma** regra da inscrição (`checkRegisteredDeck`, incluindo a regra de peças dos torneios oficiais). Nenhuma restrição nova.
- **Situação:** "Pronto para usar" ou "Precisa de revisão", com o motivo.
- **Ordem:** a ordem salva serve só para organizar e **não** substitui a ordem de batalha da arbitragem.
- **3on3 + 1:** a reserva do deck é inscrita como 4ª Beyblade. Em cada confronto o jogador continua escolhendo o trio, pela regra existente.
- **Impressão digital (`deckFingerprint`):** versão do deck mais as peças de cada Beyblade. Muda se o deck **ou** um Beyblade dele mudar.

## 3. API

| Rota | O que faz |
| --- | --- |
| `GET /api/decks[?cursor][&tournamentId]` | Decks do jogador (20 por página, destaque primeiro); com `tournamentId`, a compatibilidade e o motivo |
| `POST /api/decks` | Cria um deck |
| `GET / PATCH / DELETE /api/decks/:id` | Lê, edita (exige `expectedVersion`; com conflito, 409) ou exclui |
| `POST /api/decks/:id/duplicate` | "Cópia de …" |
| `PUT /api/decks/featured` | `{ deckId \| null }` |
| `POST/PATCH /api/tournaments/:id/join` | Aceita `{ beybladeIds }` (manual) ou `{ savedDeckId, deckFingerprint }` |

## 4. Inscrição

1. "Como deseja selecionar seus Beyblades?" → **Usar deck salvo** ou **Escolher Beyblades cadastrados** (o fluxo manual continua igual).
2. **Decks salvos:** os compatíveis primeiro, com o destaque à frente (nada é confirmado aqui). Um deck incompatível não pode ser selecionado e explica o motivo ("Este torneio exige 3 on 3 + 1 reserva.", "Este deck possui um Beyblade que precisa ser revisado."). Também há "Montar manualmente".
3. **Confirmação:** Beyblades e peças, reserva destacada, aviso "Esta composição será registrada para o torneio. Alterações futuras no deck do perfil não mudam esta inscrição.", e os botões **Trocar deck** e **Ajustar só aqui** (abre a montagem manual preenchida; o deck salvo não muda).
4. **No servidor:**
   - recarrega o deck e confere dono e impressão digital. Se mudou desde a prévia: 409, "Este deck foi atualizado. Confira a composição antes de continuar.", com a composição atual para nova confirmação;
   - revalida para o torneio;
   - passa pela **mesma** validação da escolha manual (`prepareDeck`) e pela mesma transação (`claimRegistrationSpot`: prazo, vagas, aprovação/pagamento, inscrição duplicada);
   - a composição enviada pelo navegador nunca é usada.
5. **Salvar como novo deck** só por ação explícita, na montagem manual, depois da inscrição.

## 5. Cópia da composição na inscrição

A inscrição guarda em `deckSnapshot` uma cópia de cada Beyblade: id, nome, linha, peças (blade, ratchet, bit, lock chip, metal, assist, over) e `role` quando veio de um deck salvo. Também guarda a origem e a versão do deck.

| O que lê | De onde vem a composição |
| --- | --- |
| Página do torneio, trio do 3on3 + 1, placar do juiz | Cópia (já lia) |
| **Placar Arena** (`/api/arena`) | Cópia; inscrições antigas sem cópia leem o cadastro atual |
| **Troca de combo do mata-mata** | Atualiza a cópia, mantendo os 2 combos que não mudaram como foram inscritos |
| **Cards de premiação** | Cópia |
| **Inscrição e correção administrativas** | Gravam a cópia também nos formatos sem reserva (antes só no 3on3 + 1); origem `ADMIN` |
| Clonagem de torneio de teste | Copia a cópia e a origem |
| Estatísticas | Mantêm o vínculo com o cadastro original (permitido); a cópia distingue a composição usada |

- **Bloco "Composição registrada" no card da inscrição** mostra o que foi inscrito e a origem. Editar ou excluir o deck, ou editar um Beyblade, não altera esse bloco.
- **Inscrições antigas sem cópia** continuam funcionando (leitura do cadastro, `deckSource = null`). Nada é reconstruído retroativamente.

## 6. Alterações depois

- **Trocar o deck da inscrição:** só pela regra existente (durante as inscrições, `PATCH /join`), com a mesma revalidação. O 3on3 + 1 volta para "não inspecionado".
- **Correção pela organização:** fluxo administrativo existente, com motivo e auditoria.
- **Beyblade editado:** os decks salvos acompanham (mesmo registro), e a mensagem avisa que as inscrições mantêm a composição registrada.
- **Beyblade excluído:** os decks ficam "Precisa de revisão" e não servem para nova inscrição. A exclusão continua bloqueada se ele estiver numa inscrição ativa (regra existente).

## 7. Validação

- **Unitários (`tests/savedDecks.test.ts`):** estrutura, situação, compatibilidade sem conversão, regra de peças oficial reaproveitada, ordem e impressão digital.
- **Integração (`tests/integration/saved-decks.int.test.ts`):**
  - migração do destaque sem duplicar e com o incompleto em revisão;
  - isolamento entre contas;
  - mesmo Beyblade em 2 decks;
  - exclusão de Beyblade levando à revisão;
  - reenvio sem duplicar a inscrição;
  - edição e exclusão posteriores sem mudar a cópia.
  - O executor confirmou que as migrações batem com o esquema.
- **E2E no celular (412×915):**
  - Meus decks: estado vazio, criar com contador e Salvar desabilitado com motivo, busca, duplicar, editar para 3on3 + 1 trocando a reserva, definir destaque;
  - inscrição: deck 3on3 + 1 bloqueado num torneio 3on3 com o motivo, seleção, confirmação, deck alterado em outra aba seguido de aviso e nova confirmação, inscrição com origem e versão, reenvio sem duplicar;
  - depois: edição do Beyblade e exclusão do deck sem mudar a inscrição, página do torneio mostrando a composição registrada, inscrição manual funcionando;
  - Beyblade só de decks excluído levando à revisão, e outra conta recebendo 404.
