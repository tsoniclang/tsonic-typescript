import type { Node } from "@tsoniclang/tsts";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

import type { TargetProgramIndex } from "../program-index.js";
import type { RepresentationProjectionRetentionReason } from "./plan.js";
import type { RepresentationBindingProof } from "./binding-proof.js";

export type RepresentationShapeResult =
  | { readonly kind: "unrelated" }
  | {
      readonly kind: "retained";
      readonly reason: RepresentationProjectionRetentionReason;
    }
  | { readonly kind: "proved"; readonly argument: Node };

export interface ProjectionCallShape {
  readonly kind: "proved";
  readonly call: Node;
  readonly declaration: Node;
  readonly parameter: Node;
  readonly storageDeclaration: Node;
}

export type ForwardingCallableShapeResult =
  | { readonly kind: "unrelated" }
  | {
      readonly kind: "retained";
      readonly reason: "open-call" | "unstable-binding" | "implicit-instantiation";
    }
  | { readonly kind: "proved"; readonly call: Node };

export function forwardingCallableTarget(
  source: TargetSourceProgram,
  program: TargetProgramIndex,
  bindingProof: RepresentationBindingProof,
  expression: Node,
): ForwardingCallableShapeResult {
  if (
    !source.ast.is.IsArrowFunction(expression) ||
    source.ast.hasModifierKind(expression, "async")
  ) {
    return { kind: "unrelated" };
  }
  const parameters = source.ast.parameters(expression).filter(
    (parameter): parameter is Node => parameter !== undefined,
  );
  const parameter = parameters[0];
  const returned = returnedExpression(source, expression);
  if (returned === undefined || !source.ast.is.IsCallExpression(returned)) {
    return { kind: "unrelated" };
  }
  const call = source.ast.as.AsCallExpression(returned);
  const arguments_ = call?.Arguments?.Nodes ?? [];
  const argument = arguments_[0];
  if (
    parameters.length !== 1 || parameter === undefined ||
    !plainRequiredParameter(source, parameter) || call?.Expression === undefined ||
    call.QuestionDotToken !== undefined || arguments_.length !== 1 ||
    argument === undefined || source.ast.is.IsSpreadElement(argument) ||
    !referencesDeclaration(source, argument, parameter)
  ) {
    return { kind: "unrelated" };
  }
  const declaration = directTargetDeclaration(source, call.Expression);
  const selected = source.semantics.forNode(returned).operations.call(returned);
  if (
    declaration === undefined || selected?.outcome !== "applicable" ||
    selected.sourceSelectedSignatureKind !== "resolved" || selected.optionalChain ||
    source.semantics.forNode(returned).declarations.signatureDeclaration(
      selected.selectedSignature,
    ) !== declaration
  ) {
    return { kind: "retained", reason: "open-call" };
  }
  if (!bindingProof.stableCallable(declaration)) {
    return { kind: "retained", reason: "unstable-binding" };
  }
  if (
    source.ast.typeParameters(declaration).length !== 0 &&
    (call.TypeArguments?.Nodes.length ?? 0) === 0
  ) {
    return { kind: "retained", reason: "implicit-instantiation" };
  }
  return Object.freeze({ kind: "proved" as const, call: returned });
}

export function identityCallArgument(
  source: TargetSourceProgram,
  program: TargetProgramIndex,
  bindingProof: RepresentationBindingProof,
  callNode: Node,
): RepresentationShapeResult {
  const selected = directCallCandidate(source, callNode);
  if (selected === undefined) {
    return { kind: "unrelated" };
  }
  const returned = soleReturnedExpression(source, selected.declaration);
  if (
    returned === undefined ||
    selected.parameters.length !== 1 ||
    !referencesDeclaration(source, returned, selected.parameters[0])
  ) {
    return { kind: "unrelated" };
  }
  if (!selected.exact || selected.argument === undefined) {
    return { kind: "retained", reason: "open-call" };
  }
  if (!bindingProof.stableCallable(selected.declaration)) {
    return { kind: "retained", reason: "unstable-binding" };
  }
  return projectedResult(source, selected.argument, callNode);
}

