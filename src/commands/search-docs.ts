import { Command } from "commander";
import { readFileSync, readdirSync, existsSync } from "fs";
import { resolve, dirname, join } from "path";
import { fileURLToPath } from "url";
import chalk from "chalk";

// ─── Types ────────────────────────────────────────────────────────────────────

type OpenAPISpec = {
  info?: { version?: string };
  paths: Record<string, Record<string, OpenAPIOperation>>;
  components?: Record<string, Record<string, unknown>>;
};

type ApiVersion = "v1" | "v2";

type LoadedSpec = {
  api: ApiVersion;
  spec: OpenAPISpec;
};

type OpenAPIOperation = {
  summary?: string;
  description?: string;
  operationId?: string;
  tags?: string[];
  parameters?: OpenAPIParameter[];
  requestBody?: {
    content?: {
      "application/json"?: {
        schema?: OpenAPISchema;
      };
    };
  };
  /** Só na v2: rota(s) v1 equivalentes e o que mudou no contrato. */
  "x-uazapi"?: { routes?: string[]; changes?: string[] };
};

type OpenAPIParameter = {
  name: string;
  in: string;
  required?: boolean;
  description?: string;
  schema?: { type?: string; enum?: string[] };
  $ref?: string;
};

type SchemaProp = {
  type?: string;
  description?: string;
  enum?: string[];
  items?: { type?: string };
};

type OpenAPISchema = {
  properties?: Record<string, SchemaProp>;
  required?: string[];
  $ref?: string;
  allOf?: OpenAPISchema[];
  oneOf?: OpenAPISchema[];
  anyOf?: OpenAPISchema[];
};

type EndpointMatch = {
  api: ApiVersion;
  method: string;
  path: string;
  op: OpenAPIOperation;
  spec: OpenAPISpec;
};

type GuideSection = {
  name: string;
  body: string;
};

// ─── Loaders ──────────────────────────────────────────────────────────────────

/** v1 = rotas por instância (só header `token`); v2 = rotas por inbox (`token` + `inboxid`). */
const SPEC_FILES: { api: ApiVersion; file: string }[] = [
  { api: "v1", file: "uazapi-openapi.json" },
  { api: "v2", file: "uazapi-v2-openapi.json" },
];

function loadSpecs(only?: ApiVersion): LoadedSpec[] {
  const dir = dirname(fileURLToPath(import.meta.url));
  const loaded: LoadedSpec[] = [];
  for (const { api, file } of SPEC_FILES) {
    if (only && api !== only) continue;
    const specPath = resolve(dir, "../..", file);
    if (!existsSync(specPath)) continue; // instalação antiga sem a spec v2
    loaded.push({ api, spec: JSON.parse(readFileSync(specPath, "utf-8")) as OpenAPISpec });
  }
  if (loaded.length === 0) throw new Error("nenhuma spec OpenAPI encontrada (rode `npm run update-specs`)");
  return loaded;
}

// ─── $ref / allOf / oneOf ─────────────────────────────────────────────────────

/** Resolve um `$ref` local (`#/components/...`). Ref externa ou quebrada volta como está. */
function deref<T>(spec: OpenAPISpec, node: T): T {
  let current: unknown = node;
  for (let hops = 0; hops < 10; hops++) {
    const ref = (current as { $ref?: string } | undefined)?.$ref;
    if (!ref || !ref.startsWith("#/")) break;
    let target: unknown = spec;
    for (const key of ref.slice(2).split("/")) {
      target = (target as Record<string, unknown> | undefined)?.[key.replace(/~1/g, "/").replace(/~0/g, "~")];
    }
    if (!target) break;
    current = target;
  }
  return current as T;
}

/** Achata o schema do corpo em `properties` + `required`.
 *  allOf soma tudo; oneOf/anyOf (variantes) junta os campos e só exige o que todas exigem. */
