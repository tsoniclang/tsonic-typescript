import assert from "node:assert/strict";
import { test } from "node:test";

import type { Node, PointerOperationFact } from "@tsoniclang/tsts";
import {
  KindEqualsEqualsEqualsToken,
  pointerOperationFactKey,
  transpileModule,
} from "@tsoniclang/tsts";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

import {
  checkedPointerFixture,
  countCallsNamed,
  createFixturePointerFlowPlan,
  variableDeclarationNamed,
  visit,
} from "./pointer.test-support.js";
import { lowerPointers } from "./transform.js";

test("replaces an addressed class value without retaining a location wrapper", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer, storePointer } from "./markers.js";
class Box {
  declare private readonly $goType: void;
  constructor(public value: number, public label: string) {}
  declare private readonly then?: never;
}
function panic(): never { throw new Error("nil pointer"); }
function reset(pointer: Pointer<Box> | undefined): void {
  storePointer(pointer ?? panic(), new Box(2, "updated"));
}
let box = new Box(1, "original");
const pointer: Pointer<Box> = addressOf(box);
const alias = pointer;
reset(alias);
export const result = [loadPointer(pointer).value, loadPointer(alias).label];
`);
  const plan = createFixturePointerFlowPlan(fixture.source);

  assert.equal(plan.optimizedFamilyCount, 1);
  assert.equal(plan.directObjectReplacementCount, 1);
  assertRepresentations(fixture.source, plan, "direct-object");
  assert.equal(
    plan.familyFallbackReasons.some((entry) =>
      entry.reason === "pointee-replacement"
    ),
    false,
  );

  const lowered = lowerPointers(fixture.source, fixture.sourceFile, plan);
  const boxClass = classDeclarationNamed(
    lowered.syntax,
    lowered.sourceFile,
    "Box",
  );
  const replacementMethods = lowered.syntax.ast.members(boxClass).filter(
    (member) =>
      member !== undefined &&
      lowered.syntax.ast.is.IsMethodDeclaration(member) &&
      lowered.syntax.ast.text(lowered.syntax.ast.name(member)) ===
        "$tsonicReplace",
  );
  assert.equal(replacementMethods.length, 1);
  assert.equal(countCallsNamed(
    lowered.syntax,
    lowered.sourceFile,
    "$tsonicReplace",
  ), 1);
  assert.equal(countCallsNamed(lowered.syntax, lowered.sourceFile, "panic"), 1);
  for (const marker of ["addressOf", "loadPointer", "storePointer"]) {
    assert.equal(countCallsNamed(lowered.syntax, lowered.sourceFile, marker), 0);
  }
});

test("allocates a collision-free replacement member name", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer, storePointer } from "./markers.js";
class Box {
  constructor(public value: number) {}
  $tsonicReplace(value: Box): void { this.value = value.value + 100; }
}
let box = new Box(1);
const pointer: Pointer<Box> = addressOf(box);
storePointer(pointer, new Box(2));
export const result = loadPointer(pointer).value;
`);
  const plan = createFixturePointerFlowPlan(fixture.source);
  const lowered = lowerPointers(fixture.source, fixture.sourceFile, plan);

  assert.equal(plan.directObjectReplacementCount, 1);
  assert.equal(countCallsNamed(
    lowered.syntax,
    lowered.sourceFile,
    "$tsonicReplace2",
  ), 1);
  const boxClass = classDeclarationNamed(
    lowered.syntax,
    lowered.sourceFile,
    "Box",
  );
  assert.deepEqual(
    lowered.syntax.ast.members(boxClass)
      .filter((member) => member !== undefined && lowered.syntax.ast.is.IsMethodDeclaration(member))
      .map((member) => lowered.syntax.ast.text(lowered.syntax.ast.name(member)))
      .filter((name) => name.startsWith("$tsonicReplace"))
      .sort(),
    ["$tsonicReplace", "$tsonicReplace2"],
  );
});

