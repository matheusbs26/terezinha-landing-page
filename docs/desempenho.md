# Desempenho e Core Web Vitals

Registro da análise de dezembro de 2026 (branch `feat/performance-core-web-vitals`):
o que o PageSpeed apontou, o que se descobriu, o que mudou e o que ficou de fora.

## Ponto de partida (PageSpeed Insights, celular, home)

- Desempenho 69. CLS de laboratório 0,913, atribuído ao `body`.
- Cadeia crítica de 889 ms: HTML → `style.css` → duas fontes.
- Fontes: Fraunces 66,8 KB e Work Sans 50,2 KB.
- `style.css` de 12,7 KB bloqueando a renderização (~170 ms).
- Cache de 4 h nos estáticos; logo WebP com 4 KB a economizar.
- Dados de campo (CrUX): CLS 0, LCP 2,3 s, FCP 2,3 s, TTFB 1,1 s.
  **INP 225 ms**, a única métrica de campo reprovada.

## O CLS de 0,913

- É um único deslocamento, no `body`, sem causa apontada (nem fonte, nem
  imagem, nem iframe). Só aparece na home, no celular e no Chrome Linux do
  PageSpeed.
- Não se reproduz localmente: Lighthouse local, Playwright e observadores de
  `layout-shift` dão CLS 0 em todas as páginas. No campo, o CLS também é 0.
- Nenhum elemento visível se move nos quadros do PageSpeed. O mais provável é
  a troca de fonte (`font-display: swap`) somada a algo do ambiente de
  laboratório, que não dá para isolar sem publicar.
- O que se mediu e corrigiu foi a troca de fonte. Antes dela, a página é
  desenhada com Georgia/Arial, de medidas diferentes, e, quando a fonte do site
  chega, o texto todo reflui:
  - home: a altura mudava ~114 px na troca; agora ~32 px;
  - `/agendar/`: CLS de 0,0118 para 0,0001.
- **Confirmar depois do deploy**: rodar o PageSpeed de novo na home. Se o
  0,9 continuar, abrir o rastro (*View Trace*) do relatório para ver o quadro
  do deslocamento.

## O que mudou

| Item | Antes | Depois |
| --- | --- | --- |
| Work Sans latina | 50,3 KB | 28,3 KB |
| Work Sans latin-ext | 35,7 KB | 20,7 KB |
| Fraunces latina | 67,3 KB | 58,0 KB |
| Fraunces latin-ext | 59,4 KB | 50,7 KB |
| CSS (comprimido) | 11,6 KB | 6,7 KB |
| Logo 368 px | 24,8 KB | 18,7 KB (sem perdas) |
| Logo no celular | 184 px, 9,0 KB | 112/160 px, 4,4/7,0 KB |

- **Fontes** (`tools/subset-fonts.py`): o eixo de peso foi cortado ao trecho
  que o CSS pede (400–600 nas duas; o tamanho óptico da Fraunces ficou
  inteiro, porque os títulos usam de 18 a 144) e só ficaram os recursos
  tipográficos usados (kerning, ligaduras, acentos). Glifos e desenho iguais; as capturas antes e
  depois só diferem no antialiasing.
- **Fallback com medidas da fonte**: faces `"Work Sans Fallback"` e
  `"Fraunces Fallback …"` no CSS, com `size-adjust` e `ascent/descent-override`
  calculados das fontes reais, para Arial, Georgia, Noto Serif e Times. Cada
  uma tem o mesmo `unicode-range` da fonte que substitui. Sem isso, um caractere
  fora da fonte (a seta "→") caía num Arial ampliado.
- **Preload** das duas fontes latinas no `<head>`, com `crossorigin` e a mesma
  URL do CSS (o teste confere). No A/B, sem preload o FCP ficava ~280 ms pior.
