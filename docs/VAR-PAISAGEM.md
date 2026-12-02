# VAR paisagem padronizado (S20 FE, A53, S25)

## 1. Por que os aparelhos mostravam layouts diferentes

A grade 2×2 dos botões vinha de uma regra **global** em `globals.css`:

```css
@media (orientation: landscape) and (max-height: 520px) {
  .lbl-cam-btns { grid-template-columns: 1fr 1fr; }   /* 2×2 */
  …  nome em 1 linha, textos 13 px / 10,5 px
}
@media (orientation: landscape) and (max-height: 380px) {
  .lbl-cam-status { display: none; }                   /* some o último lançamento */
}
```

- **A regra dependia da altura da janela em pixels CSS**, não do aparelho. Essa altura muda com o zoom de tela do Android (Configurações → Tela → Zoom da tela), com as barras do navegador visíveis ou não, com a tela cheia e com o navegador (Chrome ou Samsung Internet). Por isso o mesmo modelo pode cair dos dois lados do limite de 520 px.
- Um S25 mostrando uma coluna só indica uma janela com **mais de 520 px CSS de altura** em paisagem (por exemplo, zoom de tela menor). No S20 FE e no A53, a 412 px ou menos, a grade 2×2 entrava.
- **Isso é inferência:** não tive os aparelhos. O "Diagnóstico" agora registra os números (seção 4) para confirmar em cada um.
- **Segundo fator:** a identificação do jogador ocupava cerca de 139 px de uma coluna de 288 px (nome em 2 linhas, lado, pontos de até 72 px, sets e meta em linhas separadas). Sobravam de 77 a 149 px para os botões, que precisam de pelo menos 173 px.

## 2. O que mudou

- **Grade 2×2 removida.** Em paisagem há sempre **uma coluna por jogador**, na ordem Spin, Over, Burst, Xtreme e, separado por uma borda tracejada, Misslaunch. A coluna da direita **não** inverte a ordem.
  - Os botões ocupam toda a largura útil, com a borda na cor do jogador.
  - A primeira linha traz o nome e o valor ("Xtreme · +3"), que nunca são cortados nem abreviados.
- **Grade principal:** cabeçalho, depois jogador | câmera | jogador, depois barra. Laterais `minmax(150px, 20%)`, centro `minmax(0, 1fr)`, espaçamento e margens de 6–8 px (4–6 px em janelas baixas), áreas seguras respeitadas, `min-width/min-height: 0`.
- **Identificação estável:** 2 linhas de nome reservadas nas duas laterais, para os botões ficarem alinhados. Tocar no nome abre um quadro com o nome completo, sem empurrar os botões. A confirmação "✓ +2 Over" aparece **sobre** a identificação, então nada se move durante a pontuação.
- **Compactação progressiva pela altura da própria coluna** (*container queries*, `@container pcol`, com os limites em `lib/camDensity`):

| Altura da coluna | Nível | O que muda |
| --- | --- | --- |
| > 440 px | 0 | Botões de 52 px, textos de apoio e meta completa |
| ≤ 440 px | 1 | Margens e espaçamentos menores, botões de 48 px, pontos de 44 px |
| ≤ 380 px | 2 | Textos de apoio ocultos (nome e valor mantidos), botões de 44 px, Misslaunch com "erro do adversário → +1 para Nome", meta curta |
| ≤ 320 px | 3 | Nome e pontos na mesma linha; "X SIDE · 0 ○○ · meta 4" numa linha pequena |
| menos que isso | — | Só a área de botões rola, com a etiqueta "▾ mais"; nome, pontos e sets continuam visíveis |

- **O que nunca acontece:** grade 2×2, `transform: scale()`, nome de finalização cortado, botão escondido de vez, alvo menor que 44×44 px ou regra por modelo de aparelho.
- **Misslaunch:** a regra de pontuação não mudou. O texto completo diz quem errou e quem recebe. No modo compacto, a versão curta fica no botão, a completa no título e no nome acessível, e há "❔ Ajuda da pontuação" em Ajustes.
- **Barra inferior de uma linha** (cerca de 48 px):
  - à esquerda, o último lançamento, agora visível em **todas** as alturas (a regra de 380 px que o escondia foi removida);
  - no centro, as ações válidas, sem quebra de linha; Vídeos e Lanterna saem da barra quando ela é estreita, porque também estão em Ajustes;
  - à direita, o Desfazer, que mostra "Nome · Over · +2" (título com o texto completo).
