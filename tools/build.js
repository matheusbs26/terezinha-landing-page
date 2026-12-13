#!/usr/bin/env node
/**
 * Gera as páginas de cada técnica de massagem a partir de tools/services.js.
 *
 * O site continua sendo estático e sem build: tudo o que este script produz é
 * commitado no repositório e servido direto pelo GitHub Pages. Rode o script
 * quando mexer no conteúdo dos serviços (tools/services.js), no CSS ou em
 * qualquer arquivo de assets/ (fonte, imagem, script):
 *
 *     node tools/build.js
 *
 * Saídas:
 *   <slug>/index.html            página de cada técnica (destino dos sitelinks)
 *   index.html                   grid de serviços, lista do rodapé e JSON-LD
 *   sitemap.xml, robots.txt
 *   assets/css/style.min.css     style.css sem comentários, com as fontes versionadas
 *   assets/v/<pasta>/<nome>.<hash>.<ext>
 *                                cópia de cada arquivo de assets/ citado pelas
 *                                páginas, com o hash do conteúdo no nome; as
 *                                páginas (inclusive index.html e
 *                                politica-de-privacidade/, editadas à mão)
 *                                passam a citar essa cópia
 *   tools/asset-versions.json    versões mantidas de cada arquivo (ver hashedAsset)
 *   docs/google-ads-sitelinks.md textos prontos para colar no Google Ads
 *   docs/google-ads-sitelinks.csv importação em massa pelo Google Ads Editor
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { SITE, SERVICES, SPECIALS } = require("./services");

const ROOT = path.join(__dirname, "..");

/* Limites do Google Ads para sitelinks. */
const LIMITS = { text: 25, desc: 35 };

const WA_NUMBER = "5551989582730";
const WA_DEFAULT = "Olá, Terezinha! Vim pelo site e gostaria de agendar uma sessão.";

const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const wa = (message) =>
  `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(message)}`;

/**
 * Links entre técnicas escritos em services.js como [texto](/slug/).
 * Devolve o texto em pedaços: { text } ou { text, href }. Lido com indexOf,
 * sem regex, para não ter custo de backtracking em texto malformado.
 */
function inlineSegments(s) {
  const str = String(s);
  const out = [];
  let pos = 0;
  while (pos < str.length) {
    const open = str.indexOf("[", pos);
    const mid = open === -1 ? -1 : str.indexOf("](/", open);
    const close = mid === -1 ? -1 : str.indexOf(")", mid);
    if (close === -1) {
      out.push({ text: str.slice(pos) });
      break;
    }
    if (open > pos) out.push({ text: str.slice(pos, open) });
    out.push({ text: str.slice(open + 1, mid), href: str.slice(mid + 2, close) });
    pos = close + 1;
  }
  return out;
}

/** Texto escapado, com os [texto](/slug/) convertidos em <a>. */
const linkify = (s) =>
  inlineSegments(s)
    .map((p) => (p.href ? `<a href="${esc(p.href)}">${esc(p.text)}</a>` : esc(p.text)))
    .join("");

/** Só o texto, sem a marcação dos links (para o JSON-LD). */
const plain = (s) =>
  inlineSegments(s)
    .map((p) => p.text)
    .join("");

/* Limite de caracteres da meta description que o Google costuma mostrar. */
const DESCRIPTION_MAX = 160;

const WA_ICON =
  '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16.02 3C9.4 3 4 8.38 4 15c0 2.36.68 4.56 1.86 6.42L4 29l7.77-1.83A11.9 11.9 0 0 0 16.02 27C22.63 27 28 21.62 28 15S22.63 3 16.02 3Zm0 21.6c-2.02 0-3.9-.57-5.5-1.56l-.4-.24-4.6 1.08 1.1-4.48-.26-.42A9.53 9.53 0 0 1 6.4 15c0-5.3 4.32-9.6 9.62-9.6 5.3 0 9.6 4.3 9.6 9.6 0 5.3-4.3 9.6-9.6 9.6Zm5.27-7.19c-.29-.15-1.7-.84-1.96-.93-.26-.1-.46-.15-.65.14-.19.29-.75.93-.92 1.12-.17.19-.34.22-.63.07-.29-.14-1.22-.45-2.32-1.43-.86-.76-1.44-1.7-1.6-1.99-.17-.29-.02-.44.12-.59.13-.13.29-.34.44-.5.15-.17.19-.29.29-.48.1-.19.05-.36-.02-.5-.07-.15-.65-1.56-.89-2.14-.23-.56-.47-.48-.65-.49h-.55c-.19 0-.5.07-.76.36-.26.29-1 .98-1 2.38 0 1.4 1.02 2.76 1.16 2.95.14.19 2 3.05 4.85 4.28.68.29 1.21.47 1.62.6.68.22 1.3.19 1.79.11.55-.08 1.7-.69 1.94-1.36.24-.67.24-1.24.17-1.36-.07-.12-.26-.19-.55-.34Z"/></svg>';

/* ========================================================================== */
/* Imagens                                                                     */
/* ========================================================================== */

/**
 * Dimensões reais do arquivo, lidas do cabeçalho de JPEG/PNG.
 *
 * As páginas precisam de width/height em cada <img>: sem eles o navegador não
 * sabe quanto espaço reservar e a foto empurra o conteúdo quando termina de
 * carregar (o layout shift que o Core Web Vitals mede como CLS). Ler do arquivo
 * em vez de escrever à mão evita que os números saiam de sincronia quando uma
 * foto é trocada.
 */
