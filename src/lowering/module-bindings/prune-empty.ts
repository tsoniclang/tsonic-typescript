import type { AstReader, Node } from "@tsoniclang/tsts";

export function pruneEmptyModuleBindingContainer(
  ast: AstReader,
  original: Node,
  updated: Node,
): Node | undefined {
  const namedImports = ast.is.IsNamedImports(updated) ? ast.as.AsNamedImports(updated) : undefined;
  if (namedImports !== undefined && namedImports.Elements?.Nodes.length === 0) {
    return undefined;
  }
  const importClause = ast.is.IsImportClause(updated) ? ast.as.AsImportClause(updated) : undefined;
  if (
    importClause !== undefined &&
    importClause.name === undefined &&
    importClause.NamedBindings === undefined
  ) {
    return undefined;
  }
  const importDeclaration = ast.is.IsImportDeclaration(updated)
    ? ast.as.AsImportDeclaration(updated)
    : undefined;
  if (
    importDeclaration !== undefined &&
    ast.is.IsImportDeclaration(original) &&
    ast.as.AsImportDeclaration(original)?.ImportClause !== undefined &&
    importDeclaration.ImportClause === undefined
  ) {
    return undefined;
  }
  const namedExports = ast.is.IsNamedExports(updated)
    ? ast.as.AsNamedExports(updated)
    : undefined;
  if (namedExports !== undefined && namedExports.Elements?.Nodes.length === 0) {
    return undefined;
  }
  const exportDeclaration = ast.is.IsExportDeclaration(updated)
    ? ast.as.AsExportDeclaration(updated)
    : undefined;
  if (
    exportDeclaration !== undefined &&
    ast.is.IsExportDeclaration(original) &&
    ast.as.AsExportDeclaration(original)?.ExportClause !== undefined &&
    exportDeclaration.ExportClause === undefined
  ) {
    return undefined;
  }
  return updated;
}