- **CSS minificado** (`style.min.css`, gerado pelo build).
- **Versionamento** em todo arquivo de `assets/` citado pelas páginas, para
  permitir cache longo (veja o README, seção Cache). Hoje com o hash no nome,
  em `assets/v/`; antes era `?v=<hash>`.
- **Logo** em WebP sem perdas, nas larguras que o celular e a tela retina
  realmente usam.

## CSS crítico: avaliado e não aplicado

Embutir o CSS da primeira dobra no HTML ganharia no máximo ~120–170 ms de
FCP. Em troca, o mesmo CSS seria baixado de novo em cada uma das ~12 páginas
(hoje vem do cache), e qualquer regra esquecida no recorte vira um flash sem
estilo, que é deslocamento de layout. Minificar reduziu o bloqueio quase à
metade sem esse risco.

## Resultado local (Lighthouse 13, celular simulado, mediana de 3)

Mesmas tags (gtag e Clarity), com a coleta bloqueada para não gerar dados.

| | Antes | Depois |
| --- | --- | --- |
| Desempenho | 80 | 85 |
| FCP | 1,15 s | 0,77 s |
| LCP | 1,34 s | 1,37 s |
| TBT | 884 ms | 600 ms |
| CLS | 0 | 0 |
| Acessibilidade / SEO | 100 / 100 | 100 / 100 |

Desktop: 100 antes e depois (LCP 0,71 → 0,41 s). As "Práticas recomendadas"
ficam em 77 antes e depois por causa dos cookies de terceiros do Clarity.

O ambiente local não tem a latência, a Cloudflare nem o Gateway da produção.
Por isso os números absolutos não se comparam com os do PageSpeed; a
diferença entre antes e depois, sim.

## Segunda etapa: medição, INP, consentimento e cache

Pedida na revisão do PR. Testes feitos em 2026-12-12 num Chromium real, na
produção, com **toda coleta bloqueada antes de sair** (GA4, Ads, Clarity e
Web Analytics): nada chegou às contas. Os scripts de teste ficam fora do Git.

### 1. gtag.js carregado duas vezes

O que a produção entrega hoje (navegador com o Gateway ativo):

| Script | Quem coloca | Tamanho |
| --- | --- | --- |
| `/4z3k/` | bloco injetado pela Cloudflare no topo do `<head>` | 205 KB (625 KB descomprimido) |
| `googletagmanager.com/gtag/js?id=GT-5DFB7B74` | o nosso HTML | 196 KB (~610 KB descomprimido) |
| `gtag/js?id=AW-18025240124&gtg_health=1` | o próprio contêiner, verificação de saúde | 170 bytes |

Os dois primeiros são **o mesmo contêiner** (`GT-5DFB7B74`, com `G-HVY4VPKT7V`
e `AW-18025240124`). O primeiro a rodar é o do Gateway, que envia todos os
hits; o do HTML é baixado, compilado e executado e não envia nada.

Cenários testados em `/drenagem-linfatica/` (carga + um clique no WhatsApp):

| Cenário | `page_view` GA4 | `whatsapp_click` | Conversão (rótulo, valor) |
| --- | --- | --- | --- |
| Produção como está | 1, via `/4z3k/` | via `/4z3k/` e destino `AW-` | `C6WGCKnPhqQcELysjZND`, 180 |
| gtag.js do HTML bloqueado | idêntico | idêntico | idêntico |
| Sem injeção (proxy desligado, 404), código atual | 1, direto no Google | direto | idêntico |
| Primeira proposta, com Gateway | idêntico à produção | idêntico | idêntico |
| Primeira proposta, sem injeção | idêntico ao "sem injeção" | idêntico | idêntico |
| Injeção presente, mas `/4z3k/` não carrega | **nenhum** | **nenhum** | **nenhuma** |

- Tirar o gtag.js do HTML quando há Gateway economiza **196 KB por página e
  ~270 ms de execução de script** na home (celular com CPU 4× mais lenta,
  mediana de 4: 1.524 → 1.252 ms de script).
