import type { Node, TargetFactory } from "@tsoniclang/tsts";
import { PointerLoweringError } from "../diagnostic.js";
import { requiredRuntimeNode as required } from "../runtime-ast.js";
import type { RecordSchemaRewrite } from "./record-schema.js";

export function rewriteRecordSchema(factory: TargetFactory, rewrite: RecordSchemaRewrite, updated: Node): Node {
  if (rewrite.kind === "record-schema-imported-query") {
    const name = required(factory.ast.as.AsTypeQueryNode(updated)?.ExprName, "imported record schema type name");
    return required(factory.createTypeReferenceNode(name, undefined), "imported record schema type reference");
  }
  const name = rewrite.schema.name.kind === "generated"
    ? required(factory.createIdentifier(rewrite.schema.name.binding.text), "record schema name")
    : rewrite.kind === "record-schema-reference"
      ? required(factory.ast.as.AsTypeQueryNode(updated)?.ExprName, "record schema authored query")
      : required(factory.ast.as.AsVariableDeclaration(factory.ast.as.AsVariableDeclarationList(factory.ast.as.AsVariableStatement(updated)?.DeclarationList)?.Declarations?.Nodes[0])?.name, "record schema authored name");
  if (rewrite.kind === "record-schema-reference") {
    return required(factory.createTypeReferenceNode(name, undefined), "record schema type reference");
  }
  const list = factory.ast.as.AsVariableStatement(updated)?.DeclarationList;
  const declaration = list === undefined ? undefined : factory.ast.as.AsVariableDeclarationList(list)?.Declarations?.Nodes[0];
  const initializer = declaration === undefined ? undefined : factory.ast.as.AsVariableDeclaration(declaration)?.Initializer;
  const shape = initializer === undefined ? undefined : factory.ast.as.AsCallExpression(initializer)?.Arguments?.Nodes[0];
  const properties = shape === undefined ? undefined : factory.ast.as.AsObjectLiteralExpression(shape)?.Properties?.Nodes;
  if (properties?.length !== rewrite.schema.fields.length) throw new PointerLoweringError("record schema lost its typed field set");
  const members = properties.map((property, index) => {
    const fieldCall = property === undefined ? undefined : factory.ast.as.AsPropertyAssignment(property)?.Initializer;
    const type = fieldCall === undefined ? undefined : factory.ast.as.AsCallExpression(fieldCall)?.TypeArguments?.Nodes[0];
    const fieldName = rewrite.schema.fields[index];
    if (type === undefined || fieldName === undefined) throw new PointerLoweringError("record schema lost a lowered field type");
    return required(factory.createPropertySignatureDeclaration(undefined, factory.createStringLiteral(fieldName, 0), undefined,
      type, undefined), "record schema field");
  });
  return required(factory.createTypeAliasDeclaration(rewrite.schema.name.kind === "authored" ? factory.ast.as.AsVariableStatement(updated)?.modifiers : undefined, name, undefined,
    factory.createTypeLiteralNode(factory.createNodeList(members))), "record schema type declaration");
}
