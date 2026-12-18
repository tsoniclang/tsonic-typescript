import assert from "node:assert/strict";
import { test } from "node:test";

import type { Node, SourceFile } from "@tsoniclang/tsts";

import { canonicalTypeScriptOptimizationProfile } from "./profile.js";
import {
  checkedPointerFixture,
  countCallsNamed,
  visit,
} from "./pointer/pointer.test-support.js";
import { lowerPointers } from "./pointer/transform.js";
import {
  prepareTypeScriptLowering,
  type TypeScriptLoweringTransaction,
} from "./transform.js";

const composedSource = `import {
  allocatePointer,
  loadPointer,
} from "./markers.js";
class Scalar {
  constructor(readonly value: number) {}
}
export const result = new Scalar(
  loadPointer(allocatePointer(41)),
).value;
`;

test("composes pointer and scalar lowering in one target-AST traversal", () => {
  const fixture = checkedPointerFixture(composedSource);
  const files = [...fixture.source.navigation.sourceFiles];
  const transaction = requireTransaction(prepareTypeScriptLowering(
    fixture.source,
    files,
    {
      pointerFlows: "closed-direct",
      scalarProjections: "closed-direct",
      representationProjections: "closed-direct",
    },
    sourceIdentity(fixture),
  ));
  const results = files.map((sourceFile) => transaction.lower(sourceFile));
  transaction.finish();

  const result = results.find((candidate) =>
    transaction.syntax.ast.getFileName(candidate.sourceFile) === "/src/index.ts"
  );
  assert.ok(result !== undefined);
  assert.equal(result.pointer.operationCount, 2);
  assert.equal(result.pointer.runtimeAlias, undefined);
  assert.equal(result.scalar.projectionCount, 1);
  assert.equal(
    countCallsNamed(transaction.syntax, result.sourceFile, "allocatePointer"),
    0,
  );
  assert.equal(
    countCallsNamed(transaction.syntax, result.sourceFile, "loadPointer"),
    0,
  );
  assert.equal(countNodes(result.sourceFile, transaction.syntax, transaction.syntax.ast.is.IsNewExpression), 0);
  assert.equal(countNodes(result.sourceFile, transaction.syntax, transaction.syntax.ast.is.IsAsExpression), 1);
});

test("canonical transaction is byte-identical to canonical pointer lowering", () => {
  const fixture = checkedPointerFixture(composedSource);
  const canonical = lowerPointers(fixture.source, fixture.sourceFile);
  const files = [...fixture.source.navigation.sourceFiles];
  const transaction = requireTransaction(prepareTypeScriptLowering(
    fixture.source,
    files,
    canonicalTypeScriptOptimizationProfile(),
    sourceIdentity(fixture),
  ));
  let transformed: SourceFile | undefined;
  for (const sourceFile of files) {
    const result = transaction.lower(sourceFile);
    if (sourceFile === fixture.sourceFile) {
      transformed = result.sourceFile;
    }
  }
  transaction.finish();
  assert.ok(transformed !== undefined);
  assert.deepEqual(
    transaction.syntax.encode(transformed),
    canonical.syntax.encode(canonical.sourceFile),
  );
});

test("requires one exact complete source membership", () => {
  const fixture = checkedPointerFixture(composedSource);
  const files = [...fixture.source.navigation.sourceFiles];
  assert.ok(files.length > 1);
  assert.throws(
    () => prepareTypeScriptLowering(
      fixture.source,
      files.slice(1),
      canonicalTypeScriptOptimizationProfile(),
      sourceIdentity(fixture),
    ),
    /every exact checked project source file and selected declaration once/,
  );
  assert.throws(
    () => prepareTypeScriptLowering(
      fixture.source,
      [...files, files[0] as SourceFile],
      canonicalTypeScriptOptimizationProfile(),
      sourceIdentity(fixture),
    ),
    /every exact checked project source file and selected declaration once/,
  );
});

