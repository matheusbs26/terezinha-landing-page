# Banner de cookies com Consent Mode v2 e Clarity (proposta)

> **Proposta, não aprovada.** Esta branch não deve ir para produção sem:
> 1. aprovação do Matheus;
> 2. revisão jurídica do texto do banner e da seção "Cookies" da política;
> 3. o passo no painel do Clarity (abaixo).
>
> Ela muda o Consent Mode, o carregamento do Clarity e a política de
> privacidade, coisas que o [AGENTS.md](../AGENTS.md) só permite com aprovação.

## Por que

Hoje o site não tem banner nem Consent Mode (contexto em
[desempenho.md, item 3](desempenho.md#3-por-que-não-há-banner-de-cookies-nem-consent-mode)):

- os hits saem com consentimento "não informado" (`gcd=13l3l3l3l1l1`);
- a política promete consentimento e revogação que o site não oferece.

Esta proposta faz o site cumprir o que a política diz, sem cobrir o botão de
WhatsApp e sem piorar as métricas de desempenho.

## Como funciona

**1. Antes de qualquer tag** (bloco `GTAG` de `tools/build.js`):

- `gtag('consent', 'default', ...)` com as quatro chaves do Consent Mode v2
  (`ad_storage`, `ad_user_data`, `ad_personalization`, `analytics_storage`):
  - **negadas** por padrão;
  - **concedidas** só se o navegador guardou um "Aceitar" com menos de 12
    meses.
- Depois vêm `ads_data_redaction` e `url_passthrough`. A ordem
  consentimento → `js` → `config` é testada em `tests/gtag.test.js`.
- O bloco da Cloudflare (Gateway) entra antes do nosso, mas só define a lista
  e o `gtag('js')`. Nenhum `config` sai antes do consentimento padrão.

**2. Clarity só com aceite.**

- O snippet do Clarity virou a função `trLoadClarity()`, chamada na carga se a
  escolha guardada for "Aceitar", ou pelo banner quando a pessoa aceita.
- **Por que não usar só `consentv2` negado:** medimos que, mesmo com o sinal
  negado, a tag do Clarity grava 8 cookies de terceiros da Microsoft
  (`MUID`, `CLID`, `SM`, `MR`, `SRM_B`, `ANONCHK`, em `clarity.ms` e
  `bing.com`). Isso desmentiria o texto do banner.
- Ao aceitar, a tag carrega já com `consentv2` concedido. Ao recusar depois de
  ter aceitado, recebe `consentv2` negado e os cookies `_clck`/`_clsk` são
  apagados.

**3. O banner** (`assets/js/consent.js` e CSS em `style.css`):

- Texto: "Usamos cookies do Google e do Microsoft Clarity para medir visitas e
  anúncios. Saiba mais". Botões **Recusar** e **Aceitar** com o mesmo peso
  visual.
- O banner não bloqueia a página: dá para navegar e tocar no WhatsApp sem
  responder. Sem resposta, fica tudo negado.
- **No celular**, só abre quando o hero sai da tela (o mesmo momento em que
  aparece o botão flutuante do WhatsApp). Na primeira versão ele abria na
  carga e cobria o botão "Agendar no WhatsApp" do hero: nas medições, em
  360×780, 375×667 e na home em todos os tamanhos.
  - Agora é uma faixa clara de 109 px no rodapé da tela, e o botão flutuante
    sobe acima dela.
  - Na política de privacidade e na 404, que não têm hero, abre na carga.
- **No desktop**, é um cartão à esquerda que abre na carga e não cobre nenhum
  botão.
- É `position: fixed`: aparecer ou sumir não desloca nada (CLS 0).
- A escolha fica no `localStorage` (`tr_consent`), não em cookie. Vale 12
  meses; depois o banner volta.
- "Aceitar" e "Recusar" fecham o banner na hora. O `gtag('consent', 'update')`
  roda no `setTimeout` seguinte, como o clique do WhatsApp (INP).
- O link **Preferências de cookies** fica:
  - no rodapé de todas as páginas;
  - na seção "Cookies" da política.

  Ele reabre o banner e leva o foco ao primeiro botão. Recusar depois de ter
  aceitado apaga `_ga*`, `_gid`, `_gcl*`, `_clck` e `_clsk`.

## O que muda para Ads e GA4

- **Sem escolha ou com Recusar:**
  - o Google recebe pings sem cookies (`gcs=G100`), inclusive o
    `page_view`, o `whatsapp_click` e a conversão com rótulo e valor;
  - o Google Ads e o GA4 usam esses pings na modelagem de conversões
    (Consent Mode avançado). Nada é gravado no navegador;
  - com `url_passthrough`, o `gclid` segue nos hits pela URL da página, e
    `ads_data_redaction` tira dados de anúncio dos pings negados.
- **Com Aceitar:**
  - tudo como hoje (`gcs=G111`), com `_ga`, `_gcl_au` e `_gcl_aw`;
  - quem aceita depois de clicar no WhatsApp na mesma página tem a conversão
    reenviada pelo Google com consentimento e `gclid`. É comportamento do
    Consent Mode, não do nosso código. Confirmar no Tag Assistant e no Ads
    que conta como uma conversão.
- **Efeito esperado:**
  - as conversões **observadas** caem na proporção de quem não aceita; parte
    volta como **modelada**;
  - as sessões e páginas do GA4 também caem nos relatórios padrão;
  - o Clarity passa a gravar só quem aceita.
- **Alternativa mais branda:** Consent Mode negado só para EEE, Reino Unido e
  Suíça (parâmetro `region`), sem banner para o Brasil.
  - Quase não afeta campanhas, mas não cumpre a promessa da política para
    visitantes brasileiros.
  - Decisão jurídica.

## Passos nos painéis (não executados)

- **Clarity:** em *Settings → Setup → Consent mode*, deixar o projeto
  respeitando o sinal de consentimento.
  - A tag já só carrega com aceite, então isso é uma segunda trava.
  - O nome exato do menu pode mudar; conferir na conta.
- **Google Ads:** em *Metas → Resumo*, acompanhar o diagnóstico do Consent
  Mode depois do deploy. A conversão "Contato - whats" deve mostrar sinais com
  e sem consentimento.
- **GA4:** nada obrigatório. A modelagem comportamental só liga com volume
  mínimo de tráfego.

## Testes

- **Unitários:** `tests/consent.test.js` e `tests/gtag.test.js` (`npm test`:
  67 testes).
  - Banner: aparece sem escolha e espera o hero sair no celular.
  - Aceitar e Recusar atualizam o Google e o Clarity depois da pintura.
  - Recusar apaga só os cookies de medição.
  - Uma escolha guardada esconde o banner; a escolha vencida o traz de volta.
  - O link do rodapé reabre o banner e permite revogar.
  - O Clarity não carrega com negado e carrega uma vez com aceite.
  - O consentimento padrão vem antes de `js` e `config`.

**Rede.** Página `/drenagem-linfatica/?gclid=…&utm_…` desta branch em
`localhost`, com e sem a injeção da Cloudflare (o `/4z3k/` vem da produção).
Toda coleta foi bloqueada antes de sair.

| Etapa | Cookies | Hits (os dois cenários) |
| --- | --- | --- |
| Carga, sem escolha | nenhum | `page_view` GA4 e Ads com `G100`. Clarity não carrega. |
| Clique no WhatsApp sem escolha | nenhum | `whatsapp_click` e conversão `C6WGCKnPhqQcELysjZND` / 180 BRL, com `G100` |
| Aceitar | `_ga`, `_ga_HVY4VPKT7V`, `_gcl_au`, `_gcl_aw`, `_clck` | `consent_update` e conversão reenviada com `G111` e `gclid`. Clarity começa a coletar. |
| Nova página com aceite | os mesmos | `page_view` com `G111`, sem banner |
| Rodapé → Recusar | nenhum | — |

- **Gateway:** continua principal. Com a injeção, o `gtag.js` direto não
  carrega; os hits passam por `/4z3k/`.
- **Banner no celular**, em 360×780, 375×667, 390×844 e 412×915:
  - fechado na carga das páginas com hero;
  - abre ao rolar; o botão flutuante fica acima dele;
  - CLS 0 em todas.

**Lighthouse** (localhost, coleta bloqueada; base = PR #30). Mediana de 3
rodadas no celular:

| Página | | Desempenho | Boas práticas | LCP | TBT | CLS | Cookies de terceiros |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `/drenagem-linfatica/` | PR #30 | 87 | 77 | 1,59 s | 502 ms | 0 | 8 |
| | proposta | 91 | 100 | 1,43 s | 365 ms | 0 | 0 |
| `/` (1 rodada) | PR #30 | 84 | 77 | 1,44 s | 664 ms | 0 | 8 |
| | proposta | 89 | 100 | 1,28 s | 455 ms | 0 | 0 |

- Desktop (proposta): desempenho 100, CLS 0, com o banner aberto na tela.
- Acessibilidade e SEO: 100 nas duas.
- **Leitura honesta:**
  - O ganho vem de o Clarity não carregar sem aceite. O Lighthouse não
    aceita cookies, então mede o visitante que não respondeu.
  - Para quem aceita, o custo do Clarity volta a ser o de hoje.
  - No celular, o Lighthouse não rola a página, então não vê o banner. Ele
    foi medido à parte (acima).

## Rollback

O banner é um commit só. `git revert` dele volta ao comportamento atual:
- sem Consent Mode;
- Clarity sempre carregado;
- política antiga.

Depois do revert, rode o build. A escolha guardada nos navegadores
(`tr_consent`) fica sem efeito.
