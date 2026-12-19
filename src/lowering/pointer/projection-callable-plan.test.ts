import assert from "node:assert/strict";
import { test } from "node:test";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

import { prepareTypeScriptLowering } from "../transform.js";
import { createTargetProgramIndex } from "../program-index.js";
import {
  checkedPointerFixture,
  createFixturePointerFlowPlan,
  visit,
} from "./pointer.test-support.js";
import { createPointerProjectionCallablePlan } from "./projection-callable-plan.js";
import { lowerPointers } from "./transform.js";

const exactProjection = `
import type { Pointer } from "./markers.js";
import { bindPointer, hashPointer, projectPointer } from "./markers.js";
class Storage { constructor(readonly value: number) {} }
class Box {
  constructor(readonly storage: Storage) {}
  static from(storage: Storage): Box { return new Box(storage); }
  static to(box: Box): Storage { return box.storage; }
}
let storage = new Storage(41);
const source: Pointer<Storage> = bindPointer(
  {},
  () => storage,
  next => { storage = next; },
);
const projected = projectPointer<Storage, Box>(
  source,
  value => Box.from(value),
  value => Box.to(value),
)!;
export const result = hashPointer(projected);
`;

test("forwarding projections preserve explicit generic instantiation", () => {
  const fixture = checkedPointerFixture(`
    import type { Pointer } from "./markers.js";
    import { bindPointer, hashPointer, projectPointer } from "./markers.js";
    class Box<T> {
      constructor(readonly storage: T) {}
      static from<T>(value: T): Box<T> { return new Box(value); }
      static to<T>(value: Box<T>): T { return value.storage; }
    }
    let value = 1;
    const source = bindPointer({}, () => value, next => { value = next; });
    const pointer = projectPointer<number, Box<number>>(source,
      (value: number): Box<number> => Box.from<number>(value),
      (value: Box<number>): number => Box.to<number>(value))!;
    export const result = hashPointer(pointer);
  `);
  const lowered = lowerPointers(fixture.source, fixture.sourceFile, createFixturePointerFlowPlan(fixture.source));
  const call = callNamed(lowered.syntax, lowered.sourceFile, "projectLocation");
  for (const argument of lowered.syntax.ast.as.AsCallExpression(call)?.Arguments?.Nodes.slice(1) ?? []) {
    assert.equal(lowered.syntax.ast.is.IsExpressionWithTypeArguments(argument), true);
    const selected = lowered.syntax.ast.as.AsExpressionWithTypeArguments(argument);
    assert.ok(selected);
    assert.equal(selected.TypeArguments?.Nodes.length, 1);
  }
});

test("implicit generic instantiation retains the checked forwarding context", () => {
  const fixture = checkedPointerFixture(`
    import { bindPointer, hashPointer, projectPointer } from "./markers.js";
    class Box<T> {
      constructor(readonly storage: T) {}
      static from<T>(value: T): Box<T> { return new Box(value); }
      static to<T>(value: Box<T>): T { return value.storage; }
    }
    let value = 1;
    const source = bindPointer({}, () => value, next => { value = next; });
    const pointer = projectPointer<number, Box<number>>(source,
      (value: number): Box<number> => Box.from(value),
      (value: Box<number>): number => Box.to(value))!;
    export const result = hashPointer(pointer);
  `);
  const lowered = lowerPointers(fixture.source, fixture.sourceFile, createFixturePointerFlowPlan(fixture.source));
  const call = callNamed(lowered.syntax, lowered.sourceFile, "projectLocation");
  for (const argument of lowered.syntax.ast.as.AsCallExpression(call)?.Arguments?.Nodes.slice(1) ?? []) {
    assert.equal(lowered.syntax.ast.is.IsArrowFunction(argument), true);
  }
});

