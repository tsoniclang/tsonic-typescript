import assert from "node:assert/strict";
import { test } from "node:test";

import type { TypeScriptAstPrinter } from "../print/ast-printer.js";
import {
  checkedSource,
  compileInput,
  createTestTypeScriptCompiler,
} from "./typescript-backend.test-support.js";

test("rejects an encoding failure atomically without publishing artifacts", () => {
  const source = checkedSource({
    "/project/a.ts": "export const a = 1;\n",
    "/project/b.ts": `export type Deep = number${"[]".repeat(1028)};\n`,
  });
  let printCalls = 0;
  const printer: TypeScriptAstPrinter = {
    print() {
      printCalls += 1;
      return [];
    },
  };

  const result = createTestTypeScriptCompiler(printer).compile(
    compileInput(source),
  );

  assert.equal(printCalls, 0);
  assert.equal(result.kind, "rejected");
  assert.equal(result.diagnostics.length, 1);
  assert.match(
    result.diagnostics[0]?.message ?? "",
    /^\/project\/b\.ts: target AST depth 1025 exceeds limit 1024/u,
  );
});
