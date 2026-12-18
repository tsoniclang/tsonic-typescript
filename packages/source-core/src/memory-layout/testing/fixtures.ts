import assert from "node:assert/strict";
import { checkProject, createSourceSemanticsExtension, formatDiagnostics } from "@tsoniclang/tsts";
import type { CheckedSourceProgram, CompilerExtension, Node, ReadonlySourceFactResolver, SourceSemanticsModule } from "@tsoniclang/tsts";
import { createSourceSemanticsVirtualModuleProvider } from "../../extension/semantics-virtual-modules.js";
import { createTsonicCoreSourceExtension } from "../../extension/source-extension.js";
import { tsonicCoreSourceSemanticsModules } from "../../extension/source-modules.js";
import type { TsonicDataLayoutRegistration, TsonicMemoryLayoutFact, TsonicValueMemoryLayoutFact } from "../facts.js";

export const memoryTestRegistration: TsonicDataLayoutRegistration = Object.freeze({
  providerDeclaration: Object.freeze({
    providerId: "test.memory-abi", providerVersion: "1", providerModuleId: "test:abi",
    moduleSpecifier: "test:abi", exportId: "abi.token",
  }),
  descriptor: Object.freeze({ fingerprint: "test-abi-v1-le64", byteOrder: "little", addressWidth: 64 }),
});

export const memoryTestPrelude = `
import { abi } from "test:abi";
import type { Pointer, RawPointer, MemoryLayout, int32, uint32, uint64, nativeUint } from "@tsonic/core/types.js";
import { memoryLayout, memoryField, sizeOf, alignOf, strideOf, fieldOffsetOf,
  toRawPointer, reinterpretRawPointer, offsetRawPointer, rawPointerToAddressInteger,
  addressIntegerToRawPointer, keepAlive, loadPointer, storePointer } from "@tsonic/core/lang.js";
declare const raw: RawPointer | undefined;
declare const ordinary: Pointer<uint32> | undefined;
const uint32Layout = memoryLayout<uint32>(abi, 4, 4, 4);
`;

type MemorySyntax = Pick<CheckedSourceProgram, "getSourceFile" | "ast">;
export type MemoryObservation = MemorySyntax & {
  readonly sourceFacts: Pick<ReadonlySourceFactResolver, "getFact">;
};

interface MemoryOptions {
  readonly registrations?: readonly TsonicDataLayoutRegistration[];
  readonly extensions?: readonly CompilerExtension[];
  readonly extraFiles?: Readonly<Record<string, string>>;
}
export function memorySession(sourceText: string, options: MemoryOptions = {}): CheckedSourceProgram {
  return checkMemory(sourceText, options);
}

export function inspectRejectedMemory(
  inspect: (analysis: MemoryObservation) => void,
  sourceText: string,
  options: MemoryOptions = {},
): CheckedSourceProgram {
  const failures: unknown[] = [];
  let observations = 0;
  const checked = checkMemory(sourceText, options, analysis => {
    observations++;
    try {
      inspect(analysis);
    } catch (error) {
      failures.push(error);
    }
  });
  if (failures.length) throw failures[0];
  assert.equal(observations, 1);
  assert.ok(checked.extensionDiagnostics.some(entry => entry.category === "error"));
  assert.throws(() => checked.sourceFacts, /Source facts were not published/);
  return checked;
}

function checkMemory(
  sourceText: string,
  options: MemoryOptions,
  inspect?: (analysis: MemoryObservation) => void,
): CheckedSourceProgram {
  const module: SourceSemanticsModule = { moduleSpecifier: "test:abi", exports: [] };
  const provider = createSourceSemanticsVirtualModuleProvider({
    id: "test.memory-abi", version: "1", displayName: "Memory test ABI", virtualDirectory: "test-memory-abi",
    modules: [module], evidenceMessage: "Exact test ABI declaration",
    importsForModule: () => [{ moduleSpecifier: "@tsonic/core/types.js", namedImports: [{ exportedName: "DataLayout", kind: "type" }], typeOnly: true }],
    exportsForModule: () => [{
      id: "abi.token", name: "abi", kind: "value",
      type: { kind: "provider-ref", moduleSpecifier: "@tsonic/core/types.js", exportName: "DataLayout" },
    }],
  });
  const extension = createTsonicCoreSourceExtension({ dataLayouts: options.registrations ?? [memoryTestRegistration] });
  const compilation = checkProject({
    includeBundledLibraries: true,
    useCaseSensitiveFileNames: true,
    currentDirectory: "/src",
    files: new Map(Object.entries({ "/src/index.ts": sourceText, ...options.extraFiles })),
    compilerOptions: { module: "esnext", moduleResolution: "bundler", strict: true, target: "es2022" },
    extensions: [
      createSourceSemanticsExtension({ modules: tsonicCoreSourceSemanticsModules() }),
      inspect === undefined ? extension : {
        ...extension,
        analyzeSource(context) {
          extension.analyzeSource?.(context);
          inspect({
            ast: context.source.ast,
            getSourceFile: path => context.source.getSourceFile(path),
            sourceFacts: { getFact: context.facts.get },
          });
        },
      },
      { identity: { id: "test.memory-abi", version: "1" }, initialize(context) { context.registerSourceDeclarationProvider(provider); } },
      ...options.extensions ?? [],
    ],
    rootFiles: ["/src/index.ts"],
  });
  assert.equal(compilation.kind, "program");
  return compilation.program;
}

export function cleanMemorySession(sourceText: string): CheckedSourceProgram {
  const checked = memorySession(memoryTestPrelude + sourceText);
  const diagnostics = checked.diagnostics.filter((entry) => entry !== undefined);
  assert.equal(diagnostics.length, 0, formatDiagnostics(diagnostics, "/src"));
  assertMemoryDiagnostics(checked);
  return checked;
}

export function assertMemoryDiagnostics(checked: CheckedSourceProgram): void {
  assert.equal(checked.extensionDiagnostics.length, 0, checked.extensionDiagnostics.map((entry) =>
    `${entry.extensionCode}: ${entry.message}`).join("\n"));
}

export function valueMemoryLayout(layout: TsonicMemoryLayoutFact | undefined): TsonicValueMemoryLayoutFact {
  assert.ok(layout?.kind === "value");
  return layout;
}

export function memoryCalls(checked: MemorySyntax, name: string): readonly Node[] {
  const result: Node[] = [];
  const ast = checked.ast;
  const visit = (node: Node): void => {
    if (ast.is.IsCallExpression(node)) {
      const callee = ast.as.AsCallExpression(node)?.Expression;
      if (ast.text(ast.name(callee) ?? callee) === name) result.push(node);
    }
    for (const child of ast.children(node)) if (child !== undefined) visit(child);
  };
  const source = checked.getSourceFile("/src/index.ts");
  assert.ok(source);
  visit(source);
  return result;
}

export function memoryCall(checked: MemorySyntax, name: string, index = 0): Node {
  const call = memoryCalls(checked, name)[index];
  assert.ok(call, `Missing ${name} call ${index}.`);
  return call;
}
