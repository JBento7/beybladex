# Investigação do suíço — torneio LBM de 29/11/2026

Situação: **investigação em andamento, sem causa confirmada, nenhum dado alterado.** Este ambiente não tem acesso ao banco de produção nem aos logs da Vercel/Supabase (por regra, credenciais de produção não entram na automação). O que foi feito até aqui é a parte que não depende desses acessos.

## 1. Ferramenta somente leitura

`scripts/investigar-suico.ts` localiza o torneio, exporta as evidências e gera o relatório da auditoria.

```bash
# 1) listar os torneios da LBM no dia (America/Sao_Paulo)
DATABASE_URL="<conexão SOMENTE LEITURA>" npx tsx scripts/investigar-suico.ts --liga lbm --data 2026-11-29

# 2) investigar o torneio confirmado
DATABASE_URL="<conexão SOMENTE LEITURA>" npx tsx scripts/investigar-suico.ts --torneio <ID> \
  [--saida investigacao/<ID>] [--deploys deploys.txt]
```

- **Somente leitura garantida pelo banco:** todas as consultas rodam em `SET TRANSACTION READ ONLY`, e o Postgres recusa qualquer escrita (testado). Mesmo assim, use um usuário de banco só de leitura.
- **Mais de um torneio no dia:** a ferramenta lista os candidatos e para. Rode de novo com `--torneio` depois de confirmar o torneio com a organização.
- **Saída local** (`investigacao/` está no `.gitignore`, porque contém nomes de jogadores):
  - `evidencias.json`: cópia de torneio, participantes, aprovações, partidas, sets, lançamentos (com `actionId` e horário), byes, participações por rodada, arenas, juízes, registros de geração de rodada, ações administrativas, auditoria de partidas, Reduels e resultado oficial.
  - `relatorio.md`: configuração, ocorrências (**comprovado / inferência / indeterminado**), linha do tempo, tabela *Rodada | Jogador A | Jogador B/Bye | Pontos antes | Ocorrência | Evidência*, pontos/sets/vencedores, classificação recalculada × gravada e mata-mata.
- **Recalcula só em memória**, com as mesmas funções do sistema (`lib/swiss`, `lib/standings`), sobre os registros originais.
- **Deploys:** `--deploys` aceita um arquivo com uma linha `ISO8601 descrição` por deploy, exportado da Vercel. Sem esse arquivo, usa o horário dos commits do git, marcado como "confirmar na Vercel".

### O que o relatório verifica

| Área | Verificações |
| --- | --- |
| Configuração | Rodadas congeladas × jogadores da rodada 1 × aprovados hoje; corte válido para cada contagem; versão das regras |
| Pareamento | Jogador duplicado na rodada; bye junto com partida; não participante; cruzamento de grupo; reencontro, com teste se existia rodada sem reencontro para os mesmos jogadores (evitável × inevitável); entrada tardia e ausência |
| Byes e W.O. | Bye com número par de jogadores; quantidade por rodada; bye repetido; bye com pontos de batalha; autopartida sem marcação de bye |
| Pontos e sets | Placar do set × soma dos lançamentos; vencedor do set; set encerrado abaixo da meta ou com os dois lados na meta; vencedor × sets (finalizações que passam da meta não são marcadas); lançamento sem set; possível duplicado (mesmo jogador, tipo, pontos e set em menos de 3 s, com ou sem id de ação); lançamento depois do encerramento ou depois da geração da rodada seguinte; Reduels |
| Geração e concorrência | Rodada criada em mais de uma etapa; rodada sem registro de geração; rodada criada antes da última alteração da anterior |
| Classificação | Colocação e total gravados × recalculados (empate completo × resultado diferente) |
| Mata-mata | Classificados × top N recalculado; seeding 1×N; geração em etapas; terceiro lugar separado; campeão × vencedor da final; correção oficial registrada |
| Infraestrutura | Deploys entre a primeira partida e a última atualização |

### Validação da ferramenta (banco descartável `lbl_inv`, nunca o original)

Um torneio LBM sintético em 29/11/2026 com falhas plantadas, e mais um torneio LBM e um LBL no mesmo dia:

- Encontrou os 2 torneios LBM, ignorou o da LBL e parou pedindo `--torneio`.
- Detectou todas as falhas plantadas:
  - entrada tardia;
  - rodada gerada em duas etapas (240 s);
  - reencontro **evitável**;
  - bye com número par de jogadores;
  - jogador em duas participações na mesma rodada;
  - lançamento duplicado sem id de ação;
  - placar do set diferente da soma dos lançamentos;
  - vencedor incompatível com os sets;
  - lançamento depois da geração da rodada seguinte;
  - mata-mata sem o verdadeiro 4º colocado;
  - campeão substituído pelo líder do suíço;
  - deploys durante o evento.
- Uma escrita dentro da transação foi recusada: "read-only transaction".

## 2. O que o repositório já mostra

