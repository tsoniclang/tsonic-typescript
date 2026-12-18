import type { Node, TargetFactory } from "@tsoniclang/tsts";
import { KindEqualsGreaterThanToken, KindEqualsToken, NodeFlagsConst } from "@tsoniclang/tsts";

import type { GeneratedBindingName } from "../generated-names.js";
import { PointerLoweringError } from "./diagnostic.js";
import type { LocationBinding } from "./plan.js";
import { runtimeCall } from "./runtime-ast.js";

export function createBoundLocationDeclaration(
  factory: TargetFactory,
  binding: LocationBinding,
  runtimeAlias: GeneratedBindingName,
): Node {
  return requiredNode(
    factory.createVariableDeclaration(
      requiredGeneratedIdentifier(factory, binding.locationName),
      undefined,
      undefined,
      runtimeCall(
        factory,
        runtimeAlias,
        "boundLocation",
        [],
        [
          requiredNode(
            factory.createObjectLiteralExpression(
              factory.createNodeList([]),
              false,
            ),
            "location identity object",
          ),
          createReadClosure(factory, binding),
          createWriteClosure(factory, binding),
        ],
      ),
    ),
    "bound location declaration",
  );
}

export function createBoundLocationStatement(
  factory: TargetFactory,
  binding: LocationBinding,
  runtimeAlias: GeneratedBindingName,
): Node {
  const declarations = requiredNode(
    factory.createVariableDeclarationList(
      factory.createNodeList([
        createBoundLocationDeclaration(factory, binding, runtimeAlias),
      ]),
      NodeFlagsConst,
    ),
    "bound location declaration list",
  );
  return requiredNode(
    factory.createVariableStatement(undefined, declarations),
    "bound location statement",
  );
}

function createReadClosure(
  factory: TargetFactory,
  binding: LocationBinding,
): Node {
  return requiredNode(
    factory.createArrowFunction(
      undefined,
      undefined,
      factory.createNodeList([]),
      undefined,
      undefined,
      factory.createToken(KindEqualsGreaterThanToken),
      requiredIdentifier(factory, binding.sourceName),
    ),
    "bound location read closure",
  );
}

function createWriteClosure(
  factory: TargetFactory,
  binding: LocationBinding,
): Node {
  const writeParameter = requiredNode(
    factory.createParameterDeclaration(
      undefined,
      undefined,
      requiredGeneratedIdentifier(factory, binding.writeName),
      undefined,
      undefined,
      undefined,
    ),
    "bound location write parameter",
  );
  const assignment = requiredNode(
    factory.createBinaryExpression(
      undefined,
      requiredIdentifier(factory, binding.sourceName),
      undefined,
      factory.createToken(KindEqualsToken),
      requiredGeneratedIdentifier(factory, binding.writeName),
    ),
    "bound location write assignment",
  );
  return requiredNode(
    factory.createArrowFunction(
      undefined,
      undefined,
      factory.createNodeList([writeParameter]),
      undefined,
      undefined,
      factory.createToken(KindEqualsGreaterThanToken),
      assignment,
    ),
    "bound location write closure",
  );
}

function requiredIdentifier(factory: TargetFactory, name: string): Node {
  return requiredNode(factory.createIdentifier(name), `identifier ${name}`);
}

function requiredGeneratedIdentifier(
  factory: TargetFactory,
  name: GeneratedBindingName,
): Node {
  return requiredIdentifier(factory, name.text);
}

function requiredNode(node: Node | undefined, subject: string): Node {
  if (node === undefined) {
    throw new PointerLoweringError(`${subject} was not created`);
  }
  return node;
}