test("elides exact project-pointer forwarding callables at their semantic owner", () => {
  const fixture = checkedPointerFixture(exactProjection);
  const lowered = lowerPointers(
    fixture.source,
    fixture.sourceFile,
    createFixturePointerFlowPlan(fixture.source),
  );
  const call = callNamed(lowered.syntax, lowered.sourceFile, "projectLocation");
  const arguments_ = lowered.syntax.ast.as.AsCallExpression(call)?.Arguments?.Nodes ?? [];

  assert.equal(arguments_.length, 3);
  assert.equal(lowered.syntax.ast.is.IsArrowFunction(arguments_[1]), false);
  assert.equal(lowered.syntax.ast.is.IsArrowFunction(arguments_[2]), false);
  assert.equal(propertyText(lowered.syntax, arguments_[1]), "Box.from");
  assert.equal(propertyText(lowered.syntax, arguments_[2]), "Box.to");
});

test("elides exact forwarding callables through module imports", () => {
  const fixture = checkedPointerFixture(
    `
import type { Pointer } from "./markers.js";
import { bindPointer, hashPointer, projectPointer } from "./markers.js";
import { Box as ImportedBox, Storage } from "./public.js";
let storage = new Storage(41);
const source: Pointer<Storage> = bindPointer(
  {},
  () => storage,
  next => { storage = next; },
);
const projected = projectPointer<Storage, ImportedBox>(
  source,
  value => ImportedBox.from(value),
  value => ImportedBox.to(value),
)!;
export const result = hashPointer(projected);
`,
    {
      "/src/box.ts": `
export class Storage { constructor(readonly value: number) {} }
export class Box {
  constructor(readonly storage: Storage) {}
  static from(storage: Storage): Box { return new Box(storage); }
  static to(box: Box): Storage { return box.storage; }
}
`,
      "/src/public.ts": `export { Box, Storage } from "./box.js";`,
    },
  );
  const lowered = lowerPointers(
    fixture.source,
    fixture.sourceFile,
    createFixturePointerFlowPlan(fixture.source),
  );
  const call = callNamed(lowered.syntax, lowered.sourceFile, "projectLocation");
  const arguments_ = lowered.syntax.ast.as.AsCallExpression(call)?.Arguments?.Nodes ?? [];

  assert.equal(lowered.syntax.ast.is.IsArrowFunction(arguments_[1]), false);
  assert.equal(lowered.syntax.ast.is.IsArrowFunction(arguments_[2]), false);
  assert.equal(propertyText(lowered.syntax, arguments_[1]), "ImportedBox.from");
  assert.equal(propertyText(lowered.syntax, arguments_[2]), "ImportedBox.to");
});

test("forwarded converters remain method values rather than static invocations", () => {
  const fixture = checkedPointerFixture(exactProjection.replace(
    "class Box {",
    "class Box { static next(value: number): number { return value + 1; }",
  ) + "\nexport const next = Box.next(1);");
  const { source } = fixture;
  const document = source.documents.forFile(fixture.sourceFile).identity;
  const prepare = (calls: number) => prepareTypeScriptLowering(
    source, source.navigation.sourceFiles, {
      pointerFlows: "closed-direct",
      scalarProjections: "preserve",
      representationProjections: "closed-direct",
      stableStaticCalls: [{ document, owner: "Box", calls }],
    }, file => source.documents.forFile(file).identity,
  );
  const prepared = prepare(1);
  assert.equal(prepared.kind, "ready");
  if (prepared.kind !== "ready") return;
  assert.equal(prepared.transaction.evidence.pointer.projectionCallables.optimizedCount, 2);
  const references: string[] = [];
  for (const file of source.navigation.sourceFiles) {
    const result = prepared.transaction.lower(file);
    if (file !== fixture.sourceFile) continue;
    visit(prepared.transaction.syntax, result.sourceFile, node => {
      if (prepared.transaction.syntax.ast.is.IsPropertyAccessExpression(node)) {
        const access = prepared.transaction.syntax.ast.as.AsPropertyAccessExpression(node);
        if (access?.Expression !== undefined && prepared.transaction.syntax.ast.is.IsIdentifier(access.Expression) &&
            prepared.transaction.syntax.ast.text(access.Expression) === "Box") references.push(prepared.transaction.syntax.ast.text(access.name));
      }
    });
  }
  prepared.transaction.finish();
  assert.deepEqual(references.sort(), ["from", "next", "to"]);
  assert.throws(() => prepare(3), /expected 3, found 1/);
});