export function projectionCallShape(
  source: TargetSourceProgram,
  program: TargetProgramIndex,
  bindingProof: RepresentationBindingProof,
  callNode: Node,
): ProjectionCallShape | Exclude<RepresentationShapeResult, { readonly kind: "proved" }> {
  const selected = directCallCandidate(source, callNode);
  if (selected === undefined || selected.parameters.length !== 1) {
    return { kind: "unrelated" };
  }
  const parameter = selected.parameters[0];
  if (parameter === undefined) {
    throw new Error("exact representation call lost its selected parameter");
  }
  const returned = soleReturnedExpression(source, selected.declaration);
  const property = returned === undefined || !source.ast.is.IsPropertyAccessExpression(returned)
    ? undefined
    : source.ast.as.AsPropertyAccessExpression(returned);
  if (
    property?.Expression === undefined ||
    !referencesDeclaration(source, property.Expression, parameter)
  ) {
    return { kind: "unrelated" };
  }
  const storageDeclaration = source.navigation.sourceReferenceFor(property.name)?.declaration;
  if (storageDeclaration === undefined) {
    return { kind: "retained", reason: "inexact-storage" };
  }
  if (!selected.exact || selected.argument === undefined) {
    return { kind: "retained", reason: "open-call" };
  }
  if (!bindingProof.stableCallable(selected.declaration)) {
    return { kind: "retained", reason: "unstable-binding" };
  }
  return Object.freeze({
    kind: "proved" as const,
    call: callNode,
    declaration: selected.declaration,
    parameter,
    storageDeclaration,
  });
}

export function inverseProjectionArgument(
  source: TargetSourceProgram,
  program: TargetProgramIndex,
  bindingProof: RepresentationBindingProof,
  projection: ProjectionCallShape,
): RepresentationShapeResult {
  const outer = source.ast.as.AsCallExpression(projection.call);
  const innerNode = outer?.Arguments?.Nodes[0];
  if (innerNode === undefined || !source.ast.is.IsCallExpression(innerNode)) {
    return { kind: "retained", reason: "unpaired-projection" };
  }
  return representationFactoryArgument(source, program, bindingProof, innerNode, projection);
}

export function representationFactoryArgument(
  source: TargetSourceProgram,
  program: TargetProgramIndex,
  bindingProof: RepresentationBindingProof,
  callNode: Node,
  projection: ProjectionCallShape,
): RepresentationShapeResult {
  const factory = directCallCandidate(source, callNode);
  if (factory === undefined || factory.parameters.length !== 1) {
    return { kind: "retained", reason: "unpaired-projection" };
  }
  if (!factory.exact || factory.argument === undefined) {
    return { kind: "retained", reason: "open-call" };
  }
  if (!bindingProof.stableCallable(factory.declaration)) {
    return { kind: "retained", reason: "unstable-binding" };
  }
  const returned = soleReturnedExpression(source, factory.declaration);
  if (returned === undefined || !source.ast.is.IsNewExpression(returned)) {
    return { kind: "retained", reason: "unpaired-projection" };
  }
  const construction = source.ast.as.AsNewExpression(returned);
  const constructorArguments = construction?.Arguments?.Nodes ?? [];
  if (
    construction?.Expression === undefined ||
    constructorArguments.length !== 1 ||
    !referencesDeclaration(source, constructorArguments[0], factory.parameters[0])
  ) {
    return { kind: "retained", reason: "unpaired-projection" };
  }
  const classDeclaration = source.navigation.sourceReferenceFor(
    construction.Expression,
  )?.declaration;
  if (
    classDeclaration === undefined ||
    !source.ast.is.IsClassDeclaration(classDeclaration) ||
    !transparentStorageConstructor(
      source,
      program,
      bindingProof,
      returned,
      classDeclaration,
      projection.storageDeclaration,
    )
  ) {
    return { kind: "retained", reason: "observable-construction" };
  }
  return projectedResult(source, factory.argument, projection.call);
}

function projectedResult(
  source: TargetSourceProgram,
  argument: Node,
  call: Node,
): RepresentationShapeResult {
  return preservesResultType(source, argument, call)
    ? { kind: "proved", argument }
    : { kind: "retained", reason: "different-result-type" };
}

