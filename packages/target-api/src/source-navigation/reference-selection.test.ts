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