test("direct static calls share the exact selected method, never its spelling", () => {
  const fixture = checkedPointerFixture(`
export class Table {
  constructor(readonly initial: number) {}
  static id<T>(value: T): T { return value; }
  static again($Table$id: number): number { return Table.id($Table$id); }
  static current(): typeof Table { return this; }
}
export const retained = Table.id;
export const first = Table.id<number>(21);
export const receiver = Table.current();
export function local(Table: { id(value: number): number }): number {
  return Table.id(19);
}`);
  const files = [...fixture.source.navigation.sourceFiles];
  const transaction = requireTransaction(prepareTypeScriptLowering(
    fixture.source, files, {
      ...canonicalTypeScriptOptimizationProfile(),
      representationProjections: "closed-direct",
      stableStaticCalls: [{ document: "/src/index.ts", owner: "Table", calls: 2 }],
    }, sourceIdentity(fixture),
  ));
  const { source } = fixture;
  const names: string[] = [];
  const reads: string[] = [];
  let explicit = 0;
  for (const file of files) {
    const result = transaction.lower(file);
    if (file !== fixture.sourceFile) continue;
    visit(transaction.syntax, result.sourceFile, node => {
      if (transaction.syntax.ast.is.IsVariableDeclaration(node)) {
        const initializer = transaction.syntax.ast.as.AsVariableDeclaration(node)?.Initializer;
        if (initializer !== undefined && transaction.syntax.ast.is.IsPropertyAccessExpression(initializer)) {
          const property = transaction.syntax.ast.as.AsPropertyAccessExpression(initializer);
          assert.equal(transaction.syntax.ast.text(property?.Expression), "Table");
          assert.equal(transaction.syntax.ast.text(property?.name), "id");
          reads.push(transaction.syntax.ast.text(transaction.syntax.ast.name(node)));
        }
      }
      if (!transaction.syntax.ast.is.IsCallExpression(node)) return;
      const call = transaction.syntax.ast.as.AsCallExpression(node);
      const target = call?.Expression;
      explicit += call?.TypeArguments?.Nodes.length ?? 0;
      if (target === undefined) return;
      const name = transaction.syntax.ast.is.IsPropertyAccessExpression(target)
        ? transaction.syntax.ast.as.AsPropertyAccessExpression(target)?.name
        : target;
      names.push(transaction.syntax.ast.text(name));
    });
    transaction.syntax.encode(result.sourceFile);
  }
  transaction.finish();
  assert.equal(names.length, 4);
  assert.equal(names[0], names[1]);
  assert.equal(names[0], "$Table$id2");
  assert.deepEqual(reads, ["$Table$id2", "retained"]);
  assert.equal(explicit, 1);
  assert.deepEqual(names.slice(2), ["current", "id"]);
});

test("project static calls share the owner binding through existing named module edges", () => {
  const fixture = checkedPointerFixture(`
import { FromBarrel as Renamed } from "./barrel.js";
import * as other from "./other.js";
export const peer = other;
export const retained = Renamed.id;
export const value = Renamed.id<number>(17);
export function shadow(Renamed: typeof import("./table.js").Table): number {
  return Renamed.id(23);
}
export function again($Table$id: number): number { return Renamed.id($Table$id); }
export const viaThis = Renamed.current();
`, {
    "/src/barrel.ts": 'export { Table as FromBarrel } from "./table.js";',
    "/src/table.ts": `
export class Table {
  static id<T>(value: T): T { return value; }
  static current(): typeof Table { return this; }
  static own(): number { return Table.id(1); }
}
export const local = Table.own();`,
    "/src/other.ts": 'import { Table } from "./table.js"; export const result = Table.id(2);',
  });
  const { source } = fixture;
  const files = [...source.navigation.sourceFiles];
  const prepare = (calls: number) => prepareTypeScriptLowering(source, files, {
    ...canonicalTypeScriptOptimizationProfile(),
    representationProjections: "closed-direct",
    stableStaticCalls: [{ document: "/src/table.ts", owner: "Table", calls }],
  }, sourceIdentity(fixture));
  const transaction = requireTransaction(prepare(5));
  const seen: string[] = [];
  for (const file of files) {
    const result = transaction.lower(file);
    const fileName = transaction.syntax.ast.getFileName(file);
    visit(transaction.syntax, result.sourceFile, node => {
      const { ast } = transaction.syntax;
      if (ast.is.IsCallExpression(node)) {
        const expr = ast.as.AsCallExpression(node)?.Expression;
        if (expr !== undefined && ast.is.IsIdentifier(expr)) seen.push(fileName + ":call:" + ast.text(expr));
      }
      if (ast.is.IsPropertyAccessExpression(node)) {
        seen.push(fileName + ":read:" + ast.text(ast.as.AsPropertyAccessExpression(node)?.name));
      }
      if (ast.is.IsImportSpecifier(node) || ast.is.IsExportSpecifier(node)) {
        seen.push(fileName + ":edge:" + ast.text(ast.name(node)));
      }
    });
    transaction.syntax.encode(result.sourceFile);
  }
  transaction.finish();
  assert.deepEqual(seen.sort(), [
    "/src/table.ts:call:$Table$id", "/src/table.ts:call:$Table$own",
    "/src/table.ts:read:id", "/src/table.ts:read:own", "/src/table.ts:edge:$Table$id",
    "/src/barrel.ts:edge:FromBarrel", "/src/barrel.ts:edge:$Table$id",
    "/src/index.ts:edge:Renamed", "/src/index.ts:edge:$Table$id2",
    "/src/index.ts:call:$Table$id2", "/src/index.ts:call:$Table$id2",
    "/src/index.ts:read:id", "/src/index.ts:read:id", "/src/index.ts:read:current",
    "/src/other.ts:edge:Table", "/src/other.ts:edge:$Table$id", "/src/other.ts:call:$Table$id",
  ].sort());
  assert.throws(() => prepare(2), /expected 2, found 5/);
});

