import type { TargetAst, AstReader, Node, SourceFile, TargetFactory, TargetRewrite } from "@tsoniclang/tsts";
import { KindCommaToken } from "@tsoniclang/tsts";

import type { IdentityCallableSpecialization } from "./callable-plan.js";
import type { RepresentationProjectionPlan } from "./plan.js";

export interface RepresentationProjectionRewriteResult {
  readonly sourceFile: SourceFile;
  readonly rewriteCount: number;
  readonly storedConstructionCount: number;
  readonly callableParameterCount: number;
  readonly callableInvocationCount: number;
  readonly callableArgumentCount: number;
}

export interface RepresentationProjectionRewriter {
  readonly rewrite: TargetRewrite;
  finish(sourceFile: SourceFile): RepresentationProjectionRewriteResult;
}

export function createRepresentationProjectionRewriter(
  plan: RepresentationProjectionPlan,
  sourceFile: SourceFile,
): RepresentationProjectionRewriter {
  const expected = plan.rewritesFor(sourceFile);
  const expectedStoredConstructions = plan.storedFlows.constructionsFor(sourceFile);
  const callableSpecializations = plan.identityCallables.specializationsFor(sourceFile);
  const consumed = new Set<Node>();
  const consumedStoredConstructions = new Set<Node>();
  const consumedOwners = new Map<Node, Set<number>>();
  const consumedOwnerCalls = new Map<Node, Set<number>>();
  const consumedParameterCalls = new Set<Node>();
  let finished = false;
  return Object.freeze({
    rewrite(original: Node, updated: Node, factory: TargetFactory): Node | undefined {
      if (finished) {
        throw new Error("representation projection rewriter is already finished");
      }
      const selected = plan.rewriteFor(original);
      if (selected !== undefined) {
        if (consumed.has(original)) {
          throw new Error("representation projection was visited more than once");
        }
        consumed.add(original);
        const call = factory.ast.as.AsCallExpression(updated);
        const directArgument = call?.Arguments?.Nodes[0];
        if (directArgument === undefined || call?.Arguments?.Nodes.length !== 1) {
          throw new Error("planned representation call lost its transformed shape");
        }
        if (selected.kind === "identity" || selected.kind === "stored") {
          return directCallResult(factory, call, directArgument);
        }
        const inner = factory.ast.as.AsCallExpression(directArgument);
        const inverseArgument = inner?.Arguments?.Nodes[0];
        if (inverseArgument === undefined || inner?.Arguments?.Nodes.length !== 1) {
          throw new Error("planned inverse representation lost its inner call");
        }
        return directCallResult(
          factory,
          call,
          directCallResult(factory, inner, inverseArgument),
        );
      }

      const storedFlow = plan.storedFlows.constructionFor(original);
      if (storedFlow !== undefined) {
        if (consumedStoredConstructions.has(original)) {
          throw new Error("stored representation construction was visited twice");
        }
        const call = factory.ast.as.AsCallExpression(updated);
        const argument = call?.Arguments?.Nodes[0];
        if (argument === undefined || call?.Arguments?.Nodes.length !== 1) {
          throw new Error("stored representation construction lost its argument");
        }
        consumedStoredConstructions.add(original);
        return directCallResult(factory, call, argument);
      }

      const parameterSpecialization =
        plan.identityCallables.specializationForParameterCall(original);
      if (parameterSpecialization !== undefined) {
        if (consumedParameterCalls.has(original)) {
          throw new Error("identity-callable invocation was visited more than once");
        }
        const call = factory.ast.as.AsCallExpression(updated);
        const argument = call?.Arguments?.Nodes[0];
        if (argument === undefined || call?.Arguments?.Nodes.length !== 1) {
          throw new Error("planned identity-callable invocation lost its argument");
        }
        consumedParameterCalls.add(original);
        return argument;
      }

      const ownerCallSpecializations =
        plan.identityCallables.specializationsForOwnerCall(original);
      let result = updated;
      if (ownerCallSpecializations.length !== 0) {
        result = updateOwnerCall(
          original,
          result,
          factory,
          ownerCallSpecializations,
          consumedOwnerCalls,
        );
      }

      const ownerSpecializations =
        plan.identityCallables.specializationsForOwner(original);
      if (ownerSpecializations.length !== 0) {
        result = updateOwner(
          original,
          result,
          factory,
          ownerSpecializations,
          consumedOwners,
        );
      }
      return result;
    },
    finish(transformed: SourceFile): RepresentationProjectionRewriteResult {
      if (finished) {
        throw new Error("representation projection rewriter is already finished");
      }
      finished = true;
      const missing = expected.find((rewrite) => !consumed.has(rewrite.call));
      if (missing !== undefined || consumed.size !== expected.length) {
        throw new Error(
          `representation projection consumption mismatch: planned ${expected.length}, consumed ${consumed.size}`,
        );
      }
      const missingStoredConstruction = expectedStoredConstructions.find(
        (construction) => !consumedStoredConstructions.has(construction),
      );
      if (
        missingStoredConstruction !== undefined ||
        consumedStoredConstructions.size !== expectedStoredConstructions.length
      ) {
        throw new Error(
          `stored representation consumption mismatch: planned ${expectedStoredConstructions.length}, consumed ${consumedStoredConstructions.size}`,
        );
      }
      assertCallableConsumption(
        plan,
        sourceFile,
        callableSpecializations,
        consumedOwners,
        consumedOwnerCalls,
        consumedParameterCalls,
      );
      return Object.freeze({
        sourceFile: transformed,
        rewriteCount: consumed.size,
        storedConstructionCount: consumedStoredConstructions.size,
        callableParameterCount: countConsumed(consumedOwners),
        callableInvocationCount: consumedParameterCalls.size,
        callableArgumentCount: countConsumed(consumedOwnerCalls),
      });
    },
  });
}

