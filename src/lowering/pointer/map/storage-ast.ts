import type { Node } from "@tsonic/tsts";
import {
  NewNewExpression,
  NewTypeLiteralNode,
  NodeFactory_NewNodeList,
} from "@tsonic/tsts/target-ast";
import type { NodeFactory } from "@tsonic/tsts/target-ast";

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
  factory: NodeFactory,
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
  factory: NodeFactory,
  runtimeAlias: GeneratedBindingName,
  keyType: Node,
  valueType: Node,
): Node {
  return required(
    NewNewExpression(
      factory,
      property(factory, identifier(factory, runtimeAlias.text), "LocationMap"),
      NodeFactory_NewNodeList(factory, [keyType, valueType]),
      NodeFactory_NewNodeList(factory, []),
    ),
    "canonical pointer-map storage construction",
  );
}

export function canonicalPointerMapEntryType(
  factory: NodeFactory,
  keyType: Node,
  valueType: Node,
): Node {
  return required(
    NewTypeLiteralNode(
      factory,
      NodeFactory_NewNodeList(factory, [
        propertySignature(factory, "key", keyType),
        propertySignature(factory, "value", valueType),
      ]),
    ),
    "canonical pointer-map entry type",
  );
}
