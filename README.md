# terezinha-landing-page

Landing page da Massoterapeuta Terezinha Ramos.

Site estático (HTML/CSS/JS puro, sem build) pensado para conversão via WhatsApp.
A home segue a ordem da decisão de quem chega por anúncio: hero (quem, o quê,
onde, nota do Google e botão) → técnicas com preço → protocolos → avaliações
→ sobre a Terezinha e diferenciais → galeria → como funciona → fotos do
consultório → localização → convite final. Botão flutuante de WhatsApp em
todas as páginas.

## Estrutura

```
index.html
massagem-relaxante/index.html      # uma página por técnica: são os destinos
massagem-terapeutica/index.html    # dos sitelinks da campanha no Google Ads
drenagem-linfatica/index.html
drenagem-pos-operatoria/index.html
massagem-modeladora/index.html
reflexologia-podal/index.html
massagem-pedras-quentes/index.html
ventosaterapia/index.html
reiki/index.html
404.html                           # página de erro do Pages (gerada, noindex)
assets/
  css/style.css
  js/script.js
  fonts/          # Fraunces e Work Sans (OFL), servidas pelo próprio site
  img/            # logo, favicons e fotos (Google Drive da Terezinha)
                  # + versões menores <nome>-<largura>w.webp para o srcset
docs/
  google-ads-sitelinks.md   # textos prontos para colar no Google Ads
  google-ads-sitelinks.csv  # mesma coisa, para importar no Google Ads Editor
  medicao-ga4.md            # eventos, valor da conversão e config. do GA4
tools/
  services.js     # conteúdo dos serviços (fonte única de verdade)
  build.js        # gera as páginas a partir de services.js
  lastmod.json    # hash do conteúdo + data da última mudança (lastmod)
  responsive-images.py  # gera as versões menores das fotos (Pillow)
tests/            # npm test (build, SEO e conversões), roda no CI em todo PR
_config.yml       # o que o GitHub Pages NÃO publica (README, docs/, tools/…)
CNAME             # domínio personalizado do GitHub Pages
AGENTS.md         # regras para agentes de IA (CLAUDE.md só importa este)
sitemap.xml
robots.txt
site.webmanifest
```

## Infraestrutura

Desde 2026-12-12:

| Camada | Serviço | Detalhe |
|---|---|---|
| Domínio | Registro.br | Nameservers `salvador.ns.cloudflare.com` e `thea.ns.cloudflare.com` |
| DNS e CDN | Cloudflare, plano Free | Registros do apex e do `www` com proxy ligado (nuvem laranja) |
| Hospedagem | GitHub Pages | Build legado com Jekyll a partir da `main`; domínio no `CNAME` |
| TLS | Cloudflare Universal SSL na borda; Let's Encrypt do GitHub na origem | Modo **Full (Strict)** |
| E-mail | ImprovMX (só encaminhamento de `contato@`) | MX, SPF e TXT de verificação do Google ficam na zona da Cloudflare |
| Medição | gtag.js nas páginas e Google Tag Gateway da Cloudflare em `/4z3k/` | Ver [docs/medicao-ga4.md](docs/medicao-ga4.md) |

O caminho de uma visita é navegador → Cloudflare (TLS, cache de estáticos,
Gateway) → GitHub Pages (HTTPS com certificado próprio) → arquivos da `main`.

A hospedagem continua no GitHub Pages **por decisão do projeto**: não migrar
para Cloudflare Pages.

Os redirecionamentos são feitos pelo GitHub e passam pela Cloudflare:
- `http://` → `https://`;
- `www` → domínio sem `www`;
- `/pagina` → `/pagina/`.

### Publicação

O GitHub Pages monta o site com Jekyll a partir da `main`. O `_config.yml`
exclui da publicação o que não é página nem recurso das páginas: README,
`AGENTS.md`, `CLAUDE.md`, `docs/`, `tools/`, `tests/`, `contexto/`,
`package.json` e `cspell.json`. Uma lista própria de `exclude` substitui a
padrão, por isso ela repete o `CNAME` e os padrões do Jekyll. O teste
`tests/seo.test.js` confere isso.

