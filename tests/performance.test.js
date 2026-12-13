/**
 * Verificações estáticas do que pesa no carregamento: CSS minificado,
 * versionamento dos arquivos de assets/ (?v=<hash>) e pré-carregamento das
 * fontes. Tudo é lido do disco; nada aqui acessa a rede.
 *
 * O ?v= é o que permite à Cloudflare guardar CSS, JS, fontes e imagens por um
 * ano: se um arquivo muda e a página continua citando o hash antigo, quem já
 * visitou o site vê a versão velha. Estes testes pegam o esquecimento de rodar
 * `node tools/build.js` depois de mexer em qualquer arquivo de assets/.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const ROOT = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const hash = (file) => crypto.createHash("sha256").update(fs.readFileSync(path.join(ROOT, file))).digest("hex").slice(0, 10);

/** Todas as páginas publicadas: a home, a 404 e cada pasta com index.html. */
const PAGES = [
  "index.html",
  "404.html",
  ...fs
    .readdirSync(ROOT, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(ROOT, e.name, "index.html")))
    .map((e) => `${e.name}/index.html`)
];

const FONT_PRELOADS = ["assets/fonts/work-sans-latin.woff2", "assets/fonts/fraunces-latin.woff2"];

/** URLs locais de assets/ citadas em src, href, srcset e imagesrcset. */
function assetRefs(html) {
  const refs = [];
  for (const [, attr, value] of html.matchAll(/\s(src|href|srcset|imagesrcset)="([^"]*)"/g)) {
    const urls = /srcset$/.test(attr) ? value.split(",").map((c) => c.trim().split(/\s+/)[0]) : [value];
    refs.push(...urls.filter((u) => /^\/?assets\//.test(u)));
  }
  return refs;
}

test("toda página carrega o CSS minificado, e não o style.css de origem", () => {
  for (const page of PAGES) {
    const html = read(page);
    assert.match(html, /<link rel="stylesheet" href="\/?assets\/css\/style\.min\.css\?v=[0-9a-f]{10}">/, `${page}: sem style.min.css`);
    assert.ok(!/assets\/css\/style\.css/.test(html), `${page}: ainda cita o style.css de origem`);
  }
});

test("todo arquivo de assets/ citado nas páginas tem o ?v= do conteúdo atual", () => {
  for (const page of PAGES) {
    for (const ref of assetRefs(read(page))) {
      const [file, query] = ref.replace(/^\//, "").split("?");
      assert.ok(fs.existsSync(path.join(ROOT, file)), `${page}: arquivo inexistente → ${file}`);
      assert.equal(query, `v=${hash(file)}`, `${page}: ${file} com versão desatualizada — rode \`node tools/build.js\``);
    }
  }
});

test("style.min.css está em dia com style.css e cita as fontes com versão", () => {
  const min = read("assets/css/style.min.css");
  assert.ok(min.length < read("assets/css/style.css").length * 0.8, "style.min.css deveria ser bem menor que a origem");
  assert.ok(!min.includes("/*", min.indexOf("\n")), "style.min.css ainda tem comentários além do aviso inicial");
  const fonts = [...min.matchAll(/url\("\.\.\/fonts\/([^"?]+)\?v=([0-9a-f]+)"\)/g)];
  const sourceFonts = [...read("assets/css/style.css").matchAll(/url\("\.\.\/fonts\/([^"]+)"\)/g)].map((m) => m[1]);
  assert.deepEqual(fonts.map((m) => m[1]), sourceFonts, "fontes do style.min.css diferem das do style.css");
  for (const [, font, version] of fonts) {
    assert.equal(version, hash(`assets/fonts/${font}`), `${font} com versão desatualizada no style.min.css`);
  }
});

test("as fontes da primeira tela são pré-carregadas com a mesma URL do CSS (sem download duplo)", () => {
  const min = read("assets/css/style.min.css");
  for (const page of PAGES) {
    const preloads = [...read(page).matchAll(/<link rel="preload" href="([^"]+)" as="font" type="font\/woff2" crossorigin>/g)].map((m) =>
      m[1].replace(/^\//, "")
    );
    assert.deepEqual(
      preloads.map((p) => p.split("?")[0]),
      FONT_PRELOADS,
      `${page}: preload das fontes diferente do esperado (sem crossorigin o preload é descartado)`
    );
    for (const preload of preloads) {
      // O CSS cita ../fonts/<arquivo>?v=..., que resolve para assets/fonts/<arquivo>?v=...
      assert.ok(min.includes(`url("../fonts/${preload.replace("assets/fonts/", "")}")`), `${page}: ${preload} não é a URL que o CSS pede`);
    }
  }
});

test("as fontes de reserva cobrem só os caracteres das fontes do site e entram nas pilhas", () => {
  const css = read("assets/css/style.css");
  const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]).filter((f) => /Fallback/.test(f));
  assert.ok(faces.length >= 2, "faltam as @font-face de reserva");
  for (const face of faces) {
    const name = face.match(/font-family:\s*"([^"]+)"/)[1];
    assert.match(face, /src:\s*local\(/, `${name}: a reserva precisa vir de local()`);
    assert.match(face, /size-adjust:\s*[\d.]+%/, `${name}: sem size-adjust`);
    assert.match(face, /unicode-range:/, `${name}: sem unicode-range, a seta → e as estrelas mudariam de fonte`);
    assert.ok(new RegExp(`--font-(body|display):[^;]*"${name}"`).test(css), `${name} não está em --font-body nem em --font-display`);
  }
});