- **Qual implementação é a mais adequada:** a do **Gateway**. É primeira parte
  (o domínio aparece como "Próprio" no Ads), resiste melhor a bloqueadores e
  é o que já envia todos os hits hoje. O gtag.js do HTML fica só como reserva.
- **Achado:** a "reserva" não cobre falha do Gateway. Se o bloco for injetado
  e o `/4z3k/` falhar, o gtag.js do HTML vê `google_tags_first_party` e não
  mede nada. Ele só cobria a ausência de injeção. A versão aplicada (abaixo)
  cobre os dois casos.

**Aplicado (PR próprio, depois do #29):** o gtag.js do HTML virou reserva.
O bloco está em `GTAG` (`tools/build.js`), repetido no `index.html` e na
política de privacidade. Ele faz os mesmos `js` e `config` de antes e só então
decide se carrega o gtag.js direto:

1. **Sem injeção** (404, proxy desligado, integração desligada): carrega na
   hora, como antes.
2. **Com injeção:** não carrega. Só entra se o Gateway falhar:
   - evento `error` no `<script>` injetado (erro de rede, 4xx, 5xx,
     bloqueador); ou
   - no `load` da página, nenhum contêiner iniciado
     (`window.google_tag_manager` ausente). Isso cobre um JS quebrado e um
     erro que tenha acontecido antes de o listener existir.
   - Antes de carregar, apaga `google_tags_first_party`. Com essa lista, o
     gtag.js direto espera pelo Gateway e não mede nada (era o "achado"
     acima).
3. **Nunca os dois:** o direto só carrega depois de o Gateway falhar. Um
   Gateway lento não dispara a reserva, porque o `load` espera os scripts
   assíncronos.

O script injetado é achado por posição: o último `<script src>` do próprio
domínio antes do nosso bloco. Assim, se o caminho `/4z3k/` mudar no painel, o
código continua certo, e o caminho segue fora do repositório.

Cenários (produção, `/drenagem-linfatica/` aberta com
`?gclid=…&utm_source=google&utm_medium=cpc&utm_campaign=…`, um toque no
WhatsApp, coleta bloqueada):

| Cenário | Scripts de tag | `page_view` GA4 | Conversão | UTM e `gclid` |
| --- | --- | --- | --- | --- |
| S0 código anterior | Gateway + direto | 1 req, via Gateway | 3 req, rótulo certo, 180 BRL | preservados |
| S1 Gateway ok | só Gateway | 1 req | 3 req, idem | preservados |
| S2 sem injeção | só direto | 2 req (os dois endpoints do GA4 para um hit) | 2 req, idem | preservados |
| S3 Gateway com erro de rede | Gateway falha → direto | como S2 | como S2 | preservados |
| S4 Gateway responde 503 | Gateway falha → direto | como S2 | como S2 | preservados |
| S5 Gateway 200 com JS quebrado | Gateway → direto no `load` | como S2 | como S2 | preservados |
| S6 Gateway lento (4 s) | só Gateway, nada de direto | como S1 | como S1 | preservados |

- S2 a S5 têm exatamente as mesmas requisições que o código anterior gerava
  sem injeção. S1 e S6, as mesmas que a produção gera hoje. Nenhum cenário
  envia um evento a mais.
- Em todos, o `whatsapp_click` leva `service` e a conversão leva o rótulo
  `C6WGCKnPhqQcELysjZND`, `value` 180 e BRL.
- **Antes, S3 a S5 não mediam nada.**
- Ganho na home (produção com o Gateway, CPU 4× mais lenta, mediana de 5):
  **642 → 447 KB** transferidos e **1.023 → 809 ms** de script.
- Testes: `tests/gtag.test.js` confere o bloco idêntico em todas as
  páginas, os IDs, a ausência de `<script src>` estático e de `/4z3k/` no
  código, e os quatro caminhos (sem injeção, Gateway ok, erro, `load` sem
  contêiner).
- Risco que fica: ferramentas que procuram a tag no HTML (o verificador de
  tag do Ads, extensões) não acham um `src` estático. A medição depende dos
  hits, que são os mesmos. O Tag Assistant enxerga a tag em execução.

### 2. Clique no WhatsApp e INP (aplicado)

O `gtag()` monta e dispara os hits de forma síncrona. Dentro do clique, isso
segurava a resposta visual do toque. Agora `assets/js/script.js` lê os
parâmetros no clique e envia os dois eventos **depois da próxima pintura**
(`requestAnimationFrame` + `setTimeout`).

- **Sem perda:** se a página for escondida antes (o WhatsApp abriu por cima)
  ou descarregada, a fila é enviada na hora, em `visibilitychange` e
  `pagehide`.
- **Sem duplicar:** cada envio sai da fila antes de rodar; quem chegar depois
  encontra a fila vazia.
- Os eventos, a ordem, os parâmetros e os destinos não mudaram.
- Cobertura: 5 testes novos em `tests/conversion.test.js` (envio depois da
  pintura, página escondida antes da pintura, `pagehide`, dois cliques
  seguidos, parâmetros do momento do clique).

Medição no navegador, na produção com o Gateway, trocando só o `script.js`
(CPU 4× mais lenta, mediana de 5):

| | Antes | Depois |
| --- | --- | --- |
| Duração da interação (INP do toque) | 304 ms | 136 ms |
| Processamento dos listeners do clique | 253 ms | 97 ms |
| Requisições de conversão por clique | 3 | 3 |
| Requisições de `whatsapp_click` por clique | 4 | 4 |

As 3 requisições de conversão são os endpoints do próprio Google para um
único hit (`/4z3k/as/p/c/`, `googleadservices.com` e `1p-conversion`), e já
eram assim antes. Os 97 ms que restam são do listener de cliques do próprio
gtag e do Clarity.

### 3. Por que não há banner de cookies nem Consent Mode

- **Nunca foi implementado.** Não há banner nem `gtag('consent', ...)` em
  nenhuma versão do repositório. Em todas as rodadas, "não mexer em Consent
  Mode" foi restrição explícita (AGENTS.md e anotações locais), porque é
  decisão jurídica e de negócio.
- Os hits saem com consentimento **não informado** (`gcd=13l3l3l3l1l1`) e
  personalização permitida.
- **A política de privacidade promete o que o site não oferece:**
  - diz que cookies de medição e anúncios usam "o seu consentimento quando
    exigido" e que se pode "revogar um consentimento";
  - mas não há onde dar nem revogar. A única saída indicada é bloquear cookies
    no navegador.
- Contexto (avaliação interna, **não jurídica**):
  - A exigência do Google (Consent Mode v2) vale para visitantes do Espaço
    Econômico Europeu, do Reino Unido e da Suíça. O público do site é de Porto
    Alegre.
  - Para o Brasil vale a LGPD. O guia de cookies da ANPD trata o consentimento
    como a base mais adequada para cookies não necessários, sobretudo de
    publicidade. Há páginas que sugerem dado de saúde (pós-operatória), o que
    pesa a favor do consentimento.
  - O Clarity também passou a pedir sinal de consentimento para visitantes do
    EEE, do Reino Unido e da Suíça. Vale conferir no painel dele.
- **Opções**, em ordem de impacto:
  1. Consent Mode só por região: negado por padrão para EEE, Reino Unido e
     Suíça, e o resto como hoje. Sem banner, quase nenhum efeito nas
     campanhas.
  2. Banner com negação por padrão para todos. Mais conservador, mas as
     conversões observadas caem, e as campanhas otimizam com menos sinal.
  3. Ajustar o texto da política ao que o site faz de verdade.
  - Qualquer uma precisa de aprovação, e a 2 e a 3 de revisão jurídica.

### 4. Validação do rastreamento

**Teste de rede** (produção, coleta bloqueada):

| Página | Status | Scripts de tag | `page_view` GA4 | Destino Ads |
| --- | --- | --- | --- | --- |
| `/` | 200 | `/4z3k/` + gtag.js do HTML | 1, via `/4z3k/` | `ccm` `page_view` |
| `/drenagem-pos-operatoria/` | 200 | idem | 1, via `/4z3k/` | idem |
| `/agendar/` | 200 | idem | 1, via `/4z3k/` | idem |
| `/politica-de-privacidade/` | 200 | idem | 1, via `/4z3k/` | idem |
| página inexistente | 404 | só o gtag.js do HTML (sem injeção) | 1 hit, em 2 endpoints do Google | idem |

- IDs: só `GT-5DFB7B74`, `G-HVY4VPKT7V` e `AW-18025240124` aparecem. O
  rótulo é `C6WGCKnPhqQcELysjZND`.
- No clique: um `whatsapp_click` (com `service`) para o GA4 e para o destino
  `AW-`, e uma conversão com o valor da página. Nenhum evento duplicado.
  Repetições de uma mesma requisição vêm das tentativas de reenvio causadas
  pelo bloqueio do teste.
- Na 404, os dois endpoints (`analytics.google.com` e `www.google.com/g/`)
  são o envio normal do GA4 para um único `page_view`, não contagem dupla.

**Google Tag Assistant:** não foi rodado aqui. Ele precisa da conta Google de
quem administra e envia hits de verdade (marcados como depuração). Passo a
passo para quem tem acesso:

1. Antes: no GA4, conferir que o filtro "Tráfego de desenvolvedor" está
   **ativo** (Administrador → Filtros de dados).
2. Abrir <https://tagassistant.google.com>, **Add domain** e informar
   `https://terezinharamos.com.br/drenagem-linfatica/`. Não chegar ao site
   por um anúncio: um clique vindo de anúncio vira conversão de verdade.
3. Na janela do site: esperar carregar e tocar uma vez num botão do
   WhatsApp (pode fechar a aba do WhatsApp).
4. No Tag Assistant, conferir:
   - aparece **um** Google tag `GT-5DFB7B74`, com os destinos
     `G-HVY4VPKT7V` e `AW-18025240124`;
   - em **Summary**: um `page_view`, um `whatsapp_click` e um `conversion`;
   - no `conversion`: `send_to` `AW-18025240124/C6WGCKnPhqQcELysjZND`,
     `value` 180 e `currency` BRL;
   - no `whatsapp_click`: `service` "Drenagem Linfática";
   - em **Output / Hits sent**: os hits saem por `terezinharamos.com.br/4z3k/`.
5. Repetir na home (botão do cabeçalho: `value` 1, `service` "(geral)").
6. No GA4, **DebugView** mostra os mesmos eventos em tempo real.

### 5. Microsoft Clarity

Preservado sem nenhuma mudança (mesmo ID, mesmo snippet, mesma posição).

### 6. Cache prolongado

Passo a passo exato no [README](../README.md#cache-longo-dos-assets-versionados-passo-a-passo),
com a regra, a conferência e como desfazer. Novo: `node tools/check-deploy.js`
confere, depois de cada deploy, se o site no ar entrega cada arquivo de
`assets/v/` com o conteúdo que o hash do nome indica. A regra está ativa
desde 13/12/2026 (ver "Cache Rule ativada" abaixo).

#### Hash no nome do arquivo em vez de `?v=`: avaliação

Hoje: `style.min.css?v=0a1b2c3d4e`. Alternativa: `style.min.0a1b2c3d4e.css`.

**O risco que motiva a troca:** o CDN do GitHub ignora a query string e
entrega o arquivo que tiver para qualquer `?v=`. Se uma URL `?v=novo` for
pedida antes de o arquivo novo estar no ar, a resposta é **200 com o conteúdo
antigo**. Com a regra de cache longo, a Cloudflare guardaria isso por um mês e
o navegador por um ano. Quando isso pode acontecer:

- alguém pede em produção uma URL gerada localmente antes do deploy. Aconteceu
  neste PR, no teste do `check-deploy.js`; sem a regra, a borda descarta em
  10 min. Agora há regra escrita contra isso (AGENTS.md e README);
- divergência entre nós do CDN do GitHub nos segundos do deploy. Não medido.
  O HTML e os assets saem no mesmo deploy, e a Cloudflare não guarda HTML,
  então a janela é pequena.

**Com o hash no nome**, um pedido antecipado dá **404**, não o conteúdo
antigo. Com a exceção de status da regra (400–599 sem cache), esse 404 não
fica guardado, e a URL passa a funcionar sozinha depois do deploy. O
envenenamento deixa de ser possível por construção.

**O que custa:**

| Ponto | `?v=` (hoje) | Hash no nome |
| --- | --- | --- |
| Pedido antes do deploy | 200 com conteúdo antigo (envenena) | 404 (não envenena, com a exceção 400–599) |
| HTML antigo em cache (até 10 min) ou aba aberta | pede `?v=velho`; recebe o antigo ou o novo, nunca 404 | pede o arquivo velho: **404 se ele tiver sido apagado** |
| Arquivos antigos | não existem | é preciso **manter pelo menos a versão anterior** de cada arquivo por alguns dias, senão quem tem o HTML antigo fica sem CSS |
| Repositório | um arquivo por asset | cada mudança cria um arquivo novo (CSS ~29 KB, JS ~6 KB; fotos raramente mudam), mais um passo de limpeza |
| Build | reescreve só as referências | renomeia arquivos, reescreve `url()` das fontes, `srcset`, `imagesrcset` e preloads, e mantém sem hash o que é citado de fora (`og-image.jpg`, ícones do `site.webmanifest`, logo do JSON-LD) |
| Purga | por URL com `?v=` | por URL do arquivo |

**Recomendação:**

1. Para o #29, manter o `?v=`. Ele já é seguro **sem** a regra de cache longo
   (a borda respeita os 10 min do GitHub), e o ganho do PageSpeed vem do
   resto.
2. **Ligar a regra de cache longo só depois de migrar para o hash no nome**,
   num PR próprio, com: arquivos `nome.<hash>.ext` gerados pelo build; a
   versão anterior mantida (o build guarda os arquivos citados pelo HTML do
   commit anterior e apaga os mais velhos); `tests/performance.test.js`
   adaptado; e o `check-deploy.js` conferindo os nomes.
3. Se a regra for ligada antes da migração, ela funciona, mas depende de
   disciplina: nunca pedir uma URL nova antes do deploy e rodar o
   `check-deploy.js` depois de cada um.
4. Em qualquer caso, a regra deve ter a exceção **400–599 → No store**
   (README).


#### Migração feita (PR do hash no nome)

A recomendação 2 foi implementada:

- `node tools/build.js` copia cada arquivo de `assets/` citado pelas páginas
  para `assets/v/<pasta>/<nome>.<hash>.<ext>` e troca a referência nas
  páginas (inclusive `srcset`, `imagesrcset` e os preloads). O `style.min.css`
  cita as fontes por `/assets/v/fonts/<nome>.<hash>.woff2`, a mesma URL do
  preload (a fonte continua sendo baixada uma vez só).
- Uma pasta própria, e não o hash ao lado do original, porque a regra da
  Cloudflare precisa só de `starts_with(..., "/assets/v/")`, disponível no
  plano Free.
- Versões antigas: as 3 últimas de cada arquivo ficam em `assets/v/`
  (`tools/asset-versions.json`); o build apaga as mais velhas.
- O `check-deploy.js` só faz os pedidos quando a home no ar já cita o mesmo
  CSS que a local, e confere também as versões anteriores mantidas.
- Medido no dia da migração: um nome pedido antes do deploy recebe **404**, e
  a Cloudflare guarda esse 404 por **3 minutos** na borda (GitHub manda 404
  sem `Cache-Control`). Com a exceção 400–599 da regra, nem isso.
- Custo: `assets/v/` tem ~4,9 MB na primeira vez (quase tudo fotos, que
  raramente mudam). Cada mudança de CSS acrescenta ~29 KB; de JS, ~6 KB.

#### Cache Rule ativada (13/12/2026)

Quem administra a Cloudflare criou a regra "Assets versionados (assets/v)"
com a configuração do README: Edge TTL de 1 mês, ≥ 400 sem cache, Browser
TTL de 1 ano. Conferido em produção no mesmo dia:

- `node tools/check-deploy.js`: 80 arquivos conferidos, nenhum erro.
- CSS, JS, fonte e imagem de `assets/v/` respondem com
  `Cache-Control: max-age=31536000` e `cf-cache-status: HIT`, com `Age`
  de alguns segundos depois do primeiro pedido.
- Um 404 dentro de `assets/v/` sai `BYPASS` e sem `Cache-Control`: não fica
  guardado nem na borda nem no navegador. Antes da regra, ficava 3 min na
  borda.
- HTML continua `DYNAMIC` com `max-age=600`. O Gateway continua injetado, e
  `/4z3k/` continua `DYNAMIC` com `private, max-age=900`.
- As 13 páginas (celular, toda coleta bloqueada): status certo, um único
  carregamento do Google tag, CLS 0, fontes carregadas, `page_view` com UTM e
  gclid, `whatsapp_click` com `service` e conversão com rótulo e valor
  corretos.
- O Gateway pede sozinho `googletagmanager.com/gtag/js?id=AW-…&gtg_health=1`.
  É a verificação de saúde do Google, e não a reserva do `GTAG` (que usa
  `id=GT-…` e não foi inserida). Não duplica coleta.
- PageSpeed celular (2 baterias de 3 rodadas, 11:54–11:57 BRT):

  | Página | Notas | LCP | TBT | CLS |
  |---|---|---|---|---|
  | Home | 70, 100, 100 / 100, 100, 100 | 1,4 s | 50–60 ms | 0 |
  | Massagem relaxante | 99, 99, 100 / 99, 99, 100 | 1,5–1,8 s | 90 ms | 0 |
  | Agendar | 70, 99, 99 / 100, 100, 100 | 1,5–1,8 s | 70 ms | 0 |

  Os dois 70 foram a primeira rodada de cada página e não se repetiram. O
  provável é cache frio no ponto da Cloudflare usado pelo PageSpeed, ou
  variação do laboratório. Os dados de campo (CrUX, 28 dias) continuam
  reprovados só no INP (215–225 ms), que reflete o período antes das
  mudanças.

## Rollback

O PR está em três commits, para desfazer só a parte com problema.

1. **Pelo GitHub:** em *Revert* no PR já mesclado, ou
   `git revert -m 1 <commit do merge>` num branch novo, e merge desse PR.
   O Pages republica em 1 a 2 minutos.
2. **Só o clique no WhatsApp:** `git revert <commit do INP>` e
   `node tools/build.js` (o hash do `script.js` muda). Volta o envio
   síncrono, sem perda de medição.
3. **Só as fontes, o CSS ou o logo:** o caminho simples é reverter o PR
   inteiro (item 1). Reverter só o commit de desempenho dá conflito nas
   linhas com `?v=` das páginas, porque o commit do INP mexe nelas também:
   aceite a versão do revert e rode `node tools/build.js`. As fontes originais
   voltam do histórico, e o `style.css` continua no repositório.
4. **Cloudflare:** desligar a regra "Assets versionados" e **Purge
   Everything** (ver README). Se nada for feito no painel, o rollback do
   código funciona igual.
5. **Depois de qualquer rollback:** rodar o PageSpeed na home e repetir o
   teste de rede (ou o Tag Assistant) para conferir o `page_view` e a
   conversão.

## O que ainda pesa (fora do código, precisa de aprovação)

- **gtag.js duplicado:** resolvido no item 1 acima.
- **Clarity:** ~390 ms de CPU no celular simulado. Mantido por decisão.
- **Cache longo:** resolvido. A Cache Rule de `assets/v/` está ativa desde
  13/12/2026 (README e item 6).
- **Consentimento:** as opções do item 3.

## Conclusão da etapa (13/12/2026)

A etapa de otimização de desempenho e Cloudflare foi concluída em
13/12/2026.

**O que entrou no ar (PRs mesclados com autorização):**
- **#28:** documentação.
- **#29:** desempenho e INP. O clique no WhatsApp é enviado depois da próxima
  pintura, com descarga em `visibilitychange`/`pagehide`.
- **#30:** o gtag.js direto passou a ser só reserva do Google Tag Gateway, sem
  coleta duplicada.
- **#32:** hash no nome dos arquivos estáticos (`assets/v/`) e
  `tools/check-deploy.js`.

**Configuração da Cloudflare aplicada por quem administra a conta:**
- Cache Rule "Assets versionados (assets/v)", com
  `starts_with(http.request.uri.path, "/assets/v/")`.
- Edge TTL de 1 mês; status ≥ 400 sem cache (No store); Browser TTL de 1 ano.
- O resto da zona não mudou: proxy, SSL Full (Strict), Gateway injetado,
  Rocket Loader desligado e Browser Cache TTL de 4 h fora de `assets/v/`.

**Resultados:**
- **PageSpeed celular, notas de laboratório:**

  | Página | Antes da etapa | Depois de #29 e #30 | Com a Cache Rule |
  |---|---|---|---|
  | Home | 69 | 98–100 | 100 |
  | Massagem relaxante | — | 99–100 | 99–100 |
  | Agendar | — | 99–100 | 99–100 |

  - "Antes da etapa" é o ponto de partida no topo deste arquivo, só da home.
  - Com a Cache Rule, a primeira rodada da home e a do agendamento deram 70
    uma vez cada, sem se repetir.
  - CLS 0 nas três páginas; LCP de laboratório entre 1,3 e 1,8 s.
- **Produção:**
  - `check-deploy`: 80 de 80 arquivos íntegros;
  - assets: `max-age=31536000` e `HIT`;
  - 404 em `assets/v/`: sem cache;
  - HTML: `DYNAMIC` com `max-age=600`;
  - `/4z3k/`: inalterado.
- **Rastreamento nas 13 páginas** (teste com a coleta bloqueada): `page_view`
  com UTM e gclid, `whatsapp_click` com `service`, conversão
  `C6WGCKnPhqQcELysjZND` com o valor certo e um único carregamento do Google
  tag.

**Validações manuais pendentes (quem administra as contas):**
- **Tag Assistant**, na home e em `/agendar/`: GT-5DFB7B74, AW-18025240124 e
  G-HVY4VPKT7V carregados pelo `/4z3k/`, sem tag em dobro. O clique no
  WhatsApp deve gerar a conversão.
- **Google Ads:** "Contato - whats" registrando, com volume diário sem dobrar
  nem zerar.
- **GA4:** `whatsapp_click` com `service` em Tempo real ou no DebugView, e
  tráfego pago atribuído a google / cpc.
- **Opcional na Cloudflare:** Browser Cache TTL da zona → "Respect Existing
  Headers".

**Próxima avaliação:**
- Core Web Vitals de campo (CrUX) por volta de **10/01/2027**.
- Hoje o campo reprova só no INP (215–225 ms). A janela é de 28 dias e ainda
  inclui o período anterior às mudanças.

**Fora desta etapa:**
- O banner de consentimento (PR #31) continua como proposta em rascunho.
- Ele depende de aprovação, revisão jurídica e decisão sobre o Clarity e o
  Consent Mode.