function imageSize(relativePath) {
  const buf = fs.readFileSync(path.join(ROOT, relativePath));

  /* PNG: as dimensões são os dois uint32 logo depois do chunk IHDR. */
  if (buf.readUInt32BE(0) === 0x89504e47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }

  /* JPEG: percorre os marcadores até um Start Of Frame (SOFn), que carrega as
     dimensões. SOF4/SOF8/SOFC não existem — são DHT, JPG e DAC. */
  if (buf.readUInt16BE(0) === 0xffd8) {
    let offset = 2;
    while (offset < buf.length) {
      if (buf[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = buf[offset + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
      }
      offset += 2 + buf.readUInt16BE(offset + 2);
    }
  }

  throw new Error(`Não foi possível ler as dimensões de ${relativePath}`);
}

/** Caminho do WebP equivalente, quando ele existe ao lado do original. */
function webpFor(relativePath) {
  const webp = relativePath.replace(/\.(jpe?g|png)$/i, ".webp");
  return webp !== relativePath && fs.existsSync(path.join(ROOT, webp)) ? webp : null;
}

/* Larguras das versões menores geradas por tools/responsive-images.py
   (112/160/224 são as do logo; 480/800/1080, as das fotos). */
const RESPONSIVE_WIDTHS = [112, 160, 224, 480, 800, 1080];

/**
 * srcset do WebP com as versões menores que existirem (<nome>-<largura>w.webp)
 * mais a original como a maior opção. Sem versões menores, devolve null e a
 * página usa só a original, como antes.
 */
function srcsetFor(relativePath) {
  const webp = webpFor(relativePath);
  if (!webp) return null;
  const { width } = imageSize(relativePath);
  const variants = RESPONSIVE_WIDTHS.map((w) => ({
    w,
    file: webp.replace(/\.webp$/, `-${w}w.webp`)
  })).filter((v) => v.w < width && fs.existsSync(path.join(ROOT, v.file)));
  if (!variants.length) return null;
  return [...variants.map((v) => `/${v.file} ${v.w}w`), `/${webp} ${width}w`].join(", ");
}

/**
 * Largura com que cada imagem aparece, para o navegador escolher no srcset.
 *
 * Até 720px o hero ocupa a largura toda da tela. Acima disso ele divide a tela
 * com o texto, mas a foto cobre uma caixa alta (92vh) e acaba mais larga que a
 * coluna; ali vale a original, como sempre foi. O logo tem altura fixa no CSS
 * (46px no cabeçalho, 64px no rodapé), o que dá 53px e 74px de largura.
 */
const SIZES = {
  hero: "(max-width: 720px) 100vw, 1350px",
  brand: "53px",
  footer: "74px"
};

/**
 * <img> com dimensões, servido como WebP quando há uma versão convertida.
 *
 * O WebP das fotos do site pesa cerca de metade do JPEG. O <source> só entra
 * quando o arquivo existe, então uma foto nova continua funcionando (em JPEG)
 * antes de ser convertida. Com `sizes` e versões menores disponíveis, o
 * <source> vira um srcset e o celular baixa a foto no tamanho da tela.
 */
function picture(relativePath, alt, attrs, sizes) {
  const { width, height } = imageSize(relativePath);
  const webp = webpFor(relativePath);
  const srcset = sizes && srcsetFor(relativePath);
  const extra = attrs ? ` ${attrs}` : "";
  const img = `<img src="/${relativePath}" alt="${esc(alt)}" width="${width}" height="${height}"${extra}>`;
  if (!webp) return img;
  const source = srcset
    ? `<source srcset="${srcset}" sizes="${sizes}" type="image/webp">`
    : `<source srcset="/${webp}" type="image/webp">`;
  return `<picture>${source}${img}</picture>`;
}

/**
 * Pré-carregamento da foto do hero (o LCP). Precisa repetir o mesmo srcset e
 * sizes do <source>: um preload só com href baixaria a original e o <picture>
 * ainda pediria a versão menor — duas imagens no caminho crítico.
 */
function heroPreload(relativePath) {
  const href = `/${webpFor(relativePath) || relativePath}`;
  const srcset = srcsetFor(relativePath);
  return srcset
    ? `<link rel="preload" as="image" href="${href}" imagesrcset="${srcset}" imagesizes="${SIZES.hero}" fetchpriority="high">`
    : `<link rel="preload" as="image" href="${href}" fetchpriority="high">`;
}

/* ========================================================================== */
/* Validação                                                                   */
/* ========================================================================== */

function validate() {
  const problems = [];
  const slugs = new Set();

  SERVICES.forEach((s) => {
    if (slugs.has(s.slug)) problems.push(`slug duplicado: ${s.slug}`);
    slugs.add(s.slug);

    if (s.sitelink.text.length > LIMITS.text) {
      problems.push(
        `${s.slug}: sitelink.text tem ${s.sitelink.text.length} caracteres (máx. ${LIMITS.text}) — "${s.sitelink.text}"`
      );
    }
    ["desc1", "desc2"].forEach((key) => {
      const value = s.sitelink[key];
      if (value.length > LIMITS.desc) {
        problems.push(
          `${s.slug}: sitelink.${key} tem ${value.length} caracteres (máx. ${LIMITS.desc}) — "${value}"`
        );
      }
    });

    const img = path.join(ROOT, s.image);
    if (!fs.existsSync(img)) problems.push(`${s.slug}: imagem não encontrada — ${s.image}`);

    if (s.description.length > DESCRIPTION_MAX) {
      problems.push(
        `${s.slug}: description tem ${s.description.length} caracteres (máx. ${DESCRIPTION_MAX})`
      );
    }
  });

  /* Links no texto e técnicas relacionadas só podem apontar para técnicas que
     existem — um slug errado viraria link quebrado na página publicada. */
  SERVICES.forEach((s) => {
    const texts = [...s.intro, ...s.faq.map((f) => f.a)];
    texts.forEach((t) => {
      for (const { href } of inlineSegments(t).filter((p) => p.href)) {
        if (!/^\/[a-z0-9-]+\/$/.test(href)) {
          problems.push(`${s.slug}: link mal escrito — ${href} (use /slug/)`);
          continue;
        }
        const target = href.slice(1, -1);
        if (!slugs.has(target)) problems.push(`${s.slug}: link para técnica inexistente — ${href}`);
        if (target === s.slug) problems.push(`${s.slug}: link para a própria página — ${href}`);
      }
    });
    (s.related || []).forEach((r) => {
      if (!slugs.has(r) || r === s.slug) problems.push(`${s.slug}: related inválido — ${r}`);
    });
  });
  if (SCHEDULING.description.length > DESCRIPTION_MAX) {
    problems.push(`agendar: description tem ${SCHEDULING.description.length} caracteres (máx. ${DESCRIPTION_MAX})`);
  }

  /* A página de agendamento também vira sitelink, e vale para ela o mesmo
     limite de caracteres do Google Ads. */
  if (SCHEDULING.sitelink.text.length > LIMITS.text) {
    problems.push(
      `agendar: sitelink.text tem ${SCHEDULING.sitelink.text.length} caracteres (máx. ${LIMITS.text}) — "${SCHEDULING.sitelink.text}"`
    );
  }
  ["desc1", "desc2"].forEach((key) => {
    const value = SCHEDULING.sitelink[key];
    if (value.length > LIMITS.desc) {
      problems.push(
        `agendar: sitelink.${key} tem ${value.length} caracteres (máx. ${LIMITS.desc}) — "${value}"`
      );
    }
  });
  if (!fs.existsSync(path.join(ROOT, SCHEDULING.image))) {
    problems.push(`agendar: imagem não encontrada — ${SCHEDULING.image}`);
  }

  if (problems.length) {
    console.error("Erros de conteúdo:\n  " + problems.join("\n  "));
    process.exit(1);
  }
}

/* ========================================================================== */
/* Blocos compartilhados                                                       */
/* ========================================================================== */

/* Mesmo bloco da home: um único carregamento do gtag.js, com os dois destinos
   configurados (o Google tag GT-5DFB7B74 e o Google Ads AW-18025240124, que é
   quem registra a conversão "Contato - whats"). As páginas de serviço são
   destino de anúncio, então precisam da mesma medição. */
/*
 * O gtag.js direto é a RESERVA do Google Tag Gateway (docs/desempenho.md).
 * Com o Gateway ativo, a Cloudflare injeta antes deste bloco um script que
 * define window.google_tags_first_party e carrega o mesmo contêiner pelo
 * próprio domínio (/4z3k/). Carregar também o direto baixaria e rodaria uma
 * segunda cópia (196 KB) que não envia nada. Por isso ele só entra:
 *   1. quando não houve injeção (404, proxy desligado, integração desligada);
 *   2. quando houve injeção mas o Gateway falhou: erro ao baixar (evento
 *      error) ou, no load da página, nenhum contêiner iniciado. Nesse caso a
 *      lista google_tags_first_party é apagada antes: com ela, o gtag.js
 *      direto espera pelo Gateway e não mede nada.
 * Nunca entram os dois: o direto só carrega depois de o Gateway falhar.
 */
const GTAG = `<!-- Google tag (gtag.js) -->
<script>
  window.dataLayer = window.dataLayer || [];

  function gtag() {
    dataLayer.push(arguments);
  }

  // Consent Mode v2 (proposta, docs/consentimento.md): negado até a pessoa
  // escolher no banner (assets/js/consent.js). Quem já escolheu tem a escolha
  // aplicada aqui, antes de qualquer config.
  (function () {
    var state = 'denied';
    try {
      var saved = JSON.parse(localStorage.getItem('tr_consent') || 'null');
      if (saved && saved.v === 1 && Date.now() - saved.t < 31536000000 && saved.s === 'granted') state = 'granted';
    } catch (e) {}
    window.trConsentState = state;
    gtag('consent', 'default', {
      ad_storage: state,
      ad_user_data: state,
      ad_personalization: state,
      analytics_storage: state
    });
    gtag('set', 'ads_data_redaction', true);
    gtag('set', 'url_passthrough', true);
  })();

  gtag('js', new Date());

  gtag('config', 'GT-5DFB7B74');
  gtag('config', 'AW-18025240124');

  // Reserva do Google Tag Gateway: ver tools/build.js (constante GTAG).
  (function (w, d) {
    var directLoaded = false;
    function loadDirectTag() {
      if (directLoaded) return;
      directLoaded = true;
      var s = d.createElement('script');
      s.async = true;
      s.src = 'https://www.googletagmanager.com/gtag/js?id=GT-5DFB7B74';
      d.head.appendChild(s);
    }
    function gatewayFailed() {
      delete w.google_tags_first_party;
      loadDirectTag();
    }
    var gateway = null;
    for (var el = d.currentScript; el; el = el.previousElementSibling) {
      if (el.tagName === 'SCRIPT' && el.src && el.src.indexOf(location.origin + '/') === 0) {
        gateway = el;
        break;
      }
    }
    if (!w.google_tags_first_party || !gateway) {
      loadDirectTag();
      return;
    }
    gateway.addEventListener('error', gatewayFailed);
    w.addEventListener('load', function () {
      if (!w.google_tag_manager) gatewayFailed();
    });
  })(window, document);
</script>
<!-- Microsoft Clarity -->
<script type="text/javascript">
  // Proposta (docs/consentimento.md): o Clarity só carrega com o aceite. Mesmo
  // com consentv2 negado, a tag dele grava cookies da Microsoft (clarity.ms e
  // bing.com); por isso ele espera a escolha. consent.js chama trLoadClarity
  // quando a pessoa aceita.
  window.trLoadClarity = function () {
    if (window.trClarityLoaded) return;
    window.trClarityLoaded = true;
    (function(c, l, a, r, i, t, y) {
      c[a] = c[a] || function() { (c[a].q = c[a].q || []).push(arguments); };
      t = l.createElement(r); t.async = 1; t.src = "https://www.clarity.ms/tag/" + i;
      y = l.getElementsByTagName(r)[0]; y.parentNode.insertBefore(t, y);
    })(window, document, "clarity", "script", "yu0wghx01v");
    window.clarity("consentv2", { ad_Storage: "granted", analytics_Storage: "granted" });
  };
  if (window.trConsentState === "granted") window.trLoadClarity();
</script>`;

/*
 * CSS e fontes da primeira tela, iguais em todas as páginas (index.html e a
 * política de privacidade repetem estas linhas à mão, com caminho relativo).
 *
 * As duas fontes latinas normais são as únicas que a primeira tela usa (corpo
 * em Work Sans, H1 em Fraunces). Sem o preload o navegador só as descobria
 * depois de baixar e ler o CSS: HTML → CSS → fonte era a cadeia crítica de
 * ~890 ms apontada pelo PageSpeed. O itálico e o latin-ext ficam de fora: só
 * são baixados quando a página tem um trecho que os usa.
 * O crossorigin é obrigatório: fonte é sempre pedida em modo CORS, e um
 * preload sem ele não é reaproveitado (a fonte seria baixada duas vezes).
 * O nome com hash de cada arquivo é posto por versionAssets(), no fim do build.
 */
const FONT_PRELOADS = ["assets/fonts/work-sans-latin.woff2", "assets/fonts/fraunces-latin.woff2"];
const HEAD_ASSETS = [
  `<link rel="stylesheet" href="/assets/css/style.min.css">`,
  ...FONT_PRELOADS.map((f) => `<link rel="preload" href="/${f}" as="font" type="font/woff2" crossorigin>`)
].join("\n");

const header = () => `<header class="site-header" id="topo">
  <div class="container header-inner">
    <a href="/" class="brand">
      ${picture("assets/img/logo-mark.png", "Terezinha Ramos Massoterapeuta", 'class="brand-logo"', SIZES.brand)}
    </a>

    <nav class="main-nav" id="mainNav" aria-label="Menu principal">
      <a href="/#servicos">Serviços</a>
      <a href="/#avaliacoes">Avaliações</a>
      <a href="/#sobre">Sobre</a>
      <a href="/#consultorio">Consultório</a>
      <a href="/#localizacao">Localização</a>
      <a href="${wa(WA_DEFAULT)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-small nav-cta">
        ${WA_ICON}
        <span>Agendar</span>
      </a>
    </nav>

    <button class="nav-toggle" id="navToggle" aria-label="Abrir menu" aria-expanded="false" aria-controls="mainNav">
      <span></span><span></span><span></span>
    </button>
  </div>
</header>`;

/** Lista de serviços usada no rodapé de todas as páginas. */
const footerServices = (currentSlug) =>
  SERVICES.map((s) => {
    const current = s.slug === currentSlug ? ' aria-current="page"' : "";
    return `      <a href="/${s.slug}/"${current}>${esc(s.shortName)}</a>`;
  }).join("\n");

const footer = (currentSlug) => `<footer class="site-footer">
  <div class="container footer-inner">
    <div class="footer-brand">
      ${picture("assets/img/logo-mark.png", "Terezinha Ramos Massoterapeuta", 'class="footer-logo"', SIZES.footer)}
      <p>Massoterapia com técnica, presença e cuidado.</p>
    </div>
    <nav class="footer-nav" aria-label="Navegação do rodapé">
      <p class="footer-title">Navegação</p>
      <a href="/#servicos">Serviços</a>
      <a href="/#avaliacoes">Avaliações</a>
      <a href="/#sobre">Sobre</a>
      <a href="/#galeria">Galeria</a>
      <a href="/#consultorio">Consultório</a>
      <a href="/#localizacao">Localização</a>
      <a href="/agendar/">Agendar</a>
    </nav>
    <nav class="footer-nav footer-services" aria-label="Massagens">
      <p class="footer-title">Massagens</p>
<!-- footer-services:start -->
${footerServices(currentSlug)}
<!-- footer-services:end -->
    </nav>
    <div class="footer-contact">
      <p class="footer-title">Contato</p>
      <a href="${wa(WA_DEFAULT)}" target="_blank" rel="noopener">WhatsApp ${SITE.phoneLabel}</a>
      <a href="${SITE.instagram}" target="_blank" rel="noopener">Instagram ${SITE.instagramHandle}</a>
      <address>${SITE.street} — ${SITE.district}, ${SITE.city} - ${SITE.state}</address>
      <p class="footer-hours">${SITE.hours.map((h) => `${esc(h.label)}, ${esc(h.time)}`).join("<br>")}</p>
    </div>
  </div>
  <div class="container footer-bottom">
    <p>&copy; <span id="year"></span> Terezinha Ramos Massoterapeuta. Todos os direitos reservados. · <a href="/politica-de-privacidade/">Política de privacidade</a> · <a href="/politica-de-privacidade/#cookies" data-consent-open>Preferências de cookies</a></p>
  </div>
</footer>

<a href="${wa(WA_DEFAULT)}" target="_blank" rel="noopener" class="whatsapp-float" id="whatsappFloat" aria-label="Agendar no WhatsApp">
  ${WA_ICON}
</a>

<script src="/assets/js/consent.js"></script>
<script src="/assets/js/script.js"></script>`;

/* ========================================================================== */
/* Dados estruturados                                                          */
/* ========================================================================== */

/* Faixa de preço da sessão avulsa, da técnica mais barata ao protocolo mais
   caro — os mesmos valores publicados nas páginas, nada estimado. */
const singlePrices = [...SERVICES, ...SPECIALS].map((s) => s.price.single);
const PRICE_RANGE = `R$ ${Math.min(...singlePrices)}-${Math.max(...singlePrices)}`;

const business = {
  "@type": "HealthAndBeautyBusiness",
  "@id": `${SITE.url}/#business`,
  name: SITE.name,
  url: `${SITE.url}/`,
  image: `${SITE.url}/assets/img/og-image.jpg`,
  logo: `${SITE.url}/assets/img/logo-mark.png`,
  telephone: SITE.phone,
  priceRange: PRICE_RANGE,
  address: {
    "@type": "PostalAddress",
    streetAddress: SITE.street,
    addressLocality: SITE.city,
    addressRegion: SITE.state,
    postalCode: SITE.zip,
    addressCountry: "BR"
  },
  geo: { "@type": "GeoCoordinates", ...SITE.geo },
  hasMap: SITE.googleMaps,
  areaServed: { "@type": "City", name: SITE.city },
  sameAs: [SITE.googleProfile, SITE.instagram],
  openingHoursSpecification: SITE.hours.map((h) => ({
    "@type": "OpeningHoursSpecification",
    dayOfWeek: h.days,
    opens: h.opens,
    closes: h.closes
  }))
};

/** Horário de atendimento, na mesma marcação em todas as páginas. */
const hoursList = () => `<ul class="hours-list">
${SITE.hours
  .map(
    (h) =>
      `          <li><span class="hours-day">${esc(h.label)}</span><span class="hours-time">${esc(h.time)}</span></li>`
  )
  .join("\n")}
        </ul>`;

/* Versão curta, para a linha de confiança do hero: é a primeira tela que quem
   vem do anúncio vê, e "estão abertos agora?" é a dúvida que decide se a pessoa
   manda mensagem ou volta para a busca. */
const hoursInline = () => SITE.hours.map((h) => esc(h.short)).join(" · ");

/* ========================================================================== */
/* Preços                                                                      */
/* ========================================================================== */

/** "1290" -> "R$ 1.290". Separador de milhar como se escreve em português. */
const brl = (value) => `R$ ${value.toLocaleString("pt-BR")}`;

/** Quanto o pacote economiza em relação a comprar as sessões avulsas. */
const savings = (price, sessions) => price.single * sessions - price["pack" + sessions];

/**
 * Cartão de valores: duração, sessão avulsa e os dois pacotes.
 *
 * O site inteiro dizia "valores sob consulta" e mandava a pessoa perguntar no
 * WhatsApp. Em busca paga isso é o filtro mais caro que existe: boa parte de
 * quem clica quer saber quanto custa antes de puxar conversa, não encontra e
 * volta para o anúncio seguinte. Com o preço na página, quem chama já chama
 * decidido.
 */
function priceCard(price, waHref, serviceName) {
  const packs = [4, 8]
    .map(
      (n) => `            <li>
              <span class="pack-label">Pacote ${n} sessões</span>
              <span class="pack-value">${brl(price["pack" + n])} <small>economia de ${brl(savings(price, n))}</small></span>
            </li>`
    )
    .join("\n");

  return `<div class="price-card">
          <p class="price-duration">Sessão de ${esc(price.duration)}</p>
          <p class="price-single"><span class="price-value">${brl(price.single)}</span> <span class="price-unit">avulsa</span></p>
          <ul class="price-packs">
${packs}
          </ul>
          <a href="${waHref}" target="_blank" rel="noopener" class="btn btn-whatsapp price-cta" data-service="${esc(serviceName)}" data-price="${price.single}">
            ${WA_ICON}
            <span>Agendar no WhatsApp</span>
          </a>
        </div>`;
}

/** Offers do schema.org — os mesmos números que aparecem na página. */
function priceOffers(price, url) {
  const offer = (name, value) => ({
    "@type": "Offer",
    name: name,
    price: value.toFixed(2),
    priceCurrency: "BRL",
    availability: "https://schema.org/InStock",
    url: url
  });
  return [
    offer("Sessão avulsa", price.single),
    offer("Pacote 4 sessões", price.pack4),
    offer("Pacote 8 sessões", price.pack8)
  ];
}

function serviceJsonLd(service) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      business,
      {
        "@type": "Service",
        name: service.name,
        serviceType: service.name,
        description: service.description,
        url: `${SITE.url}/${service.slug}/`,
        image: `${SITE.url}/${service.image}`,
        provider: { "@id": `${SITE.url}/#business` },
        areaServed: { "@type": "City", name: SITE.city },
        offers: priceOffers(service.price, `${SITE.url}/${service.slug}/`)
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Início", item: `${SITE.url}/` },
          {
            "@type": "ListItem",
            position: 2,
            name: "Serviços",
            item: `${SITE.url}/#servicos`
          },
          {
            "@type": "ListItem",
            position: 3,
            name: service.name,
            item: `${SITE.url}/${service.slug}/`
          }
        ]
      },
      {
        "@type": "FAQPage",
        mainEntity: service.faq.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: plain(item.a) }
        }))
      }
    ]
  };
}

function homeJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      /* WebSite na home é de onde o Google tira o nome do site que aparece
         acima do título nos resultados (em vez do domínio). */
      {
        "@type": "WebSite",
        "@id": `${SITE.url}/#website`,
        url: `${SITE.url}/`,
        name: SITE.name,
        alternateName: "Terezinha Ramos",
        inLanguage: "pt-BR",
        publisher: { "@id": `${SITE.url}/#business` }
      },
      Object.assign({}, business, {
        hasOfferCatalog: {
          "@type": "OfferCatalog",
          name: "Serviços de massoterapia",
          itemListElement: SERVICES.map((s) => ({
            "@type": "Offer",
            price: s.price.single.toFixed(2),
            priceCurrency: "BRL",
            itemOffered: {
              "@type": "Service",
              name: s.name,
              url: `${SITE.url}/${s.slug}/`
            }
          }))
        }
      })
    ]
  };
}

const jsonLdTag = (data) =>
  `<script type="application/ld+json">\n${JSON.stringify(data, null, 2)}\n</script>`;

/* ========================================================================== */
/* Página de serviço                                                           */
/* ========================================================================== */

/* As técnicas mais próximas primeiro (o `related` de services.js), depois as
   demais: quem lê sobre drenagem linfática vê a pós-operatória e a modeladora
   antes do Reiki. Todas continuam listadas, para nenhuma página ficar sem link. */
