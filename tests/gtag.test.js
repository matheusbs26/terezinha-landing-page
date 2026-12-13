/**
 * O bloco do Google tag em todas as páginas, e a reserva do Google Tag
 * Gateway (constante GTAG em tools/build.js, docs/desempenho.md).
 *
 * Regras que estes testes protegem:
 * - um único bloco, idêntico em todas as páginas, com os IDs que não mudam;
 * - o gtag.js direto nunca aparece como <script src> estático (seria uma
 *   segunda cópia do contêiner quando o Gateway está ativo);
 * - o código nunca traz o bloco que a Cloudflare injeta nem aponta para
 *   /4z3k/ (com o proxy desligado esse caminho não existe);
 * - o gtag.js direto entra sem injeção ou com o Gateway em falha, nunca junto
 *   com um Gateway que funciona, e nunca duas vezes.
 *
 * O comportamento roda numa VM com um DOM mínimo; nada aqui acessa a rede.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

const PAGES = [
  "index.html",
  "404.html",
  ...fs
    .readdirSync(ROOT, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(ROOT, e.name, "index.html")))
    .map((e) => `${e.name}/index.html`)
];

const DIRECT_SRC = "https://www.googletagmanager.com/gtag/js?id=GT-5DFB7B74";
const BLOCK_RE = /<!-- Google tag \(gtag\.js\) -->\n<script>([\s\S]*?)<\/script>/g;

/** O bloco como está em tools/build.js (fonte única). */
const SOURCE_BLOCK = read("tools/build.js").match(
  /const GTAG = `(<!-- Google tag \(gtag\.js\) -->\n<script>[\s\S]*?<\/script>)\n<!-- Microsoft Clarity -->/
)[1];
const SOURCE_JS = SOURCE_BLOCK.replace(/^[\s\S]*?<script>/, "").replace(/<\/script>$/, "");

test("toda página tem um único bloco do Google tag, idêntico ao de tools/build.js", () => {
  for (const page of PAGES) {
    const html = read(page);
    const blocks = [...html.matchAll(BLOCK_RE)];
    assert.equal(blocks.length, 1, `${page}: deve ter exatamente um bloco do Google tag`);
    assert.equal(blocks[0][0], SOURCE_BLOCK, `${page}: bloco diferente do GTAG de tools/build.js`);
  }
});

test("os IDs e os dois config continuam os mesmos", () => {
  assert.match(SOURCE_JS, /gtag\('config', 'GT-5DFB7B74'\);/);
  assert.match(SOURCE_JS, /gtag\('config', 'AW-18025240124'\);/);
  assert.equal(SOURCE_JS.split(DIRECT_SRC).length - 1, 1, "o gtag.js direto é citado uma única vez");
});

test("nenhuma página carrega o gtag.js como <script src> estático nem cita /4z3k/", () => {
  for (const page of PAGES) {
    const html = read(page);
    assert.doesNotMatch(html, /<script[^>]+src="https:\/\/www\.googletagmanager\.com\/gtag\/js/, page);
    assert.doesNotMatch(html, /4z3k/, `${page}: o caminho do Gateway não pode estar no código`);
    assert.doesNotMatch(html, /google_tags_first_party'\);/, `${page}: o bloco injetado pela Cloudflare não pode estar no código`);
    assert.equal((html.match(/googletagmanager\.com\/gtag\/js/g) || []).length, 1, page);
  }
});

/**
 * Roda o bloco numa VM. `injected` simula o bloco da Cloudflare: a lista
 * google_tags_first_party e o <script src="/4z3k/"> antes do nosso.
 */
function run({ injected, stored }) {
  const appended = [];
  const winHandlers = {};
  const scriptEl = (src) => ({ tagName: "SCRIPT", src, handlers: {}, addEventListener(t, h) { this.handlers[t] = h; } });
  const gatewayEl = injected ? scriptEl("https://terezinharamos.com.br/4z3k/") : null;
  const currentScript = { tagName: "SCRIPT", src: "", previousElementSibling: { tagName: "META", previousElementSibling: gatewayEl } };
  if (gatewayEl) gatewayEl.previousElementSibling = null;

  const sandbox = {
    location: { origin: "https://terezinharamos.com.br" },
    document: {
      currentScript,
      head: { appendChild: (el) => appended.push(el.src) },
      createElement: () => ({})
    },
    addEventListener: (type, handler) => { (winHandlers[type] = winHandlers[type] || []).push(handler); }
  };
  sandbox.window = sandbox;
  if (stored !== undefined) sandbox.localStorage = { getItem: (k) => (k === "tr_consent" ? stored : null) };
  if (injected) sandbox.google_tags_first_party = ["AW-18025240124"];
  vm.createContext(sandbox);
  vm.runInContext(SOURCE_JS, sandbox);

  return {
    sandbox,
    appended,
    gatewayError: () => gatewayEl.handlers.error(),
    load: () => (winHandlers.load || []).forEach((h) => h()),
    dataLayerCommands: () => Array.from(sandbox.dataLayer, (args) => `${args[0]}:${args[1]}`)
  };
}

test("o dataLayer recebe o consentimento padrão antes de js e dos dois config", () => {
  const page = run({ injected: false });
  const commands = page.dataLayerCommands();
  assert.deepEqual(commands.filter((c) => !c.startsWith("js:")), [
    "consent:default",
    "set:ads_data_redaction",
    "set:url_passthrough",
    "config:GT-5DFB7B74",
    "config:AW-18025240124"
  ]);
  assert.equal(page.sandbox.dataLayer[3][0], "js");
});

const consentDefault = (page) => JSON.parse(JSON.stringify(page.sandbox.dataLayer[0][2]));
const ALL = (state) => ({ ad_storage: state, ad_user_data: state, ad_personalization: state, analytics_storage: state });

test("consentimento: negado sem escolha guardada, e sem localStorage", () => {
  assert.deepEqual(consentDefault(run({ injected: false })), ALL("denied"));
  assert.deepEqual(consentDefault(run({ injected: false, stored: null })), ALL("denied"));
  assert.deepEqual(consentDefault(run({ injected: false, stored: "{quebrado" })), ALL("denied"));
});

test("consentimento: aplica o aceite guardado e ignora o vencido", () => {
  const now = Date.now();
  const granted = run({ injected: false, stored: JSON.stringify({ v: 1, s: "granted", t: now }) });
  assert.deepEqual(consentDefault(granted), ALL("granted"));
  assert.equal(granted.sandbox.trConsentState, "granted");
  const old = run({ injected: false, stored: JSON.stringify({ v: 1, s: "granted", t: now - 366 * 864e5 }) });
  assert.deepEqual(consentDefault(old), ALL("denied"));
  const denied = run({ injected: false, stored: JSON.stringify({ v: 1, s: "denied", t: now }) });
  assert.deepEqual(consentDefault(denied), ALL("denied"));
});

test("sem injeção do Gateway (404, proxy desligado): carrega o gtag.js direto na hora", () => {
  const page = run({ injected: false });
  assert.deepEqual(page.appended, [DIRECT_SRC]);
  page.load();
  assert.deepEqual(page.appended, [DIRECT_SRC], "não carrega de novo no load");
});

test("com o Gateway ativo e funcionando: não carrega o gtag.js direto", () => {
  const page = run({ injected: true });
  assert.deepEqual(page.appended, []);
  page.sandbox.google_tag_manager = { "AW-18025240124": {} }; // o contêiner do Gateway iniciou
  page.load();
  assert.deepEqual(page.appended, []);
  assert.deepEqual(Array.from(page.sandbox.google_tags_first_party), ["AW-18025240124"], "a lista do Gateway fica intacta");
});

test("Gateway injetado mas com erro ao baixar: carrega o direto uma vez e libera a lista", () => {
  const page = run({ injected: true });
  page.gatewayError();
  assert.deepEqual(page.appended, [DIRECT_SRC]);
  assert.equal(page.sandbox.google_tags_first_party, undefined, "sem a lista, o gtag.js direto mede");

  page.load();
  page.gatewayError();
  assert.deepEqual(page.appended, [DIRECT_SRC], "nunca duas vezes");
});

test("Gateway baixou mas nenhum contêiner iniciou até o load: carrega o direto", () => {
  const page = run({ injected: true });
  page.load();
  assert.deepEqual(page.appended, [DIRECT_SRC]);
  assert.equal(page.sandbox.google_tags_first_party, undefined);
});
