import assert from "node:assert/strict";
import { test } from "node:test";
import type { Node, SourceFile } from "@tsoniclang/tsts";
import { KindTypeKeyword } from "@tsoniclang/tsts";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

import {
  checkedPointerFixture as checkedFixture,
  containsNode,
  importModules,
  namedImportBindings,
  variableDeclarationNamed,
  visit,
} from "./pointer.test-support.js";
import { lowerPointers } from "./transform.js";

test("lowers exact pointer facts on the checked TS-Go AST", () => {
  const fixture = checkedFixture(`import type { Pointer } from "./markers.js";
import { allocatePointer, loadPointer, storePointer } from "./markers.js";

function increment(pointer: Pointer<number>): void {
  storePointer(pointer, loadPointer(pointer) + 1);
}

const pointer = allocatePointer<number>(10);
increment(pointer);
console.log(loadPointer(pointer));
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);

  assert.equal(result.operationCount, 4);
  assert.equal(result.pointerTypeCount, 1);
  assert.equal(result.locationBindingCount, 0);
  assert.equal(result.runtimeAlias, "tsonicTypeScriptRuntime");
  assert.deepEqual(importModules(result.syntax, result.sourceFile), [
    "@tsonic/typescript-runtime",
  ]);
  assert.equal(countTypeReferencesNamed(result.syntax, result.sourceFile, "Location"), 1);
  assert.equal(countPropertyAccessesNamed(result.syntax, result.sourceFile, "value"), 4);
  assert.equal(countBinaryAssignments(result.syntax, result.sourceFile), 4);
  assert.ok(result.syntax.encode(result.sourceFile).byteLength > 0);
});

test("preserves an addressed local value and binds one live location companion", () => {
  const fixture = checkedFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer, storePointer } from "./markers.js";

function increment(pointer: Pointer<number>): void {
  storePointer(pointer, loadPointer(pointer) + 1);
}

export function run(): [number, number, { value: number }] {
  let value: number = 10;
  const alias = addressOf(value);
  increment(alias);
  value += 1;
  return [value, loadPointer(alias), { value }];
}
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);

  assert.equal(result.locationBindingCount, 1);
  const valueDeclaration = variableDeclarationNamed(
    result.syntax,
    result.sourceFile,
    "value",
  );
  assert.equal(
    result.syntax.ast.kindName(valueDeclaration.Type),
    "KindNumberKeyword",
  );
  assert.equal(result.syntax.ast.text(valueDeclaration.Initializer), "10");
  const locationDeclaration = variableDeclarationNamed(
    result.syntax,
    result.sourceFile,
    "value$location",
  );
  assert.equal(
    callName(result.syntax, locationDeclaration.Initializer),
    "tsonicTypeScriptRuntime.boundLocation",
  );
  assert.equal(
    countPropertyAccessesNamed(result.syntax, result.sourceFile, "value"),
    3,
  );
});

test("preserves a public parameter while binding its live location flow", () => {
  const fixture = checkedFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer, storePointer } from "./markers.js";

export function update(
  value: number,
  value$location: string,
  value$next: string,
): [number, number, string, string] {
  const pointer: Pointer<number> = addressOf(value);
  value += 1;
  storePointer(pointer, loadPointer(pointer) + 1);
  return [value, loadPointer(pointer), value$location, value$next];
}
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);

  assert.equal(result.locationBindingCount, 1);
  const location = variableDeclarationNamed(
    result.syntax,
    result.sourceFile,
    "value$location2",
  );
  assert.equal(
    callName(result.syntax, location.Initializer),
    "tsonicTypeScriptRuntime.boundLocation",
  );
  assert.equal(
    countPropertyAccessesNamed(result.syntax, result.sourceFile, "value"),
    3,
  );
  assert.equal(
    countParametersNamed(result.syntax, result.sourceFile, "value$next2"),
    1,
  );
});

test("keeps parameter defaults outside the promoted body", () => {
  const fixture = checkedFixture(`import { addressOf, loadPointer } from "./markers.js";

export function read(value: number, before = value): [number, number] {
  const pointer = addressOf(value);
  value += 1;
  return [before, loadPointer(pointer)];
}
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);
  const declaration = functionDeclarationNamed(
    result.syntax,
    result.sourceFile,
    "read",
  );
  const defaultValue = result.syntax.ast.as.AsParameterDeclaration(
    result.syntax.ast.parameters(declaration)[1],
  )?.Initializer;
  assert.ok(defaultValue !== undefined);
  assert.equal(result.syntax.ast.text(defaultValue), "value");
});

