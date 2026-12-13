# Instruções para agentes

Site estático da Terezinha Ramos Massoterapeuta (HTML, CSS e JS puros), feito
para levar a pessoa à conversa no WhatsApp.

Este arquivo traz só as regras. Os detalhes estão em:
- [README.md](README.md): estrutura, build, infraestrutura, cache, certificado
  e segurança;
- [docs/medicao-ga4.md](docs/medicao-ga4.md): tags, eventos, Google Tag
  Gateway, valor da conversão e páginas de saúde.

## Arquitetura (não mudar)

- GitHub Pages (build legado, `main`) atrás da Cloudflare (proxy, SSL Full
  Strict). Domínio no Registro.br; e-mail encaminhado pela ImprovMX.
- **Não migrar para Cloudflare Pages.** Não mexer em DNS, MX, SPF ou TXT.
- A Cloudflare **injeta** no HTML servido o Google Tag Gateway (`/4z3k/`) e
  o Web Analytics. Esse HTML é diferente do repositório: nunca copie para o
  código um HTML tirado do navegador.

## Conteúdo e build

- Páginas de técnica, `/agendar/`, `404.html`, `sitemap.xml`, `robots.txt`,
  os sitelinks em `docs/` e os trechos marcados do `index.html` são gerados
  por `node tools/build.js` a partir de `tools/services.js`. Edite a fonte, não
  a saída.
- O CSS se edita em `assets/css/style.css`; o `style.min.css` é gerado. Depois
  de mudar CSS, JS, fontes ou imagens de `assets/`, rode o build: ele copia
  cada arquivo para `assets/v/` com o hash no nome e atualiza a referência em
  todas as páginas, inclusive na home e na política de privacidade. Commite
  junto o que mudar em `assets/v/` e em `tools/asset-versions.json`; não edite
  nada em `assets/v/`. Detalhes em [docs/desempenho.md](docs/desempenho.md).
- Não pedir em produção um arquivo novo de `assets/v/` antes do deploy dele (a
  Cloudflare guardaria o 404 por alguns minutos). Depois do deploy,
  `node tools/check-deploy.js`.
- Não alterar preços, dados do negócio, avaliações ou URLs sem pedido
  explícito. Não inventar resultados nem depoimentos.
- Instagram oficial: só `@terezinhamassoterapia`.
- `npm test` precisa passar (o CI roda em todo PR).

## Medição

- Não trocar os IDs `GT-5DFB7B74`, `AW-18025240124`, `G-HVY4VPKT7V` nem o
  rótulo `C6WGCKnPhqQcELysjZND`.
- Um único `gtag.js` por página e um único listener de clique no WhatsApp
  (`assets/js/script.js`). Não acrescentar snippet de conversão no HTML.
- O envio do clique sai depois da próxima pintura (INP), com descarga em
  `visibilitychange`/`pagehide`. Não volte a chamar o `gtag` dentro do clique.
- Não trocar o `src` do gtag.js para `/4z3k/` e não colar no código o bloco do
  Gateway.
- O gtag.js direto é carregado pelo bloco `GTAG` (`tools/build.js`) só como
  reserva do Gateway. Não volte a colocá-lo como `<script src>` estático e
  mantenha o bloco idêntico no `index.html` e na política
  (`tests/gtag.test.js`).
- Não instalar tags novas, não mudar eventos, Consent Mode ou Clarity, e não
  alterar a política de privacidade sem aprovação.
- Banner de cookies ([docs/consentimento.md](docs/consentimento.md)): o
  `gtag('consent', 'default')` fica antes de qualquer `config`, e o Clarity só
  carrega com aceite (`trLoadClarity`). O banner abre no primeiro acesso e não
  pode cobrir nenhum botão de WhatsApp na primeira tela (fica abaixo do
  cabeçalho, sobre a foto do hero).
- Nunca enviar dado pessoal ou de saúde em eventos.

## Autorização

- Commit, push, merge e deploy só com autorização explícita do Matheus. O
  merge é sempre feito por ele.
- Mudanças nos painéis (Cloudflare, GitHub, Google Ads, GA4) ficam com quem
  administra as contas: descreva o passo, não tente executar.
- `contexto/` é anotação local: fica fora do Git e do Pages.
