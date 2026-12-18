import { replaceStatements, type FileSyntax } from "../../../file-statements.js";
import type { Node, TargetFactory } from "@tsoniclang/tsts";
import {
  KindEqualsToken,
  KindQuestionQuestionToken,
  KindUndefinedKeyword,
  KindUnknown,
} from "@tsoniclang/tsts";
import type { FinalNodeLookup } from "../../../final-nodes.js";
import type { GeneratedBindingName } from "../../../generated-names.js";
import { PointerLoweringError } from "../../diagnostic.js";
import { runtimeCall, runtimeType, requiredRuntimeNode as required } from "../../runtime-ast.js";
import type { ReferenceMemoryLayout } from "./plan.js";

export function referenceMemoryCall(factory: TargetFactory, layout: ReferenceMemoryLayout): Node {
  return required(factory.createCallExpression(identifier(factory, layout.name), undefined, undefined,
    factory.createNodeList([]), 0), "reference memory owner call");
}

export function insertReferenceMemoryOwners(factory: TargetFactory, file: FileSyntax, entries: readonly ReferenceMemoryLayout[],
  runtime: GeneratedBindingName, finalNodes: FinalNodeLookup): FileSyntax {
  if (entries.length === 0) return file;
  const statements = entries.flatMap(entry => entry.moduleSpecifier === undefined
    ? definitionStatements(factory, entry, runtime, finalNodes)
    : [required(factory.createImportDeclaration(undefined, factory.createImportClause(KindUnknown, undefined,
      factory.createNamedImports(factory.createNodeList([required(factory.createImportSpecifier(false,
        identifier(factory, entry.definition.name), identifier(factory, entry.name)), "reference codec import")]))),
      factory.createStringLiteral(entry.moduleSpecifier, 0), undefined), "reference codec import declaration")]);
  return replaceStatements(factory, file, [...statements, ...(file.Statements?.Nodes ?? [])]);
}

function definitionStatements(factory: TargetFactory, entry: ReferenceMemoryLayout, runtime: GeneratedBindingName, finalNodes: FinalNodeLookup): Node[] {
  const definition = entry.definition;
  const syntax = definition.fact.explicitTypeNode;
  const whole = syntax === undefined ? undefined : finalNodes.forOriginal(syntax);
  const valueNode = finalNodes.forOriginal(definition.selection.valueTypeNode);
  if (whole === undefined || valueNode === undefined) throw new PointerLoweringError("reference codec owner lost its exact lowered type nodes");
  const value = definition.selection.excludeUndefined
    ? required(factory.createIntersectionTypeNode(factory.createNodeList([valueNode,
        required(factory.createTypeLiteralNode(factory.createNodeList([])), "non-nullish reference constraint")])), "non-nullish reference type")
    : valueNode;
  const type = runtimeType(factory, runtime, "MemoryLayout", [whole]);
  const cache = required(factory.createVariableStatement(undefined, factory.createVariableDeclarationList(
    factory.createNodeList([required(factory.createVariableDeclaration(identifier(factory, definition.cache), undefined,
      factory.createUnionTypeNode(factory.createNodeList([type,
        required(factory.createKeywordTypeNode(KindUndefinedKeyword), "reference cache absence")])), undefined), "reference cache")]), 0)), "hoisted reference cache");
  const fact = definition.fact;
  const create = runtimeCall(factory, runtime, "referenceLayout", [value], [
    required(factory.createStringLiteral(fact.dataLayout.byteOrder, 0), "reference byte order"),
    ...[fact.byteSize, fact.byteAlignment, fact.stride].map(dimension => required(factory.createNumericLiteral(String(dimension), 0), "reference dimension")),
  ]);
  const initialize = required(factory.createParenthesizedExpression(factory.createBinaryExpression(undefined,
    identifier(factory, definition.cache), undefined, factory.createToken(KindEqualsToken), create)), "reference initialization");
  const result = required(factory.createBinaryExpression(undefined, identifier(factory, definition.cache), undefined,
    factory.createToken(KindQuestionQuestionToken), initialize), "reference cache selection");
  const callable = required(factory.createFunctionDeclaration(undefined, undefined, identifier(factory, definition.name), undefined,
    factory.createNodeList([]), type, undefined,
    factory.createBlock(factory.createNodeList([required(factory.createReturnStatement(result), "reference return")]), true)), "reference codec owner");
  const exported = required(factory.createExportDeclaration(undefined, false,
    factory.createNamedExports(factory.createNodeList([required(factory.createExportSpecifier(false, undefined,
      identifier(factory, definition.name)), "reference owner export")])), undefined, undefined), "reference export declaration");
  return [cache, callable, exported];
}

function identifier(factory: TargetFactory, name: GeneratedBindingName): Node {
  return required(factory.createIdentifier(name.text), "reference owner binding");
}
