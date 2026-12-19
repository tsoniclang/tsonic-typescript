import type { Node, TargetFactory } from "@tsoniclang/tsts";
import { KindEqualsToken, KindThisKeyword, KindVoidKeyword } from "@tsoniclang/tsts";

import { PointerLoweringError } from "./diagnostic.js";
import type { DirectObjectReplacement } from "./direct-object-replacement.js";

export function appendDirectObjectReplacementMethod(
  factory: TargetFactory,
  updated: Node,
  replacement: DirectObjectReplacement,
): Node {
  const declaration = factory.ast.as.AsClassDeclaration(updated);
  if (declaration?.name === undefined || declaration.Members === undefined) {
    throw new PointerLoweringError(
      "direct-object replacement class lost its exact declaration shape",
    );
  }
  const method = replacementMethod(factory, replacement);
  return requiredNode(
    factory.updateClassDeclaration(
      declaration.node,
      declaration.modifiers,
      declaration.name,
      declaration.TypeParameters,
      declaration.HeritageClauses,
      factory.createNodeList([
        ...declaration.Members.Nodes,
        method,
      ]),
    ),
    "class with direct-object replacement method",
  );
}

export function lowerDirectObjectReplacementStore(
  factory: TargetFactory,
  pointer: Node,
  value: Node,
  replacement: DirectObjectReplacement,
): Node {
  const target = requiredNode(
    factory.createPropertyAccessExpression(
      pointer,
      undefined,
      factory.createIdentifier(replacement.methodName.text),
      0,
    ),
    "direct-object replacement method access",
  );
  return requiredNode(
    factory.createCallExpression(
      target,
      undefined,
      undefined,
      factory.createNodeList([value]),
      0,
    ),
    "direct-object replacement call",
  );
}

function replacementMethod(
  factory: TargetFactory,
  replacement: DirectObjectReplacement,
): Node {
  const valueName = "$value";
  const parameter = requiredNode(
    factory.createParameterDeclaration(
      undefined,
      undefined,
      factory.createIdentifier(valueName),
      undefined,
      replacementClassType(factory, replacement),
      undefined,
    ),
    "direct-object replacement parameter",
  );
  const statements = replacement.fields.map((field) => requiredNode(
    factory.createExpressionStatement(
      requiredNode(
        factory.createBinaryExpression(
          undefined,
          property(factory, thisExpression(factory), field.name),
          undefined,
          factory.createToken(KindEqualsToken),
          property(
            factory,
            requiredNode(
              factory.createIdentifier(valueName),
              "direct-object replacement value identifier",
            ),
            field.name,
          ),
        ),
        `direct-object replacement assignment ${field.name}`,
      ),
    ),
    `direct-object replacement statement ${field.name}`,
  ));
  const body = requiredNode(
    factory.createBlock(
      factory.createNodeList(statements),
      true,
    ),
    "direct-object replacement body",
  );
  return requiredNode(
    factory.createMethodDeclaration(
      undefined,
      undefined,
      factory.createIdentifier(replacement.methodName.text),
      undefined,
      undefined,
      factory.createNodeList([parameter]),
      requiredNode(
        factory.createKeywordTypeNode(KindVoidKeyword),
        "direct-object replacement return type",
      ),
      undefined,
      body,
    ),
    "direct-object replacement method",
  );
}

function replacementClassType(
  factory: TargetFactory,
  replacement: DirectObjectReplacement,
): Node {
  const typeArguments = replacement.typeParameterNames.map((name) =>
    requiredNode(
      factory.createTypeReferenceNode(
        factory.createIdentifier(name),
        undefined,
      ),
      `direct-object replacement type parameter ${name}`,
    )
  );
  return requiredNode(
    factory.createTypeReferenceNode(
      factory.createIdentifier(replacement.className),
      typeArguments.length === 0
        ? undefined
        : factory.createNodeList(typeArguments),
    ),
    "direct-object replacement class type",
  );
}

function property(factory: TargetFactory, receiver: Node, name: string): Node {
  return requiredNode(
    factory.createPropertyAccessExpression(
      receiver,
      undefined,
      factory.createIdentifier(name),
      0,
    ),
    `direct-object replacement field ${name}`,
  );
}

function thisExpression(factory: TargetFactory): Node {
  return requiredNode(
    factory.createKeywordExpression(KindThisKeyword),
    "direct-object replacement this expression",
  );
}

function requiredNode(node: Node | undefined, subject: string): Node {
  if (node === undefined) {
    throw new PointerLoweringError(`${subject} was not created`);
  }
  return node;
}
