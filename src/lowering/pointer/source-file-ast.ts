import type { FileSyntax } from "../file-statements.js";
import type { TargetFactory } from "@tsoniclang/tsts";

import { PointerLoweringError } from "./diagnostic.js";
import type { PointerLoweringPlan } from "./plan.js";
import {
  insertProjectedPropertyLocationClass,
} from "./projected-property-ast.js";
import { insertRootLocationClass } from "./root-location-ast.js";

export interface PointerSourceFileArtifactConsumption {
  projectedPropertyLocationClassInserted: boolean;
  rootLocationClassInserted: boolean;
}

export function insertPointerSourceFileArtifacts(
  factory: TargetFactory,
  sourceFile: FileSyntax,
  plan: PointerLoweringPlan,
  consumed: PointerSourceFileArtifactConsumption,
): FileSyntax {
  let current = sourceFile;
  if (plan.rootLocationClassName !== undefined) {
    if (consumed.rootLocationClassInserted) {
      throw new PointerLoweringError("root-location class was inserted twice");
    }
    consumed.rootLocationClassInserted = true;
    current = insertRootLocationClass(
      factory,
      current,
      plan.rootLocationClassName,
    );
  }
  if (plan.projectedPropertyLocationClassName === undefined) {
    return current;
  }
  if (consumed.projectedPropertyLocationClassInserted) {
    throw new PointerLoweringError(
      "projected-property class was inserted twice",
    );
  }
  consumed.projectedPropertyLocationClassInserted = true;
  return insertProjectedPropertyLocationClass(
    factory,
    current,
    plan.projectedPropertyLocationClassName,
  );
}
