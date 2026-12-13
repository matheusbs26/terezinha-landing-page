// Banner de cookies (proposta): assets/js/consent.js numa VM com um DOM
// mínimo. Ver docs/consentimento.md.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const SOURCE = read("assets/js/consent.js");
const DAY = 24 * 60 * 60 * 1000;

const PAGES = fs
  .readdirSync(ROOT, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(ROOT, d.name, "index.html")))
  .map((d) => `${d.name}/index.html`)
  .concat(["index.html", "404.html"]);

function load({ stored, cookies = [], desktop = true, hero = false, gatedClarity = false } = {}) {
  const store = {};
  if (stored !== undefined) store.tr_consent = JSON.stringify(stored);
  const calls = [];
  const timers = [];
  const docHandlers = {};
  let cookieJar = cookies.slice();
  const cookieWrites = [];
  const htmlClasses = new Set();
  const cssVars = {};

  function element() {
    const el = {
      attrs: {},
      handlers: {},
      innerHTML: "",
      offsetHeight: 120,
      parentNode: null,
      setAttribute(k, v) { this.attrs[k] = v; },
      getAttribute(k) { return this.attrs[k]; },
      addEventListener(t, h) { this.handlers[t] = h; },
      focused: false,
      querySelector() { return { focus: () => { el.focused = true; } }; }
    };
    return el;
  }

  const body = {
    children: [],
    appendChild(el) { el.parentNode = body; body.children.push(el); },
    removeChild(el) { body.children.splice(body.children.indexOf(el), 1); el.parentNode = null; }
  };

  const observers = [];
  const document = {
    querySelector: (sel) => (sel === ".hero" && hero ? {} : null),
    body,
    documentElement: {
      classList: { add: (c) => htmlClasses.add(c), remove: (c) => htmlClasses.delete(c) },
      style: { setProperty: (k, v) => { cssVars[k] = v; } }
    },
    createElement: element,
    addEventListener: (t, h) => { docHandlers[t] = h; },
    get cookie() { return cookieJar.join("; "); },
    set cookie(value) {
      cookieWrites.push(value);
      const name = value.split("=")[0];
      if (/Max-Age=0/.test(value)) cookieJar = cookieJar.filter((c) => c.split("=")[0] !== name);
    }
  };

  const sandbox = {
    document,
    location: { hostname: "terezinharamos.com.br" },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); }
    },
    requestAnimationFrame: (fn) => fn(),
    matchMedia: () => ({ matches: desktop }),
    IntersectionObserver: function (cb, opts) {
      const o = { cb, opts, disconnected: false, observe() {}, disconnect() { o.disconnected = true; } };
      observers.push(o);
      return o;
    },
    setTimeout: (fn) => timers.push(fn),
    addEventListener: () => {},
    gtag: (...args) => calls.push(["gtag", ...args]),
    clarity: (...args) => calls.push(["clarity", ...args]),
    JSON,
    Date
  };
  sandbox.window = sandbox;
  if (gatedClarity) {
    delete sandbox.clarity;
    sandbox.trLoadClarity = () => {
      calls.push(["trLoadClarity"]);
      sandbox.clarity = (...args) => calls.push(["clarity", ...args]);
    };
  }
  vm.createContext(sandbox);
  vm.runInContext(SOURCE, sandbox);

  const banner = () => body.children.find((el) => el.attrs && el.className === "consent-banner") || null;
  const press = (choice) => {
    const target = { closest: (sel) => (sel === "[data-consent-choice]" ? { getAttribute: () => choice } : null) };
    banner().handlers.click({ target });
  };
  const openFromFooter = () => {
    let prevented = false;
    const target = { closest: (sel) => (sel === "[data-consent-open]" ? {} : null) };
    docHandlers.click({ target, preventDefault: () => { prevented = true; } });
    return prevented;
  };
  const flush = () => { while (timers.length) timers.shift()(); };

  return {
    banner,
    press,
    openFromFooter,
    flush,
    calls: () => JSON.parse(JSON.stringify(calls)),
    stored: () => (store.tr_consent ? JSON.parse(store.tr_consent) : null),
    cookies: () => cookieJar.slice(),
    cookieWrites,
    htmlClasses,
    cssVars,
    heroVisible: (isIntersecting) => observers.forEach((o) => !o.disconnected && o.cb([{ isIntersecting }]))
  };
}

