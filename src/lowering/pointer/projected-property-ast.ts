import { replaceStatements, type FileSyntax } from "../file-statements.js";
import type { AstReader, Node, TargetFactory } from "@tsoniclang/tsts";
import {
  KindEqualsToken,
  KindKeyOfKeyword,
  KindObjectKeyword,
  KindThisKeyword,
} from "@tsoniclang/tsts";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

import type { FinalNodeLookup } from "../final-nodes.js";
import type { GeneratedBindingName } from "../generated-names.js";

import { PointerLoweringError } from "./diagnostic.js";
import { loweredProjectionArguments } from "./location-operation-ast.js";
import type { PointerLoweringPlan } from "./plan.js";
import type { ProjectedPropertyLocationFusion } from "./projected-property.js";

const objectTypeParameter = "TObject";
const keyTypeParameter = "TKey";
const targetTypeParameter = "TTarget";
const storageIdentityProperty = "storageIdentity";
const storageKeyProperty = "storageKey";
const fromSourceProperty = "fromSource";
const toSourceProperty = "toSource";
const valueProperty = "value";

export function lowerProjectedPropertyLocation(
  source: TargetSourceProgram,
  factory: TargetFactory,
  fusion: ProjectedPropertyLocationFusion,
  updated: Node,
  plan: PointerLoweringPlan,
  finalNodes: FinalNodeLookup,
): Node {
  const helperName = plan.projectedPropertyLocationClassName;
  if (helperName === undefined) {
    throw new PointerLoweringError(
      "projected-property fusion has no collision-safe class name",
    );
  }
  const call = factory.ast.is.IsCallExpression(updated) ? factory.ast.as.AsCallExpression(updated) : undefined;
  if (call === undefined) {
    throw new PointerLoweringError(
      "projected-property fusion lost its exact call expression",
    );
  }
  const projectionArguments = loweredProjectionArguments(
    factory,
    requireNodes(
      call.Arguments?.Nodes ?? [],
      "projected-property arguments",
    ),
    fusion.projection,
    plan,
    finalNodes,
  );
  if (projectionArguments.length !== 3) {
    throw new PointerLoweringError(
      `projected-property fusion requires three arguments, got ${projectionArguments.length}`,
    );
  }
  const storage = requiredFinalNode(
    finalNodes,
    fusion.address.storageExpression,
    "projected-property storage",
  );
  const { owner, key } = storageOwnerAndKey(
    source,
    factory,
    fusion,
    storage,
  );
  return requiredNode(
    factory.createNewExpression(
      identifier(factory, helperName.text),
      undefined,
      factory.createNodeList([
        owner,
        key,
        requiredElement(projectionArguments, 1),
        requiredElement(projectionArguments, 2),
      ]),
    ),
    "projected-property location",
  );
}

export function insertProjectedPropertyLocationClass(
  factory: TargetFactory,
  sourceFile: FileSyntax,
  className: GeneratedBindingName,
): FileSyntax {
  const statements = [...(sourceFile.Statements?.Nodes ?? [])];
  const insertionIndex = statementInsertionIndex(factory.ast, statements);
  statements.splice(
    insertionIndex,
    0,
    projectedPropertyLocationClass(factory, className),
  );
  return replaceStatements(factory, sourceFile, statements);
}

function projectedPropertyLocationClass(
  factory: TargetFactory,
  className: GeneratedBindingName,
): Node {
  const typeParameters = factory.createNodeList([
    typeParameter(
      factory,
      objectTypeParameter,
      requiredNode(
        factory.createKeywordTypeNode(KindObjectKeyword),
        "projected-property object constraint",
      ),
    ),
    typeParameter(
      factory,
      keyTypeParameter,
      requiredNode(
        factory.createTypeOperatorNode(
          KindKeyOfKeyword,
          objectType(factory),
        ),
        "projected-property key constraint",
      ),
    ),
    typeParameter(factory, targetTypeParameter),
  ]);
  const members = [
    propertyDeclaration(factory, storageIdentityProperty, objectType(factory)),
    propertyDeclaration(factory, storageKeyProperty, keyType(factory)),
    propertyDeclaration(
      factory,
      fromSourceProperty,
      functionType(factory, sourceValueType(factory), targetType(factory)),
    ),
    propertyDeclaration(
      factory,
      toSourceProperty,
      functionType(factory, targetType(factory), sourceValueType(factory)),
    ),
    constructorDeclaration(factory),
    getValueDeclaration(factory),
    setValueDeclaration(factory),
  ];
  return requiredNode(
    factory.createClassDeclaration(
      undefined,
      identifier(factory, className.text),
      typeParameters,
      undefined,
      factory.createNodeList(members),
    ),
    "projected-property class",
  );
}

