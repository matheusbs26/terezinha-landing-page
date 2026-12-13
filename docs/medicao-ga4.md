# Medição: GA4, Google Ads e cliques no WhatsApp

Este documento explica:
- como o site mede o contato pelo WhatsApp;
- como o Google Tag Gateway da Cloudflare entra nesse caminho;
- como o GA4 e o Google Ads estão configurados;
- os cuidados para não contar o mesmo contato duas vezes nem enviar dado
  sensível.

Nada aqui altera configuração externa. Os passos nos painéis ficam com quem
administra as contas. A infraestrutura (Cloudflare, GitHub Pages, cache e
certificado) está no [README](../README.md#infraestrutura).

IDs, que **não devem ser trocados**:

| O quê | ID |
| --- | --- |
| Google tag | `GT-5DFB7B74` (encaminha ao GA4) |
| GA4 | `G-HVY4VPKT7V` |
| Google Ads | `AW-18025240124` |
| Ação "Contato - whats" | rótulo `C6WGCKnPhqQcELysjZND` |
| Microsoft Clarity | `yu0wghx01v` |

## O que o site envia

Todas as páginas, inclusive `/agendar/`, a política de privacidade e a 404,
trazem no código **um único** bloco do Google tag, com dois `config`:
`GT-5DFB7B74` e `AW-18025240124`. O `gtag.js` direto
(`googletagmanager.com/gtag/js?id=GT-5DFB7B74`) é carregado por esse bloco
só como reserva do Gateway (ver abaixo). O bloco é gerado por
`tools/build.js` (constante `GTAG`) e repetido à mão no `index.html` e na
política de privacidade; `tests/gtag.test.js` confere que são idênticos.

Os cliques são tratados num único listener em `assets/js/script.js`, delegado
do `document`. Cada clique num link `wa.me` envia exatamente dois eventos,
nesta ordem (coberto por `tests/conversion.test.js`):

| Evento | Destino | Parâmetros |
| --- | --- | --- |
| `whatsapp_click` | todos os destinos configurados (GA4 e, como evento comum, Google Ads) | `service` (técnica de origem), `link_url`, `link_text` |
| `conversion` (`send_to: AW-18025240124/C6WGCKnPhqQcELysjZND`) | só Google Ads, ação "Contato - whats" | `value`, `currency: BRL` |

- `service` vem do `data-service` do botão, depois do `data-service` da página,
  e por fim `"(geral)"` (por exemplo, o botão do cabeçalho na home).
- O `whatsapp_click` não tem `send_to`, então também chega ao Google Ads como
  evento da tag. Ele **não** é conversão no Ads, a menos que alguém crie uma
  ação de conversão a partir desse evento. Ver
  [Evitar contagem dupla](#evitar-contagem-dupla).
- Links internos, inclusive os que levam a `/agendar/`, não disparam evento: o
  acesso a essa página aparece como visualização de `/agendar/`.
- Sem `gtag` carregado (bloqueador de anúncios), o clique funciona e nada é
  enviado.
- **Os dois eventos saem logo depois da próxima pintura**, não dentro do
  clique, para não atrasar a resposta ao toque (INP: 304 → 136 ms no teste de
  2026-12-12). Se a página for escondida antes (o WhatsApp abriu por cima) ou
  descarregada, eles saem na hora, em `visibilitychange`/`pagehide`. Cada
  envio sai de uma fila antes de rodar, então nunca vai duas vezes. Detalhes
  em [desempenho.md](desempenho.md#2-clique-no-whatsapp-e-inp-aplicado).

## Google Tag Gateway (Cloudflare)

**Ativo desde 2026-12-12**, pela integração automática do Google com a
Cloudflare. O domínio aparece com status **Próprio** no Google Ads.

- **Caminho de medição:** `/4z3k/`, no próprio domínio.
  - A verificação de saúde fica em `/4z3k/healthy` e responde `ok`.
  - O caminho só existe com o proxy da Cloudflare ligado; no GitHub ele dá 404.
- **Como funciona:** a Cloudflare injeta no começo do `<head>`, só nas
  respostas 200 para navegadores, um bloco que registra `AW-18025240124` em
  `google_tags_first_party` e carrega `/4z3k/`.
  - Esse contêiner, servido pelo próprio domínio, carrega antes do gtag.js da
    página e é ele que envia os hits.
  - Hits do GA4: `/4z3k/ag/g/c`.
  - Conversão do Ads: `/4z3k/as/p/c/18025240124/`, além dos endpoints
    complementares do Google.
- **O gtag.js do código é a reserva do Gateway.** Ele não está mais como
  `<script src>` estático: o bloco do Google tag faz os `config` e só carrega
  o gtag.js direto quando é preciso.
  - **Sem injeção** (página 404, proxy desligado para renovar o certificado,
    integração desativada): carrega na hora.
  - **Com o Gateway injetado mas em falha** (erro ao baixar `/4z3k/`, ou
    nenhum contêiner iniciado até o `load`): apaga `google_tags_first_party`
    e carrega o direto. Sem apagar a lista, o direto não mede nada.
  - **Com o Gateway funcionando:** não carrega. Antes eram duas cópias do
    mesmo contêiner (196 KB a mais por página), e só a do Gateway enviava.
  - Testes de 2026-12-12 com sete cenários, inclusive `gclid` e UTMs:
    [desempenho.md](desempenho.md#1-gtagjs-carregado-duas-vezes).
  - **Não troque o `src` dele para `/4z3k/`**: com o proxy desligado esse
    caminho vira 404 e a medição para.
  - **Não acrescente ao código o bloco que a Cloudflare injeta.**
- **Teste de 2026-12-12**, em navegador real em `/drenagem-linfatica/`, com
  toda coleta bloqueada antes de sair (nada chegou às contas):
  - na carga: 1 `page_view` (GA4) via `/4z3k/`; um `config` por destino;
  - no clique: 1 `whatsapp_click` com `service`, e 1 `conversion` com o rótulo
    `C6WGCKnPhqQcELysjZND`, `value` 180 e BRL, os dois via `/4z3k/`.
  - Várias requisições aparecem para um mesmo hit: endpoints complementares do
    Google, mais as tentativas de reenvio provocadas pelo próprio bloqueio do
    teste. Não são eventos duplicados.
- **Para repetir o teste sem gerar dado falso:** use um navegador com as
  coletas bloqueadas.
  - O Google Tag Assistant envia hits de verdade, marcados como depuração.
  - No GA4, esses hits só ficam fora dos relatórios se o filtro de dados
    "Tráfego de desenvolvedor" estiver **ativo** (Administrador → Filtros de
    dados).
  - No Ads, um clique só vira conversão quando a sessão veio de um anúncio.
    Por isso um teste vindo de um anúncio também conta.

## O que um clique significa

O evento mede **a abertura da conversa no WhatsApp**. Não mede mensagem
enviada, agendamento confirmado, atendimento realizado nem receita. Na
leitura dos relatórios, `whatsapp_click` e "Contato - whats" são **intenção
de contato**.

## Valor da conversão

São duas camadas, e elas explicam por que o Tag Assistant e o teste de
2026-12-12 mostraram valores diferentes.

### 1. O que a tag envia: varia conforme a página e o botão

`value` é o **preço da sessão avulsa** da técnica de origem:
- vem do `data-price` do botão ou, na falta dele, do `<body>` da página;
- é gerado de `tools/services.js`;
- **sem preço conhecido, vai 1**.

| Onde | Botões | `value` enviado |
| --- | --- | --- |
| Páginas das técnicas | todos os 8 botões da página | preço da técnica: Relaxante 180, Terapêutica 190, Linfática 180, Pós-Operatória 220, Modeladora 190, Reflexologia 120, Pedras Quentes 220, Ventosaterapia 180, Reiki 160 |
| Home: cards das técnicas e dos protocolos | 9 + 3 botões | preço do card (120 a 240) |
| Home: botões gerais | cabeçalho "Agendar", hero, "Fale/Falar com a Terezinha", convite final, telefone do rodapé e botão flutuante (8) | 1 |
| `/agendar/`, política de privacidade, 404 | todos | 1 |

O R$ 180 do teste veio de um botão de `/drenagem-linfatica/`. O R$ 1 visto
antes no Tag Assistant é o que a tag envia por um **botão geral** da home ou
pelas páginas sem preço. Os dois estão corretos para o código atual.

### 2. O que o Google Ads registra: R$ 1 fixo

A ação "Contato - whats" está configurada com **valor fixo de R$ 1** ("usar o
mesmo valor para todas as conversões") e contagem **"Uma conversão"** por
clique no anúncio.
- Com essa opção, o Ads **ignora o `value` enviado pela tag**.
- Evidência: de 18/03 a 20/11/2026 foram 451 conversões com valor total 451.
- Para conferir a qualquer momento: em Metas → Conversões, compare "Conversões"
  e "Valor conv." da ação num período. Se os dois números forem iguais, o
  valor fixo está valendo.

Consequências:
- Nos relatórios do Ads, todo contato vale R$ 1, qualquer que seja a técnica.
  O `value` por técnica só serve para quem lê os hits (Tag Assistant).
  - O GA4 não recebe o preço: o `whatsapp_click` não leva `value`. Lá, a
    técnica aparece pela dimensão `Serviço`.
- Para o Ads passar a usar o preço, seria preciso mudar a ação para "usar
  valores diferentes". É uma decisão de campanha, ainda não tomada.
  - O preço integral superestima o valor: trata cada clique como uma sessão
    vendida.
  - Se a mudança for feita, convém usar um **valor esperado**
    (`preço × taxa de cliques que viram agendamento`), o que exige mudar
    `script.js`.
  - Com "Maximizar valor da conversão" ou "ROAS desejado", mudar o valor muda
    os lances: faça numa data marcada.
  - Com "Maximizar conversões" ou "CPA desejado", o valor afeta só os
    relatórios.
- Recomendação atual: **manter como está**.

## Configuração atual do GA4 e do Google Ads

Registrada em 2026-12-12.

**GA4**
- Dimensão personalizada `Serviço` (escopo Evento, parâmetro `service`),
  criada em 2026-11-20. Os dados existem a partir de 21–22/11, sem
  preenchimento retroativo.
- `whatsapp_click` marcado como **evento principal**.
- Opcional: uma dimensão `link_text`, para saber qual botão (hero, card,
  rodapé, botão flutuante) recebe mais cliques.
- A confirmar: vínculo com o Search Console (Administrador → Vinculações de
  produtos), que libera os relatórios orgânicos dentro do GA4.

**Google Ads**
- Ação principal de contato: **"Contato - whats"** (Site, tag), valor fixo
  R$ 1, "Uma conversão".
- Conversão importada do GA4 (`whatsapp_click`): **secundária e oculta**. Ela
  não entra na otimização nem na coluna "Conversões".
- Campanhas de Pesquisa e Performance Max otimizando para contatos pelo site.
- Google Tag Gateway com o domínio em status **Próprio**.

### Evitar contagem dupla

- Só "Contato - whats" pode ser **ação principal** de contato. Se a
  importação do GA4 voltar a ser principal, cada clique conta duas vezes.
- Não criar no Ads uma ação de conversão a partir do evento `whatsapp_click`
  da tag, que já chega ao Ads como evento comum.
- O GA4, com a medição otimizada ligada, também registra o evento automático
  `click` (`outbound: true`) no link `wa.me`. Ele não é duplicidade do
  `whatsapp_click`, a menos que os dois sejam marcados como evento principal.
  Deixe só o `whatsapp_click`.
- No código, o listener de `script.js` é o **único** lugar que envia a
  conversão. Não acrescente outro snippet de conversão no HTML: já houve um, e
  ele contava cada clique duas vezes.

## Consentimento e dados enviados

- **Sem Consent Mode.** Os hits saem com o consentimento "não informado"
  (`gcd=13l3l3l3l1l1`) e personalização permitida (`npa=0`). Contexto e
  decisão pendente no [README](../README.md#consentimento-e-privacidade).
  Proposta de banner com Consent Mode v2 (negado por padrão) e Clarity só
  com aceite: [consentimento.md](consentimento.md).
- **O que vai às plataformas:** URL e título da página, a técnica (`service`),
  o link do `wa.me` com a mensagem fixa e o número da própria Terezinha, o
  texto do botão, o preço de tabela e a moeda.
  - **Nenhum dado de paciente:** o site não tem formulário, e a URL não leva
    dado digitado pela pessoa.
- **Regras para mudanças futuras:**
  - nunca enviar nome, telefone, e-mail ou texto digitado pelo visitante;
  - nunca enviar condição de saúde, cirurgia ou sintoma como parâmetro de
    evento.
- **"Dados fornecidos pelo usuário" automáticos:** o contêiner do Google vem
  com a detecção automática de e-mail ligada. O site não coleta dados de
  visitantes, então ela não acrescenta nada e pode capturar o `contato@`
  publicado na política de privacidade. Vale conferir nas configurações da
  Google tag.

## Páginas de saúde e publicidade personalizada

A política de publicidade personalizada do Google não permite segmentar
anúncios por **condições de saúde**. Isso inclui tratamentos e procedimentos,
como a recuperação de uma cirurgia.

Medir conversões nessas páginas é permitido. O risco está em usar as visitas
para formar públicos de remarketing ou sinais de público.

**O que o Google Ads recebe hoje nas páginas de técnica** (capturado em
2026-12-12):
- **Remarketing** (`/rmkt/collect`, `viewthroughconversion`): URL, título da
  página e nome do evento (`gtag.config` e `whatsapp_click`).
- **Eventos da tag no destino `AW-`** (`/ccm/collect`): `page_view` e
  `whatsapp_click`, com o parâmetro `service`. Em
  `/drenagem-pos-operatoria/` ele leva "Drenagem Pós-Operatória".
- **Conversão:** rótulo, `value` (220 em Pós-Operatória) e moeda.

Sensibilidade das páginas, numa avaliação **interna, não jurídica**:

| Página | Sensibilidade | Por quê |
| --- | --- | --- |
| `/drenagem-pos-operatoria/` | **Alta** | Quem visita sugere ter feito uma cirurgia, ou seja, um procedimento de saúde |
| `/drenagem-linfatica/`, `/massagem-terapeutica/` | Média | Edema, dores e tensão: tratamento, embora também estético ou de bem-estar |
| Demais técnicas, home, `/agendar/` | Baixa | Bem-estar e estética |

**Cuidados que valem já (só nos painéis):**
- Não criar públicos de remarketing, no Google Ads ou no GA4, filtrados por
  `/drenagem-pos-operatoria/`, por `service` ou por outras páginas de alta e
  média sensibilidade.
- Na Performance Max, não usar essas páginas nem a técnica como **sinal de
  público**.
- Os textos dos anúncios não devem sugerir que se sabe da condição da pessoa
  (por exemplo, "Fez cirurgia recentemente?").

**Opções no código (não aplicadas; exigem aprovação):**
1. Mandar o `whatsapp_click` só para o GA4 (`send_to`). O parâmetro `service`
   deixa de ir ao Ads, e as conversões não mudam.
2. Em `/drenagem-pos-operatoria/`, desligar os sinais de personalização de
   anúncios (`allow_ad_personalization_signals: false`).
   - A conversão continua contando.
   - Os visitantes dessa página deixam de entrar em listas de remarketing.
   - A PMax perde um pouco de sinal.

## Leituras úteis

- **Origem orgânica:** Relatórios → Aquisição → **Aquisição de tráfego**,
  com filtro "Grupo de canais padrão da sessão = Pesquisa orgânica". A métrica
  "Eventos principais" filtrada por `whatsapp_click` dá os contatos vindos da
  busca.
- **Páginas de entrada com mais contato:** Relatórios → Engajamento →
  **Página de destino**, com a métrica de eventos principais
  (`whatsapp_click`). Para o potencial, compare sessões e taxa de contato por
  página.
- **Técnica que gera contato:** uma exploração livre com a dimensão `Serviço`
  e a contagem de `whatsapp_click`.