test("project bindings count only calls that survive representation projection", () => {
  const fixture = checkedPointerFixture(`
import { Actions } from "./operations.js";
export function run(value: number): number {
  return Actions.id(Actions.increment(value));
}
`, { "/src/operations.ts": `
export class Actions {
  static id(value: number): number { return value; }
  static increment(value: number): number { return value + 1; }
}
` });
  const { source } = fixture;
  const files = [...source.navigation.sourceFiles];
  const prepare = (calls: number) => prepareTypeScriptLowering(source, files, {
    ...canonicalTypeScriptOptimizationProfile(),
    representationProjections: "closed-direct",
    stableStaticCalls: [{ document: "/src/operations.ts", owner: "Actions", calls }],
  }, sourceIdentity(fixture));
  const transaction = requireTransaction(prepare(1));
  const targets: string[] = [];
  for (const file of files) {
    const result = transaction.lower(file);
    visit(transaction.syntax, result.sourceFile, node => {
      if (transaction.syntax.ast.is.IsCallExpression(node)) {
        targets.push(transaction.syntax.ast.text(transaction.syntax.ast.as.AsCallExpression(node)?.Expression));
      }
      if (transaction.syntax.ast.is.IsVariableDeclaration(node)) targets.push(transaction.syntax.ast.text(transaction.syntax.ast.name(node)));
    });
    transaction.syntax.encode(result.sourceFile);
  }
  transaction.finish();
  assert.deepEqual(targets, ["$Actions$increment", "$Actions$increment"]);
  assert.throws(() => prepare(2), /expected 2, found 1/);
});

test("inverse and stored constructors retain their evaluations without borrowing method bindings", () => {
  const fixture = checkedPointerFixture(`
class Box<T> {
  constructor(private readonly storage: T) {}
  static from<T>(storage: T): Box<T> { return new Box(storage); }
  static to<T>(box: Box<T>): T { return box.storage; }
  static increment(value: number): number { return value + 1; }
}
function input(): number { return 19; }
const stored = Box.from(input());
export const first = Box.to(stored);
export const second = Box.to(Box.from(Box.increment(input())));
`);
  const { source } = fixture;
  const files = [...source.navigation.sourceFiles];
  const transaction = requireTransaction(prepareTypeScriptLowering(source, files, {
    ...canonicalTypeScriptOptimizationProfile(),
    representationProjections: "closed-direct",
    stableStaticCalls: [{ document: "/src/index.ts", owner: "Box", calls: 1 }],
  }, sourceIdentity(fixture)));
  const evaluations: string[] = [];
  const bindings: string[] = [];
  for (const file of files) {
    const result = transaction.lower(file);
    if (file !== fixture.sourceFile) continue;
    visit(transaction.syntax, result.sourceFile, node => {
      if (transaction.syntax.ast.is.IsPropertyAccessExpression(node)) {
        evaluations.push(transaction.syntax.ast.text(transaction.syntax.ast.as.AsPropertyAccessExpression(node)?.name));
      }
      if (transaction.syntax.ast.is.IsCallExpression(node)) {
        const target = transaction.syntax.ast.as.AsCallExpression(node)?.Expression;
        if (target !== undefined && transaction.syntax.ast.is.IsIdentifier(target)) bindings.push(transaction.syntax.ast.text(target));
      }
    });
    transaction.syntax.encode(result.sourceFile);
  }
  transaction.finish();
  assert.deepEqual(evaluations.sort(), ["from", "from", "increment", "storage", "to", "to"]);
  assert.deepEqual(bindings, ["input", "$Box$increment", "input"]);
});

