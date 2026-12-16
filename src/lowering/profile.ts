export type TypeScriptPointerFlowProfile = "location" | "closed-direct";
export type TypeScriptScalarProjectionProfile = "preserve" | "closed-direct";
export type TypeScriptRepresentationProjectionProfile =
  | "preserve"
  | "closed-direct";

export interface StableField {
  readonly document: string;
  readonly owner: string;
  readonly field: string;
  readonly addressDocument: string;
  readonly addresses: number;
}

export interface StableStaticCalls {
  readonly document: string;
  readonly owner: string;
  readonly calls: number;
}

export interface TypeScriptOptimizationProfileInput {
  readonly stableStaticCalls?: readonly StableStaticCalls[];
  readonly stableFields?: readonly StableField[];
  readonly pointerFlows: TypeScriptPointerFlowProfile;
  readonly scalarProjections: TypeScriptScalarProjectionProfile;
  readonly representationProjections: TypeScriptRepresentationProjectionProfile;
}

export interface TypeScriptOptimizationProfile
  extends TypeScriptOptimizationProfileInput {
  readonly stableFields: readonly StableField[];
  readonly stableStaticCalls: readonly StableStaticCalls[];
  readonly identity: string;
}

const profileCache = new Map<string, TypeScriptOptimizationProfile>();
const canonicalProfile = createTypeScriptOptimizationProfile({
  pointerFlows: "location",
  scalarProjections: "preserve",
  representationProjections: "preserve",
});

export function canonicalTypeScriptOptimizationProfile(): TypeScriptOptimizationProfile {
  return canonicalProfile;
}

export function createTypeScriptOptimizationProfile(
  input: TypeScriptOptimizationProfileInput,
): TypeScriptOptimizationProfile {
  assertChoice(input.pointerFlows, "pointerFlows", "location");
  assertChoice(input.scalarProjections, "scalarProjections", "preserve");
  assertChoice(
    input.representationProjections,
    "representationProjections",
    "preserve",
  );
  const stableFields = sealStableFields(input.stableFields ?? []);
  const stableStaticCalls = sealStaticCalls(input.stableStaticCalls ?? []);
  if (stableStaticCalls.length > 0 && input.representationProjections !== "closed-direct") {
    throw new Error("Stable static calls require closed-direct representation planning");
  }
  if (stableFields.length > 0 && input.pointerFlows !== "closed-direct") {
    throw new Error("Stable fields require closed-direct pointer planning");
  }
  const identity = [
    "typescript-optimization-v8",
    `pointer=${input.pointerFlows}`,
    `scalar=${input.scalarProjections}`,
    `representations=${input.representationProjections}`,
    `stable=${JSON.stringify(stableFields)}`,
    `static=${JSON.stringify(stableStaticCalls)}`,
  ].join("/");
  const cached = profileCache.get(identity);
  if (cached !== undefined) {
    return cached;
  }
  const profile = Object.freeze({
    identity,
    stableFields,
    stableStaticCalls,
    pointerFlows: input.pointerFlows,
    scalarProjections: input.scalarProjections,
    representationProjections: input.representationProjections,
  });
  profileCache.set(identity, profile);
  return profile;
}

export function stableFieldKey(document: string, owner: string, field: string, addressDocument: string): string {
  return JSON.stringify([document, owner, field, addressDocument]);
}

function sealStableFields(fields: readonly StableField[]): readonly StableField[] {
  let previous = "";
  return Object.freeze(fields.map(({ document, owner, field, addressDocument, addresses }) => {
    if (!document || !owner || !field || !addressDocument ||
        !Number.isSafeInteger(addresses) || addresses <= 0) {
      throw new Error("Stable fields require qualified declarations and positive address counts");
    }
    const key = stableFieldKey(document, owner, field, addressDocument);
    if (previous >= key) throw new Error("Stable fields must be unique and canonically ordered");
    previous = key;
    return Object.freeze({ document, owner, field, addressDocument, addresses });
  }));
}

function sealStaticCalls(rows: readonly StableStaticCalls[]): readonly StableStaticCalls[] {
  let previous = "";
  return Object.freeze(rows.map(({ document, owner, calls }) => {
    if (!document || !owner || !Number.isSafeInteger(calls) || calls <= 0) {
      throw new Error("Stable static calls require qualified owners and positive call counts");
    }
    const key = JSON.stringify([document, owner]);
    if (previous >= key) throw new Error("Stable static calls must be unique and canonically ordered");
    previous = key;
    return Object.freeze({ document, owner, calls });
  }));
}

function assertChoice<Canonical extends string>(
  value: unknown,
  name: string,
  canonical: Canonical,
): asserts value is Canonical | "closed-direct" {
  if (value !== canonical && value !== "closed-direct") {
    throw new Error(
      `TypeScript target optimization '${name}' must be '${canonical}' or 'closed-direct'`,
    );
  }
}
