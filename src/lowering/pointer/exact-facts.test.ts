import assert from "node:assert/strict";
import { test } from "node:test";
import type { Node, SourceFile, SourceSemanticsModule } from "@tsoniclang/tsts";
import { checkProject, createSourceSemanticsExtension } from "@tsoniclang/tsts";
import { createTargetSourceProgram } from "@tsonic/target-api/source";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

import { lowerPointers } from "./transform.js";

const markerModule = "./markers.js";
const markerSemantics = [{
  moduleSpecifier: markerModule,
  capabilities: ["type-marker", "call-marker"],
  exports: [
    { kind: "type-marker", exportName: "Pointer", marker: "pointer" },
    { kind: "call-marker", exportName: "loadPointer", marker: "load" },
  ],
}] satisfies readonly SourceSemanticsModule[];

const markerDeclarations = `export interface Pointer<T> { value: T }
export declare function loadPointer<T>(pointer: Pointer<T>): T;
export declare const ordinary: number;
`;

test("preserves explicit pointer result typing across control-flow opaque expressions", () => {
  const fixture = checkedFixture(`import type { Pointer } from "./markers.js";
import { loadPointer } from "./markers.js";

interface Box { value: number }
declare function fail(): never;
let pointer: Pointer<Box> | undefined = undefined;
export const value = loadPointer<Box>(pointer ?? fail()).value;
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);
  const assertions: Node[] = [];
  visit(result.syntax, result.sourceFile, (node) => {
    if (result.syntax.ast.is.IsAsExpression(node)) {
      assertions.push(node);
    }
  });

  assert.equal(assertions.length, 1);
  const assertionType = result.syntax.ast.as.AsAsExpression(assertions[0])?.Type;
  assert.equal(
    qualifiedTypeName(result.syntax, assertionType),
    "tsonicTypeScriptRuntime.Location",
  );
});

test("removes exact unused pointer markers without adding the target runtime", () => {
  const fixture = checkedFixture(`import { loadPointer, ordinary } from "./markers.js";

export const value = ordinary;
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);

  assert.equal(result.operationCount, 0);
  assert.equal(result.runtimeAlias, undefined);
  assert.deepEqual(
    namedImportBindings(result.syntax, result.sourceFile, markerModule),
    ["ordinary"],
  );
  assert.deepEqual(importModules(result.syntax, result.sourceFile), [
    markerModule,
  ]);
});

function checkedFixture(sourceText: string): {
  readonly source: TargetSourceProgram;
  readonly sourceFile: SourceFile;
} {
  const compilation = checkProject({
    includeBundledLibraries: true,
    useCaseSensitiveFileNames: true,
    currentDirectory: "/src",
    files: new Map(Object.entries({
      "/src/index.ts": sourceText,
      "/src/markers.ts": markerDeclarations,
    })),
    rootFiles: ["/src/index.ts"],
    compilerOptions: {
      module: "esnext",
      moduleResolution: "bundler",
      strict: true,
      target: "es2022",
    },
    extensions: [createSourceSemanticsExtension({ modules: markerSemantics })],
  });
  assert.equal(compilation.kind, "program");
  const checked = compilation.program;
  assert.equal(checked.diagnostics.length, 0);
  assert.equal(checked.extensionDiagnostics.length, 0);
  const source = createTargetSourceProgram(checked);
  const sourceFile = source.navigation.sourceFiles.find(
    (candidate) => source.ast.getFileName(candidate) === "/src/index.ts",
  );
  assert.ok(sourceFile !== undefined);
  return { source, sourceFile };
}

function visit(
  source: Pick<TargetSourceProgram, "ast">,
  root: Node,
  callback: (node: Node) => void,
): void {
  callback(root);
  for (const child of source.ast.children(root)) {
    if (child !== undefined) {
      visit(source, child, callback);
    }
  }
}

function qualifiedTypeName(
  source: Pick<TargetSourceProgram, "ast">,
  node: Node | undefined,
): string {
  assert.ok(node !== undefined && source.ast.is.IsTypeReferenceNode(node));
  const reference = source.ast.as.AsTypeReferenceNode(node);
  assert.ok(reference?.TypeName !== undefined);
  return entityName(source, reference.TypeName);
}

function entityName(source: Pick<TargetSourceProgram, "ast">, node: Node): string {
  if (!source.ast.is.IsQualifiedName(node)) {
    return source.ast.text(node);
  }
  const qualified = source.ast.as.AsQualifiedName(node);
  assert.ok(qualified?.Left !== undefined && qualified.Right !== undefined);
  return `${entityName(source, qualified.Left)}.${entityName(source, qualified.Right)}`;
}

function importModules(
  source: Pick<TargetSourceProgram, "ast">,
  sourceFile: SourceFile,
): readonly string[] {
  return source.ast.statements(sourceFile).flatMap((statement) => {
    if (!source.ast.is.IsImportDeclaration(statement)) {
      return [];
    }
    const declaration = source.ast.as.AsImportDeclaration(statement);
    return declaration?.ModuleSpecifier === undefined
      ? []
      : [source.ast.text(declaration.ModuleSpecifier)];
  });
}

function namedImportBindings(
  source: Pick<TargetSourceProgram, "ast">,
  sourceFile: SourceFile,
  moduleName: string,
): readonly string[] {
  for (const statement of source.ast.statements(sourceFile)) {
    if (!source.ast.is.IsImportDeclaration(statement)) {
      continue;
    }
    const declaration = source.ast.as.AsImportDeclaration(statement);
    if (
      declaration?.ModuleSpecifier === undefined ||
      source.ast.text(declaration.ModuleSpecifier) !== moduleName ||
      declaration.ImportClause === undefined ||
      !source.ast.is.IsImportClause(declaration.ImportClause)
    ) {
      continue;
    }
    const clause = source.ast.as.AsImportClause(declaration.ImportClause);
    if (
      clause?.NamedBindings === undefined ||
      !source.ast.is.IsNamedImports(clause.NamedBindings)
    ) {
      return [];
    }
    const named = source.ast.as.AsNamedImports(clause.NamedBindings);
    return Object.freeze((named?.Elements?.Nodes ?? []).map((element) =>
      source.ast.text(source.ast.name(element))
    ));
  }
  return [];
}
