import type { TargetAst, AstReader, Node, SourceFile, TargetFactory, TargetRewrite } from "@tsoniclang/tsts";
import {
  KindBigIntKeyword,
  KindBooleanKeyword,
  KindCommaToken,
  KindNumberKeyword,
  KindStringKeyword,
  NodeFlagsConst,
} from "@tsoniclang/tsts";

import type {
  ScalarRepresentationPlan,
  ScalarRepresentationProfile,
  ScalarProjectionResultType,
} from "./plan.js";

export interface ScalarRepresentationRewriteResult {
  readonly sourceFile: SourceFile;
  readonly profile: ScalarRepresentationProfile;
  readonly projectionCount: number;
  readonly scalarClassRewriteCount: number;
}

export interface ScalarRepresentationRewriter {
  readonly rewrite: TargetRewrite;
  finish(sourceFile: SourceFile): ScalarRepresentationRewriteResult;
}

export function createScalarRepresentationRewriter(
  plan: ScalarRepresentationPlan,
  sourceFile: SourceFile,
): ScalarRepresentationRewriter {
  const expected = plan.projectionsFor(sourceFile);
  const expectedClassRewrites = plan.scalarClassRewritesFor(sourceFile);
  const consumed = new Set<Node>();
  const consumedClassRewrites = new Set<Node>();
  let finished = false;
  return Object.freeze({
    rewrite(
      original: Node,
      updated: Node,
      factory: TargetFactory,
    ): Node | undefined {
      if (finished) {
        throw new Error("scalar representation rewriter is already finished");
      }
      const classRewrite = plan.scalarClassRewriteFor(original);
      if (classRewrite !== undefined) {
        if (consumedClassRewrites.has(original)) {
          throw new Error("scalar class node was visited more than once");
        }
        consumedClassRewrites.add(original);
        if (classRewrite.kind === "declaration") {
          const declaration = factory.ast.as.AsClassDeclaration(updated);
          if (declaration?.name === undefined) {
            throw new Error("planned scalar class lost its declaration shape");
          }
          return scalarClassSentinel(factory, declaration);
        }
        const primitive = classRewrite.flow.proof.portableResultType;
        if (primitive === undefined) {
          throw new Error("planned scalar class lost its portable type");
        }
        const resultType = {
          kind: "primitive" as const,
          primitive,
        };
        if (classRewrite.kind === "type-reference") {
          return resultTypeNode(factory, resultType);
        }
        if (classRewrite.kind === "construction") {
          const construction = factory.ast.as.AsNewExpression(updated);
          const target = construction?.Expression;
          const argument = construction?.Arguments?.Nodes[0];
          if (
            construction === undefined ||
            target === undefined ||
            argument === undefined ||
            construction.Arguments?.Nodes.length !== 1
          ) {
            throw new Error("stored scalar construction lost its exact shape");
          }
          return projectScalarValue(factory, target, argument, resultType);
        }
        const access = factory.ast.as.AsPropertyAccessExpression(updated);
        if (access?.Expression === undefined) {
          throw new Error("stored scalar projection lost its exact receiver");
        }
        return projectedStoredScalar(factory, access.Expression, resultType);
      }
      const projection = plan.projectionFor(original);
      if (projection === undefined) {
        return updated;
      }
      consumeProjection(consumed, original);
      const access = factory.ast.as.AsPropertyAccessExpression(updated);
      const construction = access?.Expression === undefined
        ? undefined
        : factory.ast.as.AsNewExpression(access.Expression);
      const target = construction?.Expression;
      const argument = construction?.Arguments?.Nodes[0];
      if (
        access === undefined ||
        construction === undefined ||
        target === undefined ||
        argument === undefined ||
        construction.Arguments?.Nodes.length !== 1
      ) {
        throw new Error(
          "planned scalar projection lost its exact transformed shape",
        );
      }
      return projectScalarValue(
        factory,
        target,
        argument,
        projection.resultType,
      );
    },
    finish(transformed: SourceFile): ScalarRepresentationRewriteResult {
      if (finished) {
        throw new Error("scalar representation rewriter is already finished");
      }
      finished = true;
      const missing = expected.find((projection) =>
        !consumed.has(projection.access)
      );
      if (missing !== undefined || consumed.size !== expected.length) {
        throw new Error(
          `scalar projection consumption mismatch: planned ${expected.length}, consumed ${consumed.size}`,
        );
      }
      const missingClassRewrite = expectedClassRewrites.find((node) =>
        !consumedClassRewrites.has(node)
      );
      if (
        missingClassRewrite !== undefined ||
        consumedClassRewrites.size !== expectedClassRewrites.length
      ) {
        throw new Error(
          `scalar class consumption mismatch: planned ${expectedClassRewrites.length}, consumed ${consumedClassRewrites.size}`,
        );
      }
      return Object.freeze({
        sourceFile: transformed,
        profile: plan.profile,
        projectionCount: consumed.size,
        scalarClassRewriteCount: consumedClassRewrites.size,
      });
    },
  });
}

