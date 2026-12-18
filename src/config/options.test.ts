import assert from "node:assert/strict";
import { test } from "node:test";

import type { TargetSelection } from "@tsonic/target-api";

import { readTypeScriptTargetOptions } from "./options.js";

test("stable static calls require ordered, qualified owners and exact positive counts", () => {
  const read = (stableStaticCalls: object, representationProjections = "closed-direct") =>
    readTypeScriptTargetOptions({
      id: "typescript",
      options: {
        printer: { executable: "/tools/printer" },
        optimizations: { representationProjections, stableStaticCalls },
      },
    }).optimizations;
  const row = { document: "index.ts", owner: "Table", calls: 2 };
  const profile = read([row]);
  assert.ok(Object.isFrozen(profile.stableStaticCalls[0]));
  assert.notEqual(profile.identity, read([{ ...row, calls: 3 }]).identity);
  assert.notEqual(profile.identity, read([{ ...row, owner: "Other" }]).identity);
  for (const invalid of [
    {}, [row, row], [row, { ...row, owner: "Other" }],
    [{ ...row, alias: "name" }], [{ ...row, document: "" }],
    [{ ...row, owner: "" }], [{ ...row, calls: "2" }],
    [{ ...row, calls: 1.2 }], [{ ...row, calls: 0 }],
  ]) assert.throws(() => read(invalid), /stable/i);
  assert.throws(() => read([row], "preserve"), /closed-direct/);
});

test("stable fields require ordered, qualified declarations and exact positive counts", () => {
  const read = (stableFields: object, pointerFlows = "closed-direct") =>
    readTypeScriptTargetOptions({
      id: "typescript",
      options: {
        printer: { executable: "/tools/printer" },
        optimizations: { pointerFlows, stableFields },
      },
    }).optimizations;
  const field = { document: "index.ts", owner: "Box", field: "item", addressDocument: "factory.ts", addresses: 1 };
  const profile = read([field]);
  assert.ok(Object.isFrozen(profile.stableFields[0]));
  assert.notEqual(profile.identity, read([{ ...field, addresses: 2 }]).identity);
  assert.notEqual(profile.identity, read([{ ...field, addressDocument: "other.ts" }]).identity);
  field.addresses++;
  assert.equal(profile.stableFields[0]?.addresses, 1);
  for (const invalid of [
    {}, [field, field], [field, { ...field, owner: "Another" }],
    [{ ...field, module: "index.ts" }], [{ ...field, document: "" }],
    [{ ...field, owner: "" }], [{ ...field, field: "" }],
    [{ ...field, addressDocument: undefined }], [{ ...field, addressDocument: "" }],
    [{ ...field, addresses: 1.2 }], [{ ...field, addresses: 0 }],
  ]) assert.throws(() => read(invalid), /stable/i);
  assert.throws(() => read([field], "location"), /closed-direct/);
});

test("validates and freezes the canonical printer and optimization profile", () => {
  const inputArguments = ["--mode", "batch"];
  const result = readTypeScriptTargetOptions({
    id: "typescript",
    options: {
      printer: {
        executable: "/tools/tsgo-ast-printer",
        arguments: inputArguments,
      },
    },
  });
  inputArguments.push("--mutated");

  assert.deepEqual(result.printer, {
    executable: "/tools/tsgo-ast-printer",
    arguments: ["--mode", "batch"],
  });
  assert.equal(result.execution, "unrestricted");
  assert.deepEqual(result.optimizations, {
    identity:
      "typescript-optimization-v8/pointer=location/scalar=preserve/representations=preserve/stable=[]/static=[]",
    stableFields: [],
    stableStaticCalls: [],
    pointerFlows: "location",
    scalarProjections: "preserve",
    representationProjections: "preserve",
  });
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.printer));
  assert.ok(Object.isFrozen(result.printer.arguments));
  assert.ok(Object.isFrozen(result.optimizations));
  assert.equal(result.representationTransports.schemaVersion, 1);
  assert.deepEqual(result.representationTransports.callables, []);
  assert.match(result.representationTransports.digest, /^[0-9a-f]{64}$/u);
  assert.ok(Object.isFrozen(result.representationTransports));
  assert.ok(Object.isFrozen(result.representationTransports.callables));
});

