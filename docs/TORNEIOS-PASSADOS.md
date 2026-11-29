# Torneios passados e vídeos do VAR

## 1. Lista de torneios (`/tournaments`)

- Duas abas: **Ativos** (em andamento, inscrições e rascunhos que a conta pode ver) e **Passados** (`?status=passados`, torneios `FINISHED`).
- Na aba Ativos, "Situação" filtra entre todos os ativos, próximos, inscrições abertas e em andamento.
- Passados: ordem pela data do evento, do mais recente ao mais antigo. Busca por nome, local ou organizador, filtro por liga e "Carregar mais" (24 por página). Tudo é filtrado no banco (`lib/tournamentList`).
- Card do passado: capa, nome, liga, data, "Finalizado", **"Ver partidas e VAR"** (`?aba=partidas`) e "Resultados" (`?aba=classificacao`).
- As regras de acesso não mudaram: testes ficam fora da lista pública, e rascunhos só aparecem para quem já os via.
- Links antigos continuam funcionando: `?status=anteriores` abre Passados e `?status=todos` abre Ativos.

## 2. Área do Juiz (`/juiz?ver=passados`)

- Abas Ativos / Passados.
- Passados usa as mesmas abas (Oficiais, BeyEncontros, Teste) e a mesma regra de visibilidade da lista de ativos. Tem busca por nome e páginas de 20.
- "Ver partidas e VAR" abre `/tournaments/ID`, que a conta Juiz já podia abrir. Num torneio finalizado, a conta Juiz vê só "Partidas" e "Vídeos do VAR". As demais páginas continuam bloqueadas.
- Na navegação ativa, um torneio encerrado também oferece "Ver partidas e VAR".

## 3. Torneio finalizado

- Detalhes, classificação e resultados existentes foram mantidos.
- "Consultar partidas", no topo da aba Partidas, filtra por fase/rodada e arena (`?rodada=&arena=`). Cada partida mostra jogadores, placar, sets e vencedor.
- É somente consulta. Partidas finalizadas não oferecem o placar de arbitragem. Correções administrativas continuam no fluxo próprio (editor de partidas do admin).
- Cada partida finalizada tem **"Ver vídeos do VAR"** (`?aba=var&partida=ID`).

## 4. Aba "Vídeos do VAR" (`?aba=var`, só em torneios finalizados)

- Lê o IndexedDB **deste aparelho** (`lib/client/useLocalClipLibrary`).
- Filtros: a conta logada que gravou (índice `owner_tournament`), este aparelho (`deviceId`), este torneio e, opcionalmente, uma partida.
- Nunca lista vídeos de outra conta, mesmo no mesmo aparelho.
- Nada é enviado ao servidor.
- Cada vídeo mostra: jogadores, fase, arena, set, batalha, tentativa (e tomada), data e duração. Também mostra as marcas "Reduel · tentativa anulada", "Após Reduel", "Gravação interrompida" e "Conferir depois".
- Os vídeos marcados para conferir vêm primeiro.
- Ações por vídeo: **Rever**, **Baixar vídeo**, **Compartilhar** (quando suportado), **Conferir depois** e **Descartar** (com confirmação).
- "Descartar N vídeos listados" confirma a quantidade antes de apagar.
- Descartar remove só o arquivo local e os metadados dele. A partida não muda, e cópias já exportadas não são apagadas.
- O reprodutor é o mesmo do placar (`ReplayPlayer`): play/pausa, barra, velocidades de 0,25× a 2×, tela cheia com controles, zoom de análise, "Baixar vídeo"/"Compartilhar" e descarte. Aqui o botão de saída diz "✕ Fechar".
- Rever não abre o placar, não liga a câmera, não grava, não muda pontos, sets ou vencedor, não manda nada ao telão e não aciona Reduel.

Estados da tela:

| Estado | Mensagem |
| --- | --- |
| Carregando | "Carregando vídeos…" |
| Nenhum vídeo | "Nenhum vídeo deste torneio foi encontrado neste dispositivo. Se você gravou em outro aparelho ou navegador, acesse por ele." |
| Falha do armazenamento | "Não foi possível acessar o armazenamento deste navegador." + **Tentar novamente** (não afirma que algo foi apagado) |
| Registro sem arquivo completo | "Este vídeo não está disponível para reprodução." (Rever desativado; Descartar remove o registro) |

- A quantidade mostrada é **local** ("encontrados neste aparelho"), nunca um número do servidor.

## 5. Armazenamento, compatibilidade e desempenho

- Mesmo banco local `lbl-replays`. A **versão 3** só acrescenta o índice `owner_tournament`. Nenhuma gravação ou bloco de vídeo é removido na migração (testado: 5 gravações da v2 continuam lá).
- Primeiro são lidos só os metadados e a contagem de blocos de cada vídeo (sem ler o vídeo), uma vez ao abrir, ao tentar novamente ou após uma mudança. Nunca a cada renderização.
- O vídeo inteiro é lido só para reproduzir ou exportar. A URL temporária é liberada ao fechar o reprodutor.
- Uma falha ao abrir o banco não fica guardada: "Tentar novamente" abre de novo.
- Encerrar um torneio não toca no armazenamento local. O site só apaga automaticamente gravações **sem nenhum vídeo** (uma página que fechou antes do primeiro bloco). Vídeos marcados para conferir nunca são pré-selecionados na limpeza.
- Limpar os dados do site ou usar as ações de armazenamento do navegador pode remover os arquivos. A tela avisa isso.
