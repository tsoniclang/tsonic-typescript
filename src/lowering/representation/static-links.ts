import type { AstReader, Node, SourceFile, TargetFactory } from "@tsoniclang/tsts";
import { KindUnknown } from "@tsoniclang/tsts";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

import type { ProgramGeneratedNames } from "../generated-names.js";

interface NamedEdge {
  readonly list: Node;
  readonly specifier: Node;
  readonly original: string;
}

interface Binding {
  readonly imported: string;
  readonly local: string;
}

export interface StaticModule {
  readonly edges: Map<Node, Map<SharedMethod, Binding>>;
  readonly exports: Set<string>;
}

export interface SharedMethod {
  readonly declaration: Node;
  readonly file: SourceFile;
  readonly local: string;
}

interface ModuleEdges {
  readonly imports: Map<string, NamedEdge>;
  readonly exports: Map<string, NamedEdge>;
}

export function staticMethodLinks(
  source: TargetSourceProgram,
  files: readonly SourceFile[],
  names: ProgramGeneratedNames,
) {
  const modules = new Map<SourceFile, StaticModule>();
  const edges = new Map<SourceFile, ModuleEdges>();
  const declarations = new Map<SourceFile, Map<string, Node>>();

  function named(file: SourceFile): ModuleEdges {
    let result = edges.get(file);
    if (result !== undefined) return result;
    result = { imports: new Map(), exports: new Map() };
    for (const statement of source.ast.statements(file)) {
      if (statement === undefined) continue;
      if (source.ast.is.IsImportDeclaration(statement)) {
        const entry = source.ast.as.AsImportDeclaration(statement);
        const clause = entry?.ImportClause === undefined ? undefined : source.ast.as.AsImportClause(entry.ImportClause);
        if (entry?.ModuleSpecifier === undefined || clause?.PhaseModifier !== KindUnknown) continue;
        const list = clause.NamedBindings;
        if (list === undefined || !source.ast.is.IsNamedImports(list)) continue;
        for (const element of source.ast.as.AsNamedImports(list)?.Elements?.Nodes ?? []) {
          const spec = element === undefined ? undefined : source.ast.as.AsImportSpecifier(element);
          if (spec?.name === undefined || spec.IsTypeOnly) continue;
          result.imports.set(source.ast.text(spec.name), {
            list, specifier: entry.ModuleSpecifier, original: source.ast.text(spec.PropertyName ?? spec.name),
          });
        }
      } else if (source.ast.is.IsExportDeclaration(statement)) {
        const entry = source.ast.as.AsExportDeclaration(statement);
        if (entry?.ModuleSpecifier === undefined || entry.IsTypeOnly) continue;
        const list = entry.ExportClause;
        if (list === undefined || !source.ast.is.IsNamedExports(list)) continue;
        for (const element of source.ast.as.AsNamedExports(list)?.Elements?.Nodes ?? []) {
          const spec = element === undefined ? undefined : source.ast.as.AsExportSpecifier(element);
          if (spec?.name === undefined || spec.IsTypeOnly) continue;
          result.exports.set(source.ast.text(spec.name), {
            list, specifier: entry.ModuleSpecifier, original: source.ast.text(spec.PropertyName ?? spec.name),
          });
        }
      }
    }
    edges.set(file, result);
    return result;
  }

  function exportsOf(file: SourceFile): ReadonlyMap<string, Node> {
    let result = declarations.get(file);
    if (result === undefined) {
      result = new Map(source.navigation.moduleExports(file).map(row => [row.exportName, row.declaration]));
      declarations.set(file, result);
    }
    return result;
  }

  function plan(file: SourceFile): StaticModule {
    let result = modules.get(file);
    if (result === undefined) {
      result = { edges: new Map(), exports: new Set() };
      modules.set(file, result);
    }
    return result;
  }

  function forward(
    file: SourceFile,
    edge: NamedEdge | undefined,
    method: SharedMethod,
    path: Set<Node>,
  ): string {
    if (edge === undefined || path.has(edge.list)) {
      throw new Error("Stable static calls require a closed named module path");
    }
    const additions = plan(file).edges;
    const rows = additions.get(edge.list) ?? new Map<SharedMethod, Binding>();
    const existing = rows.get(method);
    if (existing !== undefined) return existing.local;
    path.add(edge.list);
    const resolution = source.navigation.moduleSpecifierResolution(edge.specifier);
    if (resolution.kind !== "project") throw new Error("Unresolved static method module");
    const next = resolution.sourceFile;
    if (exportsOf(next).get(edge.original) !== method.declaration) {
      throw new Error("Static method module path changed its checked owner");
    }
    const imported = next === method.file
      ? method.local
      : forward(next, named(next).exports.get(edge.original), method, path);
    if (exportsOf(next).has(imported)) throw new Error("Static method binding conflicts with a module export");
    if (next === method.file) plan(next).exports.add(imported);
    const local = names.forFile(file).reserve(method.local).text;
    rows.set(method, { imported, local });
    additions.set(edge.list, rows);
    return local;
  }

  return {
    bind(file: SourceFile, receiver: Node, method: SharedMethod): string {
      if (file === method.file) return method.local;
      return forward(file, named(file).imports.get(source.ast.text(receiver)), method, new Set());
    },
    finish(): ReadonlyMap<SourceFile, StaticModule> {
      if (modules.size === 0) return modules;
      for (const file of files) {
        for (const statement of source.ast.statements(file)) {
          const specifier = namespaceSource(source.ast, statement);
          if (specifier === undefined) continue;
          const resolution = source.navigation.moduleSpecifierResolution(specifier);
          if (resolution.kind !== "project") continue;
          const module = modules.get(resolution.sourceFile);
          if (module !== undefined && (module.exports.size !== 0 || [...module.edges.keys()].some(source.ast.is.IsNamedExports))) {
            throw new Error("Observable static binding namespace");
          }
        }
      }
      return modules;
    },
  };
}

