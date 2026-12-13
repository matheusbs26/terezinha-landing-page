#!/usr/bin/env node
/*
 * Confere, depois de um deploy, se o site no ar entrega para cada
 * `assets/...?v=<hash>` citado pelas páginas exatamente o arquivo com esse
 * hash.
 *
 * Por que existe: com a regra de cache longo da Cloudflare (README, seção
 * Cache), um arquivo versionado fica até 1 mês na borda e 1 ano no
 * navegador. O CDN do GitHub Pages parece ignorar a query string. Se, logo
 * depois do deploy, algum nó dele ainda entregar o arquivo antigo para a URL
 * nova, a Cloudflare guardaria o conteúdo velho com o hash novo. É raro, mas
 * este script mostra na hora. Se acusar diferença, purgue na Cloudflare só as
 * URLs listadas (Caching → Configuration → Custom Purge → URL) e rode de novo.
 *
 * Uso: node tools/check-deploy.js [https://terezinharamos.com.br]
 * Só faz GET de arquivos estáticos; não toca em páginas de medição.
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const ROOT = path.join(__dirname, "..");
const BASE = (process.argv[2] || "https://terezinharamos.com.br").replace(/\/$/, "");

function htmlFiles(dir) {
  const skip = new Set(["node_modules", ".git", "contexto", "tools", "tests", "docs", ".playwright-mcp", ".venv-fontes"]);
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return skip.has(entry.name) ? [] : htmlFiles(full);
    return entry.name.endsWith(".html") ? [full] : [];
  });
}

const refs = new Set();
for (const file of htmlFiles(ROOT)) {
  for (const m of fs.readFileSync(file, "utf8").matchAll(/\/?(assets\/[^"'?\s]+)\?v=([0-9a-f]+)/g)) {
    refs.add(`${m[1]}?v=${m[2]}`);
  }
}
for (const m of fs.readFileSync(path.join(ROOT, "assets/css/style.min.css"), "utf8").matchAll(/url\("\.\.\/(fonts\/[^"?]+)\?v=([0-9a-f]+)"\)/g)) {
  refs.add(`assets/${m[1]}?v=${m[2]}`);
}

async function main() {
  let bad = 0;
  for (const ref of [...refs].sort((x, y) => x.localeCompare(y))) {
    const expected = ref.split("?v=")[1];
    const res = await fetch(`${BASE}/${ref}`);
    const body = Buffer.from(await res.arrayBuffer());
    const got = crypto.createHash("sha256").update(body).digest("hex").slice(0, expected.length);
    const ok = res.ok && got === expected;
    if (!ok) bad++;
    console.log(`${ok ? "ok  " : "ERRO"} ${ref}${ok ? "" : `  (status ${res.status}, hash servido ${got})`}`);
  }
  console.log(bad ? `\n${bad} arquivo(s) diferente(s) do esperado.` : `\n${refs.size} arquivos conferidos.`);
  process.exit(bad ? 1 : 0);
}

main().catch((err) => {
  console.error(`Falha ao conferir ${BASE}: ${err.message}`);
  process.exit(1);
});