test("retains canonical locations when class state is not exactly replaceable", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer, storePointer } from "./markers.js";
class Box {
  constructor(public value: number) {}
  get doubled(): number { return this.value * 2; }
}
let box = new Box(1);
const pointer: Pointer<Box> = addressOf(box);
storePointer(pointer, new Box(2));
export const result = loadPointer(pointer).doubled;
`);
  const plan = createFixturePointerFlowPlan(fixture.source);

  assert.equal(plan.directObjectReplacementCount, 0);
  assertRepresentations(fixture.source, plan, "location");
  assert.ok(plan.familyFallbackReasons.some((entry) =>
    entry.reason === "pointee-replacement"
  ));
});

test("rejects mutable instance state outside constructor properties", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer, storePointer } from "./markers.js";
class Box {
  public omitted = 0;
  constructor(public value: number) {}
}
let box = new Box(1);
const pointer: Pointer<Box> = addressOf(box);
storePointer(pointer, new Box(2));
export const result = loadPointer(pointer).omitted;
`);
  const plan = createFixturePointerFlowPlan(fixture.source);

  assert.equal(plan.directObjectReplacementCount, 0);
  assertRepresentations(fixture.source, plan, "location");
  assert.ok(plan.familyFallbackReasons.some((entry) =>
    entry.reason === "pointee-replacement"
  ));
});

test("replaces a class used only as an exact heritage type argument", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer, storePointer } from "./markers.js";
class Box { constructor(public value: number) {} }
class Container<T> {}
class Cache extends Container<Box> {}
void Cache;
let box = new Box(1);
const pointer: Pointer<Box> = addressOf(box);
storePointer(pointer, new Box(2));
export const result = loadPointer(pointer).value;
`);
  const plan = createFixturePointerFlowPlan(fixture.source);

  assert.equal(plan.optimizedFamilyCount, 1);
  assert.equal(plan.directObjectReplacementCount, 1);
  assertRepresentations(fixture.source, plan, "direct-object");
});

test("retains a class that is an exact extends target", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer, storePointer } from "./markers.js";
class Box { constructor(public value: number) {} }
class Derived extends Box {}
void Derived;
let box = new Box(1);
const pointer: Pointer<Box> = addressOf(box);
storePointer(pointer, new Box(2));
export const result = loadPointer(pointer).value;
`);
  const plan = createFixturePointerFlowPlan(fixture.source);

  assert.equal(plan.directObjectReplacementCount, 0);
  assertRepresentations(fixture.source, plan, "location");
});

test("retains a class that is an exact implements target", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer, storePointer } from "./markers.js";
class Box { constructor(public value: number) {} }
class View implements Box { constructor(public value: number) {} }
void View;
let box = new Box(1);
const pointer: Pointer<Box> = addressOf(box);
storePointer(pointer, new Box(2));
export const result = loadPointer(pointer).value;
`);
  const plan = createFixturePointerFlowPlan(fixture.source);

  assert.equal(plan.directObjectReplacementCount, 0);
  assertRepresentations(fixture.source, plan, "location");
});

test("retains a class extended by a class expression", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer, storePointer } from "./markers.js";
class Box { constructor(public value: number) {} }
const Derived = class extends Box {};
void Derived;
let box = new Box(1);
const pointer: Pointer<Box> = addressOf(box);
storePointer(pointer, new Box(2));
export const result = loadPointer(pointer).value;
`);
  const plan = createFixturePointerFlowPlan(fixture.source);

  assert.equal(plan.directObjectReplacementCount, 0);
  assertRepresentations(fixture.source, plan, "location");
});

