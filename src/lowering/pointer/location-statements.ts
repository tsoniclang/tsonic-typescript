import { replaceStatements } from "../file-statements.js";
import type { AstReader, Node, TargetFactory } from "@tsoniclang/tsts";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

import type { FinalNodeLookup } from "../final-nodes.js";
import type { GeneratedBindingName } from "../generated-names.js";

import { createBoundLocationStatement } from "./bound-location-ast.js";
import { PointerLoweringError } from "./diagnostic.js";
import type {
  LocalLocationBinding,
  LocationBinding,
  PointerLoweringPlan,
} from "./plan.js";

export function rewriteLocationStatementOwner(
  source: TargetSourceProgram,
  factory: TargetFactory,
  original: Node,
  updated: Node,
  plan: PointerLoweringPlan,
  finalNodes: FinalNodeLookup,
  consume: (binding: LocationBinding) => void,
): Node {
  const statements: Node[] = [];
  for (const originalStatement of source.ast.statements(original)) {
    if (originalStatement === undefined) {
      throw new PointerLoweringError(
        "statement-list owner contains an absent source statement",
      );
    }
    const updatedStatement = finalNodes.forOriginal(originalStatement);
    const bindings = plan.localBindingsByStatement.get(originalStatement);
    if (bindings === undefined) {
      if (updatedStatement !== undefined) {
        statements.push(updatedStatement);
      }
      continue;
    }
    if (updatedStatement === undefined) {
      throw new PointerLoweringError(
        "addressed variable statement was removed before location insertion",
      );
    }
    statements.push(...expandVariableStatement(
      factory,
      originalStatement,
      updatedStatement,
      bindings,
      plan.runtimeAlias,
      finalNodes,
      consume,
    ));
  }

  const prologueBindings = plan.prologueBindingsByBody.get(original) ?? [];
  if (prologueBindings.length !== 0) {
    const insertionIndex = statementPrologueEnd(factory.ast, statements, factory.ast.is.IsSourceFile(updated));
    const prologue = prologueBindings.map((binding) => {
      consume(binding);
      return createBoundLocationStatement(factory, binding, plan.runtimeAlias);
    });
    statements.splice(insertionIndex, 0, ...prologue);
  }
  return updateStatementOwner(factory, updated, statements);
}

export function wrapExpressionLocationBody(
  factory: TargetFactory,
  expression: Node,
  bindings: readonly LocationBinding[],
  runtimeAlias: GeneratedBindingName,
  consume: (binding: LocationBinding) => void,
): Node {
  const prologue = bindings.map((binding) => {
    consume(binding);
    return createBoundLocationStatement(factory, binding, runtimeAlias);
  });
  return requiredNode(
    factory.createBlock(
      factory.createNodeList([
        ...prologue,
        requiredNode(
          factory.createReturnStatement(expression),
          "expression-body return statement",
        ),
      ]),
      true,
    ),
    "expression body with location companions",
  );
}

function expandVariableStatement(
  factory: TargetFactory,
  original: Node,
  updated: Node,
  bindings: readonly LocalLocationBinding[],
  runtimeAlias: GeneratedBindingName,
  finalNodes: FinalNodeLookup,
  consume: (binding: LocationBinding) => void,
): readonly Node[] {
  const originalStatement = factory.ast.is.IsVariableStatement(original)
    ? factory.ast.as.AsVariableStatement(original)
    : undefined;
  const updatedStatement = factory.ast.is.IsVariableStatement(updated)
    ? factory.ast.as.AsVariableStatement(updated)
    : undefined;
  const originalList = originalStatement?.DeclarationList === undefined
    ? undefined
    : factory.ast.as.AsVariableDeclarationList(originalStatement.DeclarationList);
  const updatedList = updatedStatement?.DeclarationList === undefined
    ? undefined
    : factory.ast.as.AsVariableDeclarationList(updatedStatement.DeclarationList);
  if (
    originalStatement === undefined ||
    updatedStatement === undefined ||
    originalList === undefined ||
    updatedList === undefined
  ) {
    throw new PointerLoweringError(
      "addressed binding lost its variable statement",
    );
  }
  const bindingByDeclaration = new Map(
    bindings.map((binding) => [binding.declaration, binding] as const),
  );
  const statements: Node[] = [];
  for (const originalDeclaration of originalList.Declarations?.Nodes ?? []) {
    if (originalDeclaration === undefined) {
      throw new PointerLoweringError(
        "addressed variable statement contains an absent declaration",
      );
    }
    const updatedDeclaration = finalNodes.forOriginal(originalDeclaration);
    if (
      updatedDeclaration === undefined ||
      !factory.ast.is.IsVariableDeclaration(updatedDeclaration)
    ) {
      throw new PointerLoweringError(
        "addressed variable statement lost an exact declaration",
      );
    }
    const declarationList = requiredNode(
      factory.updateVariableDeclarationList(
        updatedList.node,
        factory.createNodeList([updatedDeclaration]),
        updatedList.Flags,
      ),
      "single source declaration list",
    );
    statements.push(requiredNode(
      factory.updateVariableStatement(
        updatedStatement.node,
        updatedStatement.modifiers,
        declarationList,
      ),
      "single source variable statement",
    ));
    const binding = bindingByDeclaration.get(originalDeclaration);
    if (binding !== undefined) {
      statements.push(
        createBoundLocationStatement(factory, binding, runtimeAlias),
      );
      consume(binding);
    }
  }
  return statements;
}

function updateStatementOwner(
  factory: TargetFactory,
  updated: Node,
  statements: readonly Node[],
): Node {
  const { as, is } = factory.ast;
  const file = as.AsSourceFile(updated);
  if (file) return replaceStatements(factory, file, statements).node;
  const list = factory.createNodeList(statements);
  const block = as.AsBlock(updated);
  if (block) return factory.updateBlock(updated, list, block.MultiLine);
  if (is.IsModuleBlock(updated)) return factory.updateModuleBlock(updated, list);
  if (is.IsDefaultClause(updated)) return factory.updateDefaultClause(updated, list);
  if (is.IsCaseClause(updated)) {
    const expression = requiredNode(as.AsCaseOrDefaultClause(updated)?.Expression, "case expression");
    return factory.updateCaseClause(updated, expression, list);
  }
  throw new PointerLoweringError(
    "location statement owner has an unsupported target AST kind",
  );
}

function statementPrologueEnd(
  ast: AstReader,
  statements: readonly Node[],
  sourceFile: boolean,
): number {
  let index = 0;
  while (index < statements.length) {
    const statement = statements[index];
    if (statement === undefined) {
      break;
    }
    if (sourceFile && ast.is.IsImportDeclaration(statement)) {
      index += 1;
      continue;
    }
    if (!ast.is.IsExpressionStatement(statement)) {
      break;
    }
    const expression = ast.as.AsExpressionStatement(statement)?.Expression;
    if (expression === undefined || !ast.is.IsStringLiteral(expression)) {
      break;
    }
    index += 1;
  }
  return index;
}

function requiredNode(node: Node | undefined, subject: string): Node {
  if (node === undefined) {
    throw new PointerLoweringError(`${subject} was not created`);
  }
  return node;
}
