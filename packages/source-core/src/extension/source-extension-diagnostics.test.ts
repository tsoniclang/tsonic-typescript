import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDiagnostics } from "@tsoniclang/tsts";
import {
  tsonicCoreLangModule,
  tsonicCoreTypesModule,
  createSourceCoreSession,
  callExpression,
  typeReference,
  sourceCoreFacts,
  definedDiagnostics,
  numberSort,
} from "./source-extension.fixtures.js";

test("source-core rejects every unsupported local barrel re-export deterministically", () => {
  const { session } = createSourceCoreSession(`
    import { writeOnlyRef, readWriteRef, readOnlyRef, sharedBorrow, mutableBorrow, move, struct, field, attribute, defaultValue } from "./barrel.js";
    import type { Pointer as CorePointer, FunctionPointer as CoreFunctionPointer } from "./barrel.js";
    import type { bool, int32 } from "@tsonic/core/types.js";

    class RouteAttribute {}
    class User {
      name = "";
    }

    let value = 0;
    writeOnlyRef(value);
    readWriteRef(value);
    readOnlyRef(value);
    sharedBorrow(value);
    mutableBorrow(value);
    move(value);
    const zero = defaultValue<int32>();
    const Point = struct({ id: field<int32>() });
    attribute<User>().add(RouteAttribute);
    type ValuePointer = CorePointer<int32>;
    type ValueFunctionPointer = CoreFunctionPointer<[int32], bool>;
  `, {
    "/src/barrel.ts": [
      "export { writeOnlyRef, readWriteRef, readOnlyRef, sharedBorrow, mutableBorrow, move, struct, field, attribute, defaultValue } from '@tsonic/core/lang.js';",
      "export type { Pointer, FunctionPointer } from '@tsonic/core/types.js';",
    ].join("\n"),
  });

  const reexportDiagnostics = session.extensionDiagnostics;
  assert.deepEqual(reexportDiagnostics.map((diagnostic) => diagnostic.extensionCode), [
    "SOURCE_SEMANTICS_CORE_REEXPORT_UNSUPPORTED",
    "SOURCE_SEMANTICS_CORE_REEXPORT_UNSUPPORTED",
  ]);
  assert.deepEqual(reexportDiagnostics.map((diagnostic) => diagnostic.numericCode), [9901110, 9901110]);
  assert.equal(reexportDiagnostics.every((diagnostic) => diagnostic.nodeOrSpan !== undefined), true);

  assert.deepEqual(reexportDiagnostics.map((diagnostic) => (
    diagnostic.evidence?.[0]?.details as { readonly moduleSpecifier?: string } | undefined
  )?.moduleSpecifier), [
    tsonicCoreLangModule,
    tsonicCoreTypesModule,
  ]);
});

test("source-core rejects renamed and namespace local barrels without preserving source-core identity", () => {
  const { session } = createSourceCoreSession(`
    import { writeOut, CoreLang } from "./barrel.js";
    import type { Pointer, Callback } from "./barrel.js";
    import type { bool, int32 } from "@tsonic/core/types.js";

    let value = 0;
    writeOut(value);
    CoreLang.writeOnlyRef(value);
    type ValuePointer = Pointer<int32>;
    type ValueCallback = Callback<[int32], bool>;
  `, {
    "/src/barrel.ts": [
      "export { writeOnlyRef as writeOut } from '@tsonic/core/lang.js';",
      "export type { Pointer, FunctionPointer as Callback } from '@tsonic/core/types.js';",
      "export * as CoreLang from '@tsonic/core/lang.js';",
    ].join("\n"),
  });

  assert.deepEqual(session.extensionDiagnostics.map((diagnostic) => diagnostic.extensionCode), [
    "SOURCE_SEMANTICS_CORE_REEXPORT_UNSUPPORTED",
    "SOURCE_SEMANTICS_CORE_REEXPORT_UNSUPPORTED",
    "SOURCE_SEMANTICS_CORE_REEXPORT_UNSUPPORTED",
  ]);

  assert.equal(session.extensionDiagnostics.every((diagnostic) => diagnostic.nodeOrSpan !== undefined), true);
});

test("source-core rejects unsupported export-star barrels for portable lang intrinsics", () => {
  const { session } = createSourceCoreSession(`
    export * from "@tsonic/core/lang.js";
  `);

  const checked = session;
  const diagnostics = definedDiagnostics(checked.diagnostics);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(checked.extensionDiagnostics.map((diagnostic) => diagnostic.extensionCode), [
    "SOURCE_SEMANTICS_CORE_REEXPORT_UNSUPPORTED",
  ]);
  assert.deepEqual(checked.extensionDiagnostics.map((diagnostic) => diagnostic.numericCode), [9901110]);
});

