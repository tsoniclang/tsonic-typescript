import { createTargetAst } from "@tsoniclang/tsts";
import type { Node, SourceFile, TargetAst, TargetFactory } from "@tsoniclang/tsts";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

import {
  createFinalNodeJournal,
  type FinalNodeLookup,
} from "../final-nodes.js";
import {
  createProgramGeneratedNames,
  type SourceFileGeneratedNames,
} from "../generated-names.js";
import {
  createTargetProgramIndex,
  type TargetProgramIndex,
} from "../program-index.js";
import { finalizeModuleBindingRewrite } from "../module-bindings/finalize.js";

import { PointerLoweringError } from "./diagnostic.js";
import {
  appendDirectObjectReplacementMethod,
} from "./direct-object-replacement-ast.js";
import type { ClosedPointerFlowPlan } from "./flow-plan.js";
import { pointerFlowRepresentation, pointerLoweringPlanUsesRuntime } from "./flow-application.js";
import {
  rewriteLocationStatementOwner,
  wrapExpressionLocationBody,
} from "./location-statements.js";
import {
  lowerLocationPointerOperation,
  lowerLocationPointerType,
} from "./location-operation-ast.js";
import {
  createPointerLoweringPlan,
  type PointerLoweringPlan,
} from "./plan.js";
import {
  createPointerProjectionCallablePlan,
  type PointerProjectionCallablePlan,
} from "./projection-callable-plan.js";
import { lowerRawPointerOperation, lowerRawPointerType } from "./raw.js";
import { rewriteMemoryNode } from "./memory/rewrite.js";
import { createMemoryArrayPlan, type MemoryArrayPlan } from "./memory/array-plan.js";
import { createMemoryProgramPlan, type MemoryProgramPlan } from "./memory/program-plan.js";
import { insertReferenceMemoryOwners } from "./memory/references/ast.js";
import {
  lowerOptimizedPointerOperation,
  lowerOptimizedPointerType,
} from "./representation-ast.js";
import { applyPointerInferenceStabilization } from "./inference-stabilization.js";
import { lowerPointerProjectionFusion } from "./projection-fusion-ast.js";
import {
  lowerProjectedPropertyLocation,
} from "./projected-property-ast.js";
import {
  assertCanonicalPointerKeyMapConsumption,
  createCanonicalPointerKeyMapConsumption,
  rewriteCanonicalPointerKeyMapNode,
  type CanonicalPointerKeyMapConsumption,
} from "./map/transform.js";
import {
  prependRuntimeImport,
} from "./runtime-ast.js";
import { insertPointerSourceFileArtifacts } from "./source-file-ast.js";

export interface PointerLoweringResult {
  readonly sourceFile: SourceFile;
  readonly operationCount: number;
  readonly pointerTypeCount: number;
  readonly rawPointerOperationCount: number;
  readonly rawPointerTypeCount: number;
  readonly locationBindingCount: number;
  readonly inferenceStabilizationCount: number;
  readonly directObjectReplacementCount: number;
  readonly runtimeAlias: string | undefined;
}

export function lowerPointers(
  source: TargetSourceProgram,
  sourceFile: SourceFile,
  flowPlan?: ClosedPointerFlowPlan,
): PointerLoweringResult & { readonly syntax: TargetAst } {
  const program = createTargetProgramIndex(source, {
    bindingWrites: true,
  });
  const programNames = createProgramGeneratedNames(source, program);
  const generatedNames = programNames.forFile(sourceFile);
  const projectionCallables = createPointerProjectionCallablePlan(
    source,
    program,
    flowPlan === undefined ? "location" : "closed-direct",
    (selected) => source.documents.forFile(selected).identity,
  );
  const plan = createPointerLoweringPlan(
    source,
    sourceFile,
    program,
    generatedNames,
    flowPlan,
    projectionCallables,
    createMemoryArrayPlan(source, program),
    createMemoryProgramPlan(source, program, programNames),
  );
  const syntax = createTargetAst(source.ast);
  return { ...applyPointerLoweringPlan(syntax, source, plan), syntax };
}

export interface PointerRewriteSession {
  rewrite(
    original: Node,
    updated: Node,
    factory: TargetFactory,
  ): Node | undefined;
  removesModuleBinding(node: Node): boolean;
  finish(sourceFile: SourceFile): PointerLoweringResult;
}

