import assert from "node:assert/strict";
import { test } from "node:test";


import { createTargetProgramIndex } from "../program-index.js";
import { createTypeScriptOptimizationEvidence } from "../evidence.js";
import { createProgramGeneratedNames } from "../generated-names.js";
import { createDominatingNilCheckPlan } from "../pointer/nil-check/plan.js";
import { createTypeScriptOptimizationProfile } from "../profile.js";
import { createScalarRepresentationPlan } from "../scalar/plan.js";
import { createPointerProjectionCallablePlan } from "../pointer/projection-callable-plan.js";
import { createSourcePrimitiveLoweringPlan } from "../source-primitives/plan.js";
import {
  checkedScalarFixture,
  fixtureSourceIdentityFor,
  visit,
} from "../scalar/scalar.test-support.js";
import { createRepresentationProjectionPlan } from "./plan.js";
import { lowerRepresentationProjections } from "./transform.js";

const exactRepresentations = `let evaluations = 0;
function next(): number { evaluations += 1; return 41; }
function identity<T>(value: T): T { return value; }
class Box<T> {
  constructor(private readonly storage: T) {}
  static from<T>(storage: T): Box<T> { return new Box(storage); }
  static to<T>(box: Box<T>): T { return box.storage; }
}
export const result = Box.to(Box.from(identity(next())));
export const count = evaluations;
`;

test("eliminates exact identity and inverse representation calls", () => {
  const fixture = checkedScalarFixture(exactRepresentations);
  const program = createTargetProgramIndex(fixture.source, {
    bindingWrites: true,
  });
  const plan = createRepresentationProjectionPlan(
    fixture.source,
    program,
    "closed-direct",
    fixtureSourceIdentityFor(fixture.source),
  );
  const result = lowerRepresentationProjections(fixture.syntax, fixture.sourceFile, plan);

  assert.equal(plan.identityCandidateCount, 1);
  assert.equal(plan.inverseCandidateCount, 1);
  assert.equal(plan.optimizedCount, 2);
  assert.equal(plan.retainedCount, 0);
  assert.equal(result.rewriteCount, 2);
  assert.deepEqual(callTargets(fixture, result.sourceFile), ["next"]);
});

test("keeps checked changes of type through runtime identity calls", () => {
  const fixture = checkedScalarFixture(`
    type Row = { value: number };
    class Left {
      declare private readonly brand?: void;
      declare value: number;
      static row(value: Left): Row { return value; }
    }
    class Right {
      declare private readonly brand?: void;
      declare value: number;
      static from(value: Row): Right { return value; }
    }
    function row(value: Row): Row { return value; }
    export function read(value: Left): Right {
      return Right.from(row(Left.row(value)));
    }
    export function widen(value: Left): Row { return row(value); }
  `);
  const plan = createRepresentationProjectionPlan(
    fixture.source,
    createTargetProgramIndex(fixture.source, { bindingWrites: true }),
    "closed-direct",
    fixtureSourceIdentityFor(fixture.source),
  );
  const result = lowerRepresentationProjections(fixture.syntax, fixture.sourceFile, plan);
  assert.equal(plan.identityCandidateCount, 4);
  assert.equal(result.rewriteCount, 1);
  assert.deepEqual(callTargets(fixture, result.sourceFile), ["Right.from", "Left.row", "row"]);
});

test("admits immutable reads of exact static converter methods", () => {
  const fixture = checkedScalarFixture(`class Box<T> {
    constructor(private readonly storage: T) {}
    static from<T>(storage: T): Box<T> { return new Box(storage); }
    static to<T>(box: Box<T>): T { return box.storage; }
  }
  export const converter = Box.from;
  export function result(value: number) { return Box.to(Box.from(value)); }
  `);
  const plan = createRepresentationProjectionPlan(
    fixture.source,
    createTargetProgramIndex(fixture.source, { bindingWrites: true }),
    "closed-direct",
    fixtureSourceIdentityFor(fixture.source),
  );
  const result = lowerRepresentationProjections(fixture.syntax, fixture.sourceFile, plan);

  assert.equal(plan.inverseCandidateCount, 1);
  assert.equal(plan.optimizedCount, 1);
  assert.deepEqual(callTargets(fixture, result.sourceFile), []);
});

