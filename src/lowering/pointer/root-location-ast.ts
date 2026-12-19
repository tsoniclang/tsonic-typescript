import { replaceStatements, type FileSyntax } from "../file-statements.js";
import type { AstReader, Node, TargetFactory } from "@tsoniclang/tsts";
import {
  KindEqualsToken,
  KindObjectKeyword,
  KindThisKeyword,
  KindUndefinedKeyword,
} from "@tsoniclang/tsts";

import type { GeneratedBindingName } from "../generated-names.js";
import { PointerLoweringError } from "./diagnostic.js";

const typeParameterName = "T";
const initialParameterName = "initial";
const storageIdentityName = "storageIdentity";
const storageKeyName = "storageKey";
const valueName = "value";

export function rootLocationConstruction(
  factory: TargetFactory,
  className: GeneratedBindingName,
  typeArguments: readonly Node[],
  initial: Node,
): Node {
  return requiredNode(
    factory.createNewExpression(
      identifier(factory, className.text),
      typeArguments.length === 0
        ? undefined
        : factory.createNodeList([...typeArguments]),
      factory.createNodeList([initial]),
    ),
    "root-location construction",
  );
}

export function insertRootLocationClass(
  factory: TargetFactory,
  sourceFile: FileSyntax,
  className: GeneratedBindingName,
): FileSyntax {
  const statements = [...(sourceFile.Statements?.Nodes ?? [])];
  statements.splice(
    statementInsertionIndex(factory.ast, statements),
    0,
    rootLocationClass(factory, className),
  );
  return replaceStatements(factory, sourceFile, statements);
}

function rootLocationClass(
  factory: TargetFactory,
  className: GeneratedBindingName,
): Node {
  return requiredNode(
    factory.createClassDeclaration(
      undefined,
      identifier(factory, className.text),
      factory.createNodeList([typeParameter(factory)]),
      undefined,
      factory.createNodeList([
        property(factory, storageIdentityName, objectType(factory)),
        property(factory, storageKeyName, undefinedType(factory)),
        property(factory, valueName, valueType(factory)),
        constructor(factory),
      ]),
    ),
    "root-location class",
  );
}

function typeParameter(factory: TargetFactory): Node {
  return requiredNode(
    factory.createTypeParameterDeclaration(
      undefined,
      identifier(factory, typeParameterName),
      undefined,
      undefined,
      undefined,
    ),
    "root-location type parameter",
  );
}

function property(factory: TargetFactory, name: string, type: Node): Node {
  return requiredNode(
    factory.createPropertyDeclaration(
      undefined,
      identifier(factory, name),
      undefined,
      type,
      undefined,
    ),
    `root-location ${name} property`,
  );
}

function constructor(factory: TargetFactory): Node {
  const parameter = requiredNode(
    factory.createParameterDeclaration(
      undefined,
      undefined,
      identifier(factory, initialParameterName),
      undefined,
      valueType(factory),
      undefined,
    ),
    "root-location initial parameter",
  );
  return requiredNode(
    factory.createConstructorDeclaration(
      undefined,
      undefined,
      factory.createNodeList([parameter]),
      undefined,
      undefined,
      requiredNode(
        factory.createBlock(
          factory.createNodeList([
            assignmentStatement(
              factory,
              storageIdentityName,
              thisExpression(factory),
            ),
            assignmentStatement(
              factory,
              storageKeyName,
              undefinedExpression(factory),
            ),
            assignmentStatement(
              factory,
              valueName,
              identifier(factory, initialParameterName),
            ),
          ]),
          true,
        ),
        "root-location constructor body",
      ),
    ),
    "root-location constructor",
  );
}

function assignmentStatement(
  factory: TargetFactory,
  propertyName: string,
  value: Node,
): Node {
  const assignment = requiredNode(
    factory.createBinaryExpression(
      undefined,
      thisProperty(factory, propertyName),
      undefined,
      factory.createToken(KindEqualsToken),
      value,
    ),
    `root-location ${propertyName} assignment`,
  );
  return requiredNode(
    factory.createExpressionStatement(assignment),
    `root-location ${propertyName} statement`,
  );
}

function thisProperty(factory: TargetFactory, name: string): Node {
  return requiredNode(
    factory.createPropertyAccessExpression(
      thisExpression(factory),
      undefined,
      identifier(factory, name),
      0,
    ),
    `root-location this.${name}`,
  );
}

function thisExpression(factory: TargetFactory): Node {
  return requiredNode(
    factory.createKeywordExpression(KindThisKeyword),
    "root-location this expression",
  );
}

function undefinedExpression(factory: TargetFactory): Node {
  return requiredNode(
    factory.createVoidExpression(
      requiredNode(factory.createNumericLiteral("0", 0), "zero literal"),
    ),
    "root-location undefined expression",
  );
}

function objectType(factory: TargetFactory): Node {
  return requiredNode(
    factory.createKeywordTypeNode(KindObjectKeyword),
    "root-location object type",
  );
}

function undefinedType(factory: TargetFactory): Node {
  return requiredNode(
    factory.createKeywordTypeNode(KindUndefinedKeyword),
    "root-location undefined type",
  );
}

function valueType(factory: TargetFactory): Node {
  return requiredNode(
    factory.createTypeReferenceNode(
      identifier(factory, typeParameterName),
      undefined,
    ),
    "root-location value type",
  );
}

function identifier(factory: TargetFactory, text: string): Node {
  return requiredNode(
    factory.createIdentifier(text),
    `root-location identifier ${text}`,
  );
}

function statementInsertionIndex(ast: AstReader,
  statements: readonly (Node | undefined)[],
): number {
  let insertionIndex = 0;
  for (let index = 0; index < statements.length; index += 1) {
    if (ast.is.IsImportDeclaration(statements[index])) {
      insertionIndex = index + 1;
    }
  }
  return insertionIndex;
}

function requiredNode(node: Node | undefined, subject: string): Node {
  if (node === undefined) {
    throw new PointerLoweringError(`${subject} was not created`);
  }
  return node;
}