const update = (state) => ["gtag", "consent", "update", {
  ad_storage: state, ad_user_data: state, ad_personalization: state, analytics_storage: state
}];
const clarity = (state) => ["clarity", "consentv2", { ad_Storage: state, analytics_Storage: state }];

test("sem escolha guardada: mostra o banner e não chama gtag nem Clarity", () => {
  const page = load();
  assert.ok(page.banner(), "banner aparece");
  assert.equal(page.banner().attrs.role, "region");
  assert.equal(page.banner().attrs["aria-label"], "Preferências de cookies");
  assert.match(page.banner().innerHTML, /data-consent-choice="denied">Recusar/);
  assert.match(page.banner().innerHTML, /data-consent-choice="granted">Aceitar/);
  assert.match(page.banner().innerHTML, /href="\/politica-de-privacidade\/#cookies"/);
  assert.ok(page.htmlClasses.has("consent-open"));
  assert.equal(page.cssVars["--consent-h"], "120px");
  assert.equal(page.banner().focused, false, "no carregamento o foco não é roubado");
  page.flush();
  assert.deepEqual(page.calls(), []);
});

test("celular com hero: o banner espera o hero sair da tela", () => {
  const page = load({ desktop: false, hero: true });
  assert.equal(page.banner(), null, "não cobre o botão do hero na primeira tela");
  page.heroVisible(true);
  assert.equal(page.banner(), null);
  page.heroVisible(false);
  assert.ok(page.banner(), "abre quando o hero sai");
  page.heroVisible(true);
  page.heroVisible(false);
  assert.equal(page.banner() !== null, true);
});

test("celular sem hero (política, 404): abre na hora; desktop com hero também", () => {
  assert.ok(load({ desktop: false, hero: false }).banner());
  assert.ok(load({ desktop: true, hero: true }).banner());
});

test("celular: quem abre pelo rodapé antes de rolar vê o banner na hora", () => {
  const page = load({ desktop: false, hero: true });
  page.openFromFooter();
  assert.ok(page.banner());
});

test("Aceitar: some na hora, guarda e atualiza Google e Clarity depois", () => {
  const page = load();
  page.press("granted");
  assert.equal(page.banner(), null);
  assert.ok(!page.htmlClasses.has("consent-open"));
  assert.equal(page.stored().s, "granted");
  assert.equal(page.stored().v, 1);
  assert.deepEqual(page.calls(), [], "a atualização não roda dentro do toque (INP)");
  page.flush();
  assert.deepEqual(page.calls(), [update("granted"), clarity("granted")]);
});

test("Recusar: guarda, envia negado e apaga cookies de medição", () => {
  const page = load({ cookies: ["_ga=GA1.1.1", "_ga_HVY4VPKT7V=GS1", "_gcl_au=1.1", "_clck=abc", "_clsk=def", "tema=claro"] });
  page.press("denied");
  page.flush();
  assert.equal(page.stored().s, "denied");
  assert.deepEqual(page.calls(), [update("denied"), clarity("denied")]);
  assert.deepEqual(page.cookies(), ["tema=claro"], "só os cookies de medição saem");
  assert.ok(page.cookieWrites.some((w) => /domain=\.terezinharamos\.com\.br/.test(w)), "apaga também no domínio com ponto");
});

test("escolha guardada válida: sem banner e sem chamadas (o <head> já aplicou)", () => {
  for (const s of ["granted", "denied"]) {
    const page = load({ stored: { v: 1, s, t: Date.now() } });
    assert.equal(page.banner(), null, s);
    page.flush();
    assert.deepEqual(page.calls(), [], s);
  }
});

test("escolha com mais de 12 meses ou em formato antigo: o banner volta", () => {
  assert.ok(load({ stored: { v: 1, s: "granted", t: Date.now() - 366 * DAY } }).banner());
  assert.ok(load({ stored: { s: "granted", t: Date.now() } }).banner());
});

