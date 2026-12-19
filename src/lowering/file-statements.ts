import type { Node, TargetFactory } from "@tsoniclang/tsts";

export type FileSyntax = NonNullable<ReturnType<TargetFactory["ast"]["as"]["AsSourceFile"]>>;

export function replaceStatements(
  factory: TargetFactory,
  file: FileSyntax,
  statements: readonly Node[],
): FileSyntax {
  const end = file.EndOfFileToken;
  if (end === undefined) throw new Error("Source file has no end-of-file token");
  const result = factory.updateSourceFile(file.node, factory.createNodeList(statements), end);
  const view = factory.ast.as.AsSourceFile(result);
  if (view === undefined) throw new Error("Statement update did not preserve a source file");
  return view;
}