function flattenSchema(spec: OpenAPISpec, raw: OpenAPISchema | undefined, depth = 0): OpenAPISchema {
  const schema = deref(spec, raw);
  if (!schema || depth > 6) return {};
  const properties: Record<string, SchemaProp> = {};
  const required = new Set<string>(schema.required ?? []);

  for (const [name, prop] of Object.entries(schema.properties ?? {})) {
    properties[name] = deref(spec, prop as SchemaProp & { $ref?: string });
  }
  for (const part of schema.allOf ?? []) {
    const flat = flattenSchema(spec, part, depth + 1);
    Object.assign(properties, flat.properties);
    for (const r of flat.required ?? []) required.add(r);
  }
  const variants = schema.oneOf ?? schema.anyOf;
  if (variants?.length) {
    const flats = variants.map((v) => flattenSchema(spec, v, depth + 1));
    for (const flat of flats) {
      for (const [name, prop] of Object.entries(flat.properties ?? {})) {
        properties[name] ??= prop;
      }
    }
    const common = flats
      .map((f) => new Set(f.required ?? []))
      .reduce((acc, set) => new Set([...acc].filter((x) => set.has(x))));
    for (const r of common) required.add(r);
  }
  return { properties, required: [...required] };
}

function resolvedParams(spec: OpenAPISpec, op: OpenAPIOperation): OpenAPIParameter[] {
  return (op.parameters ?? []).map((p) => deref(spec, p));
}

function bodySchema(match: EndpointMatch): OpenAPISchema | undefined {
  const raw = match.op.requestBody?.content?.["application/json"]?.schema;
  return raw ? flattenSchema(match.spec, raw) : undefined;
}

/** Rotas v1 que a operação v2 substitui (ex.: POST /chats/presence ← POST /message/presence). */
function v1Equivalents(op: OpenAPIOperation): string[] {
  return op["x-uazapi"]?.routes ?? [];
}

