#!/usr/bin/env node
// Baixa as specs OpenAPI oficiais usadas pelo `uazapi search-docs`.
//
//   v1 (rotas por instância: /send/text, /message/presence…)  → uazapi-openapi.json
//   v2 (rotas por inbox, header `inboxid`: /messages, /chats/presence…) → uazapi-v2-openapi.json
//
// A v2 é publicada como "Orkesio API" em docs.orkesio.com e roda no mesmo
// servidor (*.uazapi.com). Uso: `npm run update-specs`.

import { writeFileSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const SPECS = [
  { api: "v1", url: "https://docs.uazapi.com/openapi-bundled.json", file: "uazapi-openapi.json" },
  { api: "v2", url: "https://docs.orkesio.com/openapi-bundled.json", file: "uazapi-v2-openapi.json" },
];

let failed = false;
for (const { api, url, file } of SPECS) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const spec = await res.json();
    if (!spec.paths || typeof spec.paths !== "object") throw new Error("resposta sem `paths`");
    writeFileSync(resolve(root, file), JSON.stringify(spec, null, 2) + "\n");
    console.log(`✓ ${api}: ${spec.info?.version ?? "?"} · ${Object.keys(spec.paths).length} rotas → ${file}`);
  } catch (err) {
    failed = true;
    console.error(`✗ ${api}: ${url} — ${err instanceof Error ? err.message : err}`);
  }
}
process.exit(failed ? 1 : 0);
