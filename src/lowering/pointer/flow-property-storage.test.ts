import assert from "node:assert/strict";
import { test } from "node:test";

import type { PointerOperationFact } from "@tsoniclang/tsts";
import { pointerOperationFactKey } from "@tsoniclang/tsts";

import {
  checkedPointerFixture,
  countCallsNamed,
  createFixturePointerFlowPlan,
  sourceFileNamed,
  visit,
} from "./pointer.test-support.js";
import { lowerPointers } from "./transform.js";

test("retention selects the certified producer, not every use of its field", () => {
  const { source, sourceFile } = checkedPointerFixture(`
import { addressOf } from "./markers.js";
import { Owner } from "./owner.js";
export function make() {
  const owner = new Owner();
  return addressOf(owner.item);
}`, {
    "/src/owner.ts": `
import { addressOf } from "./markers.js";
export class Item { count = 0; }
export class Owner { item = new Item(); }
export function view(owner: Owner) { return addressOf(owner.item); }`,
  });
  const peer = sourceFileNamed(source, "/src/owner.ts");
  const field = {
    document: source.documents.forFile(peer).identity,
    owner: "Owner",
    field: "item",
    addressDocument: source.documents.forFile(sourceFile).identity,
    addresses: 1,
  };
  const plan = createFixturePointerFlowPlan(source, undefined, [field]);
  const creator = lowerPointers(source, sourceFile, plan);
  const visitor = lowerPointers(source, peer, plan);
  assert.equal(countCallsNamed(creator.syntax, creator.sourceFile, "stablePropertyLocation"), 1);
  assert.equal(countCallsNamed(visitor.syntax, visitor.sourceFile, "nestedPropertyLocation"), 1);
  assert.equal(countCallsNamed(visitor.syntax, visitor.sourceFile, "stablePropertyLocation"), 0);
});

test("certified retained fields keep identity and reject write or declaration drift", () => {
  const configured = (mutation = "", owner = "Owner", addresses = 1, mutable = false) => {
    const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer, storePointer } from "./markers.js";
class Item { count = 1; }
class Owner { item = new Item(); }
class Other { item = new Item(); }
export function read(first: Owner, second: Other): number {
  ${mutable ? "let" : "const"} left = first;
  const right = second;
  const pointer: Pointer<Item> = addressOf(left.item);
  const peer: Pointer<Item> = addressOf(right.item);
  left.item.count++;
  ${mutation}
  return loadPointer(pointer).count + loadPointer(peer).count;
}`);
    const document = fixture.source.documents.forFile(fixture.sourceFile).identity;
    const plan = createFixturePointerFlowPlan(fixture.source, undefined, [
      { document, owner, field: "item", addressDocument: document, addresses },
    ]);
    const lowered = lowerPointers(fixture.source, fixture.sourceFile, plan);
    return (name: string) => countCallsNamed(lowered.syntax, lowered.sourceFile, name);
  };
  const calls = configured();
  assert.equal(calls("stablePropertyLocation"), 1);
  assert.equal(calls("propertyLocation"), 1);
  assert.throws(() => configured("left.item = new Item();"), /writ/);
  assert.throws(() => configured("storePointer(pointer, new Item());"), /store/);
  assert.throws(() => configured("", "Owner", 2), /expected 2/);
  assert.throws(() => configured("", "Missing"), /expected 1/);
  assert.throws(() => configured("", "Owner", 1, true), /replaceable parent/);
});

test("stable record claims select the declared field, not a structurally identical peer", () => {
  const configured = (declaration: string, mutation = "") => {
    const { source, sourceFile } = checkedPointerFixture(`import { addressOf, loadPointer, storePointer } from "./markers.js";
import { Storage, Peer, Item } from "./storage.js";
export function view(input: Storage, other: Peer): number {
  const record = input;
  const peer = other;
  if (record.item === undefined) return 0;
  const first = addressOf(record.item);
  const second = addressOf(peer.item);
  record.item.count++;
  ${mutation}
  return loadPointer(first).count + loadPointer(second).count;
}`, {
      "/src/storage.ts": `export class Item { count = 0; }
${declaration}
export type Storage = typeof Storage;
export const Peer: { item: Item } = { item: new Item() };
export type Peer = typeof Peer;`,
    });
    const document = source.documents.forFile(sourceFileNamed(source, "/src/storage.ts")).identity;
    const addressDocument = source.documents.forFile(sourceFile).identity;
    const plan = createFixturePointerFlowPlan(source, undefined, [
      { document, owner: "Storage", field: "item", addressDocument, addresses: 1 },
    ]);
    const lowered = lowerPointers(source, sourceFile, plan);
    return (name: string) => countCallsNamed(lowered.syntax, lowered.sourceFile, name);
  };
  const declared = "export const Storage: { item: Item } = { item: new Item() };";
  const calls = configured(declared);
  assert.equal(calls("stablePropertyLocation"), 1);
  assert.equal(calls("propertyLocation"), 1);
  assert.throws(() => configured(declared, "record.item = new Item();"), /writ/);
  assert.throws(() => configured(declared, "storePointer(first, new Item());"), /store/);
  for (const other of [
    "export let Storage: { item: Item } = { item: new Item() };",
    "export const Storage = { item: new Item() };",
    "export declare const Storage: { item: Item };",
    "export const Storage: { item?: Item } = { item: new Item() };",
    "interface RecordType { item: Item } export const Storage: RecordType = { item: new Item() };",
  ]) {
    assert.throws(() => configured(other), /expected 1/);
  }
});

test("uses a direct object for stable addressed property storage", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer } from "./markers.js";
class Box { constructor(public value: number) {} }
class Owner { constructor(public box: Box) {} }
const owner = new Owner(new Box(1));
const pointer: Pointer<Box> = addressOf(owner.box);
export const result = loadPointer(pointer).value;
`);
  const plan = createFixturePointerFlowPlan(fixture.source);
  const lowered = lowerPointers(fixture.source, fixture.sourceFile, plan);

  assertRepresentations(fixture, plan, "direct-object");
  assert.equal(countCallsNamed(lowered.syntax, lowered.sourceFile, "propertyLocation"), 0);
  assert.equal(countCallsNamed(lowered.syntax, lowered.sourceFile, "loadPointer"), 0);
});