function applyPointerLoweringPlan(
  syntax: TargetAst,
  source: TargetSourceProgram,
  plan: PointerLoweringPlan,
): PointerLoweringResult {
  const { sourceFile } = plan;
  const usesRuntime = pointerLoweringPlanUsesRuntime(plan);
  if (
    plan.operations.size === 0 &&
    plan.pointerTypes.size === 0 &&
    plan.rawPointerOperations.size === 0 &&
    plan.rawPointerTypes.size === 0 &&
    plan.memory.rewrites.size === 0 &&
    plan.removableMarkerDeclarations.size === 0
  ) {
    return Object.freeze({
      sourceFile,
      operationCount: 0,
      pointerTypeCount: 0,
      rawPointerOperationCount: 0,
      rawPointerTypeCount: 0,
      locationBindingCount: 0,
      inferenceStabilizationCount: 0,
      directObjectReplacementCount: 0,
      runtimeAlias: undefined,
    });
  }
  const finalNodes = createFinalNodeJournal();
  const session = createPointerRewriteSessionForPlan(source, plan, finalNodes);
  const transformed = syntax.transform(
    sourceFile,
    (original, updated, factory) => {
      const rewritten = session.rewrite(original, updated, factory);
      return finalNodes.record(
        original,
        rewritten === undefined
          ? undefined
          : finalizeModuleBindingRewrite(
            factory.ast,
            original,
            rewritten,
            session.removesModuleBinding(original),
          ),
      );
    },
  );
  return session.finish(transformed);
}

export function createPointerRewriteSession(
  source: TargetSourceProgram,
  sourceFile: SourceFile,
  program: TargetProgramIndex,
  generatedNames: SourceFileGeneratedNames,
  flowPlan: ClosedPointerFlowPlan | undefined,
  projectionCallables: PointerProjectionCallablePlan,
  finalNodes: FinalNodeLookup,
  memoryArrays: MemoryArrayPlan,
  memoryReferences: MemoryProgramPlan,
): PointerRewriteSession {
  return createPointerRewriteSessionForPlan(
    source,
    createPointerLoweringPlan(
      source,
      sourceFile,
      program,
      generatedNames,
      flowPlan,
      projectionCallables,
      memoryArrays,
      memoryReferences,
    ),
    finalNodes,
  );
}

function createPointerRewriteSessionForPlan(
  source: TargetSourceProgram,
  plan: PointerLoweringPlan,
  finalNodes: FinalNodeLookup,
): PointerRewriteSession {
  const consumed = createConsumptionState();
  let finished = false;
  const rewrite = (
    original: Node,
    updated: Node,
    factory: TargetFactory,
  ): Node | undefined => {
    if (finished) {
      throw new PointerLoweringError("pointer rewrite session is already sealed");
    }
    const rewritten = rewriteNode(
      source,
      plan,
      consumed,
      finalNodes,
      original,
      updated,
      factory,
    );
    return rewritten;
  };
  return Object.freeze({
    rewrite,
    removesModuleBinding(node: Node): boolean {
      return plan.removableMarkerDeclarations.has(node);
    },
    finish(transformed: SourceFile): PointerLoweringResult {
      if (finished) {
        throw new PointerLoweringError("pointer rewrite session was sealed twice");
      }
      finished = true;
      assertCompleteConsumption(plan, consumed);
      return pointerLoweringResult(plan, consumed, transformed);
    },
  });
}

function pointerLoweringResult(
  plan: PointerLoweringPlan,
  consumed: ConsumptionState,
  transformed: SourceFile,
): PointerLoweringResult {
  const usesRuntime = pointerLoweringPlanUsesRuntime(plan);
  return Object.freeze({
    sourceFile: transformed,
    operationCount: consumed.operations.size,
    pointerTypeCount: consumed.pointerTypes.size,
    rawPointerOperationCount: consumed.rawPointerOperations.size,
    rawPointerTypeCount: consumed.rawPointerTypes.size,
    locationBindingCount: consumed.locationBindings.size,
    inferenceStabilizationCount: consumed.inferenceStabilizations.size,
    directObjectReplacementCount: consumed.directObjectReplacements.size,
    runtimeAlias: usesRuntime ? plan.runtimeAlias.text : undefined,
  });
}

interface ConsumptionState {
  readonly memory: Set<Node>;
  readonly operations: Set<Node>;
  readonly pointerTypes: Set<Node>;
  readonly rawPointerOperations: Set<Node>;
  readonly rawPointerTypes: Set<Node>;
  readonly locationBindings: Set<Node>;
  readonly removableMarkerDeclarations: Set<Node>;
  readonly inferenceStabilizations: Set<Node>;
  readonly directObjectReplacements: Set<Node>;
  readonly pointerKeyMaps: CanonicalPointerKeyMapConsumption;
  projectedPropertyLocationClassInserted: boolean;
  rootLocationClassInserted: boolean;
}