test("accounts for exact forwarding decisions in immutable evidence", () => {
  const fixture = checkedPointerFixture(exactProjection);
  const prepared = prepareTypeScriptLowering(
    fixture.source,
    fixture.source.navigation.sourceFiles,
    {
      pointerFlows: "closed-direct",
      scalarProjections: "preserve",
      representationProjections: "preserve",
    },
    (sourceFile) => fixture.source.documents.forFile(sourceFile).identity,
  );
  assert.equal(prepared.kind, "ready");
  if (prepared.kind !== "ready") {
    return;
  }
  assert.equal(prepared.transaction.evidence.schemaVersion, 31);
  assert.deepEqual(prepared.transaction.evidence.pointer.projectionCallables, {
    candidateCount: 2,
    optimizedCount: 2,
    retainedCount: 0,
    fallbackReasons: [],
  });
});

test("retains forwarding arrows when callable stability is not closed", () => {
  const cases = [
    {
      source: `${exactProjection}\nBox.from = value => new Box(value);\n`,
      reason: "unstable-binding",
    },
    {
      source: exactProjection.replace(
        "static from(storage: Storage): Box { return new Box(storage); }",
        "static from(storage: Storage): Box { void this; return new Box(storage); }",
      ),
      reason: "unstable-binding",
    },
    {
      source: exactProjection
        .replace(
          "const projected = projectPointer<Storage, Box>(",
          "const converter = Box.from;\nconst projected = projectPointer<Storage, Box>(",
        )
        .replace("value => Box.from(value)", "value => converter(value)"),
      reason: "open-call",
    },
  ] as const;
  for (const selected of cases) {
    const fixture = checkedPointerFixture(selected.source);
    const program = createTargetProgramIndex(fixture.source, {
      bindingWrites: true,
    });
    const plan = createPointerProjectionCallablePlan(
      fixture.source,
      program,
      "closed-direct",
      (sourceFile) => fixture.source.documents.forFile(sourceFile).identity,
    );
    assert.equal(plan.candidateCount, 2);
    assert.ok(plan.retainedCount >= 1);
    assert.ok(plan.fallbackReasons.some((row) => row.reason === selected.reason));
  }
});

test("canonical pointer profile preserves exact forwarding callables", () => {
  const fixture = checkedPointerFixture(exactProjection);
  const program = createTargetProgramIndex(fixture.source, {
    bindingWrites: true,
  });
  const plan = createPointerProjectionCallablePlan(
    fixture.source,
    program,
    "location",
    (sourceFile) => fixture.source.documents.forFile(sourceFile).identity,
  );
  assert.equal(plan.candidateCount, 2);
  assert.equal(plan.optimizedCount, 0);
  assert.equal(plan.retainedCount, 2);
  assert.deepEqual(plan.fallbackReasons.map((row) => row.reason), [
    "profile-preserved",
  ]);
});

function callNamed(
  syntax: Pick<TargetSourceProgram, "ast">,
  root: Parameters<typeof visit>[1],
  name: string,
) {
  let selected: Parameters<typeof visit>[1] | undefined;
  visit(syntax, root, (node) => {
    if (!syntax.ast.is.IsCallExpression(node)) {
      return;
    }
    const expression = syntax.ast.as.AsCallExpression(node)?.Expression;
    const property = syntax.ast.as.AsPropertyAccessExpression(expression);
    const calledName = property?.name ?? expression;
    if (calledName !== undefined && syntax.ast.text(calledName) === name) {
      selected = node;
    }
  });
  assert.ok(selected !== undefined, `Missing call '${name}'.`);
  return selected;
}

function propertyText(
  syntax: Pick<TargetSourceProgram, "ast">,
  node: Parameters<typeof visit>[1] | undefined,
): string {
  const property = syntax.ast.as.AsPropertyAccessExpression(node);
  assert.ok(property?.Expression !== undefined && property.name !== undefined);
  return `${syntax.ast.text(property.Expression)}.${syntax.ast.text(property.name)}`;
}