function relatedCards(service) {
  const rank = (s) => {
    const i = (service.related || []).indexOf(s.slug);
    return i === -1 ? Infinity : i;
  };
  return SERVICES.filter((s) => s.slug !== service.slug)
    .map((s, order) => ({ s, order }))
    .sort((a, b) => rank(a.s) - rank(b.s) || a.order - b.order)
    .map(({ s }) => s)
    .map(
      (s) => `        <a class="related-card" href="/${s.slug}/">
          <span class="related-name">${esc(s.name)}</span>
          <span class="related-text">${esc(s.cardText)}</span>
        </a>`
    )
    .join("\n");
}

function servicePage(service) {
  const url = `${SITE.url}/${service.slug}/`;
  const waHref = wa(service.waMessage);

  /* A foto do hero é o maior elemento da primeira tela (o LCP). Pré-carregá-la
     tira uma ida ao servidor do caminho crítico — o navegador não precisa
     esperar o CSS para descobrir que vai precisar dela. */
  const preload = heroPreload(service.image);

  const noteBlock = service.note
    ? `\n        <p class="note-box">${esc(service.note)}</p>`
    : "";

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
${GTAG}

<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">

<title>${esc(service.title)}</title>
<meta name="description" content="${esc(service.description)}">
<link rel="canonical" href="${url}">

<meta property="og:type" content="website">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(service.title)}">
<meta property="og:description" content="${esc(service.description)}">
<meta property="og:image" content="${SITE.url}/${service.image}">
<meta property="og:locale" content="pt_BR">
<meta property="og:site_name" content="${esc(SITE.name)}">
<meta name="twitter:card" content="summary_large_image">

<link rel="icon" type="image/png" sizes="32x32" href="/assets/img/favicon-32.png">
<link rel="icon" type="image/png" sizes="192x192" href="/assets/img/favicon-192.png">
<link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="#1b1a17">

${HEAD_ASSETS}
<noscript><style>.reveal{opacity:1!important;transform:none!important}</style></noscript>

${preload}

${jsonLdTag(serviceJsonLd(service))}
</head>
<body data-service="${esc(service.name)}" data-price="${service.price.single}">

<a class="skip-link" href="#inicio">Pular para o conteúdo</a>

${header()}

<main id="inicio">

  <!-- HERO -->
  <section class="hero hero-service">
    <div class="hero-text">
      <p class="eyebrow">Massoterapia em ${SITE.city}</p>
      <h1>${esc(service.h1)}</h1>
      <p class="hero-sub">${esc(service.heroSub)}</p>
      <p class="hero-price">Sessão de ${esc(service.price.duration)} · <strong>${brl(service.price.single)}</strong><span class="hero-price-extra"> · pacotes com desconto</span></p>
      <div class="hero-actions">
        <a href="${waHref}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-large" data-service="${esc(service.name)}">
          ${WA_ICON}
          <span>Agendar no WhatsApp</span>
        </a>
        <a href="#detalhes" class="hero-secondary">Ver como funciona</a>
      </div>
      <ul class="hero-trust">
        <li class="trust-rating">
          <span class="trust-score">5,0</span>
          <span class="trust-stars" aria-hidden="true">★★★★★</span>
          <span class="trust-count">em 28 avaliações no Google</span>
        </li>
        <li class="trust-since">Clientes desde 2009</li>
        <li class="trust-hours">${hoursInline()}</li>
      </ul>
    </div>
    <div class="hero-image">
      ${picture(service.image, service.imageAlt, 'loading="eager" fetchpriority="high"', SIZES.hero)}
    </div>
  </section>

  <nav class="breadcrumb" aria-label="Você está em">
    <div class="container">
      <a href="/">Início</a>
      <span aria-hidden="true">›</span>
      <a href="/#servicos">Serviços</a>
      <span aria-hidden="true">›</span>
      <span aria-current="page">${esc(service.name)}</span>
    </div>
  </nav>

  <!-- SOBRE A TÉCNICA -->
  <section class="section" id="detalhes">
    <div class="container info-grid">
      <div class="reveal">
        <p class="eyebrow">A técnica</p>
        <h2>${esc(service.name)}</h2>
${service.intro.map((p) => `        <p>${linkify(p)}</p>`).join("\n")}
        <a href="${waHref}" target="_blank" rel="noopener" class="btn btn-dark" data-service="${esc(service.name)}">Tirar dúvidas no WhatsApp</a>
      </div>
      <div class="info-aside reveal">
        ${priceCard(service.price, waHref, service.name)}
        <h3>Indicada para</h3>
        <ul class="check-list">
${service.indications.map((i) => `          <li>${esc(i)}</li>`).join("\n")}
        </ul>
        <p class="info-note">Não tem certeza se é a técnica ideal? A Terezinha ajuda a escolher no primeiro contato.</p>
      </div>
    </div>
  </section>

  <!-- BENEFÍCIOS -->
  <section class="section section-alt">
    <div class="container">
      <div class="section-head reveal">
        <p class="eyebrow">Benefícios</p>
        <h2>O que essa sessão faz por você</h2>
      </div>
      <div class="benefit-grid cols-3">
${service.benefits
  .map(
    (b) => `        <div class="benefit-card reveal">
          <h3>${esc(b.title)}</h3>
          <p>${esc(b.text)}</p>
        </div>`
  )
  .join("\n")}
      </div>
    </div>
  </section>

  <!-- COMO É A SESSÃO -->
  <section class="section">
    <div class="container">
      <div class="section-head reveal">
        <p class="eyebrow">Como funciona</p>
        <h2>Como é a sessão</h2>
      </div>
      <ol class="steps steps-stack">
${service.session
  .map(
    (s, i) => `        <li class="reveal">
          <span class="step-number">${i + 1}</span>
          <div>
            <h3>${esc(s.title)}</h3>
            <p>${esc(s.text)}</p>
          </div>
        </li>`
  )
  .join("\n")}
      </ol>${noteBlock}
    </div>
  </section>

  <!-- DEPOIMENTO -->
  <section class="section section-alt">
    <div class="container">
      <div class="section-head reveal">
        <svg class="google-mark" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.8 2.5 30.3 0 24 0 14.6 0 6.4 5.4 2.5 13.2l7.8 6C12.2 13 17.6 9.5 24 9.5Z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.6c-.5 3-2.2 5.5-4.7 7.2l7.3 5.6c4.2-3.9 6.7-9.7 6.7-17.3Z"/><path fill="#FBBC05" d="M10.3 19.2A14.5 14.5 0 0 0 9.5 24c0 1.7.3 3.3.8 4.8l-7.8 6A24 24 0 0 1 0 24c0-3.9.9-7.5 2.5-10.8l7.8 6Z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.3-5.6c-2 1.4-4.7 2.3-8.6 2.3-6.4 0-11.8-3.5-13.7-8.7l-7.8 6C6.4 42.6 14.6 48 24 48Z"/></svg>
        <p class="eyebrow">5,0 ★★★★★ · 28 avaliações no Google</p>
        <h2>Quem já foi atendido, recomenda</h2>
      </div>
      <article class="review-card review-single reveal">
        <div class="review-stars">★★★★★</div>
        <p>“${esc(service.review.quote)}”</p>
        <div class="review-author"><span class="review-avatar" style="background:${service.review.color}">${service.review.initial}</span> ${esc(service.review.author)}</div>
      </article>
      <p class="service-note reveal"><a href="https://share.google/sohlg0fapp4EK8zgD" target="_blank" rel="noopener">Ver todas as avaliações no Google →</a></p>
    </div>
  </section>

  <!-- PERGUNTAS FREQUENTES -->
  <section class="section">
    <div class="container">
      <div class="section-head reveal">
        <p class="eyebrow">Dúvidas</p>
        <h2>Perguntas frequentes</h2>
      </div>
      <div class="faq-list reveal">
${service.faq
  .map(
    (item, i) => `        <details class="faq-item"${i === 0 ? " open" : ""}>
          <summary>${esc(item.q)}</summary>
          <p>${linkify(item.a)}</p>
        </details>`
  )
  .join("\n")}
      </div>
    </div>
  </section>

  <!-- OUTRAS TÉCNICAS -->
  <section class="section section-alt" id="outras-tecnicas">
    <div class="container">
      <div class="section-head reveal">
        <p class="eyebrow">Outras técnicas</p>
        <h2>Conheça os demais atendimentos</h2>
      </div>
      <div class="related-grid reveal">
