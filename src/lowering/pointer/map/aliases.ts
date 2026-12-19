import type { Node } from "@tsoniclang/tsts";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

export function exactStorageAliasTypeNodes(
  source: TargetSourceProgram,
  classDeclaration: Node,
  storageParameter: Node,
): readonly Node[] | undefined {
  const typeNodes: Node[] = [];
  const visit = (node: Node): void => {
    if (source.ast.is.IsVariableDeclaration(node)) {
      const declaration = source.ast.as.AsVariableDeclaration(node);
      const initializer = declaration?.Initializer;
      const access = initializer === undefined
        ? undefined
        : source.ast.as.AsPropertyAccessExpression(initializer);
      const referenced = access === undefined
        ? undefined
        : source.navigation.sourceReferenceFor(access.name)?.declaration;
      if (referenced === storageParameter && declaration?.Type !== undefined) {
        typeNodes.push(declaration.Type);
      }
    }
    source.ast.forEachChild(node, (child) => {
      if (child !== undefined) {
        visit(child);
      }
    });
  };
  visit(classDeclaration);
  return typeNodes.length === 2 ? Object.freeze(typeNodes) : undefined;
}
