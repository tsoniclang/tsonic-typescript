import type { Node, SourceFile } from "@tsonic/tsts";
import {
  AsExportDeclaration,
  AsExportSpecifier,
  AsImportClause,
  AsImportDeclaration,
  AsImportSpecifier,
  AsNamedExports,
  AsNamedImports,
  IsExportDeclaration,
  IsImportDeclaration,
  IsNamedExports,
  IsNamedImports,
  KindUnknown,
  NewExportDeclaration,
  NewExportSpecifier,
  NewIdentifier,
  NewImportSpecifier,
  NewNamedExports,
  NodeFactory_NewNodeList,
  NodeFactory_UpdateNamedExports,
  NodeFactory_UpdateNamedImports,
  type NodeFactory,
} from "@tsonic/tsts/target-ast";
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
    for (const statement of file.Statements?.Nodes ?? []) {
      if (statement === undefined) continue;
      if (IsImportDeclaration(statement)) {
        const entry = AsImportDeclaration(statement);
        const clause = entry?.ImportClause === undefined ? undefined : AsImportClause(entry.ImportClause);
        if (entry?.ModuleSpecifier === undefined || clause?.PhaseModifier !== KindUnknown) continue;
        const list = clause.NamedBindings;
        if (list === undefined || !IsNamedImports(list)) continue;
        for (const element of AsNamedImports(list)?.Elements?.Nodes ?? []) {
          const spec = element === undefined ? undefined : AsImportSpecifier(element);
          if (spec?.name === undefined || spec.IsTypeOnly) continue;
          result.imports.set(source.ast.text(spec.name), {
            list, specifier: entry.ModuleSpecifier, original: source.ast.text(spec.PropertyName ?? spec.name),
          });
        }
      } else if (IsExportDeclaration(statement)) {
        const entry = AsExportDeclaration(statement);
        if (entry?.ModuleSpecifier === undefined || entry.IsTypeOnly) continue;
        const list = entry.ExportClause;
        if (list === undefined || !IsNamedExports(list)) continue;
        for (const element of AsNamedExports(list)?.Elements?.Nodes ?? []) {
          const spec = element === undefined ? undefined : AsExportSpecifier(element);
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
        for (const statement of file.Statements?.Nodes ?? []) {
          const specifier = namespaceSource(statement);
          if (specifier === undefined) continue;
          const resolution = source.navigation.moduleSpecifierResolution(specifier);
          if (resolution.kind !== "project") continue;
          const module = modules.get(resolution.sourceFile);
          if (module !== undefined && (module.exports.size !== 0 || [...module.edges.keys()].some(IsNamedExports))) {
            throw new Error("Observable static binding namespace");
          }
        }
      }
      return modules;
    },
  };
}

function namespaceSource(statement: Node | undefined): Node | undefined {
  if (statement === undefined) return undefined;
  if (IsImportDeclaration(statement)) {
    const entry = AsImportDeclaration(statement);
    const clause = entry?.ImportClause === undefined ? undefined : AsImportClause(entry.ImportClause);
    if (clause?.NamedBindings !== undefined && !IsNamedImports(clause.NamedBindings)) return entry?.ModuleSpecifier;
  } else if (IsExportDeclaration(statement)) {
    const entry = AsExportDeclaration(statement);
    if (entry !== undefined && (entry.ExportClause === undefined || !IsNamedExports(entry.ExportClause))) {
      return entry.ModuleSpecifier;
    }
  }
  return undefined;
}

export function extendStaticEdge(
  factory: NodeFactory, list: Node, entries: ReadonlyMap<SharedMethod, Binding>,
): Node {
  const imports = IsNamedImports(list) ? AsNamedImports(list) : undefined;
  const exports = IsNamedExports(list) ? AsNamedExports(list) : undefined;
  const current = imports ?? exports;
  if (current === undefined) throw new Error("Static method lost its named module edge");
  const elements = [...(current.Elements?.Nodes ?? [])];
  for (const { imported, local } of entries.values()) {
    const property = imported === local ? undefined : NewIdentifier(factory, imported);
    const name = NewIdentifier(factory, local);
    elements.push(imports !== undefined
      ? NewImportSpecifier(factory, false, property, name)
      : NewExportSpecifier(factory, false, property, name));
  }
  const nodes = NodeFactory_NewNodeList(factory, elements);
  const result = imports !== undefined
    ? NodeFactory_UpdateNamedImports(factory, imports, nodes)
    : NodeFactory_UpdateNamedExports(factory, exports, nodes);
  if (result === undefined) throw new Error("Failed to extend static method module edge");
  return result;
}

export function exportStaticMethods(factory: NodeFactory, bindings: ReadonlySet<string>): Node {
  const specs = Array.from(bindings, name => NewExportSpecifier(
    factory, false, undefined, NewIdentifier(factory, name),
  ));
  const list = NewNamedExports(factory, NodeFactory_NewNodeList(factory, specs));
  const result = NewExportDeclaration(factory, undefined, false, list, undefined, undefined);
  if (result === undefined) throw new Error("Failed to export static methods");
  return result;
}
