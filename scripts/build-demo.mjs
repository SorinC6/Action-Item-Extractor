import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "dist", "demo");
const compiled = mkdtempSync(join(tmpdir(), "meeting-follow-up-demo-"));

const sources = [
  "demo/browser.ts",
  "demo/editor.ts",
  "demo/draft.ts",
  "demo/samples.ts",
  "lib/local-extraction.ts",
  "lib/contracts.ts",
];

try {
  execFileSync(process.execPath, [
    join(root, "node_modules", "typescript", "bin", "tsc"),
    "--target", "ES2022",
    "--module", "NodeNext",
    "--lib", "ES2022,DOM,DOM.Iterable",
    "--strict",
    "--skipLibCheck",
    "--noEmitOnError",
    "--rewriteRelativeImportExtensions",
    "--rootDir", root,
    "--outDir", compiled,
    ...sources,
  ], { cwd: root, stdio: "inherit" });

  // Replace only the generated demo directory and copy the files meant for public hosting.
  rmSync(output, { recursive: true, force: true });
  const assets = [
    ...[
      ["bricolage-grotesque", "standard", "bricolage"],
      ["dm-sans", "wght", "dm-sans"],
    ].flatMap(([family, variant, name]) => {
      const dir = join(root, "node_modules", "@fontsource-variable", family);
      return [
        [join(dir, "files", `${family}-latin-${variant}-normal.woff2`), `fonts/${name}.woff2`],
        [join(dir, "LICENSE"), `fonts/${name}-license.txt`],
      ];
    }),
    [join(root, "demo", "styles.css"), "styles.css"],
    [join(root, "demo", "favicon.svg"), "favicon.svg"],
  ];

  for (const [source, relativePath] of assets) {
    const destination = join(output, relativePath);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(source, destination);
  }

  // An entry point's query string doesn't carry over to its imports. Version the
  // entire module graph together, including changes to just the sample notes.
  const modules = sources.map((source) => {
    const file = source.replace(/\.ts$/, ".js");
    return [file, readFileSync(join(compiled, file), "utf8")];
  });
  const moduleVersion = createHash("sha256").update(JSON.stringify(modules)).digest("hex").slice(0, 12);
  for (const [file, source] of modules) {
    // Work backwards over real imports, leaving import-like text in transcripts alone.
    const { statements } = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
    let code = source;
    for (const statement of [...statements].reverse()) {
      if (!statement.moduleSpecifier) continue;
      const end = statement.moduleSpecifier.end - 1;
      code = code.slice(0, end) + `?v=${moduleVersion}` + code.slice(end);
    }
    const destination = join(output, file);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, code);
  }

  // Inline the original drawing so it can share the page's motion controls.
  const template = readFileSync(join(root, "demo", "index.html"), "utf8");
  const art = readFileSync(join(root, "demo", "notebook.svg"), "utf8");
  // Keep the new markup and its assets together when returning visitors have a cached demo.
  let page = template.replace("<!-- notebook illustration -->", art);
  page = page.replace('"./demo/browser.js"', `"./demo/browser.js?v=${moduleVersion}"`);
  for (const asset of ["styles.css", "favicon.svg"]) {
    const version = createHash("sha256").update(readFileSync(join(output, asset))).digest("hex").slice(0, 12);
    page = page.replaceAll(`"./${asset}"`, `"./${asset}?v=${version}"`);
  }
  writeFileSync(join(output, "index.html"), page);
  writeFileSync(join(output, ".nojekyll"), "");
  console.log("Built the public demo in dist/demo.");
} finally {
  rmSync(compiled, { recursive: true, force: true });
}
