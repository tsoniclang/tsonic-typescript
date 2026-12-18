import assert from "node:assert/strict";

import type { Node, SourceFile } from "@tsoniclang/tsts";
import { checkProject, createTargetAst, type TargetAst } from "@tsoniclang/tsts";
import {
  createTargetSourceProgram,
} from "@tsonic/target-api/source";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

import { createTargetProgramIndex } from "../program-index.js";
import {
  createScalarRepresentationPlan,
  type ScalarRepresentationPlan,
  type ScalarRepresentationProfile,
} from "./plan.js";

export interface CheckedScalarFixture {
  readonly source: TargetSourceProgram;
  readonly syntax: TargetAst;
  readonly sourceFile: SourceFile;
}

export function createFixtureScalarRepresentationPlan(
  source: TargetSourceProgram,
  profile: ScalarRepresentationProfile,
): ScalarRepresentationPlan {
  return createScalarRepresentationPlan(
    source,
    createTargetProgramIndex(source, {
      bindingWrites: true,
    }),
    profile,
    fixtureSourceIdentityFor(source),
  );
}

export function fixtureSourceIdentityFor(
  source: Pick<TargetSourceProgram, "ast">,
): (sourceFile: SourceFile) => string {
  return (sourceFile) => {
    const fileName = source.ast.getFileName(sourceFile);
    return fileName.startsWith("/src/") ? fileName.slice(5) : fileName;
  };
}

export function checkedScalarFixture(
  sourceText: string,
  options: {
    readonly experimentalDecorators?: boolean;
    readonly additionalFiles?: Readonly<Record<string, string>>;
  } = {},
): CheckedScalarFixture {
  const compilation = checkProject({
    includeBundledLibraries: true,
    useCaseSensitiveFileNames: true,
    currentDirectory: "/src",
    files: new Map(Object.entries({
      ...options.additionalFiles,
      "/src/index.ts": sourceText,
    })),
    rootFiles: ["/src/index.ts"],
    compilerOptions: {
      module: "esnext",
      moduleResolution: "bundler",
      strict: true,
      target: "es2022",
      experimentalDecorators: options.experimentalDecorators ?? false,
    },
  });
  assert.equal(compilation.kind, "program");
  const checked = compilation.program;
  assert.equal(checked.diagnostics.length, 0);
  assert.equal(checked.extensionDiagnostics.length, 0);
  const source = createTargetSourceProgram(checked);
  const sourceFile = source.sourceFiles.find(
    (candidate) => source.ast.getFileName(candidate) === "/src/index.ts",
  );
  assert.ok(sourceFile !== undefined);
  return { source, sourceFile, syntax: createTargetAst(source.ast) };
}

export function visit(
  source: Pick<TargetSourceProgram, "ast">,
  root: Node,
  callback: (node: Node) => void,
): void {
  callback(root);
  for (const child of source.ast.children(root)) {
    if (child !== undefined) {
      visit(source, child, callback);
    }
  }
}

export function countNodes(
  source: Pick<TargetSourceProgram, "ast">,
  root: Node,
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
