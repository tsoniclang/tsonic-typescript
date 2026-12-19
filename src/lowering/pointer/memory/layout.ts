import type { SourcePrimitiveFact } from "@tsoniclang/tsts";
import { sourcePrimitiveFactKey } from "@tsoniclang/tsts";
import type { TargetSourceProgram } from "@tsonic/target-api/source";
import type { TsonicMemoryLayoutFact } from "@tsonic/source-core/facts";
import { PointerLoweringError } from "../diagnostic.js";

export interface ScalarMemoryLayout {
  readonly kind: "scalar";
  readonly fact: TsonicMemoryLayoutFact;
  readonly runtimeFactory: keyof typeof import("@tsonic/typescript-runtime");
}

export interface IdentityMemoryLayout {
  readonly kind: "identity";
  readonly fact: TsonicMemoryLayoutFact;
  readonly domain: "number" | "bigint" | "zero";
}

export function leafMemoryLayout(source: TargetSourceProgram, fact: TsonicMemoryLayoutFact): ScalarMemoryLayout | IdentityMemoryLayout {
  if (fact.kind !== "value") {
    throw new PointerLoweringError("an array layout cannot select a scalar or identity memory codec");
  }
  const semantics = source.semantics.forNode(fact.call);
  if (semantics.types.isBooleanLike(fact.sourceType)) {
    if (fact.fields.length !== 0 || fact.byteSize !== 1) {
      throw new PointerLoweringError("boolean memory layout requires exactly one byte and no fields");
    }
    return Object.freeze({ kind: "scalar", fact, runtimeFactory: "booleanLayout" });
  }
  const subjects = fact.explicitTypeNode === undefined
    ? semantics.facts.typeSubjects(fact.sourceType)
    : semantics.facts.authoredTypeSubjects(fact.explicitTypeNode);
  const primitives: SourcePrimitiveFact[] = [];
  for (const subject of subjects) {
    const primitive = source.sourceFacts.getFact(subject, sourcePrimitiveFactKey);
    if (primitive !== undefined) primitives.push(primitive);
  }
  const primitive = primitives[0];
  if (primitive === undefined && fact.fields.length === 0) {
    const domain = fact.byteSize === 0 ? "zero" :
      semantics.types.isNumberLike(fact.sourceType) ? "number" :
      semantics.types.isBigIntLike(fact.sourceType) ? "bigint" : undefined;
    if (domain !== undefined) return Object.freeze({ kind: "identity", fact, domain });
  }
  if (primitive === undefined || primitives.some((candidate) =>
    candidate.kind !== primitive.kind || candidate.runtimeBase !== primitive.runtimeBase ||
    candidate.width !== primitive.width || candidate.signed !== primitive.signed)) {
    throw new PointerLoweringError("memory layout requires one exact finalized scalar domain; aggregate or erased domains are not executable managed memory");
  }
  const selected = scalarCodec(primitive);
  if (selected === undefined || fact.fields.length !== 0 ||
    !(primitive.runtimeBase === "number" ? semantics.types.isNumberLike(fact.sourceType) : semantics.types.isBigIntLike(fact.sourceType)) ||
    primitive.width !== selected.bytes * 8 ||
    fact.byteSize !== selected.bytes) {
    throw new PointerLoweringError("memory layout does not match an exact supported scalar storage codec");
  }
  return Object.freeze({ kind: "scalar", fact, runtimeFactory: selected.factory });
}

function scalarCodec(primitive: SourcePrimitiveFact): { readonly bytes: number; readonly factory: keyof typeof import("@tsonic/typescript-runtime") } | undefined {
  if (primitive.runtimeBase === "number") {
    switch (primitive.kind) {
      case "float32": return { bytes: 4, factory: "float32Layout" };
      case "float64": return { bytes: 8, factory: "float64Layout" };
      case "int8": return { bytes: 1, factory: "int8Layout" };
      case "uint8": return { bytes: 1, factory: "uint8Layout" };
      case "int16": return { bytes: 2, factory: "int16Layout" };
      case "uint16": return { bytes: 2, factory: "uint16Layout" };
      case "int32": return { bytes: 4, factory: "int32Layout" };
      case "uint32": return { bytes: 4, factory: "uint32Layout" };
    }
  }
  if (primitive.runtimeBase === "bigint") {
    switch (primitive.kind) {
      case "int64": return { bytes: 8, factory: "int64Layout" };
      case "uint64": return { bytes: 8, factory: "uint64Layout" };
    }
  }
  return undefined;
}
