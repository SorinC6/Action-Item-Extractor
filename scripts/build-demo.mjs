import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
    [join(root, "demo", "index.html"), "index.html"],
    [join(root, "demo", "styles.css"), "styles.css"],
    [join(root, "public", "favicon.svg"), "favicon.svg"],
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
  writeFileSync(join(output, ".nojekyll"), "");
  console.log("Built the public demo in dist/demo.");
} finally {
  rmSync(compiled, { recursive: true, force: true });
}
