import type { Node } from "@tsonic/tsts";
import {
  AsArrayTypeNode,
  AsConstructorDeclaration,
  AsNewExpression,
  AsParameterDeclaration,
  AsTupleTypeNode,
  AsTypeReferenceNode,
  AsUnionTypeNode,
  KindUndefinedKeyword,
  NodeFactory_NewNodeList,
  NodeFactory_UpdateConstructorDeclaration,
  NodeFactory_UpdateParameterDeclaration,
} from "@tsonic/tsts/target-ast";
import type { NodeFactory } from "@tsonic/tsts/target-ast";

import type { FinalNodeLookup } from "../../final-nodes.js";
import type { GeneratedBindingName } from "../../generated-names.js";
import { PointerLoweringError } from "../diagnostic.js";
import type {
  CanonicalPointerKeyMapPlan,
  CanonicalPointerKeyMapRewrite,
} from "./plan.js";
import {
  canonicalPointerMapStorageConstruction,
  canonicalPointerMapStorageType,
} from "./storage-ast.js";
import { rewriteDirectEntryMethod } from "./direct-entry-ast.js";

export interface CanonicalPointerKeyMapConsumption {
  readonly rewrittenNodes: Set<Node>;
}

interface StorageShape {
  readonly keyType: Node;
  readonly valueType: Node;
  readonly undefinedType: Node;
}

export function createCanonicalPointerKeyMapConsumption(): CanonicalPointerKeyMapConsumption {
  return {
    rewrittenNodes: new Set(),
  };
}

export function rewriteCanonicalPointerKeyMapNode(
  factory: NodeFactory,
  original: Node,
  updated: Node,
  rewrite: CanonicalPointerKeyMapRewrite,
  runtimeAlias: GeneratedBindingName,
  finalNodes: FinalNodeLookup,
  consumed: CanonicalPointerKeyMapConsumption,
): Node | undefined {
  if (consumed.rewrittenNodes.has(original)) {
    throw new PointerLoweringError(
      "canonical pointer-key map node was rewritten twice",
    );
  }
  consumed.rewrittenNodes.add(original);
  switch (rewrite.kind) {
    case "constructor":
      return rewriteConstructor(factory, updated, rewrite.plan, runtimeAlias);
    case "storage-construction":
      return rewriteStorageConstruction(factory, updated, runtimeAlias);
    case "storage-alias-type":
      return rewriteStorageAliasType(
        factory,
        original,
        rewrite.plan,
        runtimeAlias,
        finalNodes,
      );
    case "remove-hash-method":
    case "remove-equal-method":
      return undefined;
    case "direct-entry-method":
      return rewriteDirectEntryMethod(
        factory,
        updated,
        rewrite.role,
        rewrite.plan.directEntries,
        finalNodes,
      );
  }
}

export function assertCanonicalPointerKeyMapConsumption(
  plans: readonly CanonicalPointerKeyMapPlan[],
  consumed: CanonicalPointerKeyMapConsumption,
): void {
  const expected = new Set<Node>();
  for (const plan of plans) {
    expected.add(plan.constructorDeclaration);
    expected.add(plan.storageConstruction);
    for (const typeNode of plan.storageAliasTypeNodes) {
      expected.add(typeNode);
    }
    expected.add(plan.hashMethod);
    expected.add(plan.equalMethod);
    for (const method of plan.directEntries.methods.keys()) {
      expected.add(method);
    }
  }
  if (
    expected.size !== consumed.rewrittenNodes.size ||
    [...expected].some((node) => !consumed.rewrittenNodes.has(node))
  ) {
    throw new PointerLoweringError(
      `canonical pointer-key map consumed ${consumed.rewrittenNodes.size} nodes, expected ${expected.size}`,
    );
  }
}

function rewriteConstructor(
  factory: NodeFactory,
  updated: Node,
  plan: CanonicalPointerKeyMapPlan,
  runtimeAlias: GeneratedBindingName,
): Node {
  const constructor = AsConstructorDeclaration(updated);
  const parameters = [...(constructor?.Parameters?.Nodes ?? [])];
  const storageIndex = sourceParameterIndex(plan);
  const storageParameter = parameters[storageIndex];
  const parsedStorage = AsParameterDeclaration(storageParameter);
  const shape = storageShape(parsedStorage?.Type);
  if (
    constructor === undefined ||
    storageParameter === undefined ||
    parsedStorage === undefined ||
    shape === undefined
  ) {
    throw new PointerLoweringError(
      "canonical pointer-key map constructor lost its storage shape",
    );
  }
  parameters[storageIndex] = requiredNode(
    NodeFactory_UpdateParameterDeclaration(
      factory,
      parsedStorage,
      parsedStorage.modifiers,
      parsedStorage.DotDotDotToken,
      parsedStorage.name,
      parsedStorage.QuestionToken,
      canonicalPointerMapStorageType(
        factory,
        runtimeAlias,
        shape.keyType,
        shape.valueType,
        shape.undefinedType,
      ),
      parsedStorage.Initializer,
    ),
    "canonical pointer-key map storage parameter",
  );
  return requiredNode(
    NodeFactory_UpdateConstructorDeclaration(
      factory,
      constructor,
      constructor.modifiers,
      constructor.TypeParameters,
      NodeFactory_NewNodeList(factory, parameters),
      constructor.Type,
      constructor.FullSignature,
      constructor.Body,
    ),
    "canonical pointer-key map constructor",
  );
}