test("source-core rejects unsupported type-only barrels for portable type markers", () => {
  const { session } = createSourceCoreSession(`
    export type { Pointer, FunctionPointer } from "@tsonic/core/types.js";
  `);

  const checked = session;
  const diagnostics = definedDiagnostics(checked.diagnostics);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(checked.extensionDiagnostics.map((diagnostic) => diagnostic.extensionCode), [
    "SOURCE_SEMANTICS_CORE_REEXPORT_UNSUPPORTED",
  ]);
  assert.deepEqual(checked.extensionDiagnostics.map((diagnostic) => diagnostic.numericCode), [9901110]);
});

test("source-core reports missing explicit type evidence for target-neutral marker facts", () => {
  const { session, sourceFile } = createSourceCoreSession(`
    import { attribute, defaultValue, field } from "@tsonic/core/lang.js";

    const missingField = field();
    const missingAttribute = attribute();
    const missingDefault = defaultValue();
  `);

  const checked = session;
  const diagnostics = definedDiagnostics(checked.diagnostics);
  const extensionCodes = checked.extensionDiagnostics.map((diagnostic) => diagnostic.extensionCode).sort();
  assert.deepEqual(extensionCodes, [
    "SOURCE_SEMANTICS_MISSING_ATTRIBUTE_TARGET_EVIDENCE",
    "SOURCE_SEMANTICS_MISSING_DEFAULT_TYPE_EVIDENCE",
    "SOURCE_SEMANTICS_MISSING_FIELD_TYPE_EVIDENCE",
  ]);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(
    checked.extensionDiagnostics.map((diagnostic) => diagnostic.numericCode).sort(numberSort),
    [9901105, 9901106, 9901111],
  );

  assert.throws(() => session.sourceFacts, /Source facts were not published/);
  for (const [name, code] of [
    ["field", 9901111],
    ["attribute", 9901105],
    ["defaultValue", 9901106],
  ] as const) {
    const diagnostic = checked.extensionDiagnostics.find(item => item.numericCode === code);
    assert.equal(diagnostic?.nodeOrSpan === callExpression(session, sourceFile, name), true, name);
  }
});

test("source-core reports missing evidence diagnostics through namespace marker forms", () => {
  const { session, sourceFile } = createSourceCoreSession(`
    import * as lang from "@tsonic/core/lang.js";

    const namespaceField = lang.field();
    const namespaceAttribute = lang.attribute();
    const namespaceDefault = lang.defaultValue();
  `);

  const checked = session;
  assert.deepEqual(checked.extensionDiagnostics.map((diagnostic) => diagnostic.extensionCode).sort(), [
    "SOURCE_SEMANTICS_MISSING_ATTRIBUTE_TARGET_EVIDENCE",
    "SOURCE_SEMANTICS_MISSING_DEFAULT_TYPE_EVIDENCE",
    "SOURCE_SEMANTICS_MISSING_FIELD_TYPE_EVIDENCE",
  ]);
  assert.throws(() => session.sourceFacts, /Source facts were not published/);
  for (const [name, code] of [
    ["lang.field", 9901111],
    ["lang.attribute", 9901105],
    ["lang.defaultValue", 9901106],
  ] as const) {
    const diagnostic = checked.extensionDiagnostics.find(item => item.numericCode === code);
    assert.equal(diagnostic?.nodeOrSpan === callExpression(session, sourceFile, name), true, name);
  }
});

