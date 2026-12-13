/*
 * Banner de cookies: Google Consent Mode v2 e Microsoft Clarity.
 * PROPOSTA (branch proposta/banner-consentimento, docs/consentimento.md).
 *
 * Como funciona:
 * - O <head> (bloco GTAG de tools/build.js) já declarou o consentimento
 *   padrão antes de qualquer config: NEGADO, ou a escolha guardada de quem já
 *   respondeu. Este arquivo só mostra o banner e aplica a escolha.
 * - A escolha fica em localStorage (chave tr_consent), não em cookie, por
 *   12 meses. Depois disso o banner volta.
 * - "Aceitar" e "Recusar" têm o mesmo peso visual. O banner não bloqueia a
 *   página: dá para tocar no WhatsApp sem responder (fica negado).
 * - O link "Preferências de cookies" do rodapé reabre o banner. Recusar
 *   depois de ter aceitado apaga os cookies do Google e do Clarity.
 * - O banner é fixo no rodapé da tela (position: fixed): aparecer ou sumir
 *   não desloca o layout (CLS).
 * - No celular ele só abre quando o hero sai da tela (o mesmo momento em que
 *   aparece o botão flutuante do WhatsApp, que sobe acima dele). Assim o
 *   botão de WhatsApp do hero nunca fica coberto na primeira tela. Até a
 *   escolha, o consentimento continua negado. No desktop o banner é um cartão
 *   à esquerda que não cobre nada e abre na hora; também abre na hora nas
 *   páginas sem hero.
 */
(function () {
  var KEY = "tr_consent";
  var MAX_AGE = 365 * 24 * 60 * 60 * 1000;
  var COOKIE_PREFIXES = ["_ga", "_gid", "_gcl", "_clck", "_clsk"];
  var banner = null;
  var memoryChoice = null; // sem localStorage (navegação privada antiga)

  function readChoice() {
    try {
      var saved = JSON.parse(localStorage.getItem(KEY) || "null");
      if (saved && saved.v === 1 && Date.now() - saved.t < MAX_AGE) return saved.s;
    } catch (e) {}
    return memoryChoice;
  }

  function saveChoice(state) {
    memoryChoice = state;
    try {
      localStorage.setItem(KEY, JSON.stringify({ v: 1, s: state, t: Date.now() }));
    } catch (e) {}
  }

  function clearTrackingCookies() {
    var host = location.hostname;
    var domains = ["", host, "." + host, "." + host.replace(/^www\./, "")];
    document.cookie.split(";").forEach(function (pair) {
      var name = pair.split("=")[0].trim();
      var isTracking = COOKIE_PREFIXES.some(function (p) { return name.indexOf(p) === 0; });
      if (!isTracking) return;
      domains.forEach(function (d) {
        document.cookie = name + "=; Max-Age=0; path=/" + (d ? "; domain=" + d : "");
      });
    });
  }

  function applyChoice(state) {
    if (typeof gtag === "function") {
      gtag("consent", "update", {
        ad_storage: state,
        ad_user_data: state,
        ad_personalization: state,
        analytics_storage: state
      });
    }
    // O Clarity só existe na página depois do aceite (ver o <head>). Aceitar
    // carrega a tag; recusar depois de ter aceitado avisa a tag já carregada.
    if (state === "granted" && typeof trLoadClarity === "function") {
      trLoadClarity();
    } else if (typeof clarity === "function") {
      clarity("consentv2", { ad_Storage: state, analytics_Storage: state });
    }
    if (state === "denied") clearTrackingCookies();
  }

  function setBannerOffset() {
    if (!banner) return;
    document.documentElement.style.setProperty("--consent-h", banner.offsetHeight + "px");
  }

  function hideBanner() {
    if (!banner) return;
    banner.parentNode.removeChild(banner);
    banner = null;
    document.documentElement.classList.remove("consent-open");
  }

  function choose(state) {
    var previous = readChoice();
    saveChoice(state);
    hideBanner();
    // Como no clique do WhatsApp: o banner some na hora e o gtag roda depois
    // da pintura, para não segurar a resposta ao toque (INP).
    if (state !== previous) setTimeout(function () { applyChoice(state); }, 0);
  }

  function showBanner(focusFirst) {
    if (banner) return;
    banner = document.createElement("div");
    banner.className = "consent-banner";
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-label", "Preferências de cookies");
    banner.innerHTML =
      '<p>Usamos cookies do Google e do Microsoft Clarity para medir visitas e anúncios. ' +
      '<a href="/politica-de-privacidade/#cookies">Saiba mais</a></p>' +
      '<div class="consent-actions">' +
      '<button type="button" class="consent-btn" data-consent-choice="denied">Recusar</button>' +
      '<button type="button" class="consent-btn" data-consent-choice="granted">Aceitar</button>' +
      "</div>";
    banner.addEventListener("click", function (event) {
      var button = event.target.closest && event.target.closest("[data-consent-choice]");
      if (button) choose(button.getAttribute("data-consent-choice"));
    });
    document.body.appendChild(banner);
    document.documentElement.classList.add("consent-open");
    requestAnimationFrame(setBannerOffset);
    if (focusFirst) banner.querySelector("button").focus();
  }

  document.addEventListener("click", function (event) {
    var link = event.target.closest && event.target.closest("[data-consent-open]");
    if (!link) return;
    event.preventDefault();
    showBanner(true);
  });
  window.addEventListener("resize", setBannerOffset, { passive: true });

  function showWhenHeroLeaves() {
    var hero = document.querySelector(".hero");
    var isDesktop = window.matchMedia && window.matchMedia("(min-width: 720px)").matches;
    if (isDesktop || !hero || !("IntersectionObserver" in window)) {
      showBanner(false);
      return;
    }
    var observer = new IntersectionObserver(
      function (entries) {
        if (entries[entries.length - 1].isIntersecting || readChoice()) return;
        observer.disconnect();
        showBanner(false);
      },
      { rootMargin: "-80px 0px 0px 0px" } // igual ao botão flutuante (script.js)
    );
    observer.observe(hero);
  }

  if (!readChoice()) showWhenHeroLeaves();
})();