function projectedStoredScalar(
  factory: TargetFactory,
  receiver: Node,
  resultType: ScalarProjectionResultType,
): Node {
  const projected = requiredNode(
    factory.createAsExpression(receiver, resultTypeNode(factory, resultType)),
    "stored scalar projection type preservation",
  );
  return requiredNode(
    factory.createParenthesizedExpression(projected),
    "stored scalar projection precedence",
  );
}

function scalarClassSentinel(
  factory: TargetFactory,
  declaration: NonNullable<ReturnType<AstReader["as"]["AsClassDeclaration"]>>,
): Node {
  if (declaration.name === undefined) {
    throw new Error("planned scalar class sentinel has no name");
  }
  const zero = requiredNode(
    factory.createNumericLiteral("0", 0),
    "scalar class sentinel zero",
  );
  const initializer = requiredNode(
    factory.createVoidExpression(zero),
    "scalar class sentinel initializer",
  );
  const variable = requiredNode(
    factory.createVariableDeclaration(
      declaration.name,
      undefined,
      undefined,
      initializer,
    ),
    "scalar class sentinel declaration",
  );
  const declarations = requiredNode(
    factory.createVariableDeclarationList(
      factory.createNodeList([variable]),
      NodeFlagsConst,
    ),
    "scalar class sentinel declaration list",
  );
  return requiredNode(
    factory.createVariableStatement(declaration.modifiers, declarations),
    "scalar class sentinel statement",
  );
}

function consumeProjection(consumed: Set<Node>, original: Node): void {
  if (consumed.has(original)) {
    throw new Error("scalar projection was visited more than once");
  }
  consumed.add(original);
}

export function lowerScalarRepresentations(
  syntax: TargetAst,
  sourceFile: SourceFile,
  plan: ScalarRepresentationPlan,
): ScalarRepresentationRewriteResult {
  const rewriter = createScalarRepresentationRewriter(plan, sourceFile);
  const transformed = syntax.transform(
    sourceFile,
    rewriter.rewrite,
  );
  return rewriter.finish(transformed);
}

function projectScalarValue(
  factory: TargetFactory,
  constructorTarget: Node,
  argument: Node,
  resultType: ScalarProjectionResultType,
): Node {
  const sequence = requiredNode(
    factory.createBinaryExpression(
      undefined,
      requiredNode(
        factory.createVoidExpression(constructorTarget),
        "scalar constructor-target evaluation",
      ),
      undefined,
      factory.createToken(KindCommaToken),
      argument,
    ),
    "scalar construction evaluation sequence",
  );
  const parenthesized = requiredNode(
    factory.createParenthesizedExpression(sequence),
    "scalar construction evaluation parentheses",
  );
  const projected = requiredNode(
    factory.createAsExpression(parenthesized, resultTypeNode(factory, resultType)),
    "scalar projection type preservation",
  );
  return requiredNode(
    factory.createParenthesizedExpression(projected),
    "scalar projection use-site precedence",
  );
}

function resultTypeNode(
  factory: TargetFactory,
  resultType: ScalarProjectionResultType,
): Node {
  if (resultType.kind === "authored") {
    return resultType.node;
  }
  const kind = resultType.primitive === "number"
    ? KindNumberKeyword
    : resultType.primitive === "string"
    ? KindStringKeyword
    : resultType.primitive === "boolean"
    ? KindBooleanKeyword
    : KindBigIntKeyword;
  return requiredNode(
    factory.createKeywordTypeNode(kind),
    "scalar projection primitive type",
  );
}

function requiredNode(node: Node | undefined, subject: string): Node {
  if (node === undefined) {
    throw new Error(`failed to construct ${subject}`);
  }
  return node;
}