- **Nota "Toque em Iniciar batalha":** sai da coluna compacta, porque o botão já está na barra.
- **Câmera central:** imagem inteira (`object-fit: contain`) sobre fundo preto. Mudar o layout não reinicia a câmera nem a gravação.
- **VAR retrato e placar sem câmera:** mesmo comportamento de antes, com a melhoria de o nome do jogador não deixar mais aparecer o topo de uma terceira linha.

## 3. Medições (Chromium emulando janelas CSS; mesmos nomes, regras, partida e batalha)

| Perfil (estimativa da janela CSS) | Antes | Depois |
| --- | --- | --- |
| S20 FE · tela cheia · 915×412 | 2×2; botões com 149 px de 173 | 1 coluna; 233 px de 233 (**sem rolagem**) |
| S20 FE · com barras · 915×356 | 2×2; 102 de 173 | 1 coluna; 177 de 231 (rolagem interna) |
| A53 · tela cheia · 915×412 | 2×2; 149 de 173 | 1 coluna; 233 de 233 (**sem rolagem**) |
| A53 · com barras · 915×330 | 2×2; 79 de 173 | 1 coluna; 151 de 231 (rolagem interna) |
| S25 · tela cheia · 832×384 | 2×2; 124 de 173 | 1 coluna; 205 de 231 (Misslaunch parcialmente abaixo, "▾ mais") |
| S25 · com barras · 832×328 | 2×2; 77 de 173 | 1 coluna; 149 de 231 (rolagem interna) |
| S25 · texto 125% · 832×384 | 2×2 | 1 coluna; 196 de 233 |

Em todos os perfis: nenhum nome de finalização cortado, botões ≥ 44 px, barra inferior de 48 px (54 px com texto 125%) e câmera com a maior área central.

### Testes funcionais (paisagem 915×412, 915×330 e 832×328)

- Durante a gravação, redimensionar e ampliar o texto manteve a mesma captura e a gravação continuou. Não surgiu trecho extra.
- Ordem das finalizações idêntica nos dois lados, uma coluna, largura estável e botões ≥ 44 px.
- Nome longo na lateral direita, com o nome completo acessível.
- Desfazer visível com a identidade do lançamento em todas as alturas.
- Misslaunch alcançável e nenhuma rolagem horizontal da página.
- Desfazer devolveu os pontos, e a mesma batalha continuou aberta.
- Troca de lados no set 2: o nome longo passou para a esquerda no X SIDE, com o mapeamento correto.
- Regressões passando: clareza, retrato, placar padrão e abertura (com e sem VAR, permissão negada, falha ao salvar lados, reabertura, com e sem telão).

## 4. Diagnóstico ("Ajustes → Diagnóstico")

Novo bloco **"Layout do VAR (pixels CSS)"**:

- janela e `visualViewport` (com escala);
- tela cheia;
- fonte base e fator de texto ampliado;
- `devicePixelRatio`, só informativo;
- arranjo;
- alturas do cabeçalho, da câmera e da barra;
- para cada jogador: tamanho da coluna, identificação, área de botões (visível e total, indicando rolagem), nível de compactação e se o navegador ampliou o nome.

Versão do site, navegador e user agent continuam no resumo de tela.

## 5. Texto e acessibilidade

- **Nada foi desativado:** não usamos `user-scalable=no`, não desligamos zoom e não mexemos em `text-size-adjust`.
- **Fontes em `rem`:** nome, rótulos e textos de apoio crescem com o texto ampliado. A compactação pela altura e a rolagem interna mantêm tudo acessível.
- **Teste com texto 125%:** feito simulando a fonte base em 125%. A escala de fonte do Android e a ampliação automática de cada navegador podem agir de outro jeito. Por isso o diagnóstico mostra o fator medido.

## 6. O que não pôde ser confirmado aqui

- **S20 FE, A53 e S25 reais não estavam disponíveis.** As janelas CSS da tabela são estimativas (tela cheia e barras visíveis) emuladas no Chromium. Não declaro o funcionamento confirmado nesses aparelhos.
- **Para comparar nos aparelhos:** em cada um, deitar o celular com a mesma partida, abrir "Ajustes → Diagnóstico → Copiar" com e sem tela cheia e enviar o texto. Os números de janela e coluna mostram em que nível de compactação cada um ficou.