test("uses one exact mutable cell for a replaceable object family", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { allocatePointer, loadPointer, storePointer } from "./markers.js";
class Box { constructor(public value: number) {} }
function replace(pointer: Pointer<Box>, value: Box): void {
  storePointer(pointer, value);
}
function read(pointer: Pointer<Box>): number {
  return loadPointer(pointer).value;
}
const pointer: Pointer<Box> = allocatePointer(new Box(1));
const alias = pointer;
replace(alias, new Box(2));
export const result = read(pointer);
`);
  const plan = createFixturePointerFlowPlan(fixture.source);

  assert.equal(plan.optimizedFamilyCount, 1);
  assertRepresentations(fixture.source, plan, "mutable-cell");
  assert.equal(
    plan.familyFallbackReasons.some((entry) =>
      entry.reason === "pointee-replacement"
    ),
    false,
  );

  const lowered = lowerPointers(fixture.source, fixture.sourceFile, plan);
  const pointer = variableDeclarationNamed(
    lowered.syntax,
    lowered.sourceFile,
    "pointer",
  );
  assert.equal(lowered.runtimeAlias, undefined);
  assert.equal(lowered.syntax.ast.kindName(pointer.Type), "KindTypeLiteral");
  assert.equal(
    countNodes(lowered.syntax, pointer.Initializer, lowered.syntax.ast.is.IsObjectLiteralExpression),
    1,
  );
  for (const marker of ["allocatePointer", "loadPointer", "storePointer"]) {
    assert.equal(countCallsNamed(lowered.syntax, lowered.sourceFile, marker), 0);
  }
});

test("preserves pointer identity when mutable cells share a pointee", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { allocatePointer, equalPointer, hashPointer, loadPointer, storePointer } from "./markers.js";
class Box { constructor(public value: number) {} }
const shared = new Box(1);
const left: Pointer<Box> = allocatePointer(shared);
const alias = left;
const right: Pointer<Box> = allocatePointer(shared);
storePointer(left, new Box(2));
export const same = equalPointer(left, right);
export const hashes = [
  hashPointer(left) === hashPointer(alias),
  hashPointer(left) === hashPointer(right),
];
export const result = loadPointer(left).value;
`);
  const plan = createFixturePointerFlowPlan(fixture.source);

  assertRepresentations(fixture.source, plan, "mutable-cell");
  const lowered = lowerPointers(fixture.source, fixture.sourceFile, plan);
  const same = variableDeclarationNamed(
    lowered.syntax,
    lowered.sourceFile,
    "same",
  );
  const equality = lowered.syntax.ast.as.AsBinaryExpression(same.Initializer);
  assert.equal(lowered.syntax.ast.kind(equality?.OperatorToken), KindEqualsEqualsEqualsToken);
  assert.equal(lowered.syntax.ast.text(equality?.Left), "left");
  assert.equal(lowered.syntax.ast.text(equality?.Right), "right");
  assert.ok(lowered.runtimeAlias !== undefined);
  assert.equal(countCallsNamed(lowered.syntax, lowered.sourceFile, "hashPointer"), 0);
  assert.equal(countCallsNamed(lowered.syntax, lowered.sourceFile, "rawPointer"), 0);
  assert.equal(countCallsNamed(lowered.syntax, lowered.sourceFile, "hashRawPointer"), 0);
  assert.equal(countCallsNamed(lowered.syntax, lowered.sourceFile, "hashObjectIdentity"), 4);
});

test("keeps mutation storage local to its connected pointer flow", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { allocatePointer, loadPointer, storePointer } from "./markers.js";
class Box { constructor(public value: number) {} }
const mutable: Pointer<Box> = allocatePointer(new Box(1));
storePointer(mutable, new Box(2));
const readonly: Pointer<Box> = allocatePointer(new Box(3));
export const result = loadPointer(readonly).value;
`);
  const plan = createFixturePointerFlowPlan(fixture.source);

  assert.equal(plan.optimizedFamilyCount, 1);
  const representations = pointerOperations(fixture.source).map((operation) =>
    plan.representationFor(operation.call)
  );
  assert.equal(
    representations.filter((value) => value === "mutable-cell").length,
    2,
  );
  assert.equal(
    representations.filter((value) => value === "direct-object").length,
    2,
  );
});

test("does not detach an addressed object from its source storage", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, allocatePointer, loadPointer, storePointer } from "./markers.js";
class Box { constructor(public value: number) {} }
let box = new Box(1);
const addressed: Pointer<Box> = addressOf(box);
const allocated: Pointer<Box> = allocatePointer(new Box(2));
storePointer(allocated, new Box(3));
export const result = loadPointer(addressed).value + loadPointer(allocated).value;
`);
  const plan = createFixturePointerFlowPlan(fixture.source);

  assert.equal(plan.optimizedFamilyCount, 1);
  assert.equal(plan.directObjectReplacementCount, 0);
  assert.equal(plan.familyFallbackReasons.some((entry) =>
    entry.reason === "pointee-replacement"
  ), false);
  const operations = pointerOperations(fixture.source);
  const address = operations.find((operation) =>
    operation.operation === "address-of"
  );
  const store = operations.find((operation) => operation.operation === "store");
  assert.ok(address !== undefined);
  assert.ok(store !== undefined);
  assert.equal(plan.representationFor(address.call), "direct-object");
  assert.equal(plan.representationFor(store.call), "mutable-cell");
  const lowered = lowerPointers(fixture.source, fixture.sourceFile, plan);
  assert.equal(lowered.directObjectReplacementCount, 0);
  assert.equal(countCallsNamed(
    lowered.syntax,
    lowered.sourceFile,
    "$tsonicReplace",
  ), 0);
});