function rewriteStorageConstruction(
  factory: NodeFactory,
  updated: Node,
  runtimeAlias: GeneratedBindingName,
): Node {
  const construction = AsNewExpression(updated);
  const arguments_ = construction?.TypeArguments?.Nodes ?? [];
  const bucketType = arguments_[1];
  const entryTypes = bucketEntryTypes(bucketType);
  if (
    construction === undefined ||
    arguments_.length !== 2 ||
    bucketType === undefined ||
    entryTypes === undefined ||
    (construction.Arguments?.Nodes.length ?? 0) !== 0
  ) {
    throw new PointerLoweringError(
      "canonical pointer-key map construction lost its exact bucket shape",
    );
  }
  return canonicalPointerMapStorageConstruction(
    factory,
    runtimeAlias,
    entryTypes.keyType,
    entryTypes.valueType,
  );
}

function rewriteStorageAliasType(
  factory: NodeFactory,
  original: Node,
  plan: CanonicalPointerKeyMapPlan,
  runtimeAlias: GeneratedBindingName,
  finalNodes: FinalNodeLookup,
): Node {
  const undefinedType = storageUndefinedType(original);
  if (undefinedType === undefined) {
    throw new PointerLoweringError(
      "canonical pointer-key map alias lost its storage type",
    );
  }
  return canonicalPointerMapStorageType(
    factory,
    runtimeAlias,
    requiredFinalNode(
      finalNodes,
      plan.keyTypeNode,
      "canonical pointer-key map key type",
    ),
    requiredFinalNode(
      finalNodes,
      plan.valueTypeNode,
      "canonical pointer-key map value type",
    ),
    requiredFinalNode(
      finalNodes,
      undefinedType,
      "canonical pointer-key map undefined type",
    ),
  );
}

function storageUndefinedType(type: Node | undefined): Node | undefined {
  const union = AsUnionTypeNode(type);
  const members = union?.Types?.Nodes ?? [];
  if (members.length !== 2) {
    return undefined;
  }
  return members.find((member) =>
    member?.Kind === KindUndefinedKeyword
  );
}

function sourceParameterIndex(plan: CanonicalPointerKeyMapPlan): number {
  const constructor = AsConstructorDeclaration(plan.constructorDeclaration);
  const index = constructor?.Parameters?.Nodes.indexOf(plan.storageParameter) ?? -1;
  if (index < 0) {
    throw new PointerLoweringError(
      "canonical pointer-key map lost its exact storage parameter",
    );
  }
  return index;
}

function storageShape(type: Node | undefined): StorageShape | undefined {
  const union = AsUnionTypeNode(type);
  const members = union?.Types?.Nodes ?? [];
  if (members.length !== 2) {
    return undefined;
  }
  const undefinedMember = members.find((member) =>
    member?.Kind === KindUndefinedKeyword
  );
  const storageMember = members.find((member) => member !== undefinedMember);
  const reference = AsTypeReferenceNode(storageMember);
  const arguments_ = reference?.TypeArguments?.Nodes ?? [];
  const bucketType = arguments_[1];
  const entryTypes = bucketEntryTypes(bucketType);
  return undefinedMember !== undefined &&
      storageMember !== undefined &&
      reference !== undefined &&
      arguments_.length === 2 &&
      entryTypes !== undefined
    ? {
        keyType: entryTypes.keyType,
        valueType: entryTypes.valueType,
        undefinedType: undefinedMember,
      }
    : undefined;
}

function bucketEntryTypes(
  bucketType: Node | undefined,
): { readonly keyType: Node; readonly valueType: Node } | undefined {
  const array = AsArrayTypeNode(bucketType);
  const tuple = AsTupleTypeNode(array?.ElementType);
  const elements = tuple?.Elements?.Nodes ?? [];
  return elements.length === 2 && elements[0] !== undefined && elements[1] !== undefined
    ? { keyType: elements[0], valueType: elements[1] }
    : undefined;
}

function requiredFinalNode(
  finalNodes: FinalNodeLookup,
  original: Node,
  subject: string,
): Node {
  return requiredNode(finalNodes.forOriginal(original), subject);
}

function requiredNode<T>(value: T | undefined, subject: string): T {
  if (value === undefined) {
    throw new PointerLoweringError(`${subject} was not created`);
  }
  return value;
}
