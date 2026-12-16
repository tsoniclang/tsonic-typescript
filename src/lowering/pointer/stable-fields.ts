import type { Node } from "@tsonic/tsts";
import {
  AsPropertySignatureDeclaration,
  IsPropertySignatureDeclaration,
  IsTypeLiteralNode,
} from "@tsonic/tsts/target-ast";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

import type { SourceIdentityResolver } from "../occurrence.js";
import { stableFieldKey, type StableField } from "../profile.js";
import { unwrittenConstStatement, type TargetProgramIndex } from "../program-index.js";
import { PointerLoweringError } from "./diagnostic.js";
import type { PointerFlowCensusResult } from "./flow-census.js";
import type { PointerPlanningLedger } from "./planning-ledger.js";

interface FieldSelection {
  readonly expected: number;
  declaration?: Node;
  count: number;
}

function fieldOwner(
  source: TargetSourceProgram,
  program: TargetProgramIndex,
  field: Node,
): Node | undefined {
  const owner = source.ast.parent(field);
  if (owner === undefined) return undefined;
  if (source.ast.is.IsPropertyDeclaration(field)) {
    return source.ast.is.IsClassDeclaration(owner) &&
      source.ast.is.IsSourceFile(source.ast.parent(owner)) ? owner : undefined;
  }
  if (!IsPropertySignatureDeclaration(field) || !IsTypeLiteralNode(owner)) return undefined;
  const signature = AsPropertySignatureDeclaration(field);
  const binding = source.ast.parent(owner);
  if (signature?.Type === undefined || signature.PostfixToken !== undefined ||
      binding === undefined || !source.ast.is.IsVariableDeclaration(binding)) return undefined;
  const record = source.ast.as.AsVariableDeclaration(binding);
  if (record?.Type !== owner || record.Initializer === undefined) return undefined;
  const statement = unwrittenConstStatement(source, program, binding);
  return statement !== undefined && source.ast.is.IsSourceFile(source.ast.parent(statement))
    ? binding : undefined;
}

export function planStableFields(
  source: TargetSourceProgram,
  program: TargetProgramIndex,
  identityFor: SourceIdentityResolver,
  census: PointerFlowCensusResult,
  fields: readonly StableField[],
  ledger: PointerPlanningLedger,
  isOrdinaryLocation: (call: Node) => boolean,
): ReadonlySet<Node> {
  const addresses = new Set<Node>();
  if (fields.length === 0) return addresses;
  const claims = new Map<string, FieldSelection>();
  for (const field of fields) {
    ledger.record("projection");
    const key = stableFieldKey(field.document, field.owner, field.field, field.addressDocument);
    claims.set(key, { expected: field.addresses, count: 0 });
  }
  for (const { fact } of census.facts.operationEntries) {
    ledger.record("projection");
    if (fact.operation !== "address-of") continue;
    const storage = fact.storageExpression;
    if (!source.ast.is.IsPropertyAccessExpression(storage)) continue;
    const name = source.ast.as.AsPropertyAccessExpression(storage)?.name;
    const member = source.navigation.sourceReferenceFor(name)?.declaration;
    if (member === undefined) continue;
    const owner = fieldOwner(source, program, member);
    if (owner === undefined) continue;
    const fieldName = source.ast.name(member);
    const ownerName = source.ast.name(owner);
    if (fieldName === undefined || ownerName === undefined ||
        !source.ast.is.IsIdentifier(fieldName) || !source.ast.is.IsIdentifier(ownerName)) continue;
    const occurrence = source.documents.occurrenceFor(member);
    if (occurrence.kind !== "authored" || !source.navigation.isProjectDeclaration(member)) continue;
    const producer = source.documents.occurrenceFor(fact.call);
    if (producer.kind !== "authored") continue;
    const key = stableFieldKey(
      identityFor(occurrence.document.sourceFile),
      source.ast.text(ownerName),
      source.ast.text(fieldName),
      identityFor(producer.document.sourceFile),
    );
    const claim = claims.get(key);
    if (claim === undefined) continue;
    if (claim.declaration !== undefined && claim.declaration !== member) {
      throw new PointerLoweringError(`Ambiguous stable field ${key}`);
    }
    if (program.hasBindingWrite(member)) {
      throw new PointerLoweringError(`Stable field ${key} has a binding write`);
    }
    if (source.ast.hasModifierKind(member, "static") || !isOrdinaryLocation(fact.call)) {
      throw new PointerLoweringError(`Stable field ${key} requires an ordinary instance location`);
    }
    claim.declaration = member;
    claim.count++;
    addresses.add(fact.call);
  }
  for (const component of census.components) {
    ledger.record("projection");
    const selected = component.producers.some((fact) => {
      ledger.record("projection");
      return addresses.has(fact.call);
    });
    if (!selected) continue;
    for (const call of component.operations) {
      ledger.record("projection");
      if (census.facts.operationFor(call)?.operation === "store") {
        throw new PointerLoweringError("A stable field cannot participate in a pointer store");
      }
    }
  }
  const invalid: string[] = [];
  for (const [key, claim] of claims) {
    ledger.record("projection");
    if (claim.count !== claim.expected) {
      invalid.push(`${key}: expected ${claim.expected}, found ${claim.count}`);
    }
  }
  if (invalid.length !== 0) {
    throw new PointerLoweringError(`Stable address census mismatch: ${invalid.join("; ")}`);
  }
  return addresses;
}