test("selects the exact closed three-family profile", () => {
  const result = readTypeScriptTargetOptions({
    id: "typescript",
    options: {
      printer: { executable: "/tools/tsgo-ast-printer" },
      execution: "synchronous",
      optimizations: {
        pointerFlows: "closed-direct",
        scalarProjections: "closed-direct",
        representationProjections: "closed-direct",
      },
      representationTransports: [{
        kind: "generic-kernel",
        moduleSpecifier: "@provider/kernel.js",
        exportName: "Kernel",
      }],
    },
  });

  assert.equal(result.execution, "synchronous");
  assert.deepEqual(result.optimizations, {
    identity:
      "typescript-optimization-v8/pointer=closed-direct/scalar=closed-direct/representations=closed-direct/stable=[]/static=[]",
    stableFields: [],
    stableStaticCalls: [],
    pointerFlows: "closed-direct",
    scalarProjections: "closed-direct",
    representationProjections: "closed-direct",
  });
  assert.deepEqual(result.representationTransports.callables, [{
    kind: "generic-kernel",
    moduleSpecifier: "@provider/kernel.js",
    exportName: "Kernel",
  }]);
});

test("fails closed on absent, unknown, malformed, and effect-era options", () => {
  const read = (options?: TargetSelection["options"]) =>
    readTypeScriptTargetOptions({ id: "typescript", ...(options === undefined
      ? {}
      : { options }) });

  assert.throws(() => read(), /require a printer configuration/u);
  assert.throws(
    () => read({ printer: {}, unexpected: true }),
    /unsupported field 'unexpected'/u,
  );
  assert.throws(
    () => read({ printer: "tsgo-ast-printer" }),
    /'printer' must be an object/u,
  );
  assert.throws(
    () => read({
      printer: { executable: "tsgo-ast-printer" },
      execution: "automatic",
    }),
    /'execution' must be 'unrestricted' or 'synchronous'/u,
  );
  assert.throws(
    () => read({
      printer: { executable: "tsgo-ast-printer", arguments: ["--ok", 1] },
    }),
    /argument 1 must be a string/u,
  );
  assert.throws(
    () => read({
      printer: { executable: "tsgo-ast-printer" },
      optimizations: { pointerFlows: "automatic" },
    }),
    /'pointerFlows' must be 'location' or 'closed-direct'/u,
  );
  assert.throws(
    () => read({
      printer: { executable: "tsgo-ast-printer" },
      optimizations: {
        scalarProjections: "closed-direct",
        extra: true,
      },
    }),
    /optimizations has unsupported field 'extra'/u,
  );
  assert.throws(
    () => read({
      printer: { executable: "tsgo-ast-printer" },
      optimizations: { cooperativeEffects: "closed-program" },
    }),
    /unsupported field 'cooperativeEffects'/u,
  );
  assert.throws(
    () => read({
      printer: { executable: "tsgo-ast-printer" },
      diagnostics: { planningPhases: true },
    }),
    /unsupported field 'diagnostics'/u,
  );
  assert.throws(
    () => read({
      printer: { executable: "tsgo-ast-printer" },
      representationTransports: "kernel",
    }),
    /must be an array/u,
  );
  assert.throws(
    () => read({
      printer: { executable: "tsgo-ast-printer" },
      representationTransports: [{
        kind: "generic-kernel",
        moduleSpecifier: "@provider/z.js",
        exportName: "Z",
      }, {
        kind: "generic-kernel",
        moduleSpecifier: "@provider/a.js",
        exportName: "A",
      }],
    }),
    /uniquely and canonically ordered/u,
  );
});
