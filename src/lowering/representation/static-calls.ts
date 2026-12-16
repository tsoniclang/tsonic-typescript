import type { Node, SourceFile } from "@tsonic/tsts";
import {
  AsCallExpression,
  AsSourceFile,
  IsCallExpression,
  IsClassDeclaration,
  IsMethodDeclaration,
  IsSourceFile,
  NewIdentifier,
  NewPropertyAccessExpression,
  NewVariableDeclaration,
  NewVariableDeclarationList,
  NewVariableStatement,
  NodeFactory_NewNodeList,
  NodeFactory_UpdateCallExpression,
  NodeFactory_UpdateSourceFile,
  NodeFlagsConst,
  type NodeFactory,
  type TargetAstRewrite,
} from "@tsonic/tsts/target-ast";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

import type { ProgramGeneratedNames } from "../generated-names.js";
import type { SourceIdentityResolver } from "../occurrence.js";
import type { StableStaticCalls } from "../profile.js";
import type { TargetProgramIndex } from "../program-index.js";
import {
  hasDecorator,
  staticMemberObservesClassReceiver,
  staticPropertyHasInitializer,
} from "./binding-proof.js";
import { directTargetDeclaration } from "./shape.js";

interface MethodBinding {
  readonly owner: string;
  readonly method: string;
  readonly local: string;
}

interface Owner {
  readonly claim: StableStaticCalls;
  readonly methods: Map<Node, MethodBinding>;
  calls: number;
}

export function planStaticCalls(
  source: TargetSourceProgram,
  program: TargetProgramIndex,
  names: ProgramGeneratedNames,
  identityFor: SourceIdentityResolver,
  claims: readonly StableStaticCalls[],
): ReadonlyMap<SourceFile, TargetAstRewrite> {
  const plans = new Map<SourceFile, TargetAstRewrite>();
  if (claims.length === 0) return plans;
  const documents = new Map(program.sourceFiles.map(file => [identityFor(file), file]));
  const selections = new Map<SourceFile, Map<string, StableStaticCalls>>();
  for (const claim of claims) {
    const file = documents.get(claim.document);
    if (file === undefined) throw new Error(`Missing stable static document ${claim.document}`);
    const owners = selections.get(file) ?? new Map<string, StableStaticCalls>();
    owners.set(claim.owner, claim);
    selections.set(file, owners);
  }
  for (const [file, selection] of selections) {
    const owners = new Map<Node, Owner>();
    for (const declaration of file.Statements?.Nodes ?? []) {
      if (declaration === undefined || !IsClassDeclaration(declaration)) continue;
      const name = source.ast.name(declaration);
      if (name === undefined || !source.ast.is.IsIdentifier(name)) continue;
      const claim = selection.get(source.ast.text(name));
      if (claim === undefined) continue;
      requireOrdinaryClass(source, program, declaration, claim);
      owners.set(declaration, { claim, methods: new Map(), calls: 0 });
    }
    if (owners.size !== selection.size) {
      throw new Error(`Missing or ambiguous stable static owner in ${identityFor(file)}`);
    }
    const calls = new Map<Node, MethodBinding>();
    const fileNames = names.forFile(file);
    const retained = new Set<Node>();
    for (const node of program.nodesFor(file)) {
      if (!IsCallExpression(node)) continue;
      const call = AsCallExpression(node);
      if (call?.Expression === undefined || call.QuestionDotToken !== undefined ||
          !source.ast.is.IsPropertyAccessExpression(call.Expression)) continue;
      const access = source.ast.as.AsPropertyAccessExpression(call.Expression);
      if (access?.Expression === undefined || !source.ast.is.IsIdentifier(access.Expression) ||
          access.QuestionDotToken !== undefined) continue;
      const method = directTargetDeclaration(source, call.Expression);
      if (method === undefined || !IsMethodDeclaration(method) || retained.has(method)) continue;
      const parent = source.ast.parent(method);
      const owner = parent === undefined ? undefined : owners.get(parent);
      if (owner === undefined) continue;
      const semantics = source.semantics.forNode(node);
      const selected = semantics.operations.call(node);
      if (selected?.outcome !== "applicable" || selected.sourceSelectedSignatureKind !== "resolved" ||
          selected.optionalChain || semantics.declarations.signatureDeclaration(selected.selectedSignature) !== method ||
          semantics.types.signatureThisParameterInfo(selected.selectedSignature) !== undefined) continue;
      let binding = owner.methods.get(method);
      if (binding === undefined) {
        if (source.ast.hasModifierKind(method, "private") ||
            source.ast.hasModifierKind(method, "protected") ||
            source.ast.as.AsMethodDeclaration(method)?.Body === undefined ||
            staticMemberObservesClassReceiver(source, method)) {
          retained.add(method);
          continue;
        }
        const methodName = source.ast.name(method);
        if (methodName === undefined || !source.ast.is.IsIdentifier(methodName)) continue;
        const member = source.ast.text(methodName);
        const local = fileNames.reserve(`$${owner.claim.owner}$${member}`).text;
        binding = { owner: owner.claim.owner, method: member, local };
        owner.methods.set(method, binding);
      }
      calls.set(node, binding);
      owner.calls++;
    }
    for (const { claim, calls: count } of owners.values()) {
      if (claim.calls !== count) {
        throw new Error(`Stable static calls ${claim.document}:${claim.owner}: expected ${claim.calls}, found ${count}`);
      }
    }
    plans.set(file, rewriteStaticCalls(owners, calls));
  }
  return plans;
}