${relatedCards(service)}
      </div>
    </div>
  </section>

  <!-- LOCALIZAÇÃO -->
  <section class="section">
    <div class="container location-strip reveal">
      <div>
        <p class="eyebrow">Onde é o atendimento</p>
        <h2>Consultório no ${SITE.district}</h2>
        <address>
          ${SITE.street}<br>
          ${SITE.district}, ${SITE.city} - ${SITE.state}<br>
          CEP ${SITE.zip}
        </address>
        <p class="hours-title">Horário de atendimento</p>
        ${hoursList()}
      </div>
      <div class="location-actions">
        <a href="https://www.google.com/maps/dir/?api=1&amp;destination=${encodeURIComponent(
          `${SITE.street.replace("/306", "")}, ${SITE.district}, ${SITE.city} - ${SITE.state}, ${SITE.zip}`
        )}" target="_blank" rel="noopener" class="btn btn-dark">Como chegar</a>
        <a href="${waHref}" target="_blank" rel="noopener" class="btn btn-whatsapp" data-service="${esc(service.name)}">
          ${WA_ICON}
          <span>Chamar no WhatsApp</span>
        </a>
        <a href="/#localizacao" class="btn btn-outline">Ver no mapa</a>
      </div>
    </div>
  </section>

  <!-- CTA FINAL -->
  <section class="cta-final">
    <div class="container reveal">
      <h2>Vamos agendar a sua sessão?</h2>
      <p>Chame a Terezinha no WhatsApp, conte como você está se sentindo e combinem juntos o melhor horário.</p>
      <a href="${waHref}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-large" data-service="${esc(service.name)}">
        ${WA_ICON}
        <span>Agendar ${esc(service.shortName)}</span>
      </a>
    </div>
  </section>

</main>

${footer(service.slug)}
</body>
</html>
`;
}

/* ========================================================================== */
/* Página de agendamento (/agendar/)                                           */
/* ========================================================================== */

/**
 * Página curta de agendamento, usada como destino dos anúncios e do sitelink
 * "Agendar pelo WhatsApp".
 *
 * Por que ela existe: o sitelink apontava direto para o link wa.me. O Google
 * reprovou por "Destino não correspondente" — o domínio do anúncio
 * (terezinharamos.com.br) não batia com o domínio onde a pessoa terminava
 * (wa.me/whatsapp.com). A regra vale para qualquer destino fora do domínio
 * anunciado, inclusive redirecionamento automático. Aqui o clique cai numa
 * página do próprio site e é a pessoa que decide abrir o WhatsApp — sem
 * redirect automático, que cairia na mesma política.
 *
 * Por isso também a página tem conteúdo próprio (como funciona, técnicas,
 * endereço, horário, dúvidas): uma página só com um botão é "conteúdo pouco
 * original" para a política de experiência da página de destino e derruba o
 * Índice de qualidade.
 */
const SCHEDULING = {
  slug: "agendar",
  title: "Agendar sessão de massagem em Porto Alegre | Terezinha Ramos",
  description:
    "Agende sua sessão de massoterapia no Menino Deus, Porto Alegre. Chame a Terezinha no WhatsApp e combine a técnica e o melhor horário.",
  image: "assets/img/portrait-smile.jpg",
  imageAlt: "Terezinha Ramos, massoterapeuta em Porto Alegre",
  sitelink: {
    text: "Agendar pelo WhatsApp",
    desc1: "Atendimento rápido",
    desc2: "Clique e agende"
  }
};

const SCHEDULING_NAME = "Agendamento";

/* Mesmas perguntas na página e no JSON-LD: o texto visível e o dado estruturado
   não podem divergir, é o que a política de dados estruturados exige. */
function schedulingFaq() {
  return [
    {
      q: "Preciso agendar com antecedência?",
      a: "A agenda é combinada por mensagem. Quanto antes você chamar, mais opções de horário encontra — principalmente no fim da tarde e aos sábados."
    },
    {
      q: "Quanto custa a sessão?",
      /* Sem "a partir de": o menor valor é o da Reflexologia (40 min) e criava
         uma expectativa errada para quem procura as sessões de 60 min. */
      a: "Depende da técnica. A duração e o valor da sessão avulsa de cada uma estão na lista desta página e na página da técnica. Há pacotes de 4 e 8 sessões com desconto."
    },
    {
      q: "Não sei qual massagem escolher. Tem problema?",
      a: "Nenhum. Descreva o que está sentindo no primeiro contato: a escolha da técnica é feita junto com a Terezinha."
    }
  ];
}

function schedulingJsonLd() {
  const url = `${SITE.url}/${SCHEDULING.slug}/`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      business,
      {
        "@type": "WebPage",
        "@id": url,
        url: url,
        name: SCHEDULING.title,
        description: SCHEDULING.description,
        isPartOf: { "@id": `${SITE.url}/#business` },
        about: { "@id": `${SITE.url}/#business` }
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Início", item: `${SITE.url}/` },
          { "@type": "ListItem", position: 2, name: "Agendar", item: url }
        ]
      },
      {
        "@type": "FAQPage",
        mainEntity: schedulingFaq().map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a }
        }))
      }
    ]
  };
}

/** Cards das técnicas, para a pessoa já dizer o que procura ao chamar. */
function schedulingServiceCards() {
  return SERVICES.map(
    (s) => `        <a class="related-card" href="/${s.slug}/">
          <span class="related-name">${esc(s.name)}</span>
          <span class="related-text">${esc(s.price.duration)} · ${brl(s.price.single)} a sessão avulsa</span>
        </a>`
  ).join("\n");
}

function schedulingPage() {
  const url = `${SITE.url}/${SCHEDULING.slug}/`;
  const waHref = wa(WA_DEFAULT);
  const steps = [
    {
      title: "Você chama no WhatsApp",
      text: "O botão abre uma conversa com a mensagem já escrita. Conte como você está se sentindo ou o que procura."
    },
    {
      title: "Combinam técnica e horário",
      text: "A Terezinha responde pessoalmente, ajuda a escolher a técnica mais indicada e mostra os horários livres."
    },
    {
      title: "Sessão confirmada",
      text: "Confirmado o horário, é só chegar no consultório do Menino Deus. Sessão individual, sem pressa."
    }
  ];

  const faq = schedulingFaq();

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
${GTAG}

<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">

<title>${esc(SCHEDULING.title)}</title>
<meta name="description" content="${esc(SCHEDULING.description)}">
<link rel="canonical" href="${url}">

<meta property="og:type" content="website">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(SCHEDULING.title)}">
<meta property="og:description" content="${esc(SCHEDULING.description)}">
<meta property="og:image" content="${SITE.url}/${SCHEDULING.image}">
<meta property="og:locale" content="pt_BR">
<meta property="og:site_name" content="${esc(SITE.name)}">
<meta name="twitter:card" content="summary_large_image">

<link rel="icon" type="image/png" sizes="32x32" href="/assets/img/favicon-32.png">
<link rel="icon" type="image/png" sizes="192x192" href="/assets/img/favicon-192.png">
<link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="#1b1a17">

${HEAD_ASSETS}
<noscript><style>.reveal{opacity:1!important;transform:none!important}</style></noscript>

${heroPreload(SCHEDULING.image)}

${jsonLdTag(schedulingJsonLd())}
</head>
<body data-service="${SCHEDULING_NAME}">

<a class="skip-link" href="#inicio">Pular para o conteúdo</a>

${header()}

<main id="inicio">

  <!-- HERO -->
  <section class="hero hero-service">
    <div class="hero-text">
      <p class="eyebrow">Massoterapia em ${SITE.city}</p>
      <h1>Agendar sua sessão de massagem</h1>
      <p class="hero-sub">Atendimento individual no Menino Deus, com hora marcada. Chame a Terezinha no WhatsApp e combinem a técnica e o melhor horário.</p>
      <div class="hero-actions">
        <a href="${waHref}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-large" data-service="${SCHEDULING_NAME}">
          ${WA_ICON}
          <span>Agendar no WhatsApp</span>
        </a>
        <a href="#tecnicas" class="hero-secondary">Ver as técnicas</a>
      </div>
      <ul class="hero-trust">
        <li class="trust-rating">
          <span class="trust-score">5,0</span>
          <span class="trust-stars" aria-hidden="true">★★★★★</span>
          <span class="trust-count">em 28 avaliações no Google</span>
        </li>
        <li>Clientes desde 2009</li>
        <li class="trust-hours">${hoursInline()}</li>
      </ul>
    </div>
    <div class="hero-image">
      ${picture(SCHEDULING.image, SCHEDULING.imageAlt, 'loading="eager" fetchpriority="high"', SIZES.hero)}
    </div>
  </section>

  <nav class="breadcrumb" aria-label="Você está em">
    <div class="container">
      <a href="/">Início</a>
      <span aria-hidden="true">›</span>
      <span aria-current="page">Agendar</span>
    </div>
  </nav>

  <!-- COMO AGENDAR -->
  <section class="section" id="como-agendar">
    <div class="container">
      <div class="section-head reveal">
        <p class="eyebrow">Como funciona</p>
        <h2>Três passos até a sua sessão</h2>
      </div>
      <ol class="steps steps-stack">
${steps
  .map(
    (s, i) => `        <li class="reveal">
          <span class="step-number">${i + 1}</span>
          <div>
            <h3>${esc(s.title)}</h3>
            <p>${esc(s.text)}</p>
          </div>
        </li>`
  )
  .join("\n")}
      </ol>
      <p class="note-box">Quem atende é a própria Terezinha, entre um atendimento e outro. Se a resposta demorar alguns minutos, é porque ela está com uma cliente na maca.</p>
    </div>
  </section>

  <!-- TÉCNICAS -->
  <section class="section section-alt" id="tecnicas">
    <div class="container">
      <div class="section-head reveal">
        <p class="eyebrow">O que você pode agendar</p>
        <h2>Escolha a técnica (ou decida junto no contato)</h2>
      </div>
      <div class="related-grid reveal">