test("link Preferências de cookies reabre o banner com foco e permite revogar", () => {
  const page = load({ stored: { v: 1, s: "granted", t: Date.now() }, cookies: ["_ga=GA1.1.1"] });
  assert.equal(page.banner(), null);
  assert.equal(page.openFromFooter(), true, "não navega");
  assert.ok(page.banner());
  assert.equal(page.banner().focused, true, "foco vai para o banner aberto pelo teclado");
  page.press("denied");
  page.flush();
  assert.deepEqual(page.calls(), [update("denied"), clarity("denied")]);
  assert.deepEqual(page.cookies(), []);
});

test("repetir a mesma escolha não reenvia atualização", () => {
  const page = load({ stored: { v: 1, s: "denied", t: Date.now() } });
  page.openFromFooter();
  page.press("denied");
  page.flush();
  assert.deepEqual(page.calls(), []);
});

test("Clarity com carga condicional: Aceitar carrega a tag; Recusar depois avisa a tag", () => {
  const page = load({ gatedClarity: true });
  page.press("granted");
  page.flush();
  assert.deepEqual(page.calls(), [update("granted"), ["trLoadClarity"]]);
  page.openFromFooter();
  page.press("denied");
  page.flush();
  assert.deepEqual(page.calls().slice(2), [update("denied"), clarity("denied")]);
});

test("Clarity com carga condicional: Recusar sem ter aceitado não carrega nada da Microsoft", () => {
  const page = load({ gatedClarity: true });
  page.press("denied");
  page.flush();
  assert.deepEqual(page.calls(), [update("denied")]);
});

// O snippet do Clarity no <head>, extraído do build, numa VM.
const CLARITY = read("tools/build.js").match(/<!-- Microsoft Clarity -->\n<script type="text\/javascript">([\s\S]*?)<\/script>/)[1];
function runClarity(state) {
  const inserted = [];
  const sandbox = {
    trConsentState: state,
    document: {
      createElement: () => ({}),
      getElementsByTagName: () => [{ parentNode: { insertBefore: (el) => inserted.push(el.src) } }]
    }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(CLARITY, sandbox);
  return { sandbox, inserted };
}

test("snippet do Clarity: não carrega com negado; carrega uma vez com aceite", () => {
  const denied = runClarity("denied");
  assert.deepEqual(denied.inserted, []);
  assert.equal(typeof denied.sandbox.clarity, "undefined");
  const granted = runClarity("granted");
  assert.deepEqual(granted.inserted, ["https://www.clarity.ms/tag/yu0wghx01v"]);
  assert.deepEqual(JSON.parse(JSON.stringify(Array.from(granted.sandbox.clarity.q, (a) => Array.from(a)))), [["consentv2", { ad_Storage: "granted", analytics_Storage: "granted" }]]);
  granted.sandbox.trLoadClarity();
  assert.equal(granted.inserted.length, 1, "não carrega duas vezes");
  denied.sandbox.trLoadClarity();
  assert.deepEqual(denied.inserted, ["https://www.clarity.ms/tag/yu0wghx01v"], "aceite depois da carga");
});

test("todas as páginas: consent.js antes do script.js, link no rodapé e Clarity com consentv2", () => {
  for (const page of PAGES) {
    const html = read(page);
    const consent = html.search(/<script src="[./]*\/?assets\/js\/consent\.js\?v=[0-9a-f]{10}"><\/script>/);
    const main = html.search(/<script src="[./]*\/?assets\/js\/script\.js\?v=[0-9a-f]{10}"/);
    assert.ok(consent > 0, `${page}: consent.js`);
    assert.ok(main > consent, `${page}: consent.js vem antes do script.js`);
    assert.match(html, /<a href="\/politica-de-privacidade\/#cookies" data-consent-open>Preferências de cookies<\/a>/, page);
    assert.match(html, /if \(window\.trConsentState === "granted"\) window\.trLoadClarity\(\);/, `${page}: Clarity só com aceite`);
  }
  assert.match(read("politica-de-privacidade/index.html"), /<h2 id="cookies">Cookies<\/h2>/);
});
