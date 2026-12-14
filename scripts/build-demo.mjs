import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "dist", "demo");
const compiled = mkdtempSync(join(tmpdir(), "meeting-follow-up-demo-"));

const sources = [
  "demo/browser.ts",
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
    ...sources.map((source) => {
      const file = source.replace(/\.ts$/, ".js");
      return [join(compiled, file), file];
    }),
  ];

  for (const [source, relativePath] of assets) {
    const destination = join(output, relativePath);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(source, destination);
  }
  // Inline the original drawing so it can share the page's motion controls.
  const template = readFileSync(join(root, "demo", "index.html"), "utf8");
  const art = readFileSync(join(root, "demo", "notebook.svg"), "utf8");
  // Keep the new markup and its assets together when returning visitors have a cached demo.
  let page = template.replace("<!-- notebook illustration -->", art);
  for (const asset of ["styles.css", "demo/browser.js", "favicon.svg"]) {
    const version = createHash("sha256").update(readFileSync(join(output, asset))).digest("hex").slice(0, 12);
    page = page.replaceAll(`"./${asset}"`, `"./${asset}?v=${version}"`);
  }
  writeFileSync(join(output, "index.html"), page);
  writeFileSync(join(output, ".nojekyll"), "");
  console.log("Built the public demo in dist/demo.");
} finally {
  rmSync(compiled, { recursive: true, force: true });
}
