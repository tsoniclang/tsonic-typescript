import type { Node, TargetFactory } from "@tsoniclang/tsts";
import {
  KindColonToken,
  KindEqualsEqualsEqualsToken,
  KindEqualsGreaterThanToken,
  KindEqualsToken,
  KindNumberKeyword,
  KindQuestionToken,
  KindStringKeyword,
  KindSymbolKeyword,
  NodeFlagsConst,
} from "@tsoniclang/tsts";
import type { GeneratedBindingName } from "../../../generated-names.js";
import { PointerLoweringError } from "../../diagnostic.js";
import { requiredRuntimeNode as required, runtimeCall } from "../../runtime-ast.js";
import type { BoundMemoryField, BoundMemoryRecord } from "./plan.js";

export function rewriteBoundField(factory: TargetFactory, key: string, updated: Node): Node {
  const args = factory.ast.as.AsCallExpression(updated)?.Arguments?.Nodes;
  if (args?.length !== 2 || args[1] === undefined) throw new PointerLoweringError("field binding lost its pointer operand");
  return object(factory, [property(factory, key, args[1])]);
}

export function rewriteBoundRecord(factory: TargetFactory, record: BoundMemoryRecord,
  updated: Node, runtime: GeneratedBindingName): Node {
  const args = factory.ast.as.AsCallExpression(updated)?.Arguments?.Nodes;
  if (args?.length !== record.fields.length + 1) throw new PointerLoweringError("record binding lost its exact ordered operands");
  const captured = record.fields.map((field, index) => property(factory, field.slot.text,
    required(args[index + 1], "field binding operand")));
  const declarations = record.fields.map(field => {
    const binding = member(factory, identifier(factory, record.bindings), field.slot.text);
    const pointer = runtimeCall(factory, runtime, "requireBoundField", [], [member(factory, binding, field.key)]);
    return required(factory.createVariableStatement(undefined, factory.createVariableDeclarationList(
      list(factory, [required(factory.createVariableDeclaration(identifier(factory, field.pointer), undefined, undefined, pointer), "field capture")]),
      NodeFlagsConst)), "field capture statement");
  });
  const view = object(factory, record.fields.flatMap(field => accessors(factory, field)));
  let identity = required(factory.createVoidExpression(factory.createNumericLiteral("0", 0)), "absent field identity");
  for (const field of [...record.fields].reverse()) {
    const condition = required(factory.createBinaryExpression(undefined, identifier(factory, record.key), undefined,
      factory.createToken(KindEqualsEqualsEqualsToken), text(factory, field.key)), "selected field key");
    identity = required(factory.createConditionalExpression(condition, factory.createToken(KindQuestionToken),
      runtimeCall(factory, runtime, "boundFieldIdentity", [], [identifier(factory, field.pointer)]), factory.createToken(KindColonToken), identity), "field identity selection");
  }
  const keyType = required(factory.createUnionTypeNode(list(factory, [KindStringKeyword, KindNumberKeyword, KindSymbolKeyword]
    .map(kind => required(factory.createKeywordTypeNode(kind), "property key kind")))), "property key type");
  const result = object(factory, [property(factory, "value", view), property(factory, "locations",
    required(factory.createArrayLiteralExpression(list(factory, record.fields.map(field => identifier(factory, field.pointer))), false), "bound field identities")), property(factory, "identity",
    arrow(factory, [parameter(factory, record.key, keyType)], identity))]);
  const create = arrow(factory, [parameter(factory, record.bindings)], block(factory, [...declarations,
    required(factory.createReturnStatement(result), "bound record construction")]));
  return runtimeCall(factory, runtime, "bindMemoryRecord", [], [object(factory, captured), create]);
}

function accessors(factory: TargetFactory, field: BoundMemoryField): Node[] {
  const pointer = identifier(factory, field.pointer);
  const valueType = required(factory.createIndexedAccessTypeNode(
    factory.createTypeQueryNode(pointer, undefined), factory.createLiteralTypeNode(text(factory, "value"))), "bound field value type");
  const read = member(factory, pointer, "value");
  const write = required(factory.createBinaryExpression(undefined, member(factory, pointer, "value"), undefined,
    factory.createToken(KindEqualsToken), identifier(factory, field.value)), "bound field write");
  return [
    required(factory.createGetAccessorDeclaration(undefined, text(factory, field.key), undefined, list(factory, []), valueType, undefined,
      block(factory, [required(factory.createReturnStatement(read), "field load")])), "bound field getter"),
    required(factory.createSetAccessorDeclaration(undefined, text(factory, field.key), undefined,
      list(factory, [parameter(factory, field.value, valueType)]), undefined, undefined,
      block(factory, [required(factory.createExpressionStatement(write), "field store")])), "bound field setter"),
  ];
}

function property(factory: TargetFactory, key: string, value: Node): Node {
  return required(factory.createPropertyAssignment(undefined, factory.createComputedPropertyName(text(factory, key)), undefined, undefined, value), "bound record property");
}
function object(factory: TargetFactory, properties: Node[]): Node {
  return required(factory.createObjectLiteralExpression(list(factory, properties), true), "bound record object");
}
function member(factory: TargetFactory, receiver: Node, key: string): Node {
  return required(factory.createElementAccessExpression(receiver, undefined, text(factory, key), 0), "bound record member");
}
function identifier(factory: TargetFactory, name: GeneratedBindingName): Node {
  return required(factory.createIdentifier(name.text), "bound record name");
}
function text(factory: TargetFactory, value: string): Node { return required(factory.createStringLiteral(value, 0), "bound record key"); }
function list(factory: TargetFactory, nodes: Node[]) { return factory.createNodeList(nodes); }
function block(factory: TargetFactory, nodes: Node[]): Node { return required(factory.createBlock(list(factory, nodes), true), "bound record block"); }
function parameter(factory: TargetFactory, name: GeneratedBindingName, type?: Node): Node {
  return required(factory.createParameterDeclaration(undefined, undefined, identifier(factory, name), undefined, type, undefined), "bound record parameter");
}
function arrow(factory: TargetFactory, parameters: Node[], body: Node): Node {
  return required(factory.createArrowFunction(undefined, undefined, list(factory, parameters), undefined, undefined,
    factory.createToken(KindEqualsGreaterThanToken), body), "bound record closure");
}
