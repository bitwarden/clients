import * as fs from "fs";
import * as path from "path";

import * as ts from "typescript";

/**
 * The classifier runs in content scripts, in the background and in Node. This follows every import
 * that remains after compilation, so a dependency added further down is caught as well.
 */
const repositoryRoot = path.resolve(__dirname, "../../../../..");
const allowedOutside = [
  "apps/browser/src/autofill/services/autofill-constants.ts",
  "libs/common/src/autofill/constants/",
  "libs/common/src/vault/enums/",
];
const browserGlobals = ["chrome", "browser", "BrowserApi", "window", "document", "self"];

const ownFiles = fs
  .readdirSync(__dirname)
  .filter((name) => name.endsWith(".ts") && !/\.(spec|spec-util|type-test)\.ts$/.test(name))
  .map((name) => path.join(__dirname, name));

/** The JavaScript a file compiles to. Imports used only as types are gone from it. */
function compile(file: string): string {
  return ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  }).outputText;
}

/** The file an import leads to, or undefined when it leaves this repository. */
function resolveImport(from: string, specifier: string): string | undefined {
  const base = specifier.startsWith("@bitwarden/common/")
    ? path.join(repositoryRoot, "libs/common/src", specifier.slice("@bitwarden/common/".length))
    : specifier.startsWith(".")
      ? path.resolve(path.dirname(from), specifier)
      : undefined;
  return base && [`${base}.ts`, path.join(base, "index.ts")].find((file) => fs.existsSync(file));
}

function followImports(files: string[]) {
  const reached = new Set(files);
  const unresolved: string[] = [];
  for (const file of reached) {
    for (const { fileName } of ts.preProcessFile(compile(file)).importedFiles) {
      const target = resolveImport(file, fileName);
      if (target) {
        reached.add(target);
      } else {
        unresolved.push(`${path.relative(repositoryRoot, file)} imports ${fileName}`);
      }
    }
  }
  return { reached: [...reached], unresolved };
}

function identifiersIn(file: string): Set<string> {
  const identifiers = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isIdentifier(node)) {
      identifiers.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, compile(file), ts.ScriptTarget.ES2022));
  return identifiers;
}

describe("the field scoring module", () => {
  const { reached, unresolved } = followImports(ownFiles);

  it("finds the module's files", () => {
    expect(ownFiles.map((file) => path.basename(file))).toContain("classifier.ts");
  });

  it("uses no third-party package", () => {
    expect(unresolved).toEqual([]);
  });

  it("reaches nothing but constants outside its own directory", () => {
    const outside = reached
      .map((file) => path.relative(repositoryRoot, file).split(path.sep).join("/"))
      .filter((file) => !file.startsWith("apps/browser/src/autofill/field-scoring/"))
      .filter((file) => !allowedOutside.some((allowed) => file.startsWith(allowed)));

    expect(outside).toEqual([]);
  });

  it.each(ownFiles.map((file) => [path.basename(file), file]))(
    "uses no browser API in %s",
    (_, file) => {
      const identifiers = identifiersIn(file);

      expect(browserGlobals.filter((name) => identifiers.has(name))).toEqual([]);
    },
  );
});