test("source-core reports alias missing-evidence diagnostics without local or shadowed name guesses", () => {
  const text = `
    import { attribute as coreAttribute, defaultValue as coreDefaultof, field as coreField } from "@tsonic/core/lang.js";
    import * as lang from "@tsonic/core/lang.js";
    import { attribute as localAttribute, defaultValue as localDefaultof, field as localField } from "./local.js";

    coreField();
    coreAttribute();
    coreDefaultof();
    localField();
    localAttribute();
    localDefaultof();

    function shadow(
      coreField: () => unknown,
      coreAttribute: () => unknown,
      coreDefaultof: () => unknown,
      lang: {
        field(): unknown;
        attribute(): unknown;
        defaultValue(): unknown;
      },
    ) {
      coreField();
      coreAttribute();
      coreDefaultof();
      lang.field();
      lang.attribute();
      lang.defaultValue();
    }
  `;
  const support = {
    "/src/local.ts": [
      "export function field<T>(): T { throw new Error('local field'); }",
      "export function attribute<T>(): { add(attribute: object): void } { return { add(_attribute: object): void {} }; }",
      "export function defaultValue<T>(): T { throw new Error('local default'); }",
    ].join("\n"),
  };
  const { session, sourceFile } = createSourceCoreSession(text, support);
  const control = createSourceCoreSession(text.replace(/    coreField\(\);[\s\S]+?    coreDefaultof\(\);/u, ""), support);
  assert.deepEqual(control.session.diagnostics.map(item => item.code), []);
  assert.deepEqual(control.session.extensionDiagnostics.map(item => item.numericCode), []);
  const reader = sourceCoreFacts(control.session);
  for (const [field, attribute, defaultValue] of [
    ["localField", "localAttribute", "localDefaultof"],
    ["coreField", "coreAttribute", "coreDefaultof"],
    ["lang.field", "lang.attribute", "lang.defaultValue"],
  ] as const) {
    const select = (name: string) => callExpression(control.session, control.sourceFile, name);
    assert.equal(reader.getFieldFact(select(field)), undefined);
    assert.equal(reader.getAttributeFact(select(attribute)), undefined);
    assert.equal(reader.getDefaultValueFact(select(defaultValue)), undefined);
  }

  const checked = session;
  assert.deepEqual(checked.extensionDiagnostics.map((diagnostic) => diagnostic.extensionCode).sort(), [
    "SOURCE_SEMANTICS_MISSING_ATTRIBUTE_TARGET_EVIDENCE",
    "SOURCE_SEMANTICS_MISSING_DEFAULT_TYPE_EVIDENCE",
    "SOURCE_SEMANTICS_MISSING_FIELD_TYPE_EVIDENCE",
  ]);
  assert.throws(() => session.sourceFacts, /Source facts were not published/);
  for (const [name, code] of [
    ["coreField", 9901111],
    ["coreAttribute", 9901105],
    ["coreDefaultof", 9901106],
  ] as const) {
    const diagnostic = checked.extensionDiagnostics.find(item => item.numericCode === code);
    assert.equal(diagnostic?.nodeOrSpan === callExpression(session, sourceFile, name), true, name);
  }
});

test("source-core virtual declarations leave invalid arity to TypeScript checking", () => {
  const { session, sourceFile } = createSourceCoreSession(`
    import { readOnlyRef, writeOnlyRef, readWriteRef as passRef, sharedBorrow as shared, mutableBorrow as mutable, move as moved } from "@tsonic/core/lang.js";
    import * as lang from "@tsonic/core/lang.js";
    import type { Pointer, FunctionPointer } from "@tsonic/core/types.js";

    let value = 1;
    writeOnlyRef();
    writeOnlyRef(value, value);
    passRef();
    passRef(value, value);
    readOnlyRef();
    readOnlyRef(value, value);
    lang.writeOnlyRef();
    lang.writeOnlyRef(value, value);
    lang.readWriteRef();
    lang.readWriteRef(value, value);
    lang.readOnlyRef();
    lang.readOnlyRef(value, value);
    shared();
    shared(value, value);
    mutable();
    mutable(value, value);
    moved();
    moved(value, value);
    lang.sharedBorrow();
    lang.sharedBorrow(value, value);
    lang.mutableBorrow();
    lang.mutableBorrow(value, value);
    lang.move();
    lang.move(value, value);
    type MissingPointer = Pointer;
    type ExtraPointer = Pointer<number, number>;
    type MissingFunctionPointer = FunctionPointer<[number]>;
    type ExtraFunctionPointer = FunctionPointer<[number], number, number>;
  `);

  const diagnostics = definedDiagnostics(session.diagnostics);
  const formattedDiagnostics = formatDiagnostics(diagnostics, "/src");
  assert.match(formattedDiagnostics, /Expected 1 arguments?, but got 0/);
  assert.match(formattedDiagnostics, /Expected 1 arguments?, but got 2/);
  assert.match(formattedDiagnostics, /Generic type 'Pointer<T>' requires 1 type argument/);
  assert.match(formattedDiagnostics, /Generic type 'FunctionPointer<TArgs, TReturn>' requires 2 type argument/);

  assert.throws(() => session.sourceFacts, /Source facts were not published/);
  assert.deepEqual(session.extensionDiagnostics, []);
  for (const name of [
    "writeOnlyRef", "passRef", "readOnlyRef", "lang.writeOnlyRef", "lang.readWriteRef",
    "lang.readOnlyRef", "shared", "mutable", "moved", "lang.sharedBorrow", "lang.mutableBorrow", "lang.move",
  ]) {
    for (const occurrence of [0, 1]) {
      const call = callExpression(session, sourceFile, name, occurrence);
      const range = session.ast.authoredRange(call);
      assert.equal(range.kind, "authored");
      assert.ok(diagnostics.some(item => item.code === 2554 && item.loc.pos >= range.start &&
        item.loc.end <= range.end), name);
    }
  }
  for (const name of ["Pointer", "FunctionPointer"]) {
    for (const occurrence of [0, 1]) {
      const range = session.ast.authoredRange(typeReference(session, sourceFile, name, occurrence));
      assert.equal(range.kind, "authored");
      assert.ok(diagnostics.some(item => item.code === 2314 && item.loc.pos === range.start), name);
    }
  }
});
