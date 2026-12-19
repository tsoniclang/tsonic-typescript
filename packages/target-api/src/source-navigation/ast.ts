import type { AstReader, ExtensionFactSubject, Node } from "@tsoniclang/tsts";

export function asSourceNode(
  subject: ExtensionFactSubject | undefined,
  ast: Pick<AstReader, "ownsNode">,
): Node | undefined {
  if (subject === undefined) {
    return undefined;
  }
  return ast.ownsNode(subject) ? subject : undefined;
}

export function Node_Expression(ast: AstReader, node: Node | undefined): Node | undefined {
  if (node === undefined) {
    return undefined;
  }
  if (ast.is.IsExpressionStatement(node)) return ast.as.AsExpressionStatement(node)?.Expression;
  if (ast.is.IsReturnStatement(node)) return ast.as.AsReturnStatement(node)?.Expression;
  if (ast.is.IsThrowStatement(node)) return ast.as.AsThrowStatement(node)?.Expression;
  if (ast.is.IsIfStatement(node)) return ast.as.AsIfStatement(node)?.Expression;
  if (ast.is.IsWhileStatement(node)) return ast.as.AsWhileStatement(node)?.Expression;
  if (ast.is.IsDoStatement(node)) return ast.as.AsDoStatement(node)?.Expression;
  if (ast.is.IsForOfStatement(node) || ast.is.IsForInStatement(node)) {
    return ast.as.AsForInOrOfStatement(node)?.Expression;
  }
  if (ast.is.IsPropertyAccessExpression(node)) return ast.as.AsPropertyAccessExpression(node)?.Expression;
  if (ast.is.IsElementAccessExpression(node)) return ast.as.AsElementAccessExpression(node)?.Expression;
  if (ast.is.IsCallExpression(node)) return ast.as.AsCallExpression(node)?.Expression;
  if (ast.is.IsNewExpression(node)) return ast.as.AsNewExpression(node)?.Expression;
  if (ast.is.IsParenthesizedExpression(node)) return ast.as.AsParenthesizedExpression(node)?.Expression;
  if (ast.is.IsAwaitExpression(node)) return ast.as.AsAwaitExpression(node)?.Expression;
  if (ast.is.IsAsExpression(node)) return ast.as.AsAsExpression(node)?.Expression;
  if (ast.is.IsSatisfiesExpression(node)) return ast.as.AsSatisfiesExpression(node)?.Expression;
  if (ast.is.IsNonNullExpression(node)) return ast.as.AsNonNullExpression(node)?.Expression;
  if (ast.is.IsTypeAssertion(node)) return ast.as.AsTypeAssertion(node)?.Expression;
  if (ast.is.IsDeleteExpression(node)) return ast.as.AsDeleteExpression(node)?.Expression;
  if (ast.is.IsVoidExpression(node)) return ast.as.AsVoidExpression(node)?.Expression;
  if (ast.is.IsTypeOfExpression(node)) return ast.as.AsTypeOfExpression(node)?.Expression;
  if (ast.is.IsYieldExpression(node)) return ast.as.AsYieldExpression(node)?.Expression;
  if (ast.is.IsSpreadElement(node)) return ast.as.AsSpreadElement(node)?.Expression;
  if (ast.is.IsExportAssignment(node)) return ast.as.AsExportAssignment(node)?.Expression;
  return undefined;
}

export function Node_Initializer(ast: AstReader, node: Node | undefined): Node | undefined {
  if (node === undefined) {
    return undefined;
  }
  if (ast.is.IsVariableDeclaration(node)) return ast.as.AsVariableDeclaration(node)?.Initializer;
  if (ast.is.IsParameterDeclaration(node)) return ast.as.AsParameterDeclaration(node)?.Initializer;
  if (ast.is.IsPropertyDeclaration(node)) return ast.as.AsPropertyDeclaration(node)?.Initializer;
  if (ast.is.IsBindingElement(node)) return ast.as.AsBindingElement(node)?.Initializer;
  if (ast.is.IsPropertyAssignment(node)) return ast.as.AsPropertyAssignment(node)?.Initializer;
  if (ast.is.IsEnumMember(node)) return ast.as.AsEnumMember(node)?.Initializer;
  return undefined;
}

export function ObjectLiteralProperty_Value(
  ast: AstReader,
  node: Node | undefined,
): Node | undefined {
  if (node === undefined) {
    return undefined;
  }
  if (ast.is.IsPropertyAssignment(node)) {
    return ast.as.AsPropertyAssignment(node)?.Initializer;
  }
  if (!ast.is.IsShorthandPropertyAssignment(node)) {
    return undefined;
  }
  const shorthand = ast.as.AsShorthandPropertyAssignment(node);
  return shorthand?.ObjectAssignmentInitializer === undefined
    ? shorthand?.name
    : undefined;
}

export type ObjectLiteralPropertySourceNameResult =
  | {
      readonly kind: "resolved";
      readonly name: string;
    }
  | {
      readonly kind: "rejected";
      readonly reason:
        | "missing-name"
        | "unsupported-name-kind"
        | "non-finite-numeric-literal";
    };

export function ObjectLiteralProperty_SourceName(
  ast: AstReader,
  node: Node | undefined,
): ObjectLiteralPropertySourceNameResult {
  const name = node === undefined ? undefined : ast.name(node);
  if (name === undefined) {
    return { kind: "rejected", reason: "missing-name" };
  }
  if (ast.is.IsIdentifier(name) || ast.is.IsStringLiteral(name)) {
    return { kind: "resolved", name: ast.text(name) };
  }
  if (!ast.is.IsNumericLiteral(name)) {
    return { kind: "rejected", reason: "unsupported-name-kind" };
  }
  const value = Number(ast.text(name).split("_").join(""));
  return Number.isFinite(value)
    ? { kind: "resolved", name: String(value) }
    : { kind: "rejected", reason: "non-finite-numeric-literal" };
}

export function IterationStatement_Statement(ast: AstReader, node: Node | undefined): Node | undefined {
  if (node === undefined) {
    return undefined;
  }
  if (ast.is.IsForStatement(node)) return ast.as.AsForStatement(node)?.Statement;
  if (ast.is.IsWhileStatement(node)) return ast.as.AsWhileStatement(node)?.Statement;
  if (ast.is.IsDoStatement(node)) return ast.as.AsDoStatement(node)?.Statement;
  if (ast.is.IsForOfStatement(node) || ast.is.IsForInStatement(node)) {
    return ast.as.AsForInOrOfStatement(node)?.Statement;
  }
  return undefined;
}

export function Node_Operand(ast: AstReader, node: Node | undefined): Node | undefined {
  if (node === undefined) {
    return undefined;
  }
  return ast.is.IsPrefixUnaryExpression(node)
    ? ast.as.AsPrefixUnaryExpression(node)?.Operand
    : ast.is.IsPostfixUnaryExpression(node)
      ? ast.as.AsPostfixUnaryExpression(node)?.Operand
      : undefined;
}