test("preserves widening through both immediate and stored projections", () => {
  const fixture = checkedScalarFixture(`
    class Box<T> {
      constructor(private readonly storage: T) {}
      static from<T>(storage: T): Box<T> { return new Box(storage); }
      static to<T>(box: Box<T>): T { return box.storage; }
    }
    const stored = Box.from(41);
    export const first = Box.to(stored);
    export const second = Box.to(Box.from(41));
  `);
  const plan = createRepresentationProjectionPlan(
    fixture.source,
    createTargetProgramIndex(fixture.source, { bindingWrites: true }),
    "closed-direct",
    fixtureSourceIdentityFor(fixture.source),
  );
  const result = lowerRepresentationProjections(fixture.syntax, fixture.sourceFile, plan);
  assert.equal(plan.inverseCandidateCount, 2);
  assert.equal(result.rewriteCount, 0);
  assert.equal(result.storedConstructionCount, 0);
  assert.deepEqual(callTargets(fixture, result.sourceFile), [
    "Box.from", "Box.to", "Box.to", "Box.from",
  ]);
});

test("preserves each representation candidate unless selected", () => {
  const fixture = checkedScalarFixture(exactRepresentations);
  const program = createTargetProgramIndex(fixture.source, {
    bindingWrites: true,
  });
  const plan = createRepresentationProjectionPlan(
    fixture.source,
    program,
    "preserve",
    fixtureSourceIdentityFor(fixture.source),
  );
  const result = lowerRepresentationProjections(fixture.syntax, fixture.sourceFile, plan);

  assert.equal(plan.identityCandidateCount, 1);
  assert.equal(plan.inverseCandidateCount, 1);
  assert.equal(plan.optimizedCount, 0);
  assert.equal(plan.retainedCount, 2);
  assert.equal(result.rewriteCount, 0);
  assert.deepEqual(callTargets(fixture, result.sourceFile), [
    "Box.to",
    "Box.from",
    "identity",
    "next",
  ]);
});

test("fails closed when an apparent projection pair is not exact", () => {
  const cases = [
    `class Box<T> {
      constructor(private readonly storage: T) { sideEffect(); }
      static from<T>(storage: T): Box<T> { return new Box(storage); }
      static to<T>(box: Box<T>): T { return box.storage; }
    }
    declare function sideEffect(): void;
    export const result = Box.to(Box.from(41));`,
    `class Box<T> {
      constructor(private readonly storage: T) {}
      static from<T>(storage: T): Box<T> { return new Box(storage); }
      static to<T>(box: Box<T>): T { return sideEffect(box.storage); }
    }
    declare function sideEffect<T>(value: T): T;
    export const result = Box.to(Box.from(41));`,
    `class Box<T> {
      constructor(private readonly storage: T) {}
      static from<T>(storage: T): Box<T> { return new Box(storage); }
      static to<T>(box: Box<T>): T { return box.storage; }
    }
    Box.from = <T>(storage: T): Box<T> => new Box(storage);
    export const result = Box.to(Box.from(41));`,
    `class Box<T> {
      constructor(private readonly storage: T) {}
      static from<T>(storage: T): Box<T> { return new Box(storage); }
      static to<T>(box: Box<T>): T { return box.storage; }
    }
    export const result = Box.to?.(Box.from(41));`,
    `class Box<T> {
      constructor(private readonly storage: T, private readonly other: T) {}
      static from<T>(storage: T): Box<T> { return new Box(storage, storage); }
      static to<T>(box: Box<T>): T { return box.other; }
    }
    export const result = Box.to(Box.from(41));`,
    `class Box<T> {
      private side = sideEffect();
      constructor(private readonly storage: T) {}
      static from<T>(storage: T): Box<T> { return new Box(storage); }
      static to<T>(box: Box<T>): T { return box.storage; }
    }
    declare function sideEffect(): number;
    export const result = Box.to(Box.from(41));`,
    `class Box<T> {
      constructor(private readonly storage: T) {}
      static from<T>(storage: T): Box<T> { return new Box(storage); }
      static to<T>(box: Box<T>): T { return box.storage; }
    }
    Object.defineProperty(Box, "to", { value: Box.to });
    export const result = Box.to(Box.from(41));`,
  ];

  for (const sourceText of cases) {
    const fixture = checkedScalarFixture(sourceText);
    const plan = createRepresentationProjectionPlan(
      fixture.source,
      createTargetProgramIndex(fixture.source, {
        bindingWrites: true,
      }),
      "closed-direct",
      fixtureSourceIdentityFor(fixture.source),
    );
    const result = lowerRepresentationProjections(fixture.syntax, fixture.sourceFile, plan);
    assert.equal(plan.optimizedCount, 0);
    assert.equal(result.rewriteCount, 0);
  }
});