function namespaceSource(ast: AstReader, statement: Node | undefined): Node | undefined {
  if (statement === undefined) return undefined;
  if (ast.is.IsImportDeclaration(statement)) {
    const entry = ast.as.AsImportDeclaration(statement);
    const clause = entry?.ImportClause === undefined ? undefined : ast.as.AsImportClause(entry.ImportClause);
    if (clause?.NamedBindings !== undefined && !ast.is.IsNamedImports(clause.NamedBindings)) return entry?.ModuleSpecifier;
  } else if (ast.is.IsExportDeclaration(statement)) {
    const entry = ast.as.AsExportDeclaration(statement);
    if (entry !== undefined && (entry.ExportClause === undefined || !ast.is.IsNamedExports(entry.ExportClause))) {
      return entry.ModuleSpecifier;
    }
  }
  return undefined;
}

export function extendStaticEdge(
  factory: TargetFactory, list: Node, entries: ReadonlyMap<SharedMethod, Binding>,
): Node {
  const imports = factory.ast.is.IsNamedImports(list) ? factory.ast.as.AsNamedImports(list) : undefined;
  const exports = factory.ast.is.IsNamedExports(list) ? factory.ast.as.AsNamedExports(list) : undefined;
  const current = imports ?? exports;
  if (current === undefined) throw new Error("Static method lost its named module edge");
  const elements = [...(current.Elements?.Nodes ?? [])];
  for (const { imported, local } of entries.values()) {
    const property = imported === local ? undefined : factory.createIdentifier(imported);
    const name = factory.createIdentifier(local);
    elements.push(imports !== undefined
      ? factory.createImportSpecifier(false, property, name)
      : factory.createExportSpecifier(false, property, name));
  }
  const nodes = factory.createNodeList(elements);
  return imports
    ? factory.updateNamedImports(list, nodes)
    : factory.updateNamedExports(list, nodes);
}

export function exportStaticMethods(factory: TargetFactory, bindings: ReadonlySet<string>): Node {
  const specs = Array.from(bindings, name => factory.createExportSpecifier(false, undefined, factory.createIdentifier(name),
  ));
  const list = factory.createNamedExports(factory.createNodeList(specs));
  const result = factory.createExportDeclaration(undefined, false, list, undefined, undefined);
  if (result === undefined) throw new Error("Failed to export static methods");
  return result;
}
