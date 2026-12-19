import type { Node, TargetFactory } from "@tsoniclang/tsts";

import type { GeneratedBindingName } from "../../generated-names.js";
import { runtimeType } from "../runtime-ast.js";
import {
  identifier,
  property,
  propertySignature,
  required,
  unionType,
} from "./storage-builders.js";

export function canonicalPointerMapStorageType(
  factory: TargetFactory,
  runtimeAlias: GeneratedBindingName,
  keyType: Node,
  valueType: Node,
  undefinedType: Node,
): Node {
  return unionType(factory, [
    runtimeType(factory, runtimeAlias, "LocationMap", [keyType, valueType]),
    undefinedType,
  ]);
}

export function canonicalPointerMapStorageConstruction(
  factory: TargetFactory,
  runtimeAlias: GeneratedBindingName,
  keyType: Node,
  valueType: Node,
): Node {
  return required(
    factory.createNewExpression(
      property(factory, identifier(factory, runtimeAlias.text), "LocationMap"),
      factory.createNodeList([keyType, valueType]),
      factory.createNodeList([]),
    ),
    "canonical pointer-map storage construction",
  );
}

export function canonicalPointerMapEntryType(
  factory: TargetFactory,
  keyType: Node,
  valueType: Node,
): Node {
  return required(
    factory.createTypeLiteralNode(
      factory.createNodeList([
        propertySignature(factory, "key", keyType),
        propertySignature(factory, "value", valueType),
      ]),
    ),
    "canonical pointer-map entry type",
  );
}