function createConsumptionState(): ConsumptionState {
  return {
    memory: new Set(),
    operations: new Set(),
    pointerTypes: new Set(),
    rawPointerOperations: new Set(),
    rawPointerTypes: new Set(),
    locationBindings: new Set(),
    removableMarkerDeclarations: new Set(),
    inferenceStabilizations: new Set(),
    directObjectReplacements: new Set(),
    pointerKeyMaps: createCanonicalPointerKeyMapConsumption(),
    projectedPropertyLocationClassInserted: false,
    rootLocationClassInserted: false,
  };
}

function rewriteNode(
  source: TargetSourceProgram,
  plan: PointerLoweringPlan,
  consumed: ConsumptionState,
  finalNodes: FinalNodeLookup,
  original: Node,
  updated: Node,
  factory: TargetFactory,
): Node | undefined {
  if (plan.removableMarkerDeclarations.has(original)) {
    consumed.removableMarkerDeclarations.add(original);
    return updated;
  }

  const pointerKeyMapRewrite = plan.flowPlan?.pointerKeyMapRewriteFor(original);
  if (pointerKeyMapRewrite !== undefined) {
    return rewriteCanonicalPointerKeyMapNode(
      factory,
      original,
      updated,
      pointerKeyMapRewrite,
      plan.runtimeAlias,
      finalNodes,
      consumed.pointerKeyMaps,
    );
  }

  const operation = plan.operations.get(original);
  if (operation !== undefined) {
    consumed.operations.add(original);
    const projectionFusion = plan.flowPlan?.projectionFusionFor(original);
    if (projectionFusion !== undefined) {
      return lowerPointerProjectionFusion(
        source,
        factory,
        projectionFusion,
        finalNodes,
      );
    }
    if (plan.flowPlan?.ownsFusedProjection(original) === true) {
      return updated;
    }
    const projectedPropertyLocation = plan.projectedPropertyLocations.get(
      original,
    );
    if (projectedPropertyLocation !== undefined) {
      return lowerProjectedPropertyLocation(
        source,
        factory,
        projectedPropertyLocation,
        updated,
        plan,
        finalNodes,
      );
    }
    if (plan.flowPlan?.ownsProjectedPropertyAddress(original) === true) {
      return updated;
    }
    const optimized = lowerOptimizedPointerOperation(
      source,
      factory,
      operation,
      updated,
      pointerFlowRepresentation(plan, original),
      plan.directObjectReplacements.get(original),
      plan.runtimeAlias,
    );
    if (optimized !== undefined) {
      return optimized;
    }
    return lowerLocationPointerOperation(
      source,
      factory,
      operation,
      updated,
      plan,
      finalNodes,
    );
  }

  const memory = plan.memory.rewrites.get(original);
  if (memory !== undefined) {
    consumed.memory.add(original);
    return rewriteMemoryNode(factory, memory, updated, plan.runtimeAlias);
  }

  const rawPointerOperation = plan.rawPointerOperations.get(original);
  if (rawPointerOperation !== undefined) {
    consumed.rawPointerOperations.add(original);
    return lowerRawPointerOperation(
      factory,
      rawPointerOperation,
      updated,
      plan.runtimeAlias,
    );
  }

  if (plan.pointerTypes.has(original)) {
    consumed.pointerTypes.add(original);
    const optimized = lowerOptimizedPointerType(
      factory,
      updated,
      pointerFlowRepresentation(plan, original),
    );
    if (optimized !== undefined) {
      return optimized;
    }
    return lowerLocationPointerType(factory, updated, plan.runtimeAlias);
  }


  if (plan.rawPointerTypes.has(original)) {
    consumed.rawPointerTypes.add(original);
    return lowerRawPointerType(factory, updated, plan.runtimeAlias);
  }

  const stabilization = plan.inferenceStabilizations.get(original);
  if (stabilization !== undefined) {
    consumed.inferenceStabilizations.add(original);
    return applyPointerInferenceStabilization(
      factory,
      original,
      updated,
      stabilization,
      finalNodes,
    );
  }

  let structuralResult = updated;
  const directObjectReplacement = plan.directObjectReplacements.get(original);
  if (
    directObjectReplacement !== undefined &&
    directObjectReplacement.classDeclaration === original
  ) {
    consumed.directObjectReplacements.add(original);
    structuralResult = appendDirectObjectReplacementMethod(
      factory,
      structuralResult,
      directObjectReplacement,
    );
  }
  if (
    factory.ast.is.IsSourceFile(original) ||
    factory.ast.is.IsBlock(original) ||
    factory.ast.is.IsModuleBlock(original) ||
    factory.ast.is.IsCaseClause(original) ||
    factory.ast.is.IsDefaultClause(original)
  ) {
    structuralResult = rewriteLocationStatementOwner(
      source,
      factory,
      original,
      structuralResult,
      plan,
      finalNodes,
      (binding) => consumed.locationBindings.add(binding.declaration),
    );
  } else {
    const bodyBindings = plan.prologueBindingsByBody.get(original);
    if (bodyBindings !== undefined) {
      structuralResult = wrapExpressionLocationBody(
        factory,
        structuralResult,
        bodyBindings,
        plan.runtimeAlias,
        (binding) => consumed.locationBindings.add(binding.declaration),
      );
    }
  }

  if (factory.ast.is.IsSourceFile(structuralResult)) {
    const sourceFile = factory.ast.as.AsSourceFile(structuralResult);
    if (sourceFile === undefined) {
      throw new PointerLoweringError(
        "source-file predicate did not yield a source-file receiver",
      );
    }
    const withRuntimeNode = pointerLoweringPlanUsesRuntime(plan)
      ? prependRuntimeImport(
          factory,
          sourceFile,
          plan.runtimeAlias,
          plan.usesRuntimeValue,
        )
      : sourceFile.node;
    const withRuntime = factory.ast.as.AsSourceFile(withRuntimeNode);
    if (withRuntime === undefined) {
      throw new PointerLoweringError(
        "pointer lowering lost its source-file receiver",
      );
    }
    return insertPointerSourceFileArtifacts(
      factory,
      insertReferenceMemoryOwners(factory, withRuntime, plan.memory.references, plan.runtimeAlias, finalNodes),
      plan,
      consumed,
    ).node;
  }
  return structuralResult;
}

