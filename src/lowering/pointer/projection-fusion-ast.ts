import type { Node, TargetFactory } from "@tsoniclang/tsts";
import { KindEqualsToken } from "@tsoniclang/tsts";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

import type { FinalNodeLookup } from "../final-nodes.js";
import { PointerLoweringError } from "./diagnostic.js";
import { pointerTypeCanBeUndefined } from "./nullability.js";
import type { PointerProjectionFusion } from "./projection-fusion.js";

export function lowerPointerProjectionFusion(
  source: TargetSourceProgram,
  factory: TargetFactory,
  fusion: PointerProjectionFusion,
  finalNodes: FinalNodeLookup,
): Node {
  const projection = fusion.projection;
  const sourceStorage = requiredNode(
    factory.createPropertyAccessExpression(
      requiredNode(
        factory.createNonNullExpression(
          finalized(
            finalNodes,
            projection.pointerExpression,
            "projection source value",
          ),
          0,
        ),
        "non-null projection source",
      ),
      undefined,
      requiredIdentifier(factory, "value"),
      0,
    ),
    "projection source storage",
  );
  if (fusion.kind === "load") {
    return call(
      factory,
      finalized(
        finalNodes,
        projection.fromSourceExpression,
        "projection read converter",
      ),
      [sourceStorage],
    );
  }
  if (
    pointerTypeCanBeUndefined(
      source,
      projection.pointerExpression,
      projection.pointerType,
    )
  ) {
    throw new PointerLoweringError(
      "nullable projected stores must retain canonical evaluation order",
    );
  }
  const assignment = requiredNode(
    factory.createBinaryExpression(
      undefined,
      sourceStorage,
      undefined,
      factory.createToken(KindEqualsToken),
      call(
        factory,
        finalized(
          finalNodes,
          projection.toSourceExpression,
          "projection write converter",
        ),
        [
          finalized(
            finalNodes,
            fusion.consumer.valueExpression,
            "projection store value",
          ),
        ],
      ),
    ),
    "projection store assignment",
  );
  return requiredNode(
    factory.createVoidExpression(assignment),
    "projection store result",
  );
}

function call(
  factory: TargetFactory,
  target: Node,
  arguments_: readonly Node[],
): Node {
  return requiredNode(
    factory.createCallExpression(
      target,
      undefined,
      undefined,
      factory.createNodeList([...arguments_]),
      0,
    ),
    "projection fusion call",
  );
}

function finalized(
  finalNodes: FinalNodeLookup,
  original: Node,
  subject: string,
): Node {
  return requiredNode(finalNodes.forOriginal(original), subject);
}

function requiredIdentifier(factory: TargetFactory, name: string): Node {
  return requiredNode(factory.createIdentifier(name), `identifier ${name}`);
}

function requiredNode(node: Node | undefined, subject: string): Node {
  if (node === undefined) {
    throw new PointerLoweringError(`${subject} was not created`);
  }
  return node;
}
