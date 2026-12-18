import type { AstReader, Node } from "@tsoniclang/tsts";
import { KindUndefinedKeyword } from "@tsoniclang/tsts";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

interface EntryShape {
  readonly name: Node;
  readonly keyType: Node;
  readonly valueType: Node;
}

function bucketEntry(ast: AstReader, bucket: Node | undefined): EntryShape | undefined {
  if (bucket === undefined || !ast.is.IsTypeReferenceNode(bucket)) return undefined;
  const reference = ast.as.AsTypeReferenceNode(bucket);
  const types = reference?.TypeArguments?.Nodes;
  const name = reference?.TypeName;
  if (name === undefined || types?.length !== 2) return undefined;
  const [keyType, valueType] = types;
  return keyType !== undefined && valueType !== undefined ? { name, keyType, valueType } : undefined;
}

export function constructedEntry(ast: AstReader, node: Node): EntryShape | undefined {
  const construction = ast.as.AsNewExpression(node);
  const types = construction?.TypeArguments?.Nodes;
  if (types?.length !== 2 || (construction?.Arguments?.Nodes.length ?? 0) !== 0) return undefined;
  return bucketEntry(ast, types[1]);
}

function optionalType(ast: AstReader, type: Node | undefined): { value: Node; undefinedType: Node } | undefined {
  if (type === undefined || !ast.is.IsUnionTypeNode(type)) return undefined;
  const members = ast.as.AsUnionTypeNode(type)?.Types?.Nodes;
  if (members?.length !== 2) return undefined;
  const undefinedType = members.find(member => ast.kind(member) === KindUndefinedKeyword);
  const value = members.find(member => member !== undefinedType);
  return value !== undefined && undefinedType !== undefined ? { value, undefinedType } : undefined;
}

export function storageShape(ast: AstReader, type: Node | undefined): (EntryShape & { readonly undefinedType: Node }) | undefined {
  const map = optionalType(ast, type);
  if (map === undefined || !ast.is.IsTypeReferenceNode(map.value)) return undefined;
  const arguments_ = ast.as.AsTypeReferenceNode(map.value)?.TypeArguments?.Nodes;
  if (arguments_?.length !== 2) return undefined;
  const entry = bucketEntry(ast, arguments_[1]);
  return entry !== undefined ? { ...entry, undefinedType: map.undefinedType } : undefined;
}

function linkedEntry(source: TargetSourceProgram, entry: Node): boolean {
  if (!source.ast.is.IsTypeAliasDeclaration(entry)) return false;
  const body = source.ast.as.AsTypeAliasDeclaration(entry)?.Type;
  const parameters = source.ast.typeParameters(entry);
  if (parameters.length !== 2 || body === undefined || !source.ast.is.IsTypeLiteralNode(body)) return false;
  const fields = source.ast.members(body);
  if (fields.length !== 3) return false;
  const fieldType = (position: number): Node | undefined => {
    const field = fields[position];
    if (field === undefined || !source.ast.is.IsPropertySignatureDeclaration(field) ||
        source.ast.hasModifierKind(field, "readonly") !== (position === 0)) return undefined;
    const signature = source.ast.as.AsPropertySignatureDeclaration(field);
    return signature?.PostfixToken === undefined ? signature?.Type : undefined;
  };
  const refersTo = (type: Node | undefined, parameter: Node | undefined): boolean => {
    if (type === undefined || parameter === undefined || !source.ast.is.IsTypeReferenceNode(type)) return false;
    const reference = source.ast.as.AsTypeReferenceNode(type);
    return reference?.TypeName !== undefined && reference.TypeArguments === undefined &&
      source.navigation.sourceReferenceFor(reference.TypeName)?.declaration === parameter;
  };
  const next = bucketEntry(source.ast, optionalType(source.ast, fieldType(2))?.value);
  return next !== undefined && source.navigation.sourceReferenceFor(next.name)?.declaration === entry &&
    refersTo(fieldType(0), parameters[0]) && refersTo(fieldType(1), parameters[1]) &&
    refersTo(next.keyType, parameters[0]) && refersTo(next.valueType, parameters[1]);
}

export function storedValueType(
  source: TargetSourceProgram,
  parameterType: Node | undefined,
  construction: Node,
  aliases: readonly Node[],
): Node | undefined {
  const storage = storageShape(source.ast, parameterType);
  if (storage === undefined) return undefined;
  const entry = source.navigation.sourceReferenceFor(storage.name)?.declaration;
  if (entry === undefined || !linkedEntry(source, entry)) return undefined;
  const sameEntry = (other: EntryShape | undefined) =>
    other !== undefined && source.navigation.sourceReferenceFor(other.name)?.declaration === entry;
  return sameEntry(constructedEntry(source.ast, construction)) && aliases.every(alias => sameEntry(storageShape(source.ast, alias)))
    ? storage.valueType
    : undefined;
}
