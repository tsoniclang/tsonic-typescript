import assert from "node:assert/strict";
import test from "node:test";

import {
  checkedPointerFixture,
  countCallsNamed,
  createFixturePointerFlowPlan,
  sourceFileNamed,
} from "./pointer.test-support.js";
import { lowerPointers } from "./transform.js";

const reader = `import { loadPointer, type Pointer } from "./markers.js";
import type { Cursor } from "./index.js";
export function read(receiver: Pointer<Cursor>): number {
  return loadPointer(receiver).position;
}`;

function cursorWith(member: string) {
  return checkedPointerFixture(`import { addressOf, storePointer, type Pointer } from "./markers.js";
import { read as installed } from "./reader.js";
export class Cursor {
  constructor(public position: number) {}
  ${member}
}
let cursor = new Cursor(1);
const pointer: Pointer<Cursor> = addressOf(cursor);
const alias = pointer;
storePointer(pointer, new Cursor(42));
export const result = Cursor.read(alias);`, { "/src/reader.ts": reader });
}

test("an installed function contributes no instance slot to addressed replacement", () => {
  const { source, sourceFile } = cursorWith(
    "static readonly read: (receiver: Pointer<Cursor>) => number = installed;",
  );
  const plan = createFixturePointerFlowPlan(source);
  assert.equal(plan.directObjectReplacementCount, 1);
  assert.equal(plan.optimizedFamilyCount, 1);
  const owner = lowerPointers(source, sourceFile, plan);
  const implementation = lowerPointers(source, sourceFileNamed(source, "/src/reader.ts"), plan);
  for (const lowered of [owner, implementation]) {
    assert.equal(lowered.runtimeAlias, undefined);
    for (const name of ["addressOf", "loadPointer", "storePointer"]) {
      assert.equal(countCallsNamed(lowered.syntax, lowered.sourceFile, name), 0);
    }
  }
});

const rejectedMembers: readonly (readonly [string, string])[] = [
  ["mutable slot", "static read = installed;"],
  ["initializer call", "static readonly read = (() => installed)();"],
  ["instance storage", "static readonly read = installed; readonly copy = installed;"],
  ["static getter", "static get read() { return installed; }"],
  ["static block", "static readonly read = installed; static {}"],
];
for (const [label, member] of rejectedMembers) {
  test("addressed replacement rejects a class with " + label, () => {
    const { source } = cursorWith(member);
    const plan = createFixturePointerFlowPlan(source);
    assert.equal(plan.directObjectReplacementCount, 0);
    assert.ok(plan.familyFallbackReasons.some(entry => entry.reason === "pointee-replacement"));
  });
}