function requireOrdinaryClass(
  source: TargetSourceProgram,
  program: TargetProgramIndex,
  declaration: Node,
  claim: StableStaticCalls,
): void {
  if (program.hasBindingWrite(declaration) || hasDecorator(source, declaration) ||
      source.ast.extendsHeritageElements(declaration).length !== 0 ||
      source.ast.members(declaration).some(member =>
        member === undefined || hasDecorator(source, member) ||
        source.ast.is.IsClassStaticBlockDeclaration(member) ||
        staticPropertyHasInitializer(source, member) ||
        (source.ast.name(member) !== undefined && source.ast.is.IsComputedPropertyName(source.ast.name(member))) ||
        (source.ast.hasModifierKind(member, "static") && program.hasBindingWrite(member))
      )) {
    throw new Error(`Unstable static owner ${claim.document}:${claim.owner}`);
  }
}

function rewriteStaticCalls(
  owners: ReadonlyMap<Node, Owner>,
  calls: Map<Node, MethodBinding>,
): TargetAstRewrite {
  const insertions = new Map<Node, Owner>();
  return (original, updated, factory) => {
    const binding = calls.get(original);
    if (binding !== undefined) {
      const call = IsCallExpression(updated) ? AsCallExpression(updated) : undefined;
      if (call === undefined || call.Expression !== AsCallExpression(original)?.Expression) {
        throw new Error("Stable static target changed before direct binding");
      }
      calls.delete(original);
      return required(NodeFactory_UpdateCallExpression(
        factory, call, NewIdentifier(factory, binding.local), call.QuestionDotToken,
        call.TypeArguments, call.Arguments, call.Flags,
      ));
    }
    const owner = owners.get(original);
    if (owner !== undefined) insertions.set(updated, owner);
    if (!IsSourceFile(original)) return updated;
    const file = IsSourceFile(updated) ? AsSourceFile(updated) : undefined;
    if (file === undefined || calls.size !== 0 || insertions.size !== owners.size) {
      throw new Error("Incomplete stable static rewrite");
    }
    const statements: (Node | undefined)[] = [];
    for (const statement of file.Statements?.Nodes ?? []) {
      statements.push(statement);
      if (statement === undefined) continue;
      const selected = insertions.get(statement);
      if (selected === undefined) continue;
      insertions.delete(statement);
      const bindings = Array.from(selected.methods.values(), method => alias(factory, method));
      statements.push(required(NewVariableStatement(factory, undefined, NewVariableDeclarationList(
        factory, NodeFactory_NewNodeList(factory, bindings), NodeFlagsConst,
      ))));
    }
    if (insertions.size !== 0) throw new Error("Stable static declaration lost its class");
    return required(NodeFactory_UpdateSourceFile(
      factory, file, NodeFactory_NewNodeList(factory, statements), file.EndOfFileToken,
    ));
  };
}

function alias(factory: NodeFactory, binding: MethodBinding): Node {
  const access = required(NewPropertyAccessExpression(
    factory, NewIdentifier(factory, binding.owner), undefined, NewIdentifier(factory, binding.method), 0,
  ));
  return required(NewVariableDeclaration(
    factory, NewIdentifier(factory, binding.local), undefined, undefined, access,
  ));
}

function required(node: Node | undefined): Node {
  if (node === undefined) throw new Error("Failed to construct a stable static binding");
  return node;
}