${schedulingServiceCards()}
      </div>
      <p class="service-note reveal">Pacotes de 4 e 8 sessões têm desconto — os valores estão na página de cada técnica.</p>
    </div>
  </section>

  <!-- ONDE E QUANDO -->
  <section class="section">
    <div class="container location-strip reveal">
      <div>
        <p class="eyebrow">Onde é o atendimento</p>
        <h2>Consultório no ${SITE.district}</h2>
        <address>
          ${SITE.street}<br>
          ${SITE.district}, ${SITE.city} - ${SITE.state}<br>
          CEP ${SITE.zip}
        </address>
        <p class="hours-title">Horário de atendimento</p>
        ${hoursList()}
      </div>
      <div class="location-actions">
        <a href="https://www.google.com/maps/dir/?api=1&amp;destination=${encodeURIComponent(
          `${SITE.street.replace("/306", "")}, ${SITE.district}, ${SITE.city} - ${SITE.state}, ${SITE.zip}`
        )}" target="_blank" rel="noopener" class="btn btn-dark">Como chegar</a>
        <a href="${waHref}" target="_blank" rel="noopener" class="btn btn-whatsapp" data-service="${SCHEDULING_NAME}">
          ${WA_ICON}
          <span>WhatsApp</span>
        </a>
        <a href="/#localizacao" class="btn btn-outline">Ver no mapa</a>
      </div>
    </div>
  </section>

  <!-- DÚVIDAS -->
  <section class="section section-alt">
    <div class="container">
      <div class="section-head reveal">
        <p class="eyebrow">Dúvidas</p>
        <h2>Antes de agendar</h2>
      </div>
      <div class="faq-list reveal">
${faq
  .map(
    (item, i) => `        <details class="faq-item"${i === 0 ? " open" : ""}>
          <summary>${esc(item.q)}</summary>
          <p>${esc(item.a)}</p>
        </details>`
  )
  .join("\n")}
      </div>
    </div>
  </section>

  <!-- CTA FINAL -->
  <section class="cta-final">
    <div class="container reveal">
      <h2>Vamos agendar a sua sessão?</h2>
      <p>Chame a Terezinha no WhatsApp, conte como você está se sentindo e combinem juntos o melhor horário.</p>
      <a href="${waHref}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-large" data-service="${SCHEDULING_NAME}">
        ${WA_ICON}
        <span>Agendar no WhatsApp</span>
      </a>
    </div>
  </section>

</main>

${footer(null)}
</body>
</html>
`;
}

/* ========================================================================== */
/* Blocos injetados na home                                                    */
/* ========================================================================== */

function homeServiceCards() {
  return SERVICES.map(
    (s) => `        <article class="service-card reveal" id="${s.slug}">
          <h3><a href="/${s.slug}/">${esc(s.name)}</a></h3>
          <p class="card-price">${esc(s.price.duration)} · <strong>${brl(s.price.single)}</strong> a sessão</p>
          <p>${esc(s.cardText)}</p>
          <div class="service-actions">
            <a href="/${s.slug}/" class="service-cta">Ver detalhes →</a>
            <a href="${wa(s.waMessage)}" target="_blank" rel="noopener" class="service-wa" data-service="${esc(s.name)}" data-price="${s.price.single}">
              ${WA_ICON}
              <span>WhatsApp</span>
            </a>
          </div>
        </article>`
  ).join("\n\n");
}

/** Cards dos protocolos combinados, na seção própria da home. */
function homeSpecialCards() {
  return SPECIALS.map(
    (s) => `        <article class="special-card reveal">
          <h3>${esc(s.name)}</h3>
          <p>${esc(s.text)}</p>
          <p class="card-price">${esc(s.price.duration)} · <strong>${brl(s.price.single)}</strong> a sessão</p>
          <ul class="special-packs">
            <li>4 sessões <strong>${brl(s.price.pack4)}</strong></li>
            <li>8 sessões <strong>${brl(s.price.pack8)}</strong></li>
          </ul>
          <a href="${wa(s.waMessage)}" target="_blank" rel="noopener" class="btn btn-whatsapp btn-small" data-service="${esc(s.name)}" data-price="${s.price.single}">
            ${WA_ICON}
            <span>Tenho interesse</span>
          </a>
        </article>`
  ).join("\n\n");
}

/**
 * Substitui o conteúdo entre <!-- nome:start --> e <!-- nome:end -->.
 * Falha alto se o marcador não existir, para não gerar um arquivo pela metade.
 */
function injectBlock(source, name, content, file) {
  const start = `<!-- ${name}:start -->`;
  const end = `<!-- ${name}:end -->`;
  const pattern = new RegExp(
    `${start.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s\\S]*?${end.replace(
      /[.*+?^${}()|[\]\\]/g,
      "\\$&"
    )}`
  );
  if (!pattern.test(source)) {
    console.error(`Marcador "${name}" não encontrado em ${file}.`);
    process.exit(1);
  }
  // Replacer como função: numa string de substituição, "$&", "$$" e afins são
  // tratados como padrões e comeriam caracteres do conteúdo gerado.
  return source.replace(pattern, () => `${start}\n${content}\n${end}`);
}

/* ========================================================================== */
/* Sitemap, robots e documentação da campanha                                  */
/* ========================================================================== */

/** Data local de hoje no formato do sitemap (AAAA-MM-DD). */
const today = () => new Date().toLocaleDateString("sv-SE");

/**
 * O que conta como alteração da página para a busca: título, description,
 * o conteúdo de <main> e os dados estruturados. Cabeçalho, rodapé, CSS e
 * scripts de medição ficam de fora — mexer neles não muda a página para quem
 * pesquisa, e não pode mudar a data de todas as páginas de uma vez.
 */
function significantContent(html) {
  const pick = (re) => [...html.matchAll(re)].map((m) => m[1]).join("\n");
  return [
    pick(/<title>([\s\S]*?)<\/title>/g),
    pick(/<meta name="description" content="([^"]*)"/g),
    pick(/<main[^>]*>([\s\S]*?)<\/main>/g),
    pick(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)
  ]
    .join("\n")
    // O hash dos assets muda quando uma foto ou o CSS mudam, não o conteúdo.
    // A referência volta à forma de origem (assets/img/x.webp) antes do hash
    // da página, para o lastmod não mudar só porque um asset mudou.
    .replace(/\?v=[0-9a-f]+/g, "")
    .replace(/assets\/v\/([^"\s,]+?)\.[0-9a-f]{10}(\.[a-z0-9]+)/g, "assets/$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

/*
 * Data da última alteração relevante de cada página, para o <lastmod>.
 *
 * O Google só usa o lastmod quando ele é confiável. Por isso a data não é a
 * do build nem a do último commit do arquivo (que pode ter mexido só no
 * rodapé): tools/lastmod.json guarda, por página, um hash do conteúdo
 * relevante (significantContent) e a data em que ele mudou pela última vez.
 *   - hash igual: mantém a data registrada;
 *   - hash diferente (ou página nova): hoje, e o registro é atualizado.
 * Vale também para a home, editada à mão: o build lê o arquivo que está no
 * disco. Rode o build no mesmo dia da alteração, antes do commit.
 */
const LASTMOD_FILE = path.join(ROOT, "tools", "lastmod.json");

function readLastmod() {
  return fs.existsSync(LASTMOD_FILE) ? JSON.parse(fs.readFileSync(LASTMOD_FILE, "utf8")) : {};
}

function lastModified(relativeFile, loc, registry) {
  const html = fs.readFileSync(path.join(ROOT, relativeFile), "utf8");
  const hash = crypto.createHash("sha256").update(significantContent(html)).digest("hex").slice(0, 16);
  const known = registry[loc];
  if (known && known.hash === hash) return known.date;
  registry[loc] = { hash, date: today() };
  return registry[loc].date;
}

function sitemap() {
  const pages = [{ loc: `${SITE.url}/`, file: "index.html" }]
    .concat(SERVICES.map((s) => ({ loc: `${SITE.url}/${s.slug}/`, file: `${s.slug}/index.html` })))
    .concat([{ loc: `${SITE.url}/${SCHEDULING.slug}/`, file: `${SCHEDULING.slug}/index.html` }]);

  const registry = readLastmod();
  const entries = pages.map((p) => ({ ...p, lastmod: lastModified(p.file, p.loc, registry) }));

  /* Registro só com as páginas atuais, em ordem estável (diff limpo). */
  const ordered = Object.fromEntries(entries.map((e) => [e.loc, registry[e.loc]]));
  fs.writeFileSync(LASTMOD_FILE, JSON.stringify(ordered, null, 2) + "\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries
  .map(
    (p, i) => `  <url>
    <loc>${p.loc}</loc>
    <lastmod>${p.lastmod}</lastmod>
    <priority>${i === 0 ? "1.0" : "0.8"}</priority>
  </url>`
  )
  .join("\n")}
</urlset>
`;
}

const robots = () => `User-agent: *
Allow: /

Sitemap: ${SITE.url}/sitemap.xml
`;

