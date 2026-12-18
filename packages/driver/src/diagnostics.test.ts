import assert from "node:assert/strict";
import test from "node:test";
import { checkProject } from "@tsoniclang/tsts";
import { collectTstsDiagnostics } from "./diagnostics.js";

test("checker and extension source spans agree after a supplementary character", () => {
  const name = "/src/index.ts";
  const prefix = "export {};\r\n'😀'; ";
  const source = prefix + "missing;";
  const pos = Buffer.byteLength(prefix);
  const options = {
    currentDirectory: "/src",
    files: new Map([[name, source]]),
    rootFiles: [name],
    includeBundledLibraries: true,
    useCaseSensitiveFileNames: true,
    compilerOptions: { lib: ["es5"], strict: true },
  };
  const invalid = checkProject(options);
  assert.equal(invalid.kind, "program");
  const errors = collectTstsDiagnostics(invalid.program, "/src");
  assert.deepEqual(errors.map(item => item.evidence), [["tsts.code=TS2304"]]);
  assert.throws(() => invalid.program.sourceFacts, /Source facts were not published/);
  const result = checkProject({
    ...options,
    files: new Map([[name, source + "\ndeclare const missing: number;"]]),
    extensions: [{
      identity: { id: "location", version: "1" },
      analyzeSource({ source, diagnostics }) {
        const file = source.getSourceFile(name);
        assert.ok(file);
        const statement = source.ast.statements(file)[2];
        assert.ok(statement);
        const diagnostic = {
          extensionId: "location", extensionCode: "LOCATION", numericCode: 9901181,
          message: "select this reference",
        };
        diagnostics.append({ ...diagnostic, category: "error", nodeOrSpan: { sourceFile: file, pos, end: pos + 7 } });
        diagnostics.append({ ...diagnostic, category: "warning", nodeOrSpan: statement });
      },
    }],
  });
  assert.equal(result.kind, "program");
  const diagnostics = [...errors, ...collectTstsDiagnostics(result.program, "/src")];
  assert.deepEqual(diagnostics.map(item => item.code), ["TSTS_DIAGNOSTIC", "TS9901181", "TS9901181"]);
  assert.deepEqual(diagnostics[0]?.evidence, ["tsts.code=TS2304"]);
  const identifier = { fileName: "index.ts", line: 2, column: 7, endLine: 2, endColumn: 14 };
  assert.deepEqual(diagnostics.map(item => item.sourceSpan), [identifier, identifier, { ...identifier, endColumn: 15 }]);
  assert.throws(() => result.program.sourceFacts, /Source facts were not published/);
});