test("accounts for every representation candidate in immutable evidence", () => {
  const fixture = checkedScalarFixture(exactRepresentations);
  const profile = createTypeScriptOptimizationProfile({
    pointerFlows: "location",
    scalarProjections: "preserve",
    representationProjections: "closed-direct",
  });
  const program = createTargetProgramIndex(fixture.source, {
    bindingWrites: true,
  });
  const scalar = createScalarRepresentationPlan(
    fixture.source,
    program,
    profile.scalarProjections,
    fixtureSourceIdentityFor(fixture.source),
  );
  const representation = createRepresentationProjectionPlan(
    fixture.source,
    program,
    profile.representationProjections,
    fixtureSourceIdentityFor(fixture.source),
  );
  const evidence = createTypeScriptOptimizationEvidence(
    "unrestricted",
    profile,
    ["index.ts"],
    program.operations,
    createSourcePrimitiveLoweringPlan(fixture.source, program),
    undefined,
    createPointerProjectionCallablePlan(
      fixture.source,
      program,
      profile.pointerFlows,
      fixtureSourceIdentityFor(fixture.source),
    ),
    createDominatingNilCheckPlan(
      fixture.source,
      program,
      createProgramGeneratedNames(fixture.source, program),
      undefined,
      profile.pointerFlows,
      fixtureSourceIdentityFor(fixture.source),
    ),
    scalar,
    representation,
  );

  assert.equal(evidence.schemaVersion, 31);
  assert.equal(evidence.sourceExecution, "unrestricted");
  assert.deepEqual(evidence.representationProjections, {
    profile: "closed-direct",
    identityCandidateCount: 1,
    inverseCandidateCount: 1,
    optimizedCount: 2,
    retainedCount: 0,
    fallbackReasons: [],
    storedFlows: {
      flowCount: 0,
      constructionCount: 0,
      projectionCount: 0,
    },
    identityCallables: {
      candidateCount: 0,
      optimizedCount: 0,
      retainedCount: 0,
      fallbackReasons: [],
    },
  });
  assert.ok(Object.isFrozen(evidence.representationProjections));
  assert.doesNotMatch(JSON.stringify(evidence), /\/src|\.temp/u);
});

function callTargets(
  fixture: ReturnType<typeof checkedScalarFixture>,
  root: Parameters<typeof visit>[1],
): readonly string[] {
  const targets: string[] = [];
  visit(fixture.syntax, root, (node) => {
    if (!fixture.syntax.ast.is.IsCallExpression(node)) {
      return;
    }
    const expression = fixture.syntax.ast.as.AsCallExpression(node)?.Expression;
    if (expression !== undefined) {
      const property = fixture.syntax.ast.as.AsPropertyAccessExpression(expression);
      targets.push(property?.Expression === undefined
        ? fixture.syntax.ast.text(expression)
        : `${fixture.syntax.ast.text(property.Expression)}.${fixture.syntax.ast.text(property.name)}`);
    }
  });
  return targets;
}