function sitelinksDoc() {
  const sitelinks = [
    {
      sitelink: SCHEDULING.sitelink,
      url: `${SITE.url}/${SCHEDULING.slug}/`
    }
  ].concat(
    SERVICES.map((s) => ({ sitelink: s.sitelink, url: `${SITE.url}/${s.slug}/` }))
  );

  const rows = sitelinks
    .map(
      (s) =>
        `| ${s.sitelink.text} | ${s.sitelink.desc1} | ${s.sitelink.desc2} | \`${s.url}\` |`
    )
    .join("\n");

  return `# Sitelinks da campanha no Google Ads

Gerado por \`node tools/build.js\` a partir de \`tools/services.js\`. Não edite
este arquivo à mão: ajuste os dados na fonte e rode o build de novo.

Cada técnica de massagem tem uma página própria no site, com conteúdo específico
sobre ela. É para essas páginas que os sitelinks devem apontar — nunca todas para
a home. Isso melhora a experiência da página de destino (um dos componentes do
Índice de qualidade) e faz o clique cair direto no assunto que a pessoa procurou.

## Textos prontos

Limites do Google Ads: **texto do sitelink até 25 caracteres**, **cada linha de
descrição até 35 caracteres**. Os textos abaixo já respeitam esses limites — o
build falha se algum passar.

| Texto do sitelink | Descrição 1 | Descrição 2 | URL final |
| --- | --- | --- | --- |
${rows}

## O sitelink "Agendar pelo WhatsApp" (reprovação por destino não correspondente)

O sitelink de agendamento apontava direto para o link do WhatsApp
(\`wa.me/...\`) e foi reprovado com **"Destino não correspondente"**: o Google
compara o domínio do anúncio (\`${SITE.url.replace("https://", "")}\`) com o
domínio onde a pessoa termina depois do clique, e \`wa.me\` / \`whatsapp.com\`
é outro domínio. Não existe forma de contestar isso mantendo o link direto —
inclusive um redirecionamento automático do site para o WhatsApp cai na mesma
política.

A correção é o que este repositório passou a gerar: a página
\`${SITE.url}/${SCHEDULING.slug}/\`, no próprio domínio, com um botão em que a
pessoa clica para abrir a conversa. O destino do anúncio passa a ser o site; o
WhatsApp abre só depois de uma ação da pessoa.

Como aplicar no Google Ads:

1. **Recursos** → filtro **Sitelink** → abra o sitelink "Agendar pelo WhatsApp"
   (existe uma cópia no nível da conta e outra no nível da campanha; as duas
   precisam ser corrigidas).
2. Troque a **URL final** pelo endereço acima. Não preencha URL final para
   dispositivos móveis com o link do WhatsApp: o aviso citava justamente o URL
   final para celular apontando para outro domínio — se houver um cadastrado,
   apague ou use a mesma URL do site.
3. Salve. A revisão costuma sair em até um dia útil; o status volta para
   "Qualificada" sozinho, sem precisar contestar.

A segunda reprovação do mesmo recurso, **"Conteúdo inadequado"**, costuma cair
junto quando o destino é corrigido — ela vem do mesmo par texto+destino que o
sistema não conseguiu verificar. Se persistir depois da nova revisão, aí sim
vale **Contestar**, explicando que se trata de massoterapia (terapia manual e
bem-estar), com atendimento em consultório e conteúdo profissional na página de
destino.

A página de agendamento tem conteúdo próprio de propósito (como funciona, as
técnicas com preço, endereço, horário e dúvidas). Uma página só com um botão
seria classificada como conteúdo de pouco valor pela política de experiência da
página de destino e derrubaria o Índice de qualidade.

## Como cadastrar

1. Google Ads → **Recursos** → botão **+** → **Sitelink**.
2. Escolha o nível: **campanha** (recomendado, para a campanha de massoterapia)
   ou grupo de anúncios, se quiser sitelinks diferentes por técnica.
3. Preencha texto, as duas descrições e a URL final de cada linha da tabela.
4. Cadastre **no mínimo 4 sitelinks** — o Google só exibe a extensão a partir
   de 2, e com 4 ou mais ele tem margem para testar combinações.
5. Deixe o Google escolher quais mostrar; não é preciso definir programação.

Para importar em massa, use \`docs/google-ads-sitelinks.csv\` no Google Ads
Editor (Conta → Importar → Do arquivo). Se a sua interface estiver em português,
pode ser necessário renomear os cabeçalhos das colunas para os equivalentes
traduzidos.

## Sugestão de quais usar

Os sitelinks aparecem em número limitado (normalmente de 2 a 6). Vale começar
pelos serviços de maior procura e intenção de compra:

1. Agendar pelo WhatsApp
2. Massagem Relaxante
3. Massagem Terapêutica
4. Drenagem Linfática
5. Drenagem Pós-Operatória

E rodar os demais em teste depois de acumular dados de cliques.

## Medição

Todas as páginas carregam o mesmo Google tag (\`AW-18025240124\` e
\`GT-5DFB7B74\`) da home, e o clique em qualquer botão de WhatsApp dispara:

- o evento \`whatsapp_click\` (com \`service\`, \`link_url\` e \`link_text\`), útil
  para ver no GA4 qual técnica gera mais contato;
- a conversão \`Contato - whats\` do Google Ads.

Como cada técnica tem URL própria, dá para separar o desempenho por página em
Relatórios → Página de destino.

## Âncoras (alternativa)

Se em algum momento fizer sentido apontar um sitelink para um trecho da home em
vez de uma página inteira, cada card da seção de serviços tem \`id\` próprio —
por exemplo \`${SITE.url}/#massagem-relaxante\`. As páginas dedicadas continuam
sendo a melhor opção para anúncios.
`;
}

function sitelinksCsv() {
  const header = "Sitelink text,Description line 1,Description line 2,Final URL";
  const rows = [
    [
      SCHEDULING.sitelink.text,
      SCHEDULING.sitelink.desc1,
      SCHEDULING.sitelink.desc2,
      `${SITE.url}/${SCHEDULING.slug}/`
    ]
  ]
    .concat(
      SERVICES.map((s) => [
        s.sitelink.text,
        s.sitelink.desc1,
        s.sitelink.desc2,
        `${SITE.url}/${s.slug}/`
      ])
    )
    .map((cells) => cells.map((v) => `"${v.replace(/"/g, '""')}"`).join(","));
  return [header].concat(rows).join("\n") + "\n";
}

/* ========================================================================== */
/* Página 404                                                                  */
/* ========================================================================== */

/**
 * O GitHub Pages serve /404.html, com status 404, para qualquer endereço que
 * não existe. Sem ele a pessoa via a página genérica do GitHub — sem menu, sem
 * WhatsApp, sem caminho de volta — justamente quem chegou por um link antigo
 * ou digitado errado. Mesmo cabeçalho, rodapé e tags das outras páginas (os
 * cliques no WhatsApp contam igual), com noindex: não é conteúdo para busca.
 */