Depois de cada merge na `main`:
1. Espere o build do Pages terminar (aba **Actions** → *pages build and
   deployment*).
2. Se mudou `assets/css/style.css`, `assets/js/script.js`, fontes ou imagens,
   rode **Caching → Configuration → Purge Everything** na Cloudflare (veja
   [Cache](#cache)).
3. Confira produção contra a `main` com `curl`, sem user-agent de navegador,
   por exemplo:
   `curl -s https://terezinharamos.com.br/ | diff - index.html`.
   Com o `curl` a Cloudflare não injeta o Gateway nem o Web Analytics. Já a
   ofuscação de e-mail vale para qualquer cliente: enquanto estiver ligada, a
   política de privacidade sempre aparece diferente.

### O que a Cloudflare acrescenta ao HTML

O HTML que o navegador recebe **não é idêntico** ao do repositório. A
Cloudflare altera as respostas 200 servidas a navegadores (constatado em
2026-12-12):

1. **Google Tag Gateway:** no início do `<head>`, um bloco que registra
   `AW-18025240124` em `google_tags_first_party` e carrega `/4z3k/`.
2. **Cloudflare Web Analytics:** o beacon de `static.cloudflareinsights.com`,
   no fim do `<body>`, enquanto estiver ligado no painel.
3. **Ofuscação de e-mail (Scrape Shield):** troca o `mailto:` da política de
   privacidade por um link `/cdn-cgi/l/email-protection` e acrescenta um
   script, enquanto estiver ligada no painel.

Regras:
- **Não copie nada disso para o código.** Em especial, não salve no
  repositório um HTML tirado do navegador ("salvar como" ou o código-fonte
  depois da injeção): o gtag.js ficaria duplicado.
- A `404.html` e as respostas que não são 200 não recebem a injeção. Nelas
  vale só o gtag.js do código.

### Cache

- **HTML:** o GitHub envia `Cache-Control: max-age=600`, e a Cloudflare não
  guarda HTML (`cf-cache-status: DYNAMIC`). Uma publicação aparece para todos
  em até ~10 min.
- **CSS, JS, imagens e fontes:** ficam no cache da Cloudflare, que revalida
  com o GitHub.
  - O navegador recebe `max-age=14400` (4 h), porque o "Browser Cache TTL" da
    zona sobrepõe os 10 min do GitHub.
  - Os arquivos não têm hash no nome. Quem já visitou pode ficar até 4 h com o
    `style.css` ou o `script.js` antigos, inclusive o código de medição.
  - Por isso: purgar o cache depois de mudar esses arquivos, ou trocar o
    "Browser Cache TTL" para "Respect Existing Headers".
- A rota `/4z3k/` não é cacheada (`private`, `DYNAMIC`).
- **Rocket Loader precisa ficar desligado.** Ele reordena os scripts e quebra
  a ordem `dataLayer` → gtag.

### Certificado da origem (GitHub Pages)

No modo Full (Strict), a Cloudflare só aceita a origem com certificado válido.
Se o certificado do GitHub vencer, o site sai do ar com o **erro 526**. Ele é
Let's Encrypt de 90 dias e é renovado pelo próprio GitHub.

- **Certificado atual da origem:** emitido em 2026-11-26, **vence em
  2027-02-24**. A renovação costuma acontecer ~30 dias antes. Será a primeira
  com o proxy da Cloudflare ligado.
- **Como conferir** (fala direto com o GitHub, sem passar pela Cloudflare):

  ```
  echo | openssl s_client -connect 185.199.108.153:443 -servername terezinharamos.com.br 2>/dev/null | openssl x509 -noout -issuer -dates
  ```

  Renovado = `notAfter` posterior a 2027-02-24. O certificado da borda (sem o
  IP, só o domínio) é outro: Universal SSL, gerenciado pela Cloudflare.
- **Calendário:** conferir a partir de 2027-01-25. Se em 2027-02-10 ainda
  não tiver renovado:
  1. Na Cloudflare, mude os registros do apex e do `www` para **DNS only**
     (nuvem cinza).
  2. Espere o GitHub reemitir o certificado (Settings → Pages; pode levar
     algumas horas) e confira com o comando acima.
  3. Volte o proxy (nuvem laranja).
  - Enquanto o proxy estiver desligado, o site continua no ar pelo GitHub, e a
    medição segue pelo gtag.js do código, sem o Gateway.
- **Não faça:**
  - remover ou trocar o domínio personalizado nas configurações do Pages;
  - desmarcar "Enforce HTTPS";
  - mudar o SSL/TLS para "Flexible", o que causa loop de redirecionamento com
    o HTTPS do GitHub.

### Rastreamento

Um único gtag.js por página no código (`GT-5DFB7B74` e `AW-18025240124`) e um
único listener de clique em `assets/js/script.js`. Na borda, a Cloudflare
acrescenta o Google Tag Gateway (`/4z3k/`), que está ativo, com o domínio em
status **Próprio** no Google Ads.

Detalhes, testes e o que não mudar ficam em
[docs/medicao-ga4.md](docs/medicao-ga4.md).

### Consentimento e privacidade

- O site **não usa Consent Mode** nem banner de cookies. Os hits saem com o
  consentimento "não informado".
  - A exigência do Google vale para tráfego do Espaço Econômico Europeu, do
    Reino Unido e da Suíça.
  - Para o Brasil, a decisão é da LGPD: a política diz "consentimento quando
    exigido".
  - Implantar um banner é uma decisão jurídica e de negócio: com negação por
    padrão, as conversões observadas caem, e as campanhas otimizam com menos
    sinal.
- A [política de privacidade](politica-de-privacidade/index.html) cita Google,
  Clarity e "provedores de hospedagem". A Cloudflare (CDN, Gateway e Web
  Analytics) não aparece pelo nome.
- **Nenhum dado de paciente vai para as ferramentas de medição.** O site não
  tem formulário, e os eventos levam só a técnica, a URL, o texto do botão e
  o preço de tabela. Regras e cuidados com páginas de saúde em
  [docs/medicao-ga4.md](docs/medicao-ga4.md#páginas-de-saúde-e-publicidade-personalizada).

### Segurança

- TLS 1.2 e 1.3 na borda; 1.0 e 1.1 recusados.
- **Sem cabeçalhos de segurança.** O GitHub Pages não permite configurá-los,
  mas a Cloudflare permite (Transform Rules).
  - Candidatos de baixo risco: `X-Content-Type-Options: nosniff`,
    `Referrer-Policy: strict-origin-when-cross-origin`,
    `X-Frame-Options: SAMEORIGIN` e `Permissions-Policy`.
  - **Evite CSP restritiva:** o bloco injetado pelo Gateway é inline e seria
    bloqueado.
  - HSTS: só depois de resolvida a renovação do certificado de fevereiro, sem
    *preload* no início.
- **DNS:**
  - sem registro CAA, o que permite tanto a Let's Encrypt do GitHub quanto as
    autoridades da Cloudflare. Se um dia criar um CAA, inclua as duas;
  - sem DMARC e sem DNSSEC.
- **Recursos da Cloudflare que mudam o site e devem continuar desligados:**
  Rocket Loader, Zaraz, "Managed robots.txt" e "Block AI bots". O
  `robots.txt` servido é o do repositório.

## Fotos novas

Ao trocar ou adicionar uma foto em `assets/img/` (JPEG + WebP de 1350 px),
gere as versões menores e rode o build:

```
python tools/responsive-images.py
node tools/build.js
```

O `build.js` monta o `srcset` com as versões que existirem; sem elas a página
continua usando só a original. Na home (editada à mão fora dos marcadores) o
`srcset` das fotos é escrito direto no `index.html`.

## Rodando localmente

Qualquer servidor estático funciona, por exemplo:

```
python3 -m http.server 8000
```

Depois acesse `http://localhost:8000`.

## Páginas das técnicas e sitelinks

Cada técnica de massagem tem uma página própria (`/massagem-relaxante/`,
`/drenagem-linfatica/`, …) com o que ela trata, para quem é indicada, como é a
sessão e perguntas frequentes. É para essas URLs que apontam os sitelinks da
campanha no Google Ads — ver `docs/google-ads-sitelinks.md`.

O site segue sem build para rodar: todas as páginas estão commitadas e são
servidas direto pelo GitHub Pages. O gerador só é usado quando o **conteúdo dos
serviços** muda. Nesse caso, edite `tools/services.js` e rode:

```
node tools/build.js
```

Isso reescreve as nove páginas, a `/agendar/`, a `404.html`, o grid de serviços e a lista do rodapé em
`index.html` (entre os marcadores `<!-- services:start -->`, `<!-- footer-services:start -->`
e `<!-- jsonld:start -->`), o `sitemap.xml`, o `robots.txt` e os dois arquivos
em `docs/`. O script valida os limites de caracteres dos sitelinks do Google Ads
e falha se algum texto passar do permitido.

Regras de SEO que o build aplica (e o `npm test` confere):

- **Links entre técnicas:** em `intro` e nas respostas do `faq`, escreva
  `[massagem terapêutica](/massagem-terapeutica/)` para virar link. O build
  falha se o slug não existir. O campo `related` define quais técnicas
  aparecem primeiro em "Outras técnicas".
- **Description:** no máximo 160 caracteres, e única por página.
- **`lastmod` do sitemap:** muda só quando muda o conteúdo relevante da
  página: título, description, `<main>` e JSON-LD.
  - Cabeçalho, rodapé, CSS e scripts não alteram a data.
  - `tools/lastmod.json` guarda, por página, um hash desse conteúdo e a data
    em que ele mudou.
  - Rode o build no dia da alteração, inclusive depois de editar a home à
    mão, e faça o commit do `lastmod.json` junto.
- **JSON-LD:** `WebSite` na home e, em todas as páginas, o negócio com `geo`,
  `hasMap`, `sameAs`, horário, `logo` e `priceRange` (calculado dos preços
  publicados).

Editar as páginas geradas à mão funciona, mas a próxima execução do build
sobrescreve as alterações — prefira mexer em `tools/services.js`.

## Conteúdo a revisar

- **Serviços e preços**: as nove técnicas e os três protocolos, com duração,
  sessão avulsa e pacotes, vêm de `tools/services.js` (fonte única).
- **Radiofrequência e endermologia**: o responsável pelo projeto informa que a
  Terezinha oferece os dois. Eles ainda não têm página nem preço no site.
  - Para criar as páginas, é preciso confirmar: duração, valores da sessão e
    dos pacotes, indicações e contraindicações, aparelho usado e fotos reais
    do atendimento.
  - Feito isso, basta acrescentar os serviços em `services.js` e rodar o
    build.
- **Fotos por técnica**: reflexologia podal, pedras quentes e ventosaterapia
  usam fotos genéricas de massagem nas costas, com alt que descreve o que
  aparece nelas.
  - Faltam fotos reais de cada técnica: pés, pedras posicionadas e ventosas
    aplicadas.
  - Também não há foto específica de Reiki nem de drenagem pós-operatória.
- **Textos das páginas de cada técnica**: descrevem as técnicas de forma
  genérica (indicações, como é a sessão, dúvidas frequentes) e evitam prometer
  resultado. Vale a Terezinha ler e ajustar o que não corresponder ao
  atendimento dela, principalmente as perguntas frequentes.
- **Instagram**: o único perfil oficial é
  [@terezinhamassoterapia](https://www.instagram.com/terezinhamassoterapia/).
  Ele está no `sameAs` e no rodapé, a partir de `SITE.instagram` em
  `tools/services.js`.
  - O perfil antigo (@mtekaramos) e a marca anterior (MOOREA) não
    representam a identidade atual.
  - Um teste impede que voltem ao site.
- **Medição**: eventos, Google Tag Gateway, valor da conversão e
  configuração do GA4 e do Google Ads em `docs/medicao-ga4.md`.
- **Avaliações**: `#avaliacoes` traz 6 depoimentos reais extraídos do perfil
  do Google Meu Negócio (5,0 ★, 28 avaliações), com link para ver todas.
- **WhatsApp/endereço**: já preenchidos com os dados informados
  ((51) 98958-2730 — R. José de Alencar, 658/306, Menino Deus, Porto Alegre).
