import type { Node, TargetFactory } from "@tsoniclang/tsts";
import { KindEqualsGreaterThanToken } from "@tsoniclang/tsts";
import type { GeneratedBindingName } from "../../generated-names.js";
import { PointerLoweringError } from "../diagnostic.js";
import { requiredRuntimeNode as required, runtimeCall, runtimeType } from "../runtime-ast.js";
import type { RecordMemoryField, RecordMemoryLayout } from "./record-plan.js";

export function rewriteRecordField(factory: TargetFactory, field: RecordMemoryField, updated: Node, runtime: GeneratedBindingName): Node {
  const call = factory.ast.as.AsCallExpression(updated);
  const selector = call?.Arguments?.Nodes[0];
  const functionNode = selector === undefined ? undefined : factory.ast.as.AsArrowFunction(selector) ?? factory.ast.as.AsFunctionExpression(selector);
  const parameter = functionNode?.Parameters?.Nodes[0];
  const owner = parameter === undefined ? undefined : factory.ast.as.AsParameterDeclaration(parameter)?.Type;
  const child = call?.Arguments?.Nodes[3];
  if (owner === undefined || child === undefined) {
    throw new PointerLoweringError("record field lost its authored owner type or child descriptor");
  }
  return runtimeCall(factory, runtime, "recordField", [owner, literalType(factory, field.key)], [
    text(factory, field.key), number(factory, field.fact.byteOffset), child,
  ]);
}

export function rewriteRecordLayout(factory: TargetFactory, layout: RecordMemoryLayout, updated: Node, runtime: GeneratedBindingName): Node {
  const call = factory.ast.as.AsCallExpression(updated);
  const owner = call?.TypeArguments?.Nodes[0];
  const fields = call?.Arguments?.Nodes.slice(4) ?? [];
  if (owner === undefined || fields.length !== layout.fields.length || fields.some(field => field === undefined)) {
    throw new PointerLoweringError("record layout lost its exact authored type or field set");
  }
  const parameters = layout.fields.map(field => parameter(factory, field.binding,
    runtimeType(factory, runtime, "RecordField", [owner, literalType(factory, field.key)])));
  const members = layout.fields.flatMap(field => fieldAccessors(factory, owner, layout, field));
  const view = arrow(factory, [parameter(factory, layout.accessBinding, runtimeType(factory, runtime, "MemoryAccess", []))],
    required(factory.createParenthesizedExpression(factory.createObjectLiteralExpression(list(factory, members), true)), "record view"));
  const body = runtimeCall(factory, runtime, "recordLayout", [owner], [
    text(factory, layout.fact.dataLayout.byteOrder), number(factory, layout.fact.byteSize),
    number(factory, layout.fact.byteAlignment), number(factory, layout.fact.stride),
    required(factory.createArrayLiteralExpression(list(factory, layout.fields.map(field => identifier(factory, field.binding))), false), "record fields"),
    view,
  ]);
  return required(factory.createCallExpression(
    factory.createParenthesizedExpression(arrow(factory, parameters, body)), undefined, undefined,
    list(factory, fields.map(field => required(field, "record field"))), 0), "captured record layout");
}

function fieldAccessors(factory: TargetFactory, owner: Node, layout: RecordMemoryLayout, field: RecordMemoryField): Node[] {
  const fieldType = required(factory.createIndexedAccessTypeNode(owner, literalType(factory, field.key)), "record field type");
  const descriptor = required(factory.createPropertyAccessExpression(identifier(factory, field.binding), undefined,
    factory.createIdentifier("layout"), 0), "captured field codec");
  const read = accessCall(factory, layout.accessBinding, "read", [number(factory, field.fact.byteOffset), descriptor]);
  const write = accessCall(factory, layout.accessBinding, "write", [number(factory, field.fact.byteOffset), descriptor,
    identifier(factory, field.valueBinding)]);
  return [
    required(factory.createGetAccessorDeclaration(undefined, text(factory, field.key), undefined, list(factory, []), fieldType, undefined,
      block(factory, [required(factory.createReturnStatement(read), "record field read")])), "record getter"),
    required(factory.createSetAccessorDeclaration(undefined, text(factory, field.key), undefined,
      list(factory, [parameter(factory, field.valueBinding, fieldType)]), undefined, undefined,
      block(factory, [required(factory.createExpressionStatement(write), "record field write")])), "record setter"),
  ];
}

function accessCall(factory: TargetFactory, owner: GeneratedBindingName, member: string, args: Node[]): Node {
  return required(factory.createCallExpression(factory.createPropertyAccessExpression(identifier(factory, owner), undefined,
    factory.createIdentifier(member), 0), undefined, undefined, list(factory, args), 0), "record memory access");
}

function arrow(factory: TargetFactory, parameters: Node[], body: Node): Node {
  return required(factory.createArrowFunction(undefined, undefined, list(factory, parameters), undefined, undefined,
    factory.createToken(KindEqualsGreaterThanToken), body), "record closure");
}

function parameter(factory: TargetFactory, name: GeneratedBindingName, type: Node): Node {
  return required(factory.createParameterDeclaration(undefined, undefined, identifier(factory, name), undefined, type, undefined), "record parameter");
}

function identifier(factory: TargetFactory, name: GeneratedBindingName): Node {
  return required(factory.createIdentifier(name.text), "record binding");
}

function literalType(factory: TargetFactory, value: string): Node {
  return required(factory.createLiteralTypeNode(text(factory, value)), "record key type");
}

function text(factory: TargetFactory, value: string): Node {
  return required(factory.createStringLiteral(value, 0), "record key");
}

function number(factory: TargetFactory, value: number): Node {
  return required(factory.createNumericLiteral(String(value), 0), "record dimension");
}

function block(factory: TargetFactory, statements: Node[]): Node {
  return required(factory.createBlock(list(factory, statements), true), "record block");
}

function list(factory: TargetFactory, nodes: Node[]) {
  return factory.createNodeList(nodes);
}