test("admits stable replacement beside an unstable component of the same class", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer, storePointer } from "./markers.js";
class Box { constructor(public value: number) {} }
let stable = new Box(1);
const stablePointer: Pointer<Box> = addressOf(stable);
storePointer(stablePointer, new Box(2));
let unstable = new Box(3);
const unstablePointer: Pointer<Box> = addressOf(unstable);
unstable = new Box(4);
export const result = [
  loadPointer(stablePointer).value,
  loadPointer(unstablePointer).value,
];
`);
  const plan = createFixturePointerFlowPlan(fixture.source);
  const operations = pointerOperations(fixture.source);
  const stableStore = operations.find((operation) =>
    operation.operation === "store"
  );
  assert.ok(stableStore !== undefined);

  assert.equal(plan.directObjectReplacementCount, 1);
  assert.equal(plan.representationFor(stableStore.call), "direct-object");
  assert.deepEqual(
    plan.components
      .filter((component) => component.operationCount > 0)
      .map((component) => component.representation)
      .sort(),
    ["direct-object", "location"],
  );
  const lowered = lowerPointers(fixture.source, fixture.sourceFile, plan);
  assert.equal(lowered.directObjectReplacementCount, 1);
  assert.equal(countCallsNamed(
    lowered.syntax,
    lowered.sourceFile,
    "$tsonicReplace",
  ), 1);
  assert.equal(countCallsNamed(
    lowered.syntax,
    lowered.sourceFile,
    "storePointer",
  ), 0);
  assert.ok(lowered.runtimeAlias !== undefined);
});

test("keeps replaceable object cells canonical across an ambient boundary", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { allocatePointer, loadPointer, storePointer } from "./markers.js";
import { observe } from "./external.js";
export class Box { constructor(public value: number) {} }
const pointer: Pointer<Box> = allocatePointer(new Box(1));
storePointer(pointer, new Box(2));
observe(pointer);
export const result = loadPointer(pointer).value;
`, {
    "/src/external.d.ts": `import type { Pointer } from "./markers.js";
import type { Box } from "./index.js";
export declare function observe(pointer: Pointer<Box>): void;
`,
  });
  const plan = createFixturePointerFlowPlan(fixture.source);

  assertRepresentations(fixture.source, plan, "location");
  assert.ok(plan.familyFallbackReasons.some((entry) =>
    entry.reason === "external-boundary"
  ));
});

test("matches canonical location behavior for aliasing and replacement", async () => {
  const canonical = `class Location<T> {
  constructor(public value: T) {}
}
class Box { constructor(public value: number) {} }
const shared = new Box(1);
const left = new Location(shared);
const alias = left;
const right = new Location(shared);
left.value = new Box(2);
export const result = [left.value.value, left === alias, left === right];
`;
  const lowered = `class Box { constructor(public value: number) {} }
const shared = new Box(1);
const left = { value: shared };
const alias = left;
const right = { value: shared };
void (left.value = new Box(2));
export const result = [left.value.value, left === alias, left === right];
`;

  const [canonicalModule, loweredModule] = await Promise.all([
    executeTypeScript(canonical, "canonical-mutable-object-pointer"),
    executeTypeScript(lowered, "lowered-mutable-object-pointer"),
  ]);
  assert.deepEqual(canonicalModule["result"], [2, true, false]);
  assert.deepEqual(loweredModule["result"], canonicalModule["result"]);
});

