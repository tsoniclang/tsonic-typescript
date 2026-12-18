import type { Node, TargetFactory } from "@tsoniclang/tsts";
import {
  KindColonToken,
  KindEqualsEqualsEqualsToken,
  KindEqualsToken,
  KindQuestionToken,
  KindThisKeyword,
  KindUndefinedKeyword,
} from "@tsoniclang/tsts";

import { PointerLoweringError } from "../diagnostic.js";

export function propertySignature(
  factory: TargetFactory,
  name: string,
  type: Node,
): Node {
  return required(
    factory.createPropertySignatureDeclaration(
      undefined,
      identifier(factory, name),
      undefined,
      type,
      undefined,
    ),
    `canonical pointer-map key property ${name}`,
  );
}

export function variable(
  factory: TargetFactory,
  flags: number,
  name: string,
  type: Node | undefined,
  initializer: Node,
): Node {
  const declaration = required(
    factory.createVariableDeclaration(
      identifier(factory, name),
      undefined,
      type,
      initializer,
    ),
    `canonical pointer-map variable ${name}`,
  );
  const list = required(
    factory.createVariableDeclarationList(
      factory.createNodeList([declaration]),
      flags,
    ),
    `canonical pointer-map variable list ${name}`,
  );
  return required(
    factory.createVariableStatement(undefined, list),
    `canonical pointer-map variable statement ${name}`,
  );
}

export function call(
  factory: TargetFactory,
  receiver: Node,
  name: string,
  arguments_: readonly Node[],
): Node {
  return required(
    factory.createCallExpression(
      property(factory, receiver, name),
      undefined,
      undefined,
      factory.createNodeList([...arguments_]),
      0,
    ),
    `canonical pointer-map call ${name}`,
  );
}

export function property(
  factory: TargetFactory,
  receiver: Node,
  name: string,
): Node {
  return required(
    factory.createPropertyAccessExpression(
      receiver,
      undefined,
      identifier(factory, name),
      0,
    ),
    `canonical pointer-map property ${name}`,
  );
}

export function thisProperty(factory: TargetFactory, name: string): Node {
  return property(
    factory,
    required(
      factory.createKeywordExpression(KindThisKeyword),
      "canonical pointer-map this expression",
    ),
    name,
  );
}

export function assignment(
  factory: TargetFactory,
  left: Node,
  right: Node,
): Node {
  return binary(factory, left, KindEqualsToken, right);
}

function equals(factory: TargetFactory, left: Node, right: Node): Node {
  return binary(factory, left, KindEqualsEqualsEqualsToken, right);
}

export function isUndefined(factory: TargetFactory, value: Node): Node {
  return equals(factory, value, undefinedExpression(factory));
}

function binary(
  factory: TargetFactory,
  left: Node,
  operator: number,
  right: Node,
): Node {
  return required(
    factory.createBinaryExpression(
      undefined,
      left,
      undefined,
      factory.createToken(operator),
      right,
    ),
    "canonical pointer-map binary expression",
  );
}

export function conditional(
  factory: TargetFactory,
  condition: Node,
  whenTrue: Node,
  whenFalse: Node,
): Node {
  return required(
    factory.createConditionalExpression(
      condition,
      factory.createToken(KindQuestionToken),
      whenTrue,
      factory.createToken(KindColonToken),
      whenFalse,
    ),
    "canonical pointer-map conditional expression",
  );
}

export function expressionStatement(
  factory: TargetFactory,
  expression: Node,
): Node {
  return required(
    factory.createExpressionStatement(expression),
    "canonical pointer-map expression statement",
  );
}

export function block(
  factory: TargetFactory,
  statements: readonly Node[],
): Node {
  return required(
    factory.createBlock(factory.createNodeList([...statements]), true),
    "canonical pointer-map block",
  );
}

export function unionType(factory: TargetFactory, types: readonly Node[]): Node {
  return required(
    factory.createUnionTypeNode(factory.createNodeList([...types])),
    "canonical pointer-map union type",
  );
}

export function undefinedType(factory: TargetFactory): Node {
  return required(
    factory.createKeywordTypeNode(KindUndefinedKeyword),
    "canonical pointer-map undefined type",
  );
}

export function undefinedExpression(factory: TargetFactory): Node {
  return identifier(factory, "undefined");
}

export function numeric(factory: TargetFactory, text: string): Node {
  return required(
    factory.createNumericLiteral(text, 0),
    `canonical pointer-map numeric ${text}`,
  );
}

export function identifier(factory: TargetFactory, text: string): Node {
  return required(factory.createIdentifier(text), `identifier ${text}`);
}

export function required<T>(value: T | undefined, subject: string): T {
  if (value === undefined) {
    throw new PointerLoweringError(`${subject} was not created`);
  }
  return value;
}
