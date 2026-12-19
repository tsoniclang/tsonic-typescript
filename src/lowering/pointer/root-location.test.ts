import assert from "node:assert/strict";
import { test } from "node:test";
import type { Node, SourceFile } from "@tsoniclang/tsts";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

import {
  checkedPointerFixture,
  countCallsNamed,
  importModules,
  visit,
} from "./pointer.test-support.js";
import { lowerPointers } from "./transform.js";

test("emits one self-identifying class for retained root allocations", () => {
  const fixture = checkedPointerFixture(`
import type { Pointer } from "./markers.js";
import {
  allocatePointer,
  equalPointer,
  hashPointer,
  loadPointer,
  storePointer,
} from "./markers.js";

const first: Pointer<{ value: number }> = allocatePointer({ value: 1 });
const alias = first;
const second = allocatePointer({ value: 2 });
storePointer(first, { value: loadPointer(first).value + 1 });
export const result = [
  loadPointer(alias).value,
  equalPointer(first, alias),
  equalPointer(first, second),
  hashPointer(first) === hashPointer(alias),
];
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);

  assert.equal(result.operationCount, 9);
  assert.deepEqual(importModules(result.syntax, result.sourceFile), [
    "@tsonic/typescript-runtime",
  ]);
  assert.equal(countCallsNamed(result.syntax, result.sourceFile, "location"), 0);

  const rootClass = classNamed(
    result.syntax,
    result.sourceFile,
    "$RootLocation",
  );
  assert.equal(
    countConstructionsNamed(
      result.syntax,
      result.sourceFile,
      "$RootLocation",
    ),
    2,
  );
  assert.equal(
    assignmentValueKind(
      result.syntax,
      rootClass,
      "storageIdentity",
    ),
    "KindThisKeyword",
  );
  assert.equal(
    assignmentValueKind(result.syntax, rootClass, "storageKey"),
    "KindVoidExpression",
  );
  assert.equal(
    assignmentValueText(result.syntax, rootClass, "value"),
    "initial",
  );
});

test("reserves the root-location class against authored file bindings", () => {
  const fixture = checkedPointerFixture(`
import { allocatePointer } from "./markers.js";

class $RootLocation {}
const first = allocatePointer(1);
const second = allocatePointer(2);
export const result = [$RootLocation, first, second];
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);

  classNamed(result.syntax, result.sourceFile, "$RootLocation");
  classNamed(result.syntax, result.sourceFile, "$RootLocation2");
  assert.equal(
    countConstructionsNamed(
      result.syntax,
      result.sourceFile,
      "$RootLocation2",
    ),
    2,
  );
  assert.equal(countCallsNamed(result.syntax, result.sourceFile, "location"), 0);
  assert.deepEqual(importModules(result.syntax, result.sourceFile), []);
});

test("omits the root-location class when no allocation retains it", () => {
  const fixture = checkedPointerFixture(`
import type { Pointer } from "./markers.js";
export type NumberPointer = Pointer<number>;
`);
  const result = lowerPointers(fixture.source, fixture.sourceFile);

  assert.equal(
    countClassesNamed(result.syntax, result.sourceFile, "$RootLocation"),
    0,
  );
});

function classNamed(
  source: Pick<TargetSourceProgram, "ast">,
  sourceFile: SourceFile,
  name: string,
): Node {
  let found: Node | undefined;
  visit(source, sourceFile, (node) => {
    if (
      source.ast.is.IsClassDeclaration(node) &&
      source.ast.text(source.ast.name(node)) === name
    ) {
      assert.equal(found, undefined, `duplicate class '${name}'`);
      found = node;
    }
  });
  assert.ok(found !== undefined, `missing class '${name}'`);
  return found;
}

function countClassesNamed(
  source: Pick<TargetSourceProgram, "ast">,
  sourceFile: SourceFile,
  name: string,
): number {
  let count = 0;
  visit(source, sourceFile, (node) => {
    if (
      source.ast.is.IsClassDeclaration(node) &&
      source.ast.text(source.ast.name(node)) === name
    ) {
      count += 1;
    }
  });
  return count;
}

function countConstructionsNamed(
  source: Pick<TargetSourceProgram, "ast">,
  sourceFile: SourceFile,
  name: string,
): number {
  let count = 0;
  visit(source, sourceFile, (node) => {
    if (!source.ast.is.IsNewExpression(node)) {
      return;
    }
    const expression = source.ast.as.AsNewExpression(node)?.Expression;
    if (expression !== undefined && source.ast.text(expression) === name) {
      count += 1;
    }
  });
  return count;
}

function assignmentValueKind(
  source: Pick<TargetSourceProgram, "ast">,
  root: Node,
  propertyName: string,
): string {
  return source.ast.kindName(assignmentValue(source, root, propertyName));
}

function assignmentValueText(
  source: Pick<TargetSourceProgram, "ast">,
  root: Node,
  propertyName: string,
): string {
  return source.ast.text(assignmentValue(source, root, propertyName));
}

function assignmentValue(
  source: Pick<TargetSourceProgram, "ast">,
  root: Node,
  propertyName: string,
): Node {
  let found: Node | undefined;
  visit(source, root, (node) => {
    if (
      !source.ast.is.IsBinaryExpression(node) ||
      source.ast.operatorKindName(node) !== "KindEqualsToken"
    ) {
      return;
    }
    const binary = source.ast.as.AsBinaryExpression(node);
    const left = binary?.Left;
    if (
      left === undefined ||
      !source.ast.is.IsPropertyAccessExpression(left) ||
      source.ast.text(source.ast.as.AsPropertyAccessExpression(left)?.name) !== propertyName
    ) {
      return;
    }
    assert.equal(found, undefined, `duplicate assignment '${propertyName}'`);
    found = binary?.Right;
  });
  assert.ok(found !== undefined, `missing assignment '${propertyName}'`);
  return found;
}