function assertCompleteConsumption(
  plan: PointerLoweringPlan,
  consumed: ConsumptionState,
): void {
  assertCount("pointer operations", consumed.operations, plan.operations.size);
  assertCount("memory operations and descriptors", consumed.memory, plan.memory.rewrites.size);
  assertCount("pointer types", consumed.pointerTypes, plan.pointerTypes.size);
  assertCount(
    "raw-pointer operations",
    consumed.rawPointerOperations,
    plan.rawPointerOperations.size,
  );
  assertCanonicalPointerKeyMapConsumption(
    plan.flowPlan?.pointerKeyMapsFor(plan.sourceFile) ?? [],
    consumed.pointerKeyMaps,
  );
  assertCount(
    "raw-pointer types",
    consumed.rawPointerTypes,
    plan.rawPointerTypes.size,
  );
  const parameterCount = [...plan.prologueBindingsByBody.values()].reduce(
    (count, bindings) => count + bindings.filter(
      (binding) => binding.kind === "parameter",
    ).length,
    0,
  );
  assertCount(
    "location bindings",
    consumed.locationBindings,
    plan.localBindings.size + parameterCount,
  );
  assertCount(
    "removable marker declarations",
    consumed.removableMarkerDeclarations,
    plan.removableMarkerDeclarations.size,
  );
  assertCount(
    "pointer inference stabilizations",
    consumed.inferenceStabilizations,
    plan.inferenceStabilizations.size,
  );
  assertCount(
    "direct-object replacements",
    consumed.directObjectReplacements,
    plan.flowPlan?.directObjectReplacementsFor(plan.sourceFile).length ?? 0,
  );
  if (
    consumed.projectedPropertyLocationClassInserted !==
      (plan.projectedPropertyLocationClassName !== undefined)
  ) {
    throw new PointerLoweringError(
      "projected-property class insertion was not consumed exactly once",
    );
  }
  if (
    consumed.rootLocationClassInserted !==
      (plan.rootLocationClassName !== undefined)
  ) {
    throw new PointerLoweringError(
      "root-location class insertion did not match its exact allocation plan",
    );
  }
}

function assertCount(
  subject: string,
  consumed: ReadonlySet<Node>,
  expected: number,
): void {
  if (consumed.size !== expected) {
    throw new PointerLoweringError(
      `consumed ${consumed.size} ${subject}, expected ${expected}`,
    );
  }
}