test("new live static bindings cannot become visible through namespace or wildcard consumers", () => {
  for (const observe of [
    'import * as namespace from "./table.js"; export const retained = namespace;',
    'export * from "./table.js";',
    'import * as namespace from "./public.js"; export const retained = namespace;',
    'export const load = () => import("./table.js");',
  ]) {
    const fixture = checkedPointerFixture(`
import { Table } from "./public.js";
export const result = Table.id(9);
${observe}
`, {
      "/src/public.ts": 'export { Table } from "./table.js";',
      "/src/table.ts": "export class Table { static id(value: number): number { return value; } }",
    });
    assert.throws(() => prepareTypeScriptLowering(
      fixture.source, [...fixture.source.navigation.sourceFiles], {
        ...canonicalTypeScriptOptimizationProfile(),
        representationProjections: "closed-direct",
        stableStaticCalls: [{ document: "/src/table.ts", owner: "Table", calls: 1 }],
      }, sourceIdentity(fixture),
    ), /Observable static binding namespace/);
  }
});

test("a static binding cannot be selected by nearby syntax or an outdated call count", () => {
  const fixture = checkedPointerFixture(`
class Table {
  static id(value: number): number { return value; }
  static self(): () => typeof Table { return () => this; }
  static typed(this: typeof Table): number { return 3; }
  private static hidden(): number { return 7; }
  static visible(): number { return Table.hidden(); }
}
class Mutable { static id(value: number): number { return value; } }
class Early { static id(): number { return 1; } static value = Early.id(); }
Mutable.id = value => value + 1;
export const aliases = [Table.id, Table.self(), Table.typed(), Mutable.id(1), Early.id()];
export const direct = Table.id(37);
`);
  const files = [...fixture.source.navigation.sourceFiles];
  const prepare = (owner: string, calls: number, document = "/src/index.ts") =>
    prepareTypeScriptLowering(fixture.source, files, {
      ...canonicalTypeScriptOptimizationProfile(),
      representationProjections: "closed-direct",
      stableStaticCalls: [{ document, owner, calls }],
    }, sourceIdentity(fixture));
  assert.throws(() => prepare("Table", 1, "other.ts"), /Missing stable static document/);
  assert.throws(() => prepare("Other", 1), /Missing or ambiguous/);
  assert.throws(() => prepare("Table", 2), /expected 2, found 1/);
  assert.throws(() => prepare("Mutable", 1), /Unstable static owner/);
  assert.throws(() => prepare("Early", 1), /Unstable static owner/);
});

test("seals one lowering transaction after exact consumption", () => {
  const fixture = checkedPointerFixture(composedSource);
  const files = [...fixture.source.navigation.sourceFiles];

  const duplicate = newTransaction(fixture, files);
  duplicate.lower(files[0] as SourceFile);
  assert.throws(
    () => duplicate.lower(files[0] as SourceFile),
    /visited a source file twice/,
  );

  const incomplete = newTransaction(fixture, files);
  incomplete.lower(files[0] as SourceFile);
  assert.throws(
    () => incomplete.finish(),
    /consumed 1 source files, expected 2/,
  );

  const complete = newTransaction(fixture, files);
  for (const sourceFile of files) {
    complete.lower(sourceFile);
  }
  complete.finish();
  assert.throws(
    () => complete.finish(),
    /sealed twice/,
  );
});

function newTransaction(
  fixture: ReturnType<typeof checkedPointerFixture>,
  files: readonly SourceFile[],
): TypeScriptLoweringTransaction {
  return requireTransaction(prepareTypeScriptLowering(
    fixture.source,
    files,
    canonicalTypeScriptOptimizationProfile(),
    sourceIdentity(fixture),
  ));
}

function sourceIdentity(
  fixture: ReturnType<typeof checkedPointerFixture>,
): (sourceFile: SourceFile) => string {
  return (sourceFile) => fixture.source.ast.getFileName(sourceFile);
}

function requireTransaction(
  preparation: ReturnType<typeof prepareTypeScriptLowering>,
): TypeScriptLoweringTransaction {
  assert.equal(preparation.kind, "ready");
  if (preparation.kind !== "ready") {
    assert.fail("TypeScript lowering preparation was rejected");
  }
  return preparation.transaction;
}

function countNodes(
  root: Node,
  source: Parameters<typeof visit>[0],
  predicate: (node: Node) => boolean,
): number {
  let count = 0;
  visit(source, root, (node) => {
    if (predicate(node)) {
      count += 1;
    }
  });
  return count;
}
