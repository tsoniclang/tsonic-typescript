import type { AstReader, Node, TargetFactory } from "@tsoniclang/tsts";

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
import { constructedEntry, storageShape } from "./storage-shape.js";

export interface CanonicalPointerKeyMapConsumption {
  readonly rewrittenNodes: Set<Node>;
}

export function createCanonicalPointerKeyMapConsumption(): CanonicalPointerKeyMapConsumption {
  return {
    rewrittenNodes: new Set(),
  };
}

export function rewriteCanonicalPointerKeyMapNode(
  factory: TargetFactory,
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
  factory: TargetFactory,
  updated: Node,
  plan: CanonicalPointerKeyMapPlan,
  runtimeAlias: GeneratedBindingName,
): Node {
  const constructor = factory.ast.as.AsConstructorDeclaration(updated);
  const parameters = [...(constructor?.Parameters?.Nodes ?? [])];
  const storageIndex = sourceParameterIndex(factory.ast, plan);
  const storageParameter = parameters[storageIndex];
  const parsedStorage = factory.ast.as.AsParameterDeclaration(storageParameter);
  const shape = storageShape(factory.ast, parsedStorage?.Type);
  if (
    constructor === undefined ||
    storageParameter === undefined ||
    parsedStorage?.name === undefined ||
    shape === undefined
  ) {
    throw new PointerLoweringError(
      "canonical pointer-key map constructor lost its storage shape",
    );
  }
  parameters[storageIndex] = requiredNode(
    factory.updateParameterDeclaration(
      parsedStorage.node,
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
    factory.updateConstructorDeclaration(
      constructor.node,
      constructor.modifiers,
      constructor.TypeParameters,
      factory.createNodeList(parameters),
      constructor.Type,
      constructor.FullSignature,
      constructor.Body,
    ),
    "canonical pointer-key map constructor",
  );
}

function rewriteStorageConstruction(
  factory: TargetFactory,
  updated: Node,
  runtimeAlias: GeneratedBindingName,
): Node {
  const entryTypes = constructedEntry(factory.ast, updated);
  if (entryTypes === undefined) {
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
  factory: TargetFactory,
  original: Node,
  plan: CanonicalPointerKeyMapPlan,
  runtimeAlias: GeneratedBindingName,
  finalNodes: FinalNodeLookup,
): Node {
  const undefinedType = storageShape(factory.ast, original)?.undefinedType;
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

function sourceParameterIndex(ast: AstReader, plan: CanonicalPointerKeyMapPlan): number {
  const constructor = ast.as.AsConstructorDeclaration(plan.constructorDeclaration);
  const index = constructor?.Parameters?.Nodes.indexOf(plan.storageParameter) ?? -1;
  if (index < 0) {
    throw new PointerLoweringError(
      "canonical pointer-key map lost its exact storage parameter",
    );
  }
  return index;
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