test("inserts parameter locations after directive prologues", () => {
  const fixture = checkedFixture(`import { addressOf, loadPointer } from "./markers.js";

export function read(value: number): number {
  "use strict";
  const pointer = addressOf(value);
  return loadPointer(pointer);
}
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);
  const declaration = functionDeclarationNamed(
    result.syntax,
    result.sourceFile,
    "read",
  );
  const body = result.syntax.ast.body(declaration);
  assert.ok(body !== undefined);
  const statements = result.syntax.ast.statements(body);
  const first = statements[0];
  assert.ok(first !== undefined && result.syntax.ast.is.IsExpressionStatement(first));
  const directive = result.syntax.ast.as.AsExpressionStatement(first)?.Expression;
  assert.ok(directive !== undefined && result.syntax.ast.is.IsStringLiteral(directive));
  assert.equal(result.syntax.ast.text(directive), "use strict");
  const location = variableDeclarationNamed(
    result.syntax,
    result.sourceFile,
    "value$location",
  );
  assert.equal(
    callName(result.syntax, location.Initializer),
    "tsonicTypeScriptRuntime.boundLocation",
  );
  assert.ok(statements[1] !== undefined);
  assert.ok(containsNode(result.syntax, statements[1], location.node));
});

test("binds addressed parameters in expression-bodied arrows", () => {
  const fixture = checkedFixture(`import { addressOf, storePointer } from "./markers.js";

export const update = (value: number, before = value): [number, number] =>
  (storePointer(addressOf(value), value + 1), [before, value]);
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);
  const declaration = variableDeclarationNamed(
    result.syntax,
    result.sourceFile,
    "update",
  );
  assert.ok(declaration.Initializer !== undefined);
  assert.ok(result.syntax.ast.is.IsArrowFunction(declaration.Initializer));
  const body = result.syntax.ast.body(declaration.Initializer);
  assert.ok(body !== undefined && result.syntax.ast.is.IsBlock(body));
  assert.equal(result.locationBindingCount, 1);
});

test("addresses properties and elements without reevaluating bases or keys", () => {
  const fixture = checkedFixture(`import { addressOf, loadPointer, storePointer } from "./markers.js";

const record = { value: 10 };
const values = [20];
const field = addressOf(record.value);
const element = addressOf(values[0]);
storePointer(field, loadPointer(element));
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);

  assert.equal(
    countCallsNamed(result.syntax, result.sourceFile, "propertyLocation"),
    2,
  );
  assert.equal(
    countCallsNamed(result.syntax, result.sourceFile, "nestedPropertyLocation"),
    0,
  );
});

test("does not lower a same-spelled local function", () => {
  const fixture = checkedFixture(`import { allocatePointer } from "./markers.js";

function loadPointer(value: number): number { return value + 1; }
const pointer = allocatePointer(10);
export const result = loadPointer(10);
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);

  assert.equal(result.operationCount, 1);
  assert.equal(countCallsNamed(result.syntax, result.sourceFile, "loadPointer"), 1);
});

test("retains a selected namespace import when ordinary members still use it", () => {
  const fixture = checkedFixture(`import * as markers from "./markers.js";

const pointer = markers.allocatePointer(10);
export const ordinary = markers.ordinary;
export const value = markers.loadPointer(pointer);
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);

  assert.equal(result.operationCount, 2);
  assert.deepEqual(importModules(result.syntax, result.sourceFile), [
    "./markers.js",
  ]);
  assert.equal(countCallsNamed(result.syntax, result.sourceFile, "allocatePointer"), 0);
  assert.equal(countCallsNamed(result.syntax, result.sourceFile, "loadPointer"), 0);
});

test("removes only selected marker specifiers from a mixed named import", () => {
  const fixture = checkedFixture(`import { allocatePointer, ordinary } from "./markers.js";

const pointer = allocatePointer(10);
export const value = ordinary;
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);

  assert.deepEqual(
    namedImportBindings(result.syntax, result.sourceFile, "./markers.js"),
    ["ordinary"],
  );
  assert.equal(countCallsNamed(result.syntax, result.sourceFile, "allocatePointer"), 0);
});

test("selects a collision-free runtime namespace", () => {
  const fixture = checkedFixture(`import { allocatePointer, equalPointer } from "./markers.js";

const tsonicTypeScriptRuntime = "source binding";
const pointer = allocatePointer(10);
export const value = [
  tsonicTypeScriptRuntime,
  equalPointer(pointer, pointer),
];
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);

  assert.equal(result.runtimeAlias, "tsonicTypeScriptRuntime2");
});

test("uses a type-only runtime import when only Pointer<T> is lowered", () => {
  const fixture = checkedFixture(`import type { Pointer } from "./markers.js";

export type NumberPointer = Pointer<number>;
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);

  assert.equal(result.operationCount, 0);
  assert.equal(result.pointerTypeCount, 1);
  assert.equal(
    runtimeImportPhase(result.syntax, result.sourceFile),
    KindTypeKeyword,
  );
});