function constructorDeclaration(factory: TargetFactory): Node {
  const parameters = [
    parameter(factory, storageIdentityProperty, objectType(factory)),
    parameter(factory, storageKeyProperty, keyType(factory)),
    parameter(
      factory,
      fromSourceProperty,
      functionType(factory, sourceValueType(factory), targetType(factory)),
    ),
    parameter(
      factory,
      toSourceProperty,
      functionType(factory, targetType(factory), sourceValueType(factory)),
    ),
  ];
  const assignments = parameters.map((parameterNode, index) => {
    const name = [
      storageIdentityProperty,
      storageKeyProperty,
      fromSourceProperty,
      toSourceProperty,
    ][index];
    if (name === undefined || parameterNode === undefined) {
      throw new PointerLoweringError(
        "projected-property constructor parameter ordering is incomplete",
      );
    }
    return expressionStatement(
      factory,
      assignment(
        factory,
        thisProperty(factory, name),
        identifier(factory, name),
      ),
      `projected-property constructor assignment ${name}`,
    );
  });
  return requiredNode(
    factory.createConstructorDeclaration(
      undefined,
      undefined,
      factory.createNodeList(parameters),
      undefined,
      undefined,
      block(factory, assignments, "projected-property constructor body"),
    ),
    "projected-property constructor",
  );
}

function getValueDeclaration(factory: TargetFactory): Node {
  const sourceValue = elementAccess(
    factory,
    thisProperty(factory, storageIdentityProperty),
    thisProperty(factory, storageKeyProperty),
  );
  const converted = call(
    factory,
    thisProperty(factory, fromSourceProperty),
    [sourceValue],
  );
  return requiredNode(
    factory.createGetAccessorDeclaration(
      undefined,
      identifier(factory, valueProperty),
      undefined,
      factory.createNodeList([]),
      targetType(factory),
      undefined,
      block(
        factory,
        [requiredNode(factory.createReturnStatement(converted), "projected-property return")],
        "projected-property getter body",
      ),
    ),
    "projected-property getter",
  );
}

function setValueDeclaration(factory: TargetFactory): Node {
  const target = elementAccess(
    factory,
    thisProperty(factory, storageIdentityProperty),
    thisProperty(factory, storageKeyProperty),
  );
  const converted = call(
    factory,
    thisProperty(factory, toSourceProperty),
    [identifier(factory, valueProperty)],
  );
  return requiredNode(
    factory.createSetAccessorDeclaration(
      undefined,
      identifier(factory, valueProperty),
      undefined,
      factory.createNodeList([
        parameter(factory, valueProperty, targetType(factory)),
      ]),
      undefined,
      undefined,
      block(
        factory,
        [expressionStatement(
          factory,
          assignment(factory, target, converted),
          "projected-property setter assignment",
        )],
        "projected-property setter body",
      ),
    ),
    "projected-property setter",
  );
}

function storageOwnerAndKey(
  source: TargetSourceProgram,
  factory: TargetFactory,
  fusion: ProjectedPropertyLocationFusion,
  storage: Node,
): { readonly owner: Node; readonly key: Node } {
  const original = fusion.address.storageExpression;
  const property = factory.ast.is.IsPropertyAccessExpression(storage)
    ? factory.ast.as.AsPropertyAccessExpression(storage)
    : undefined;
  if (property !== undefined) {
    const originalProperty = source.ast.as.AsPropertyAccessExpression(original);
    if (
      !source.ast.is.IsPropertyAccessExpression(original) ||
      originalProperty?.name === undefined ||
      property.Expression === undefined
    ) {
      throw new PointerLoweringError(
        "projected-property fusion lost its exact property storage",
      );
    }
    return Object.freeze({
      owner: property.Expression,
      key: requiredNode(
        factory.createStringLiteral(source.ast.text(originalProperty.name), 0),
        "projected-property name",
      ),
    });
  }
  const element = factory.ast.is.IsElementAccessExpression(storage)
    ? factory.ast.as.AsElementAccessExpression(storage)
    : undefined;
  if (element !== undefined) {
    if (
      !source.ast.is.IsElementAccessExpression(original) ||
      element.Expression === undefined ||
      element.ArgumentExpression === undefined
    ) {
      throw new PointerLoweringError(
        "projected-property fusion lost its exact element storage",
      );
    }
    return Object.freeze({
      owner: element.Expression,
      key: element.ArgumentExpression,
    });
  }
  throw new PointerLoweringError(
    "projected-property fusion received non-property storage",
  );
}