function notFoundPage() {
  const popular = SERVICES.slice(0, 4)
    .map((s) => `        <a href="/${s.slug}/" class="related-card">
          <span class="related-name">${esc(s.name)}</span>
          <span class="related-text">${esc(s.price.duration)} · ${brl(s.price.single)}</span>
        </a>`)
    .join("\n");

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
${GTAG}

<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">

<title>Página não encontrada | ${esc(SITE.name)}</title>
<meta name="description" content="Esta página não existe mais. Veja as técnicas de massagem de Terezinha Ramos no Menino Deus, em Porto Alegre, ou agende pelo WhatsApp.">
<meta name="robots" content="noindex, follow">

<link rel="icon" type="image/png" sizes="32x32" href="/assets/img/favicon-32.png">
<link rel="icon" type="image/png" sizes="192x192" href="/assets/img/favicon-192.png">
<link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="#1b1a17">

${HEAD_ASSETS}
</head>
<body data-service="(404)">

<a class="skip-link" href="#inicio">Pular para o conteúdo</a>

${header()}

<main id="inicio">

  <section class="section not-found">
    <div class="container">
      <p class="eyebrow">Erro 404</p>
      <h1>Esta página não foi encontrada</h1>
      <p class="lead">O endereço pode ter mudado ou ter sido digitado com algum erro. As técnicas, os valores e o agendamento continuam a um clique daqui.</p>
      <div class="location-actions">
        <a href="${wa(WA_DEFAULT)}" target="_blank" rel="noopener" class="btn btn-whatsapp">
          ${WA_ICON}
          <span>Agendar no WhatsApp</span>
        </a>
        <a href="/" class="btn btn-outline">Ir para a página inicial</a>
      </div>
      <h2>Técnicas mais procuradas</h2>
      <div class="related-grid">
${popular}
      </div>
      <p class="service-note"><a href="/#servicos">Ver todas as técnicas e valores →</a></p>
    </div>
  </section>

</main>

${footer(null)}
</body>
</html>
`;
}

/* ========================================================================== */
/* CSS minificado e versionamento dos arquivos estáticos                       */
/* ========================================================================== */

/*
 * style.css continua sendo o arquivo editado, com todos os comentários (eles
 * explicam cada decisão de layout). O que as páginas carregam é style.min.css,
 * gerado aqui: sem comentários e sem espaços sobrando, o único CSS da página
 * (que bloqueia a renderização) cai de ~11,7 KB para ~6 KB comprimido.
 */
const CSS_SOURCE = "assets/css/style.css";
const CSS_OUTPUT = "assets/css/style.min.css";

/**
 * Minificação conservadora: tira comentários e espaços em volta de { } ; , e
 * junta o resto num espaço só. Não mexe em ":" (".hero :focus-visible" é
 * diferente de ".hero:focus-visible") nem no conteúdo de strings.
 */
function minifyCss(css) {
  let out = "";
  let i = 0;
  while (i < css.length) {
    const ch = css[i];
    if (ch === '"' || ch === "'") {
      const end = css.indexOf(ch, i + 1);
      if (end === -1) throw new Error(`${CSS_SOURCE}: string sem fechamento`);
      out += css.slice(i, end + 1);
      i = end + 1;
    } else if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      if (end === -1) throw new Error(`${CSS_SOURCE}: comentário sem fechamento`);
      i = end + 2;
    } else if (/\s/.test(ch)) {
      while (i < css.length && /\s/.test(css[i])) i++;
      out += " ";
    } else {
      out += ch;
      i++;
    }
  }
  return out
    .replace(/ ?([{};,]) ?/g, "$1")
    .replace(/;}/g, "}")
    .trim();
}

/*
 * Conteúdo de um arquivo de assets/ como fica no repositório. CSS e JS são
 * texto, e o .gitattributes grava texto com LF: um editor que salve com CRLF
 * daria aqui um hash diferente do arquivo que chega ao GitHub. Por isso o
 * hash e a cópia em assets/v/ usam o texto com LF. Fontes e imagens vão como
 * estão.
 */
const assetBytes = (relativePath) => {
  const bytes = fs.readFileSync(path.join(ROOT, relativePath));
  return /\.(css|js)$/.test(relativePath) ? Buffer.from(bytes.toString("utf8").replace(/\r\n/g, "\n"), "utf8") : bytes;
};

/** Hash curto do conteúdo do arquivo: muda só quando o arquivo muda. */
const assetHash = (relativePath) => crypto.createHash("sha256").update(assetBytes(relativePath)).digest("hex").slice(0, 10);

/*
 * Versionamento ("cache busting") com o hash no NOME do arquivo.
 *
 * Cada arquivo de assets/ citado pelas páginas ganha uma cópia em assets/v/,
 * com o hash do conteúdo no nome:
 *     assets/css/style.min.css  →  assets/v/css/style.min.0a1b2c3d4e.css
 * e as páginas passam a citar a cópia. Quando o arquivo muda, o nome muda.
 *
 * Por que no nome e não em ?v=: o CDN do GitHub Pages ignora a query string.
 * Com ?v=, uma URL nova pedida antes do deploy recebia 200 com o arquivo
 * ANTIGO, e a Cloudflare (com a regra de cache longo) guardaria isso por um
 * mês. Com o hash no nome, esse pedido dá 404, que não é guardado, e a URL
 * passa a funcionar sozinha depois do deploy. Só o que está em assets/v/ é
 * imutável, e a regra de cache longo vale só para essa pasta (README).
 *
 * Os originais continuam onde estão: são eles que se editam. assets/v/ é
 * saída do build, como o style.min.css.
 *
 * Versões antigas: quem está com o HTML anterior (cache de até 10 min, aba
 * aberta) ainda pede os nomes antigos. Por isso o build mantém as
 * KEEP_VERSIONS versões mais recentes de cada arquivo, registradas em
 * tools/asset-versions.json, e apaga de assets/v/ o que não está no registro.
 * Um arquivo que deixou de ser citado fica com as versões que tinha; para
 * tirá-lo de vez, apague a entrada dele no registro e rode o build.
 *
 * Só entram caminhos locais (relativos ou começando com /); URLs absolutas,
 * como a og:image e o logo do JSON-LD, e os ícones do site.webmanifest ficam
 * sem hash, porque são citados por quem está fora do site.
 */
const HASHED_DIR = "assets/v";
const KEEP_VERSIONS = 3;
const VERSIONS_FILE = path.join(ROOT, "tools", "asset-versions.json");
const HASH_LEN = 10;
const versions = fs.existsSync(VERSIONS_FILE) ? JSON.parse(fs.readFileSync(VERSIONS_FILE, "utf8")) : {};

const ASSET_EXT = "css|js|woff2|webp|jpe?g|png";
// Origem (assets/img/x.webp, com ou sem o ?v= antigo) ou cópia já versionada
// (assets/v/img/x.<hash>.webp, como estão no disco o index.html e a política).
const ASSET_REF = new RegExp(
  `^(\\/?)(?:assets\\/v\\/([^?#\\s"]+?)\\.[0-9a-f]{${HASH_LEN}}\\.(${ASSET_EXT})|assets\\/((?!v\\/)[^?#\\s"]+?)\\.(${ASSET_EXT})(?:\\?v=[0-9a-f]+)?)$`
);

/** assets/<pasta>/<nome>.<ext> → assets/v/<pasta>/<nome>.<hash>.<ext>, com a cópia e o registro. */
function hashedAsset(relativePath) {
  const source = path.join(ROOT, relativePath);
  if (!fs.existsSync(source)) throw new Error(`Arquivo citado não existe: ${relativePath}`);
  const hash = assetHash(relativePath);
  const ext = path.posix.extname(relativePath);
  const target = `${HASHED_DIR}/${relativePath.slice("assets/".length, -ext.length)}.${hash}${ext}`;
  const targetFile = path.join(ROOT, target);
  if (!fs.existsSync(targetFile) || assetHash(target) !== hash) {
    fs.mkdirSync(path.dirname(targetFile), { recursive: true });
    fs.writeFileSync(targetFile, assetBytes(relativePath));
  }
  const known = versions[relativePath] || [];
  if (known[0] !== hash) versions[relativePath] = [hash, ...known.filter((h) => h !== hash)].slice(0, KEEP_VERSIONS);
  return target;
}

function versionUrl(url) {
  const m = url.match(ASSET_REF);
  if (!m) return url;
  const source = m[2] ? `assets/${m[2]}.${m[3]}` : `assets/${m[4]}.${m[5]}`;
  return `${m[1]}${hashedAsset(source)}`;
}

/** Troca, em src, href, srcset e imagesrcset, cada arquivo de assets/ pela cópia com hash. */
function versionAssets(html) {
  return html.replace(/\s(src|href|srcset|imagesrcset)="([^"]*)"/g, (all, attr, value) => {
    const versioned = /srcset$/.test(attr)
      ? value
          .split(",")
          .map((candidate) => {
            const [url, ...descriptor] = candidate.trim().split(/\s+/);
            return [versionUrl(url), ...descriptor].join(" ");
          })
          .join(", ")
      : versionUrl(value);
    return ` ${attr}="${versioned}"`;
  });
}

/** Apaga de assets/v/ o que não está entre as versões mantidas e grava o registro. */
function pruneHashedAssets() {
  const dir = path.join(ROOT, HASHED_DIR);
  const named = new RegExp(`^(.+)\\.([0-9a-f]{${HASH_LEN}})(\\.[a-z0-9]+)$`);
  const walk = (d) =>
    fs.existsSync(d)
      ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
      : [];
  for (const file of walk(dir)) {
    const rel = path.relative(dir, file).split(path.sep).join("/");
    const m = rel.match(named);
    const kept = m && (versions[`assets/${m[1]}${m[3]}`] || []).includes(m[2]);
    if (!kept) {
      fs.unlinkSync(file);
      console.log(`  removido ${HASHED_DIR}/${rel}`);
    }
  }
  const sorted = Object.fromEntries(Object.keys(versions).sort((x, y) => x.localeCompare(y)).map((k) => [k, versions[k]]));
  fs.writeFileSync(VERSIONS_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
}

/*
 * style.min.css, com cada fonte citada pela cópia com hash. O caminho é
 * absoluto (/assets/v/fonts/...) para valer tanto no style.min.css quanto na
 * cópia dele em assets/v/css/, e é a mesma URL do preload das páginas.
 */
function minifiedCss() {
  const css = minifyCss(fs.readFileSync(path.join(ROOT, CSS_SOURCE), "utf8")).replace(
    /url\("\.\.\/fonts\/([^"?]+)"\)/g,
    (all, font) => `url("/${hashedAsset(`assets/fonts/${font}`)}")`
  );
  return `/* Gerado por tools/build.js a partir de style.css. Não edite este arquivo. */\n${css}\n`;
}

/* ========================================================================== */
/* Execução                                                                    */
/* ========================================================================== */

function write(relativePath, content) {
  const file = path.join(ROOT, relativePath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, relativePath.endsWith(".html") ? versionAssets(content) : content);
  console.log(`  ${relativePath}`);
}

validate();

// Antes das páginas: o nome do CSS citado nas páginas leva o hash deste arquivo.
console.log("CSS:");
write(CSS_OUTPUT, minifiedCss());

console.log("Páginas de serviço:");
SERVICES.forEach((s) => write(path.join(s.slug, "index.html"), servicePage(s)));

console.log("Agendamento:");
write(path.join(SCHEDULING.slug, "index.html"), schedulingPage());

console.log("404:");
write("404.html", notFoundPage());

console.log("Home:");
let index = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
index = injectBlock(index, "services", homeServiceCards(), "index.html");
index = injectBlock(index, "specials", homeSpecialCards(), "index.html");
index = injectBlock(index, "footer-services", footerServices(null), "index.html");
index = injectBlock(index, "jsonld", jsonLdTag(homeJsonLd()), "index.html");
write("index.html", index);

// Editada à mão, fora do build; aqui só recebe os nomes com hash dos assets.
console.log("Política de privacidade:");
const privacyPath = "politica-de-privacidade/index.html";
write(privacyPath, fs.readFileSync(path.join(ROOT, privacyPath), "utf8"));

console.log("SEO:");
write("sitemap.xml", sitemap());
write("robots.txt", robots());

console.log("Campanha:");
write("docs/google-ads-sitelinks.md", sitelinksDoc());
write("docs/google-ads-sitelinks.csv", sitelinksCsv());

console.log("Assets versionados:");
pruneHashedAssets();

console.log(`\n${SERVICES.length} serviços gerados.`);
