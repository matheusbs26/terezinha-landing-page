#!/usr/bin/env node
/*
 * Confere, depois de um deploy, se o site no ar entrega cada arquivo de
 * assets/v/ (as cópias com o hash do conteúdo no nome, ver tools/build.js)
 * exatamente com o conteúdo que o nome diz, e se toda cópia citada pelas
 * páginas está no ar.
 *
 * Por que existe: com a regra de cache longo da Cloudflare (README, seção
 * Cache), um arquivo de assets/v/ fica até 1 mês na borda e 1 ano no
 * navegador. Com o hash no nome, um pedido feito antes do deploy recebe 404
 * (não guardado, pela exceção 400–599 da regra) e não o arquivo antigo; este
 * script mostra se, mesmo assim, algo ficou diferente. Se acusar diferença,
 * purgue na Cloudflare só as URLs listadas (Caching → Configuration → Custom
 * Purge → URL) e rode de novo.
 *
 * Também confere as versões anteriores mantidas em assets/v/: quem ainda
 * está com o HTML antigo (cache de até 10 min) precisa delas.
 *
 * Uso: node tools/check-deploy.js [https://terezinharamos.com.br]
 * Só faz GET de arquivos estáticos; não toca em páginas de medição.
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const ROOT = path.join(__dirname, "..");
// Só o site ou um servidor local: o endereço é montado com valores fixos
// deste script (o de produção, ou localhost com a porta em número), nunca com
// o texto recebido, para o script não servir para pedir outra URL qualquer.
const PROD = "https://terezinharamos.com.br";
const arg = (process.argv[2] || PROD).replace(/\/$/, "");
const local = arg.match(/^http:\/\/(?:localhost|127\.0\.0\.1):(\d{2,5})$/);
let BASE = PROD;
if (local) {
  BASE = `http://localhost:${Number.parseInt(local[1], 10)}`;
} else if (arg !== PROD) {
  console.error(`Endereço não aceito: ${arg}. Use ${PROD} ou http://localhost:<porta>.`);
  process.exit(2);
}

function htmlFiles(dir) {
  const skip = new Set(["node_modules", ".git", "contexto", "tools", "tests", "docs", ".playwright-mcp", ".venv-fontes"]);
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return skip.has(entry.name) ? [] : htmlFiles(full);
    return entry.name.endsWith(".html") ? [full] : [];
  });
}

const HASHED = /assets\/v\/[^"'?\s,)]+?\.[0-9a-f]{10}\.[a-z0-9]+/g;

/** Cópias citadas pelas páginas e pelo style.min.css: precisam estar no ar. */
const cited = new Set();
for (const file of [...htmlFiles(ROOT), path.join(ROOT, "assets/css/style.min.css")]) {
  for (const m of fs.readFileSync(file, "utf8").matchAll(HASHED)) cited.add(m[0]);
}

/** Todas as cópias do repositório, inclusive as versões anteriores mantidas. */
function hashedFiles(dir = path.join(ROOT, "assets", "v")) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? hashedFiles(path.join(dir, e.name)) : [path.relative(ROOT, path.join(dir, e.name)).split(path.sep).join("/")]
  );
}
const refs = new Set([...hashedFiles(), ...cited]);

/*
 * Trava: só confere quando a home no ar já cita o mesmo CSS que a home local.
 * Pedir os nomes novos antes do deploy daria 404, e a Cloudflare guarda 404
 * por 3 minutos na borda (sem a exceção 400–599 da regra): as páginas novas
 * ficariam sem CSS logo depois do deploy.
 */
async function deployArrived() {
  const css = (html) => (html.match(/assets\/v\/css\/style\.min\.[0-9a-f]{10}\.css/) || [])[0];
  const local = css(fs.readFileSync(path.join(ROOT, "index.html"), "utf8"));
  const live = css(await (await fetch(`${BASE}/`, { cache: "no-store" })).text());
  if (local === live) return true;
  console.error(`A home em ${BASE} ainda cita ${live || "outro CSS"}; a local cita ${local}.`);
  console.error("O deploy ainda não chegou (ou o repositório local não é o da main). Nada foi pedido; rode de novo depois do deploy.");
  return false;
}

async function main() {
  if (!(await deployArrived())) process.exit(2);
  let bad = 0;
  for (const ref of [...refs].sort((x, y) => x.localeCompare(y))) {
    const expected = ref.match(/\.([0-9a-f]{10})\.[a-z0-9]+$/)[1];
    const res = await fetch(`${BASE}/${ref}`);
    const body = Buffer.from(await res.arrayBuffer());
    const got = crypto.createHash("sha256").update(body).digest("hex").slice(0, expected.length);
    const ok = res.ok && got === expected;
    if (!ok) bad++;
    const tag = cited.has(ref) ? "" : "  (versão anterior)";
    console.log(`${ok ? "ok  " : "ERRO"} ${ref}${tag}${ok ? "" : `  (status ${res.status}, hash servido ${got})`}`);
  }
  console.log(bad ? `\n${bad} arquivo(s) diferente(s) do esperado.` : `\n${refs.size} arquivos conferidos (${cited.size} citados pelas páginas).`);
  process.exit(bad ? 1 : 0);
}

main().catch((err) => {
  console.error(`Falha ao conferir ${BASE}: ${err.message}`);
  process.exit(1);
});
