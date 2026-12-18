import type { Node, RawPointerOperationFact, TargetFactory } from "@tsoniclang/tsts";

import type { GeneratedBindingName } from "../generated-names.js";
import { PointerLoweringError } from "./diagnostic.js";
import { runtimeCall, runtimeType } from "./runtime-ast.js";

export function lowerRawPointerType(
  factory: TargetFactory,
  updated: Node,
  runtimeAlias: GeneratedBindingName,
): Node {
  const typeReference = factory.ast.is.IsTypeReferenceNode(updated)
    ? factory.ast.as.AsTypeReferenceNode(updated)
    : undefined;
  if (
    typeReference === undefined ||
    (typeReference.TypeArguments?.Nodes.length ?? 0) !== 0
  ) {
    throw new PointerLoweringError(
      "RawPointer fact must own a non-generic type reference",
    );
  }
  return runtimeType(factory, runtimeAlias, "RawPointer", []);
}

export function lowerRawPointerOperation(
  factory: TargetFactory,
  operation: RawPointerOperationFact,
  updated: Node,
  runtimeAlias: GeneratedBindingName,
): Node {
  const call = factory.ast.is.IsCallExpression(updated) ? factory.ast.as.AsCallExpression(updated) : undefined;
  if (call === undefined) {
    throw new PointerLoweringError(
      `${operation.operation} fact no longer owns a call expression`,
    );
  }
  if ((call.TypeArguments?.Nodes.length ?? 0) !== 0) {
    throw new PointerLoweringError(
      `${operation.operation} must not retain type arguments`,
    );
  }
  const arguments_ = requiredArguments(
    call.Arguments?.Nodes ?? [],
    operation.operation,
  );
  switch (operation.operation) {
    case "bind-raw-pointer":
      throw new PointerLoweringError("retired object-only raw-pointer binding reached emission");
    case "equal-raw-pointer":
      requireArity(operation.operation, arguments_, 2);
      return runtimeCall(factory, runtimeAlias, "sameRawPointer", [], arguments_);
    case "hash-raw-pointer":
      requireArity(operation.operation, arguments_, 1);
      return runtimeCall(factory, runtimeAlias, "hashRawPointer", [], arguments_);
  }
}

function requiredArguments(
  values: readonly (Node | undefined)[],
  operation: RawPointerOperationFact["operation"],
): readonly Node[] {
  const result: Node[] = [];
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value === undefined) {
      throw new PointerLoweringError(
        `${operation} arguments contain an absent node at index ${index}`,
      );
    }
    result.push(value);
  }
  return result;
}

function requireArity(
  operation: RawPointerOperationFact["operation"],
  values: readonly Node[],
  expected: number,
): void {
  if (values.length !== expected) {
    throw new PointerLoweringError(
      `${operation} requires ${expected} exact arguments, got ${values.length}`,
    );
  }
}