function statementInsertionIndex(ast: AstReader, statements: readonly (Node | undefined)[]): number {
  let insertionIndex = 0;
  for (let index = 0; index < statements.length; index += 1) {
    if (ast.is.IsImportDeclaration(statements[index])) {
      insertionIndex = index + 1;
    }
  }
  return insertionIndex;
}

function propertyDeclaration(
  factory: TargetFactory,
  name: string,
  type: Node,
): Node {
  return requiredNode(
    factory.createPropertyDeclaration(
      undefined,
      identifier(factory, name),
      undefined,
      type,
      undefined,
    ),
    `projected-property field ${name}`,
  );
}

function typeParameter(factory: TargetFactory, name: string, constraint?: Node): Node {
  return requiredNode(
    factory.createTypeParameterDeclaration(
      undefined,
      identifier(factory, name),
      constraint,
      undefined,
      undefined,
    ),
    `projected-property type parameter ${name}`,
  );
}

function functionType(factory: TargetFactory, input: Node, output: Node): Node {
  return requiredNode(
    factory.createFunctionTypeNode(
      undefined,
      factory.createNodeList([parameter(factory, valueProperty, input)]),
      output,
    ),
    "projected-property converter type",
  );
}

function parameter(factory: TargetFactory, name: string, type: Node): Node {
  return requiredNode(
    factory.createParameterDeclaration(
      undefined,
      undefined,
      identifier(factory, name),
      undefined,
      type,
      undefined,
    ),
    `projected-property parameter ${name}`,
  );
}

function typeReference(factory: TargetFactory, name: string): Node {
  return requiredNode(
    factory.createTypeReferenceNode(identifier(factory, name), undefined),
    `projected-property type ${name}`,
  );
}

function objectType(factory: TargetFactory): Node {
  return typeReference(factory, objectTypeParameter);
}

function keyType(factory: TargetFactory): Node {
  return typeReference(factory, keyTypeParameter);
}

function targetType(factory: TargetFactory): Node {
  return typeReference(factory, targetTypeParameter);
}

function sourceValueType(factory: TargetFactory): Node {
  return requiredNode(
    factory.createIndexedAccessTypeNode(
      objectType(factory),
      keyType(factory),
    ),
    "projected-property source value type",
  );
}

function thisProperty(factory: TargetFactory, name: string): Node {
  return requiredNode(
    factory.createPropertyAccessExpression(
      requiredNode(
        factory.createKeywordExpression(KindThisKeyword),
        "projected-property this expression",
      ),
      undefined,
      identifier(factory, name),
      0,
    ),
    `projected-property this.${name}`,
  );
}

function elementAccess(factory: TargetFactory, owner: Node, key: Node): Node {
  return requiredNode(
    factory.createElementAccessExpression(owner, undefined, key, 0),
    "projected-property element access",
  );
}

function assignment(factory: TargetFactory, left: Node, right: Node): Node {
  return requiredNode(
    factory.createBinaryExpression(
      undefined,
      left,
      undefined,
      factory.createToken(KindEqualsToken),
      right,
    ),
    "projected-property assignment",
  );
}

function expressionStatement(
  factory: TargetFactory,
  expression: Node,
  subject: string,
): Node {
  return requiredNode(factory.createExpressionStatement(expression), subject);
}

function call(factory: TargetFactory, target: Node, arguments_: readonly Node[]): Node {
  return requiredNode(
    factory.createCallExpression(
      target,
      undefined,
      undefined,
      factory.createNodeList([...arguments_]),
      0,
    ),
    "projected-property converter call",
  );
}

function block(
  factory: TargetFactory,
  statements: readonly Node[],
  subject: string,
): Node {
  return requiredNode(
    factory.createBlock(factory.createNodeList([...statements]), true),
    subject,
  );
}

function identifier(factory: TargetFactory, text: string): Node {
  return requiredNode(
    factory.createIdentifier(text),
    `projected-property identifier ${text}`,
  );
}

function requiredFinalNode(
  finalNodes: FinalNodeLookup,
  original: Node,
  subject: string,
): Node {
  return requiredNode(finalNodes.forOriginal(original), subject);
}

function requiredElement(values: readonly Node[], index: number): Node {
  const value = values[index];
  if (value === undefined) {
    throw new PointerLoweringError(
      `projected-property fusion lost argument ${index}`,
    );
  }
  return value;
}

function requireNodes(
  values: readonly (Node | undefined)[],
  subject: string,
): readonly Node[] {
  const nodes: Node[] = [];
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value === undefined) {
      throw new PointerLoweringError(
        `${subject} contains an absent node at index ${index}`,
      );
    }
    nodes.push(value);
  }
  return nodes;
}

function requiredNode(node: Node | undefined, subject: string): Node {
  if (node === undefined) {
    throw new PointerLoweringError(`${subject} was not created`);
  }
  return node;
}