function directCallResult(
  factory: TargetFactory,
  call: NonNullable<ReturnType<AstReader["as"]["AsCallExpression"]>>,
  argument: Node,
): Node {
  const target = call.Expression;
  if (target === undefined) {
    throw new Error("planned representation call lost its target");
  }
  const sequence = requiredNode(factory.createBinaryExpression(
    undefined,
    requiredNode(factory.createVoidExpression(target)),
    undefined,
    factory.createToken(KindCommaToken),
    argument,
  ));
  return requiredNode(factory.createParenthesizedExpression(sequence));
}

function updateOwnerCall(
  original: Node,
  updated: Node,
  factory: TargetFactory,
  specializations: readonly IdentityCallableSpecialization[],
  consumed: Map<Node, Set<number>>,
): Node {
  const call = factory.ast.as.AsCallExpression(updated);
  const arguments_ = call?.Arguments?.Nodes ?? [];
  const removed = new Set(specializations.map((entry) => entry.parameterIndex));
  if (
    call?.Expression === undefined ||
    removed.size !== specializations.length ||
    [...removed].some((index) => arguments_[index] === undefined)
  ) {
    throw new Error("planned identity-callable owner call lost its argument shape");
  }
  recordIndexes(original, removed, consumed, "owner call");
  return requiredNode(factory.updateCallExpression(
    call.node,
    call.Expression,
    call.QuestionDotToken,
    call.TypeArguments,
    factory.createNodeList(
      arguments_.filter((_argument, index) => !removed.has(index)),
    ),
    call.Flags,
  ));
}

function updateOwner(
  original: Node,
  updated: Node,
  factory: TargetFactory,
  specializations: readonly IdentityCallableSpecialization[],
  consumed: Map<Node, Set<number>>,
): Node {
  const parameters = sourceParameters(factory.ast, updated);
  const removed = new Set(specializations.map((entry) => entry.parameterIndex));
  if (
    removed.size !== specializations.length ||
    [...removed].some((index) => parameters[index] === undefined)
  ) {
    throw new Error("planned identity-callable owner lost its parameter shape");
  }
  const retained = factory.createNodeList(
    parameters.filter((_parameter, index) => !removed.has(index)),
  );
  recordIndexes(original, removed, consumed, "owner");
  if (factory.ast.is.IsFunctionDeclaration(updated)) {
    const declaration = factory.ast.as.AsFunctionDeclaration(updated);
    if (declaration === undefined) {
      throw new Error("planned identity-callable function projection failed");
    }
    return requiredNode(factory.updateFunctionDeclaration(
      declaration.node,
      declaration.modifiers,
      declaration.AsteriskToken,
      declaration.name,
      declaration.TypeParameters,
      retained,
      declaration.Type,
      declaration.FullSignature,
      declaration.Body,
    ));
  }
  if (factory.ast.is.IsMethodDeclaration(updated)) {
    const method = factory.ast.as.AsMethodDeclaration(updated);
    if (method?.name === undefined) {
      throw new Error("planned identity-callable method projection failed");
    }
    return requiredNode(factory.updateMethodDeclaration(
      method.node,
      method.modifiers,
      method.AsteriskToken,
      method.name,
      method.PostfixToken,
      method.TypeParameters,
      retained,
      method.Type,
      method.FullSignature,
      method.Body,
    ));
  }
  throw new Error("planned identity-callable owner changed declaration kind");
}