test("reserves a type-only runtime namespace against authored names", () => {
  const fixture = checkedFixture(`import type { Pointer } from "./markers.js";

const tsonicTypeScriptRuntime = "source binding";
export type NumberPointer = Pointer<number>;
export const sourceBinding = tsonicTypeScriptRuntime;
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);

  assert.equal(result.operationCount, 0);
  assert.equal(result.pointerTypeCount, 1);
  assert.equal(result.runtimeAlias, "tsonicTypeScriptRuntime2");
  assert.equal(
    runtimeImportPhase(result.syntax, result.sourceFile),
    KindTypeKeyword,
  );
});

function functionDeclarationNamed(
  source: Pick<TargetSourceProgram, "ast">,
  sourceFile: SourceFile,
  name: string,
) {
  let found: Node | undefined;
  visit(source, sourceFile, (node) => {
    if (!source.ast.is.IsFunctionDeclaration(node)) {
      return;
    }
    if (source.ast.text(source.ast.name(node)) === name) {
      found = node;
    }
  });
  assert.ok(found !== undefined);
  return found;
}

function runtimeImportPhase(
  source: Pick<TargetSourceProgram, "ast">,
  sourceFile: SourceFile,
): number | undefined {
  for (const statement of source.ast.statements(sourceFile)) {
    if (!source.ast.is.IsImportDeclaration(statement)) {
      continue;
    }
    const declaration = source.ast.as.AsImportDeclaration(statement);
    if (
      declaration?.ModuleSpecifier === undefined ||
      source.ast.text(declaration.ModuleSpecifier) !==
        "@tsonic/typescript-runtime" ||
      declaration.ImportClause === undefined ||
      !source.ast.is.IsImportClause(declaration.ImportClause)
    ) {
      continue;
    }
    const clause = source.ast.as.AsImportClause(declaration.ImportClause);
    return clause?.PhaseModifier;
  }
  return undefined;
}

function countTypeReferencesNamed(
  source: Pick<TargetSourceProgram, "ast">,
  sourceFile: SourceFile,
  name: string,
): number {
  let count = 0;
  visit(source, sourceFile, (node) => {
    if (!source.ast.is.IsTypeReferenceNode(node)) {
      return;
    }
    const reference = source.ast.as.AsTypeReferenceNode(node);
    if (
      reference?.TypeName !== undefined &&
      entityName(source, reference.TypeName).endsWith(name)
    ) {
      count += 1;
    }
  });
  return count;
}

function countPropertyAccessesNamed(
  source: Pick<TargetSourceProgram, "ast">,
  sourceFile: SourceFile,
  name: string,
): number {
  let count = 0;
  visit(source, sourceFile, (node) => {
    if (!source.ast.is.IsPropertyAccessExpression(node)) {
      return;
    }
    const access = source.ast.as.AsPropertyAccessExpression(node);
    if (access !== undefined && source.ast.text(access.name) === name) {
      count += 1;
    }
  });
  return count;
}

function countParametersNamed(
  source: Pick<TargetSourceProgram, "ast">,
  sourceFile: SourceFile,
  name: string,
): number {
  let count = 0;
  visit(source, sourceFile, (node) => {
    if (
      source.ast.is.IsParameterDeclaration(node) &&
      source.ast.text(source.ast.name(node)) === name
    ) {
      count += 1;
    }
  });
  return count;
}

function countBinaryAssignments(
  source: Pick<TargetSourceProgram, "ast">,
  sourceFile: SourceFile,
): number {
  let count = 0;
  visit(source, sourceFile, (node) => {
    if (
      source.ast.is.IsBinaryExpression(node) &&
      source.ast.as.AsBinaryExpression(node) !== undefined &&
      source.ast.operatorKindName(node) === "KindEqualsToken"
    ) {
      count += 1;
    }
  });
  return count;
}

function countCallsNamed(
  source: Pick<TargetSourceProgram, "ast">,
  sourceFile: SourceFile,
  name: string,
): number {
  let count = 0;
  visit(source, sourceFile, (node) => {
    if (!source.ast.is.IsCallExpression(node)) {
      return;
    }
    const call = source.ast.as.AsCallExpression(node);
    if (call !== undefined && callName(source, node).endsWith(name)) {
      count += 1;
    }
  });
  return count;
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

function callName(source: Pick<TargetSourceProgram, "ast">, node: Node | undefined): string {
  assert.ok(node !== undefined && source.ast.is.IsCallExpression(node));
  const call = source.ast.as.AsCallExpression(node);
  assert.ok(call?.Expression !== undefined);
  if (!source.ast.is.IsPropertyAccessExpression(call.Expression)) {
    return source.ast.text(call.Expression);
  }
  const property = source.ast.as.AsPropertyAccessExpression(call.Expression);
  assert.ok(property?.Expression !== undefined && property.name !== undefined);
  return `${source.ast.text(property.Expression)}.${source.ast.text(property.name)}`;
}

function entityName(source: Pick<TargetSourceProgram, "ast">, node: Node): string {
  if (!source.ast.is.IsQualifiedName(node)) {
    return source.ast.text(node);
  }
  const qualified = source.ast.as.AsQualifiedName(node);
  assert.ok(qualified?.Left !== undefined && qualified.Right !== undefined);
  return `${entityName(source, qualified.Left)}.${entityName(source, qualified.Right)}`;
}