test("keeps addressed property storage live when that property is written", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer } from "./markers.js";
class Box { constructor(public value: number) {} }
class Owner {
  constructor(public box: Box) {}
  replace(value: Box): void { this.box = value; }
}
const owner = new Owner(new Box(1));
const pointer: Pointer<Box> = addressOf(owner.box);
owner.replace(new Box(2));
export const result = loadPointer(pointer).value;
`);
  const plan = createFixturePointerFlowPlan(fixture.source);
  const lowered = lowerPointers(fixture.source, fixture.sourceFile, plan);

  assertRepresentations(fixture, plan, "location");
  assert.equal(countCallsNamed(lowered.syntax, lowered.sourceFile, "propertyLocation"), 1);
});

test("keeps a field live across a write through another structural declaration", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer } from "./markers.js";
type Storage = { count: number };
class Owner {
  constructor(public count: number) {}
  static storage(value: Owner): Storage { return value; }
}
const record = new Owner(3);
const view = Owner.storage(record);
const pointer: Pointer<number> = addressOf(view.count);
record.count = 6;
export const result = loadPointer(pointer);
`);
  const plan = createFixturePointerFlowPlan(fixture.source);
  const lowered = lowerPointers(fixture.source, fixture.sourceFile, plan);
  assertRepresentations(fixture, plan, "location");
  assert.equal(countCallsNamed(lowered.syntax, lowered.sourceFile, "propertyLocation"), 1);
});

test("does not snapshot a fresh owner's field when the owner escapes through an alias", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer } from "./markers.js";
class Box { constructor(public value: number) {} }
class Owner { constructor(public box: Box) {} }
const owner = new Owner(new Box(1));
const alias: { box: Box } = owner;
const pointer: Pointer<Box> = addressOf(owner.box);
alias.box = new Box(2);
export const result = loadPointer(pointer).value;
`);
  const plan = createFixturePointerFlowPlan(fixture.source);
  const lowered = lowerPointers(fixture.source, fixture.sourceFile, plan);
  assertRepresentations(fixture, plan, "location");
  assert.equal(countCallsNamed(lowered.syntax, lowered.sourceFile, "propertyLocation"), 1);
});

test("a constructor can expose its receiver even with only one local use", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer } from "./markers.js";
let leaked: { count: number };
class Owner {
  constructor(public count: number) { leaked = this; }
}
const owner = new Owner(3);
const pointer: Pointer<number> = addressOf(owner.count);
leaked!.count = 6;
export const result = loadPointer(pointer);
`);
  const plan = createFixturePointerFlowPlan(fixture.source);
  assertRepresentations(fixture, plan, "location");
});

test("keeps addressed property storage live when its root is replaced", () => {
  const fixture = checkedPointerFixture(`import type { Pointer } from "./markers.js";
import { addressOf, loadPointer } from "./markers.js";
class Box { constructor(public value: number) {} }
class Owner { constructor(public box: Box) {} }
let owner = new Owner(new Box(1));
const pointer: Pointer<Box> = addressOf(owner.box);
owner = new Owner(new Box(2));
export const result = loadPointer(pointer).value;
`);
  const plan = createFixturePointerFlowPlan(fixture.source);
  const lowered = lowerPointers(fixture.source, fixture.sourceFile, plan);

  assertRepresentations(fixture, plan, "location");
  assert.equal(
    countCallsNamed(lowered.syntax, lowered.sourceFile, "nestedPropertyLocation"),
    1,
  );
});

function assertRepresentations(
  fixture: ReturnType<typeof checkedPointerFixture>,
  plan: ReturnType<typeof createFixturePointerFlowPlan>,
  expected: ReturnType<typeof plan.representationFor>,
): void {
  const operations: PointerOperationFact[] = [];
  visit(fixture.source, fixture.sourceFile, (node) => {
    const operation = fixture.source.sourceFacts.getFact(
      node,
      pointerOperationFactKey,
    );
    if (operation !== undefined && operation.call === node) {
      operations.push(operation);
    }
  });
  assert.equal(operations.length, 2);
  for (const operation of operations) {
    assert.equal(plan.representationFor(operation.call), expected);
  }
}