- **Código do suíço em vigor em 29/11:** `src/lib/swiss.ts`, `tournament-engine.ts`, `standings.ts` e `match-scoring.ts` não mudam desde 14/11 (`0a38f3f`, Reduel). Regras `suico-v2`.
- **Deploys no dia (horário dos commits, Brasília):** 11:22, 11:56, 11:57, 12:11, 13:11, 13:35, 16:12 e 16:24. **Nenhum alterou o suíço, a pontuação ou o avanço de rodada.** As mudanças foram de interface: VAR, navegação do juiz, aba Passados e, às 16:12, a abertura do placar em duas etapas (VAR e lado B). Se o evento estava acontecendo, os juízes viram a interface mudar no meio dele. Isso pode ter afetado a operação, mas não o cálculo, e não pode ser apontado como causa sem os logs.

## 3. Regras implementadas (para comparar com o regulamento)

- **Rodadas:** `ceil(log2(jogadores da rodada 1))`, congeladas em `Tournament.swissRounds` na rodada 1.
- **Pontos suíços:** vitória 1, derrota 0, **bye 1**. Pontos de batalha e saldo são separados e **não** são pontos de ranking.
- **W.O.:** conta como vitória e derrota. Os lançamentos anteriores ficam guardados, mas não entram como pontos de batalha.
- **Desempate:** pontos suíços → pontos de batalha → saldo → apelido (A→Z) → id. O desempate de corte por apelido é decisão pendente (`docs/SUICO.md` §8).
- **Reencontro:** proibido. Só é permitido com exceção administrativa registrada (motivo obrigatório).
- **Bye:** quem tem menos byes e, entre esses, quem está mais abaixo na classificação, desde que o restante possa ser pareado sem reencontro. Bye repetido só quando inevitável, e fica registrado.
- **Elegíveis de cada rodada:** os aprovados **no momento da geração**. Não existe status de desistente: desistência é tratada com W.O. manual, e a política está pendente (`docs/SUICO.md` §8).
- **Corte:** top 4, 8 ou 16 pela classificação suíça. Seeding padrão (1×N, …). O campeão é o vencedor da final, nunca o líder do suíço.

## 4. Hipóteses (pela evidência de código; nenhuma confirmada sem os dados)

1. **Remoção de jogador com partida pendente** (`src/app/api/tournaments/[id]/participants/route.ts`, `DELETE`).
   - A rota só bloqueia quem tem partida **não pendente**. Um jogador com partida PENDENTE na rodada atual pode ser removido, e a partida continua no banco.
   - Resultado: a rodada só fecha com W.O. manual, e o jogador vira "não participante" no relatório.
   - Para convidados, a limpeza do usuário roda fora de transação e pode falhar no meio (a chave estrangeira da partida impede apagar o usuário depois de o participante já ter sido removido).
2. **Mudança de aprovados depois do início** (`advanceSwissTournamentUnlocked`, `generatePlayoffBracket`, `generateSwissRoundUnlocked`).
   - Quem é aprovado no meio entra na rodada seguinte com 0 pontos.
   - O corte é validado com a contagem **atual**. Se os aprovados ficarem abaixo do corte, o avanço para em silêncio (só `advance_blocked` no log), e o torneio continua EM ANDAMENTO sem mata-mata. Se ficarem iguais ao corte, todos avançam.
3. **Trava de geração e pool de conexões** (`withTournamentLock`).
   - A trava ocupa uma conexão e o trabalho usa outras, então o pool precisa de 2 conexões ou mais.
   - Se a `DATABASE_URL` da Vercel usar `connection_limit=1` (comum com o pooler do Supabase), a geração esperaria 20 s e falharia. A rodada seguinte não apareceria até uma nova tentativa.
   - Verificar o parâmetro na Vercel e procurar `P2024`, `advance_blocked` e timeouts nos logs.
4. **Atraso, não erro:** a rodada seguinte é gerada quando a última partida termina, ou por recuperação automática ao abrir a página (no máximo uma vez a cada 15 s por instância). Uma rodada que "demora a aparecer" pode ser só isso.

## 5. Perguntas para o administrador responsável

1. O que aconteceu, objetivamente (pareamento, pontuação, classificação, avanço de rodada ou exibição)?
2. Em qual rodada? Quais jogadores?
3. Qual era o resultado esperado?
4. Houve correção manual, W.O., desistência, remoção ou aprovação de jogador no meio, ou reinício?
5. O evento aconteceu durante os deploys de 29/11 (entre 11:22 e 16:24)? Os juízes relataram tela mudando ou erro?
6. O torneio tinha mata-mata (corte top 4/8/16)? Já entrou no ranking mensal da LBM, e o mês está fechado?

## 6. Próximos passos (cada um depende de autorização)

1. O administrador roda a ferramenta com uma conexão **somente leitura** e envia o `relatorio.md`. O `evidencias.json` deve ser guardado com cuidado.
2. Exportar da Vercel os deploys e os logs das rotas de pontuação e avanço no horário do evento. Do Supabase, conexões e erros.
3. Com o relato e o relatório: reproduzir no banco descartável a ação suspeita, confirmar ou descartar as hipóteses, escrever o teste de regressão e propor a correção de código.
4. Qualquer correção de dados será uma proposta separada: específica para os registros afetados, transacional, auditada, reexecutável e compatível com rankings mensais já fechados. Uma correção de software não decide sozinha como a organização deve retificar o resultado esportivo.