function sourceParameters(ast: AstReader, node: Node): readonly Node[] {
  const declaration = ast.is.IsFunctionDeclaration(node)
    ? ast.as.AsFunctionDeclaration(node)
    : ast.is.IsMethodDeclaration(node)
    ? ast.as.AsMethodDeclaration(node)
    : undefined;
  return (declaration?.Parameters?.Nodes ?? []).filter(
    (parameter): parameter is Node => parameter !== undefined,
  );
}

function recordIndexes(
  node: Node,
  indexes: ReadonlySet<number>,
  consumed: Map<Node, Set<number>>,
  subject: string,
): void {
  const existing = consumed.get(node);
  if (existing !== undefined) {
    throw new Error(`planned identity-callable ${subject} was visited twice`);
  }
  consumed.set(node, new Set(indexes));
}

function assertCallableConsumption(
  plan: RepresentationProjectionPlan,
  sourceFile: SourceFile,
  specializations: readonly IdentityCallableSpecialization[],
  owners: ReadonlyMap<Node, ReadonlySet<number>>,
  ownerCalls: ReadonlyMap<Node, ReadonlySet<number>>,
  parameterCalls: ReadonlySet<Node>,
): void {
  let expectedOwners = 0;
  let expectedOwnerCalls = 0;
  let expectedParameterCalls = 0;
  for (const specialization of specializations) {
    if (plan.identityCallables.belongsToFile(specialization.owner, sourceFile)) {
      expectedOwners += 1;
      if (!owners.get(specialization.owner)?.has(specialization.parameterIndex)) {
        throw new Error("identity-callable owner consumption lost a planned parameter");
      }
    }
    for (const call of specialization.ownerCalls) {
      if (!plan.identityCallables.belongsToFile(call, sourceFile)) {
        continue;
      }
      expectedOwnerCalls += 1;
      if (!ownerCalls.get(call)?.has(specialization.parameterIndex)) {
        throw new Error("identity-callable call consumption lost a planned argument");
      }
    }
    for (const call of specialization.parameterCalls) {
      if (!plan.identityCallables.belongsToFile(call, sourceFile)) {
        continue;
      }
      expectedParameterCalls += 1;
      if (!parameterCalls.has(call)) {
        throw new Error("identity-callable invocation consumption lost a planned call");
      }
    }
  }
  if (
    countConsumed(owners) !== expectedOwners ||
    countConsumed(ownerCalls) !== expectedOwnerCalls ||
    parameterCalls.size !== expectedParameterCalls
  ) {
    throw new Error("identity-callable rewrite consumption mismatch");
  }
}

function countConsumed(values: ReadonlyMap<Node, ReadonlySet<number>>): number {
  let count = 0;
  for (const indexes of values.values()) {
    count += indexes.size;
  }
  return count;
}

function requiredNode(node: Node | undefined): Node {
  if (node === undefined) {
    throw new Error("failed to construct identity-callable rewrite");
  }
  return node;
}

export function lowerRepresentationProjections(
  syntax: TargetAst,
  sourceFile: SourceFile,
  plan: RepresentationProjectionPlan,
): RepresentationProjectionRewriteResult {
  const rewriter = createRepresentationProjectionRewriter(plan, sourceFile);
  return rewriter.finish(syntax.transform(sourceFile, rewriter.rewrite));
}