export function preservesResultType(
  source: TargetSourceProgram,
  argument: Node,
  call: Node,
): boolean {
  const { types } = source.semantics.forNode(call);
  const input = types.expressionType(argument);
  const output = types.expressionType(call);
  return input !== undefined && output !== undefined &&
    types.isIdentical(input, output);
}

interface DirectCallCandidate {
  readonly declaration: Node;
  readonly parameters: readonly Node[];
  readonly argument?: Node;
  readonly exact: boolean;
}

function directCallCandidate(
  source: TargetSourceProgram,
  callNode: Node,
): DirectCallCandidate | undefined {
  const call = source.ast.as.AsCallExpression(callNode);
  const arguments_ = call?.Arguments?.Nodes ?? [];
  if (
    call?.Expression === undefined
  ) {
    return undefined;
  }
  const targetDeclaration = directTargetDeclaration(source, call.Expression);
  if (targetDeclaration === undefined) {
    return undefined;
  }
  const semantics = source.semantics.forNode(callNode);
  const callInfo = semantics.operations.call(callNode);
  const selectedDeclaration = callInfo?.outcome === "applicable" &&
      callInfo.sourceSelectedSignatureKind === "resolved" &&
      !callInfo.optionalChain
    ? semantics.declarations.signatureDeclaration(callInfo.selectedSignature)
    : undefined;
  if (
    !source.navigation.isProjectDeclaration(targetDeclaration)
  ) {
    return undefined;
  }
  const parameters = source.ast.parameters(targetDeclaration).filter(
    (parameter): parameter is Node => parameter !== undefined,
  );
  const parameter = parameters[0];
  if (
    parameters.length !== 1 ||
    parameter === undefined ||
    !plainRequiredParameter(source, parameter)
  ) {
    return undefined;
  }
  return Object.freeze({
    declaration: targetDeclaration,
    parameters: Object.freeze([...parameters]),
    ...(arguments_[0] === undefined ? {} : { argument: arguments_[0] }),
    exact: call.QuestionDotToken === undefined &&
      arguments_.length === 1 &&
      arguments_[0] !== undefined &&
      !source.ast.is.IsSpreadElement(arguments_[0]) &&
      selectedDeclaration === targetDeclaration,
  });
}

export function directTargetDeclaration(
  source: TargetSourceProgram,
  target: Node,
): Node | undefined {
  if (source.ast.is.IsIdentifier(target)) {
    const declaration = source.navigation.sourceReferenceFor(target)?.declaration;
    return declaration !== undefined && source.ast.is.IsFunctionDeclaration(declaration)
      ? declaration
      : undefined;
  }
  if (!source.ast.is.IsPropertyAccessExpression(target)) {
    return undefined;
  }
  const property = source.ast.as.AsPropertyAccessExpression(target);
  const declaration = source.navigation.sourceReferenceFor(property?.name)?.declaration;
  const parent = source.ast.parent(declaration);
  return property?.Expression !== undefined &&
    declaration !== undefined &&
    source.ast.is.IsMethodDeclaration(declaration) &&
    source.ast.hasModifierKind(declaration, "static") &&
    parent !== undefined &&
    source.ast.is.IsClassDeclaration(parent) &&
    source.navigation.sourceReferenceFor(property.Expression)?.declaration === parent
    ? declaration
    : undefined;
}

function soleReturnedExpression(
  source: TargetSourceProgram,
  declaration: Node,
): Node | undefined {
  return returnedExpression(source, declaration);
}

function returnedExpression(
  source: TargetSourceProgram,
  declaration: Node,
): Node | undefined {
  const body = source.ast.body(declaration);
  if (body === undefined) {
    return undefined;
  }
  if (!source.ast.is.IsBlock(body)) {
    return body;
  }
  const statements = source.ast.statements(body);
  return statements.length === 1 && statements[0] !== undefined &&
      source.ast.is.IsReturnStatement(statements[0])
    ? source.ast.as.AsReturnStatement(statements[0])?.Expression
    : undefined;
}

