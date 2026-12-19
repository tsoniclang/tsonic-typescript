import type {
  AstReader,
  CheckedSourceProgram,
  Node,
  SourceFile,
  TypeCheckerQueries,
} from "@tsoniclang/tsts";
import {
  getStaticModuleReference,
} from "../module-reference.js";
import type { SourceReferenceNavigation } from "./references.js";
import type {
  SourceProjectModuleDependency,
  SourceProjectModuleExport,
  SourceProjectModuleSpecifierResolution,
} from "./types.js";
import {
  aliasedSymbol,
  primaryDeclaration,
} from "./syntax.js";

type IsProjectSourceFile = SourceReferenceNavigation["isProjectSourceFile"];

export function sourceProjectModuleExports(
  source: CheckedSourceProgram,
  isProjectSourceFile: IsProjectSourceFile,
  sourceFile: SourceFile,
): readonly SourceProjectModuleExport[] {
  const checker = source.getSourceFileQueries(sourceFile).checker;
  const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
  if (moduleSymbol === undefined) {
    return Object.freeze([]);
  }
  const moduleExports: SourceProjectModuleExport[] = [];
  for (const exportedSymbol of checker.getExportsOfModule(moduleSymbol)) {
    if (exportedSymbol === undefined) {
      continue;
    }
    const symbol = aliasedSymbol(source.ast, checker, exportedSymbol) ?? exportedSymbol;
    const declaration = primaryDeclaration(checker, symbol);
    const declarationSourceFile = source.ast.getSourceFile(declaration);
    if (declaration === undefined || declarationSourceFile === undefined ||
      !isProjectSourceFile(declarationSourceFile)) {
      continue;
    }
    moduleExports.push(Object.freeze({
      exportName: checker.getSymbolName(exportedSymbol),
      symbol,
      declaration,
      sourceFile: declarationSourceFile,
    }));
  }
  moduleExports.sort((left, right) =>
    left.exportName.localeCompare(right.exportName, "en") ||
    source.ast.getFileName(left.sourceFile).localeCompare(
      source.ast.getFileName(right.sourceFile),
      "en",
    ) ||
    source.ast.pos(left.declaration) - source.ast.pos(right.declaration)
  );
  return Object.freeze(moduleExports);
}

export function sourceProjectModuleDependencies(
  source: CheckedSourceProgram,
  isProjectSourceFile: IsProjectSourceFile,
  sourceFile: SourceFile,
): readonly SourceProjectModuleDependency[] {
  return sourceProjectModuleReferences(
    source,
    isProjectSourceFile,
    sourceFile,
    true,
  );
}

export function sourceProjectModuleReferences(
  source: CheckedSourceProgram,
  isProjectSourceFile: IsProjectSourceFile,
  sourceFile: SourceFile,
  runtimeOnly = false,
): readonly SourceProjectModuleDependency[] {
  const ast = source.ast;
  const checker = source.getSourceFileQueries(sourceFile).checker;
  const dependencies: SourceProjectModuleDependency[] = [];
  const seen = new Set<SourceFile>();
  for (const statement of ast.statements(sourceFile)) {
    if (statement === undefined) {
      continue;
    }
    const reference = getStaticModuleReference(ast, statement);
    if (
      reference === undefined ||
      (runtimeOnly && !reference.hasRuntimeValue)
    ) {
      continue;
    }
    const dependency = resolveProjectDependency(
      ast,
      checker,
      reference.declaration,
      reference.moduleSpecifier,
      reference.kind,
      isProjectSourceFile,
    );
    if (dependency === undefined || seen.has(dependency.sourceFile)) {
      continue;
    }
    seen.add(dependency.sourceFile);
    dependencies.push(dependency);
  }
  return Object.freeze(dependencies);
}

export function sourceProjectModuleSpecifierResolution(
  source: CheckedSourceProgram,
  isProjectSourceFile: IsProjectSourceFile,
  moduleSpecifier: Node,
): SourceProjectModuleSpecifierResolution {
  const sourceFile = source.ast.getSourceFile(moduleSpecifier);
  if (sourceFile === undefined) {
    return Object.freeze({ kind: "unresolved", moduleSpecifier });
  }
  const resolvedSourceFile = source.resolveModuleSourceFile(moduleSpecifier);
  if (resolvedSourceFile === undefined) {
    return Object.freeze({ kind: "unresolved", moduleSpecifier });
  }
  return isProjectSourceFile(resolvedSourceFile)
    ? Object.freeze({
        kind: "project",
        sourceFile: resolvedSourceFile,
        moduleSpecifier,
      })
    : Object.freeze({ kind: "non-project", moduleSpecifier });
}

export function sourceFileHasTopLevelAwait(
  ast: AstReader,
  sourceFile: SourceFile,
): boolean {
  let found = false;
  const visit = (node: Node): void => {
    if (found) {
      return;
    }
    if (ast.is.IsAwaitExpression(node)) {
      found = true;
      return;
    }
    if (
      ast.is.IsVariableDeclaration(node) &&
      ast.variableDeclarationKind(node) === "await using"
    ) {
      found = true;
      return;
    }
    if (
      ast.is.IsForOfStatement(node) &&
      ast.as.AsForInOrOfStatement(node)?.AwaitModifier !== undefined
    ) {
      found = true;
      return;
    }
    if (isFunctionBoundary(ast, node)) {
      return;
    }
    ast.forEachChild(node, (child) => {
      if (child !== undefined) {
        visit(child);
      }
    });
  };
  for (const statement of ast.statements(sourceFile)) {
    if (statement !== undefined) {
      visit(statement);
    }
  }
  return found;
}

function isFunctionBoundary(ast: AstReader, node: Node): boolean {
  return ast.is.IsFunctionDeclaration(node) ||
    ast.is.IsFunctionExpression(node) ||
    ast.is.IsArrowFunction(node) ||
    ast.is.IsMethodDeclaration(node) ||
    ast.is.IsConstructorDeclaration(node) ||
    ast.is.IsGetAccessorDeclaration(node) ||
    ast.is.IsSetAccessorDeclaration(node);
}

function resolveProjectDependency(
  ast: AstReader,
  checker: TypeCheckerQueries,
  declaration: Node,
  moduleSpecifier: Node,
  kind: "import" | "export",
  isProjectSourceFile: IsProjectSourceFile,
): SourceProjectModuleDependency | undefined {
  const resolvedSourceFile = resolvedModuleSourceFile(ast, checker, moduleSpecifier);
  return resolvedSourceFile !== undefined && isProjectSourceFile(resolvedSourceFile)
    ? {
        sourceFile: resolvedSourceFile,
        declaration,
        moduleSpecifier,
        kind,
      }
    : undefined;
}

function resolvedModuleSourceFile(
  ast: AstReader,
  checker: TypeCheckerQueries,
  moduleSpecifier: Node,
): SourceFile | undefined {
  const moduleSymbol = checker.getModuleSymbolFromSpecifier(moduleSpecifier);
  const resolvedModuleSymbol = checker.getResolvedExternalModuleSymbol(
    moduleSymbol,
    false,
  ) ?? moduleSymbol;
  return ast.getSourceFile(
    primaryDeclaration(checker, resolvedModuleSymbol) ??
      primaryDeclaration(checker, moduleSymbol),
  );
}
