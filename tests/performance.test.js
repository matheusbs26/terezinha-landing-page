/**
 * Verificações estáticas do que pesa no carregamento: CSS minificado,
 * versionamento dos arquivos de assets/ (hash no nome, em assets/v/) e
 * pré-carregamento das fontes. Tudo é lido do disco; nada aqui acessa a rede.
 *
 * O hash no nome é o que permite à Cloudflare guardar CSS, JS, fontes e
 * imagens por um ano: se um arquivo muda e a página continua citando o nome
 * antigo, quem já visitou o site vê a versão velha. Estes testes pegam o
 * esquecimento de rodar `node tools/build.js` depois de mexer em qualquer
 * arquivo de assets/.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const ROOT = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
// Como no build: CSS e JS com LF (como o .gitattributes grava), o resto como está.
const bytes = (file) => {
  const raw = fs.readFileSync(path.join(ROOT, file));
  return /\.(css|js)$/.test(file) ? Buffer.from(raw.toString("utf8").replace(/\r\n/g, "\n"), "utf8") : raw;
};
const hash = (file) => crypto.createHash("sha256").update(bytes(file)).digest("hex").slice(0, 10);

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

/** assets/v/img/x.<hash>.webp → { source: "assets/img/x.webp", version: "<hash>" } */
function parseHashed(ref) {
  const m = ref.replace(/^\//, "").match(/^assets\/v\/(.+)\.([0-9a-f]{10})(\.[a-z0-9]+)$/);
  return m && { source: `assets/${m[1]}${m[3]}`, version: m[2] };
}

const VERSIONS = JSON.parse(read("tools/asset-versions.json"));

/** Todos os arquivos de assets/v/, com "/" como separador. */
function hashedFiles(dir = path.join(ROOT, "assets", "v")) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? hashedFiles(path.join(dir, e.name)) : [path.relative(ROOT, path.join(dir, e.name)).split(path.sep).join("/")]
  );
}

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
    assert.match(html, new RegExp(`<link rel="stylesheet" href="/?assets/v/css/style\\.min\\.${hash("assets/css/style.min.css")}\\.css">`), `${page}: sem o style.min.css atual`);
    assert.ok(!/assets\/css\/style\.css/.test(html), `${page}: ainda cita o style.css de origem`);
  }
});

test("todo arquivo de assets/ citado nas páginas é a cópia com o hash do conteúdo atual", () => {
  for (const page of PAGES) {
    const html = read(page);
    assert.ok(!/assets\/[^"\s]+\?v=/.test(html), `${page}: ainda usa ?v= — rode \`node tools/build.js\``);
    for (const ref of assetRefs(html)) {
      const parsed = parseHashed(ref);
      assert.ok(parsed, `${page}: ${ref} não é uma cópia com hash em assets/v/ — rode \`node tools/build.js\``);
      const file = ref.replace(/^\//, "");
      assert.ok(fs.existsSync(path.join(ROOT, file)), `${page}: arquivo inexistente → ${file}`);
      assert.equal(parsed.version, hash(parsed.source), `${page}: ${parsed.source} com versão desatualizada — rode \`node tools/build.js\``);
      assert.equal(hash(file), parsed.version, `${page}: ${file} não tem o conteúdo que o nome diz`);
    }
  }
});

test("assets/v/ guarda só as versões registradas, e o registro começa pela atual", () => {
  const files = hashedFiles();
  for (const file of files) {
    const parsed = parseHashed(file);
    assert.ok(parsed, `${file}: nome fora do padrão <nome>.<hash>.<ext>`);
    assert.equal(hash(file), parsed.version, `${file}: conteúdo diferente do hash do nome`);
    assert.ok((VERSIONS[parsed.source] || []).includes(parsed.version), `${file}: fora do tools/asset-versions.json`);
  }
  for (const [source, kept] of Object.entries(VERSIONS)) {
    assert.ok(kept.length >= 1 && kept.length <= 3, `${source}: deveria manter de 1 a 3 versões`);
    for (const version of kept) {
      const ext = path.posix.extname(source);
      const file = `assets/v/${source.slice("assets/".length, -ext.length)}.${version}${ext}`;
      assert.ok(files.includes(file), `${source}: versão ${version} registrada, mas ${file} não existe`);
    }
    if (fs.existsSync(path.join(ROOT, source))) {
      assert.equal(kept[0], hash(source), `${source}: a primeira versão do registro não é a atual`);
    }
  }
});

test("style.min.css está em dia com style.css e cita as fontes pela cópia com hash", () => {
  const min = read("assets/css/style.min.css");
  assert.ok(min.length < read("assets/css/style.css").length * 0.8, "style.min.css deveria ser bem menor que a origem");
  assert.ok(!min.includes("/*", min.indexOf("\n")), "style.min.css ainda tem comentários além do aviso inicial");
  const fonts = [...min.matchAll(/url\("(\/assets\/v\/fonts\/[^"]+)"\)/g)].map((m) => parseHashed(m[1]));
  const sourceFonts = [...read("assets/css/style.css").matchAll(/url\("\.\.\/fonts\/([^"]+)"\)/g)].map((m) => `assets/fonts/${m[1]}`);
  assert.deepEqual(fonts.map((f) => f && f.source), sourceFonts, "fontes do style.min.css diferem das do style.css");
  for (const { source, version } of fonts) {
    assert.equal(version, hash(source), `${source} com versão desatualizada no style.min.css`);
  }
});

test("as fontes da primeira tela são pré-carregadas com a mesma URL do CSS (sem download duplo)", () => {
  const min = read("assets/css/style.min.css");
  for (const page of PAGES) {
    const preloads = [...read(page).matchAll(/<link rel="preload" href="([^"]+)" as="font" type="font\/woff2" crossorigin>/g)].map((m) =>
      m[1].replace(/^\//, "")
    );
    assert.deepEqual(
      preloads.map((p) => (parseHashed(p) || { source: p }).source),
      FONT_PRELOADS,
      `${page}: preload das fontes diferente do esperado (sem crossorigin o preload é descartado)`
    );
    for (const preload of preloads) {
      // O CSS cita /assets/v/fonts/<arquivo>.<hash>.woff2: o preload tem de ser a mesma URL.
      assert.ok(min.includes(`url("/${preload}")`), `${page}: ${preload} não é a URL que o CSS pede`);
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
