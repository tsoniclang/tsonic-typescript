import assert from "node:assert/strict";
import { test } from "node:test";

import type { Node } from "@tsoniclang/tsts";
import {
  KindSourceFile,
  checkProject,
  createTargetAst,
  defaultTargetAstEncodingLimits,
} from "@tsoniclang/tsts";

import { encodeTargetSourceFile, targetAstEncodingLimits } from "./ast-encoding.js";
import { FramedPayloadBudget, printerProtocolLimits } from "./protocol-budget.js";

test("target encoding selects finite node and string capacity within its frame budget", () => {
  assert.deepEqual(targetAstEncodingLimits, {
    ...defaultTargetAstEncodingLimits,
    maximumNodeRows: 4_194_304,
    maximumStringCount: 2_097_152,
    maximumEncodedBytes: printerProtocolLimits.maximumFrameBytes,
  });
  assert.ok(Object.isFrozen(targetAstEncodingLimits));
  assert.equal(Reflect.set(targetAstEncodingLimits, "maximumNodeRows", Infinity), false);
  assert.equal(defaultTargetAstEncodingLimits.maximumNodeRows, 2_097_152);
  assert.equal(defaultTargetAstEncodingLimits.maximumStringCount, 1_048_576);
  assert.equal(printerProtocolLimits.maximumFrameBytes, 160 * 1024 * 1024);
  assert.equal(printerProtocolLimits.maximumPayloadBytes, 320 * 1024 * 1024);
});

test("selected target encoding leaves ordinary source bytes unchanged", () => {
  const { syntax, sourceFile } = checkedFile("export const value = 42;");
  assert.deepEqual(encodeTargetSourceFile(syntax, sourceFile), syntax.encode(sourceFile));
});

test("target encodes a real source above the unchanged shared default node ceiling", () => {
  const { syntax, sourceFile } = checkedFile(";");
  const expanded = syntax.transform(sourceFile, (original, updated, factory) => {
    if (factory.ast.kind(original) !== KindSourceFile) return updated;
    const statement = factory.createEmptyStatement();
    assert.ok(statement);
    const statements = new Array<Node>(defaultTargetAstEncodingLimits.maximumNodeRows).fill(statement);
    const end = factory.ast.as.AsSourceFile(sourceFile)?.EndOfFileToken;
    assert.ok(end);
    return factory.updateSourceFile(sourceFile,
      factory.createNodeList(statements), end);
  });
  assert.throws(() => syntax.encode(expanded),
    /node rows 2097153 exceeds limit 2097152/u);
  const encoded = encodeTargetSourceFile(syntax, expanded);
  assert.ok(encoded.byteLength > 0);
  assert.ok(encoded.byteLength < targetAstEncodingLimits.maximumEncodedBytes);
  const budget = new FramedPayloadBudget(0, printerProtocolLimits, "encoded source");
  budget.reserveFrame(encoded.byteLength);
  assert.equal(budget.payloadLength, encoded.byteLength + 8);
});

test("target admits actual strings above the shared default without changing ordinary wire encoding", () => {
  const { syntax, expanded } = stringSource(defaultTargetAstEncodingLimits.maximumStringCount + 1);
  assert.throws(() => syntax.encode(expanded),
    /strings 1048577 exceeds limit 1048576/u);
  const encoded = encodeTargetSourceFile(syntax, expanded);
  assert.ok(encoded.byteLength > 0);
  assert.ok(encoded.byteLength < targetAstEncodingLimits.maximumEncodedBytes);
  new FramedPayloadBudget(0, printerProtocolLimits, "string source").reserveFrame(encoded.byteLength);
});

test("target rejects actual strings above its selected finite ceiling", () => {
  const { syntax, expanded } = stringSource(targetAstEncodingLimits.maximumStringCount + 1);
  assert.throws(() => encodeTargetSourceFile(syntax, expanded),
    /strings 2097153 exceeds limit 2097152/u);
});

function stringSource(count: number) {
  const { syntax, sourceFile } = checkedFile(";");
  const expanded = syntax.transform(sourceFile, (original, updated, factory) => {
    if (factory.ast.kind(original) !== KindSourceFile) return updated;
    const identifier = factory.createIdentifier("value");
    assert.ok(identifier);
    const array = factory.createArrayLiteralExpression(
      factory.createNodeList(new Array<Node>(count).fill(identifier)), false);
    assert.ok(array);
    const statement = factory.createExpressionStatement(array);
    assert.ok(statement);
    const end = factory.ast.as.AsSourceFile(sourceFile)?.EndOfFileToken;
    assert.ok(end);
    return factory.updateSourceFile(sourceFile,
      factory.createNodeList([statement]), end);
  });
  return { syntax, expanded };
}

function checkedFile(text: string) {
  const result = checkProject({
    useCaseSensitiveFileNames: true,
    includeBundledLibraries: true,
    currentDirectory: "/project",
    files: new Map([["/project/encoded.ts", text]]),
    rootFiles: ["/project/encoded.ts"],
    compilerOptions: {
      module: "esnext", moduleResolution: "bundler", strict: true, target: "es2022",
    },
  });
  assert.equal(result.kind, "program");
  const checked = result.program;
  assert.equal(checked.diagnostics.length, 0);
  assert.equal(checked.extensionDiagnostics.length, 0);
  const sourceFile = checked.getSourceFile("/project/encoded.ts");
  assert.ok(sourceFile);
  return { syntax: createTargetAst(checked.ast), sourceFile };
}