function transparentStorageConstructor(
  source: TargetSourceProgram,
  program: TargetProgramIndex,
  bindingProof: RepresentationBindingProof,
  construction: Node,
  classDeclaration: Node,
  storageDeclaration: Node,
): boolean {
  const members = source.ast.members(classDeclaration);
  const constructors = members.filter((member) =>
    member !== undefined && source.ast.is.IsConstructorDeclaration(member)
  );
  const constructor = constructors.length === 1 ? constructors[0] : undefined;
  const parameter = constructor === undefined
    ? undefined
    : source.ast.parameters(constructor)[0];
  const parsed = source.ast.as.AsParameterDeclaration(parameter);
  const body = constructor === undefined ? undefined : source.ast.body(constructor);
  const signature = source.semantics.forNode(construction)
    .operations.call(construction)?.selectedSignature;
  return constructor !== undefined &&
    parameter !== undefined &&
    parameter === storageDeclaration &&
    source.ast.parameters(constructor).length === 1 &&
    parsed !== undefined &&
    parsed.DotDotDotToken === undefined &&
    parsed.QuestionToken === undefined &&
    parsed.Initializer === undefined &&
    isParameterProperty(source, parameter) &&
    body !== undefined &&
    source.ast.statements(body).length === 0 &&
    classMembersAreConstructionTransparent(source, classDeclaration) &&
    bindingProof.classValueReferencesAreClosed(classDeclaration) &&
    signature !== undefined &&
    source.semantics.forNode(construction).declarations.signatureDeclaration(signature) ===
      constructor &&
    !program.hasBindingWrite(classDeclaration) &&
    !program.hasBindingWrite(parameter);
}

function classMembersAreConstructionTransparent(
  source: TargetSourceProgram,
  classDeclaration: Node,
): boolean {
  if (hasDecorator(source, classDeclaration)) {
    return false;
  }
  for (const member of source.ast.members(classDeclaration)) {
    if (member === undefined || hasDecorator(source, member)) {
      return false;
    }
    if (source.ast.is.IsClassStaticBlockDeclaration(member)) {
      return false;
    }
    if (source.ast.is.IsPropertyDeclaration(member)) {
      if (source.ast.as.AsPropertyDeclaration(member)?.Initializer !== undefined) {
        return false;
      }
      continue;
    }
    if (source.ast.is.IsConstructorDeclaration(member)) {
      if (source.ast.parameters(member).some((parameter) =>
        parameter !== undefined && hasDecorator(source, parameter)
      )) {
        return false;
      }
      continue;
    }
    if (
      source.ast.is.IsMethodDeclaration(member) ||
      source.ast.is.IsGetAccessorDeclaration(member) ||
      source.ast.is.IsSetAccessorDeclaration(member) ||
      source.ast.is.IsSemicolonClassElement(member)
    ) {
      continue;
    }
    return false;
  }
  return true;
}

function hasDecorator(source: TargetSourceProgram, node: Node): boolean {
  return source.ast.modifiers(node).some((modifier) =>
    source.ast.is.IsDecorator(modifier)
  );
}

function isParameterProperty(
  source: TargetSourceProgram,
  parameter: Node,
): boolean {
  return (["public", "private", "protected", "readonly"] as const).some((modifier) =>
    source.ast.hasModifierKind(parameter, modifier)
  );
}

function plainRequiredParameter(
  source: TargetSourceProgram,
  parameter: Node,
): boolean {
  const parsed = source.ast.as.AsParameterDeclaration(parameter);
  return parsed !== undefined &&
    parsed.DotDotDotToken === undefined &&
    parsed.QuestionToken === undefined &&
    parsed.Initializer === undefined &&
    source.ast.is.IsIdentifier(parsed.name);
}

function referencesDeclaration(
  source: TargetSourceProgram,
  expression: Node | undefined,
  declaration: Node | undefined,
): boolean {
  return expression !== undefined &&
    declaration !== undefined &&
    source.ast.is.IsIdentifier(expression) &&
    source.navigation.sourceReferenceFor(expression)?.declaration === declaration;
}
