import assert from "node:assert/strict";
import test from "node:test";
import { checkProject, type Node } from "@tsoniclang/tsts";
import { createTargetSourceProgram } from "../public/source.js";

test("a declaration, a label and a shorthand select only the appropriate source symbol", () => {
  const path = "/src/main.ts";
  const result = checkProject({
    useCaseSensitiveFileNames: true,
    includeBundledLibraries: true,
    currentDirectory: "/src",
    compilerOptions: { strict: true, target: "es2022", lib: ["es5"] },
    rootFiles: [path],
    files: new Map([[path, `
      const count = 1;
      count: for (;;) { break count; }
      const pair = { count };
      const selected = pair.count;
    `]]),
  });
  assert.equal(result.kind, "program");
  const checked = result.program;
  assert.deepEqual(checked.diagnostics.map(issue => issue.code), []);
  const source = createTargetSourceProgram(checked);
  const file = checked.getSourceFile(path);
  assert.ok(file);
  const { ast, navigation } = source;
  const references: Node[] = [];
  const pending: Node[] = [file];
  for (const node of pending) {
    if (ast.is.IsIdentifier(node) && ast.text(node) === "count") references.push(node);
    ast.forEachChild(node, child => pending.push(child));
  }
  assert.equal(references.length, 5);
  const local = pending.find(node => ast.is.IsVariableDeclaration(node) && ast.text(ast.name(node)) === "count");
  assert.ok(local);
  const labels = references.filter(node => {
    const parent = ast.parent(node);
    return ast.is.IsLabeledStatement(parent) || ast.is.IsBreakStatement(parent);
  });
  assert.equal(labels.length, 2);
  for (const label of labels) assert.ok(navigation.sourceReferenceFor(label) === undefined);
  const name = references.find(node => ast.is.IsShorthandPropertyAssignment(ast.parent(node)));
  const member = references.find(node => ast.is.IsPropertyAccessExpression(ast.parent(node)));
  assert.ok(name && member);
  assert.ok(navigation.sourceReferenceFor(name)?.declaration === local);
  assert.ok(navigation.sourceReferenceFor(member)?.declaration === ast.parent(name));
});

test("navigation admits the original implementation, not a declaration or a second project's file", () => {
  const root = "/src/main.mts";
  const project = () => {
    const result = checkProject({
      useCaseSensitiveFileNames: true,
      includeBundledLibraries: true,
      currentDirectory: "/src",
      compilerOptions: { strict: true, target: "es2022", module: "esnext", moduleResolution: "bundler", lib: ["es5"] },
      rootFiles: [root],
      files: new Map([
        [root, [
          'export { run } from "./live.mjs";',
          'export { read } from "./library.mjs";',
          'export { run as again } from "./live.mjs";',
        ].join("\n")],
        ["/src/live.mts", "export function run(): number { return 1; }"],
        ["/src/library.d.mts", "export declare function read(): number;"],
      ]),
    });
    assert.equal(result.kind, "program");
    assert.deepEqual(result.program.diagnostics.map(issue => issue.code), []);
    return result.program;
  };

  const checked = project();
  const { ast, navigation } = createTargetSourceProgram(checked);
  const main = checked.getSourceFile(root);
  const live = checked.getSourceFile("/src/live.mts");
  const library = checked.getSourceFile("/src/library.d.mts");
  assert.ok(main && live && library);
  assert.equal(ast.isDeclarationFile(live), false);
  assert.equal(ast.isDeclarationFile(library), true);
  assert.equal(navigation.sourceFiles.length, 2);
  assert.ok(navigation.sourceFiles.includes(main) && navigation.sourceFiles.includes(live));
  assert.ok(navigation.isProjectDeclaration(ast.statements(live)[0]));
  assert.ok(!navigation.isProjectDeclaration(ast.statements(library)[0]));

  const imports = ast.imports(main);
  const expected = [live, library, live];
  assert.equal(imports.length, expected.length);
  for (const [position, specifier] of imports.entries()) {
    assert.ok(checked.resolveModuleSourceFile(specifier) === expected[position]);
    const selection = navigation.moduleSpecifierResolution(specifier);
    if (expected[position] === library) {
      assert.equal(selection.kind, "non-project");
    } else {
      assert.ok(selection.kind === "project" && selection.sourceFile === live);
    }
  }
  for (const edges of [navigation.moduleDependencies(main), navigation.moduleReferences(main)]) {
    assert.equal(edges.length, 1);
    assert.ok(edges[0]?.sourceFile === live);
  }
  const exports = navigation.moduleExports(main);
  assert.deepEqual(exports.map(entry => entry.exportName), ["again", "run"]);
  assert.ok(exports.every(entry => entry.sourceFile === live));

  const other = project().getSourceFile(root);
  assert.ok(other && other !== main);
  assert.throws(() => navigation.moduleExports(other), TypeError);
});