test("matches canonical addressed replacement and nil behavior", async () => {
  const canonical = `class Location<T> {
  constructor(public value: T) {}
}
class Box { constructor(public value: number, public label: string) {} }
function panic(): never { throw new Error("nil pointer"); }
function reset(pointer: Location<Box> | undefined): void {
  (pointer ?? panic()).value = new Box(2, "updated");
}
const pointer = new Location(new Box(1, "original"));
const alias = pointer;
reset(alias);
let nilFailure = "";
try { reset(undefined); } catch (error) { nilFailure = (error as Error).message; }
export const result = [pointer.value.value, alias.value.label, pointer === alias, nilFailure];
`;
  const lowered = `class Box {
  constructor(public value: number, public label: string) {}
  $tsonicReplace(value: Box): void {
    this.value = value.value;
    this.label = value.label;
  }
}
function panic(): never { throw new Error("nil pointer"); }
function reset(pointer: Box | undefined): void {
  (pointer ?? panic()).$tsonicReplace(new Box(2, "updated"));
}
const pointer = new Box(1, "original");
const alias = pointer;
reset(alias);
let nilFailure = "";
try { reset(undefined); } catch (error) { nilFailure = (error as Error).message; }
export const result = [pointer.value, alias.label, pointer === alias, nilFailure];
`;

  const [canonicalModule, loweredModule] = await Promise.all([
    executeTypeScript(canonical, "canonical-addressed-replacement"),
    executeTypeScript(lowered, "lowered-addressed-replacement"),
  ]);
  assert.deepEqual(canonicalModule["result"], [2, "updated", true, "nil pointer"]);
  assert.deepEqual(loweredModule["result"], canonicalModule["result"]);
});

function assertRepresentations(
  source: TargetSourceProgram,
  plan: ReturnType<typeof createFixturePointerFlowPlan>,
  expected: "location" | "mutable-cell" | "direct-object",
): void {
  const operations = pointerOperations(source);
  assert.ok(operations.length > 0);
  for (const operation of operations) {
    assert.equal(
      plan.representationFor(operation.call),
      expected,
      operation.operation,
    );
  }
}

function classDeclarationNamed(
  source: Pick<TargetSourceProgram, "ast">,
  root: Node,
  name: string,
): Node {
  let found: Node | undefined;
  visit(source, root, (node) => {
    if (!source.ast.is.IsClassDeclaration(node)) {
      return;
    }
    const declaration = source.ast.as.AsClassDeclaration(node);
    if (source.ast.text(declaration?.name) === name) {
      found = node;
    }
  });
  assert.ok(found !== undefined, `Missing class declaration '${name}'.`);
  return found;
}

function pointerOperations(
  source: TargetSourceProgram,
): readonly PointerOperationFact[] {
  const operations: PointerOperationFact[] = [];
  for (const sourceFile of source.navigation.sourceFiles) {
    visit(source, sourceFile, (node) => {
      const operation = source.sourceFacts.getFact(
        node,
        pointerOperationFactKey,
      );
      if (operation !== undefined) {
        operations.push(operation);
      }
    });
  }
  return operations;
}

function countNodes(
  source: Pick<TargetSourceProgram, "ast">,
  root: Node | undefined,
  predicate: (node: Node | undefined) => boolean,
): number {
  if (root === undefined) {
    return 0;
  }
  let count = 0;
  visit(source, root, (node) => {
    if (predicate(node)) {
      count += 1;
    }
  });
  return count;
}

async function executeTypeScript(
  sourceText: string,
  identity: string,
): Promise<Readonly<Record<string, unknown>>> {
  const transpiled = transpileModule(sourceText, {
    fileName: `${identity}.ts`,
    reportDiagnostics: true,
    compilerOptions: {
      module: "esnext",
      target: "es2022",
    },
  });
  assert.equal(transpiled.diagnostics.length, 0);
  const encoded = Buffer.from(transpiled.outputText, "utf8").toString("base64");
  return import(`data:text/javascript;base64,${encoded}#${identity}`) as
    Promise<Readonly<Record<string, unknown>>>;
}