/** Loads and concatenates all SKILL.md files found under skills/*\/SKILL.md */
function loadAllSkills(): string {
  const dir = dirname(fileURLToPath(import.meta.url));
  const skillsRoot = resolve(dir, "../../skills");
  const parts: string[] = [];

  for (const entry of readdirSync(skillsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const skillFile = join(skillsRoot, entry.name, "SKILL.md");
    if (existsSync(skillFile)) {
      parts.push(readFileSync(skillFile, "utf-8"));
    }
  }

  return parts.join("\n\n");
}

// ─── SKILL.md parsing ─────────────────────────────────────────────────────────

function parseSkillSections(content: string): GuideSection[] {
  const sections: GuideSection[] = [];
  let current: GuideSection | null = null;

  for (const line of content.split("\n")) {
    if (line.startsWith("## ")) {
      if (current) sections.push(current);
      current = { name: line.slice(3).trim(), body: "" };
    } else if (current) {
      current.body += line + "\n";
    }
  }
  if (current) sections.push(current);
  return sections;
}

/** Splits query into words; a hit requires ALL words to appear somewhere in the text. */
function matchesAll(text: string, words: string[]): boolean {
  const t = text.toLowerCase();
  return words.every((w) => t.includes(w));
}

function searchGuide(sections: GuideSection[], query: string): GuideSection[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return sections.filter((s) => {
    const combined = (s.name + " " + s.body).toLowerCase();
    return matchesAll(combined, words);
  });
}

/** Returns first N lines of body that contain the query term (as context snippet). */
function guideExcerpt(section: GuideSection, query: string, maxLines = 6): string {
  const q = query.toLowerCase();
  const lines = section.body.split("\n");
  const hits: string[] = [];

  for (let i = 0; i < lines.length && hits.length < maxLines; i++) {
    if (lines[i].toLowerCase().includes(q)) {
      // include one line before for context
      if (i > 0 && !hits.includes(lines[i - 1])) hits.push(lines[i - 1]);
      hits.push(lines[i]);
    }
  }

  return hits.length ? hits.join("\n") : lines.slice(0, maxLines).join("\n");
}

// ─── Spec search ──────────────────────────────────────────────────────────────

const HTTP_METHODS = new Set(["get", "post", "put", "patch", "delete"]);

function searchSpecs(specs: LoadedSpec[], query: string): EndpointMatch[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const results: EndpointMatch[] = [];

  for (const { api, spec } of specs) {
    for (const [path, methods] of Object.entries(spec.paths)) {
      for (const [method, op] of Object.entries(methods)) {
        if (!HTTP_METHODS.has(method)) continue; // ex.: `parameters` no nível da rota
        const combined = [
          api,
          path,
          op.operationId ?? "",
          op.summary ?? "",
          op.description ?? "",
          ...(op.tags ?? []),
          ...v1Equivalents(op),
        ]
          .join(" ")
          .toLowerCase();

        if (matchesAll(combined, words)) {
          results.push({ api, method: method.toUpperCase(), path, op, spec });
        }
      }
    }
  }

  return results;
}

// ─── Tags / topics listing ────────────────────────────────────────────────────

function collectTags(spec: OpenAPISpec): Map<string, number> {
  const counts = new Map<string, number>();
  for (const methods of Object.values(spec.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      if (!HTTP_METHODS.has(method)) continue;
      for (const tag of op.tags ?? []) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
  }
  return counts;
}

// ─── Rendering helpers ────────────────────────────────────────────────────────

function propType(prop: SchemaProp): string {
  if (prop.enum) {
    const preview = prop.enum.slice(0, 4).join("|");
    return prop.enum.length > 4 ? `${preview}…` : preview;
  }
  if (prop.type === "array" && prop.items?.type) return `${prop.items.type}[]`;
  return prop.type ?? "any";
}

function bodyLines(schema: OpenAPISchema): string[] {
  if (!schema.properties) return [];
  const req = new Set(schema.required ?? []);
  const required: string[] = [];
  const optional: string[] = [];

  for (const [name, prop] of Object.entries(schema.properties)) {
    const t = propType(prop);
    (req.has(name) ? required : optional).push(`${name}:${t}`);
  }

  const lines: string[] = [];
  if (required.length) lines.push(`  body required : ${required.join("  ")}`);
  if (optional.length) lines.push(`  body optional : ${optional.join("  ")}`);
  return lines;
}

function paramLines(params: OpenAPIParameter[]): string[] {
  const lines: string[] = [];
  const header = params.filter((p) => p.in === "header");
  const path = params.filter((p) => p.in === "path");
  const query = params.filter((p) => p.in === "query");

  if (header.length)
    lines.push(
      `  headers       : ${header.map((p) => `${p.name}${p.required ? "*" : ""}`).join("  ")}`
    );

  if (path.length)
    lines.push(
      `  path params   : ${path.map((p) => `${p.name}:${p.schema?.type ?? "string"}`).join("  ")}`
    );
  if (query.length)
    lines.push(
      `  query params  : ${query
        .map((p) => `${p.name}:${p.schema?.type ?? "string"}${p.required ? "*" : ""}`)
        .join("  ")}`
    );
  return lines;
}

function methodColor(m: string): typeof chalk {
  if (m === "GET") return chalk.green;
  if (m === "DELETE") return chalk.red;
  if (m === "PATCH") return chalk.yellow;
  return chalk.blue;
}

// ─── Human-readable output ────────────────────────────────────────────────────

function printEndpoints(matches: EndpointMatch[], query: string): void {
  if (matches.length === 0) return;

  console.log(chalk.bold(`\n${matches.length} endpoint(s) para "${query}"\n`));

  for (const match of matches) {
    const { api, method, path, op } = match;
    const color = methodColor(method);
    const tags = op.tags?.join(", ") ?? "";

    console.log(chalk.dim("─".repeat(64)));
    process.stdout.write(
      `${api === "v2" ? chalk.magenta.bold("v2 ") : chalk.dim("v1 ")}${color.bold(`[${method}]`)} ${chalk.bold(path)}`
    );
    if (tags) process.stdout.write(chalk.dim(`  · ${tags}`));
    console.log();

    if (op.summary) console.log(`  ${op.summary}`);

    if (op.description) {
      const lines = op.description.split("\n").filter((l) => l.trim());
      for (const line of lines.slice(0, 4)) {
        if (line.trim() !== op.summary?.trim()) {
          console.log(chalk.dim(`  ${line.slice(0, 120)}`));
        }
      }
    }

    const params = resolvedParams(match.spec, op);
    if (params.length) {
      for (const l of paramLines(params)) console.log(l);
    }

    const schema = bodySchema(match);
    if (schema) {
      for (const l of bodyLines(schema)) console.log(l);
    }

    const v1 = v1Equivalents(op);
    if (v1.length) console.log(chalk.dim(`  substitui (v1): ${v1.join(", ")}`));
    for (const change of op["x-uazapi"]?.changes ?? []) {
      console.log(chalk.dim(`  mudou        : ${change.slice(0, 200)}`));
    }

    console.log();
  }
}

function printGuide(sections: GuideSection[], query: string): void {
  if (sections.length === 0) return;

  console.log(chalk.bold(`\n${sections.length} seção(ões) do guia para "${query}"\n`));

  for (const section of sections) {
    console.log(chalk.dim("─".repeat(64)));
    console.log(`${chalk.cyan.bold("[GUIA]")} ${chalk.bold(section.name)}`);
    const excerpt = guideExcerpt(section, query);
    for (const line of excerpt.split("\n")) {
      if (line.trim()) console.log(chalk.dim(`  ${line}`));
    }
    console.log();
  }
}

function print(
  endpoints: EndpointMatch[],
  guideSections: GuideSection[],
  query: string
): void {
  const total = endpoints.length + guideSections.length;

  if (total === 0) {
    console.log(chalk.yellow(`\nNenhum resultado para: "${query}"\n`));
    console.log(
      chalk.dim(`  Dica: use ${chalk.white("uazapi search-docs --list")} para ver tópicos disponíveis\n`)
    );
    return;
  }

  printGuide(guideSections, query);
  printEndpoints(endpoints, query);
}

// ─── JSON output ─────────────────────────────────────────────────────────────

function toJson(
  endpoints: EndpointMatch[],
  guideSections: GuideSection[],
  query: string,
  pretty: boolean
): void {
  const endpointMatches = endpoints.map((match) => {
    const { api, method, path, op } = match;
    const schema = bodySchema(match);

    const parameters = resolvedParams(match.spec, op).map((p) => ({
      name: p.name,
      in: p.in,
      required: Boolean(p.required),
      type: p.schema?.type,
      enum: p.schema?.enum,
    }));

    const requestBody = schema
      ? {
          required: schema.required ?? [],
          properties: schema.properties
            ? Object.fromEntries(
                Object.entries(schema.properties).map(([name, prop]) => [
                  name,
                  {
                    type: prop.type,
                    description: prop.description,
                    enum: prop.enum,
                    itemsType: prop.items?.type,
                  },
                ])
              )
            : undefined,
        }
      : undefined;

    const v1 = v1Equivalents(op);
    return {
      api,
      method,
      path,
      operationId: op.operationId,
      tags: op.tags ?? [],
      summary: op.summary,
      description: op.description ?? undefined,
      parameters: parameters.length ? parameters : undefined,
      requestBody,
      replacesV1: v1.length ? v1 : undefined,
      changesFromV1: op["x-uazapi"]?.changes,
    };
  });

  const guideMatches = guideSections.map((s) => ({
    section: s.name,
    content: s.body.trim(),
  }));

  const payload = {
    query,
    count: { endpoints: endpointMatches.length, guide: guideMatches.length },
    endpoints: endpointMatches,
    guide: guideMatches,
  };

  console.log(JSON.stringify(payload, null, pretty ? 2 : 0));
}

// ─── --list mode ──────────────────────────────────────────────────────────────

function printList(specs: LoadedSpec[], skillSections: GuideSection[], asJson: boolean): void {
  const sectionNames = skillSections.map((s) => s.name);

  if (asJson) {
    console.log(
      JSON.stringify(
        {
          api_tags: specs.flatMap(({ api, spec }) =>
            Array.from(collectTags(spec).entries()).map(([tag, count]) => ({ api, tag, endpoints: count }))
          ),
          guide_sections: sectionNames,
        },
        null,
        2
      )
    );
    return;
  }

  for (const { api, spec } of specs) {
    const label = api === "v2" ? "v2 — por inbox, headers token + inboxid" : "v1 — por instância, header token";
    console.log(chalk.bold(`\nTags da API ${label} · ${spec.info?.version ?? "?"} (use como query):\n`));
    for (const [tag, count] of collectTags(spec).entries()) {
      console.log(`  ${chalk.cyan(tag)} ${chalk.dim(`(${count} endpoints)`)}`);
    }
  }

  console.log(chalk.bold("\nSeções do guia (use com --section):\n"));
  for (const name of sectionNames) {
    console.log(`  ${chalk.yellow(name)}`);
  }
  console.log();
}

// ─── --section mode ───────────────────────────────────────────────────────────

function printSection(sections: GuideSection[], name: string, asJson: boolean): void {
  const q = name.toLowerCase();
  const match = sections.find((s) => s.name.toLowerCase().includes(q));

  if (!match) {
    const names = sections.map((s) => `  • ${s.name}`).join("\n");
    console.error(chalk.red(`\nSeção "${name}" não encontrada.\n`));
    console.error(chalk.dim(`Seções disponíveis:\n${names}\n`));
    process.exit(1);
  }

  if (asJson) {
    console.log(JSON.stringify({ section: match.name, content: match.body.trim() }, null, 2));
    return;
  }

  console.log(chalk.bold(`\n## ${match.name}\n`));
  console.log(match.body.trim());
  console.log();
}

// ─── Command registration ─────────────────────────────────────────────────────

export function registerSearchDocsCommand(program: Command): void {
  program
    .command("search-docs")
    .description(
      "Busca endpoints e guias da UAZAPI por palavra-chave — útil para agentes e devs"
    )
    .argument("[query]", "Termo de busca (obrigatório salvo com --list ou --section)")
    .option("--json", "Output JSON (machine-readable)")
    .option("--pretty", "Pretty-print JSON (implica --json)")
    .option("--list", "Lista tags da API e seções do guia disponíveis")
    .option("--section <nome>", "Retorna seção completa do guia pelo nome")
    .option("--api <versao>", "Só uma versão da API: v1 (por instância) ou v2 (por inbox)")
    .action(
      (
        query: string | undefined,
        options: {
          json?: boolean;
          pretty?: boolean;
          list?: boolean;
          section?: string;
          api?: string;
        }
      ) => {
        try {
          const asJson = Boolean(options.json || options.pretty);
          const only = options.api?.toLowerCase();
          if (only && only !== "v1" && only !== "v2") {
            throw new Error(`--api aceita v1 ou v2 (recebido: ${options.api})`);
          }
          const specs = loadSpecs(only as ApiVersion | undefined);
          const skillContent = loadAllSkills();
          const skillSections = parseSkillSections(skillContent);

          // --list: discovery mode
          if (options.list) {
            printList(specs, skillSections, asJson);
            return;
          }

          // --section: full section retrieval
          if (options.section) {
            printSection(skillSections, options.section, asJson);
            return;
          }

          // search mode (requires query)
          if (!query) {
            console.error(
              chalk.red(
                "\nForneca uma query. Exemplo: uazapi search-docs \"send text\"\n" +
                  "Ou use --list para ver tópicos disponíveis.\n"
              )
            );
            process.exit(1);
          }

          const endpoints = searchSpecs(specs, query);
          const guide = searchGuide(skillSections, query);

          if (asJson) {
            toJson(endpoints, guide, query, Boolean(options.pretty));
          } else {
            print(endpoints, guide, query);
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error(chalk.red(`Erro: ${msg}`));
          process.exit(1);
        }
      }
    );
}
