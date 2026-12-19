import type { Node, TargetFactory } from "@tsoniclang/tsts";

import { PointerLoweringError } from "./diagnostic.js";
import type { LocationBinding } from "./plan.js";

export function locationBindingExpression(
  factory: TargetFactory,
  binding: LocationBinding,
): Node {
  const expression = factory.createIdentifier(binding.locationName.text);
  if (expression === undefined) {
    throw new PointerLoweringError(
      `${binding.kind} location reference was not created`,
    );
  }
  return expression;
}
