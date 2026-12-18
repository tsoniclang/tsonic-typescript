import { replaceStatements, type FileSyntax } from "../file-statements.js";
import type { Node, TargetFactory } from "@tsoniclang/tsts";
import { KindTypeKeyword, KindUnknown } from "@tsoniclang/tsts";

import type { GeneratedBindingName } from "../generated-names.js";
import { typeScriptRuntimeModule } from "../../runtime/package-contract.js";
import { PointerLoweringError } from "./diagnostic.js";

export function prependRuntimeImport(
  factory: TargetFactory,
  sourceFile: FileSyntax,
  runtimeAlias: GeneratedBindingName,
  usesRuntimeValue: boolean,
): Node {
  const namespace = factory.createNamespaceImport(
    factory.createIdentifier(runtimeAlias.text),
  );
  const importClause = factory.createImportClause(
    usesRuntimeValue ? KindUnknown : KindTypeKeyword,
    undefined,
    namespace,
  );
  const declaration = factory.createImportDeclaration(
    undefined,
    importClause,
    factory.createStringLiteral(typeScriptRuntimeModule, 0),
    undefined,
  );
  const statements = [
    requiredRuntimeNode(declaration, "runtime import declaration"),
    ...(sourceFile.Statements?.Nodes ?? []),
  ];
  return replaceStatements(factory, sourceFile, statements).node;
}

export function runtimeType(
  factory: TargetFactory,
  runtimeAlias: GeneratedBindingName,
  name: string,
  typeArguments: readonly Node[],
): Node {
  const qualifiedName = factory.createQualifiedName(
    factory.createIdentifier(runtimeAlias.text),
    factory.createIdentifier(name),
  );
  return requiredRuntimeNode(
    factory.createTypeReferenceNode(
      qualifiedName,
      factory.createNodeList([...typeArguments]),
    ),
    `runtime type ${name}`,
  );
}

export function runtimeCall(
  factory: TargetFactory,
  runtimeAlias: GeneratedBindingName,
  name: string,
  typeArguments: readonly Node[],
  arguments_: readonly Node[],
): Node {
  const target = factory.createPropertyAccessExpression(
    factory.createIdentifier(runtimeAlias.text),
    undefined,
    factory.createIdentifier(name),
    0,
  );
  return requiredRuntimeNode(
    factory.createCallExpression(
      target,
      undefined,
      typeArguments.length === 0
        ? undefined
        : factory.createNodeList([...typeArguments]),
      factory.createNodeList([...arguments_]),
      0,
    ),
    `runtime call ${name}`,
  );
}

export function locationValue(
  factory: TargetFactory,
  expression: Node,
  exactLocationType?: Node,
): Node {
  const receiver = exactLocationType === undefined
    ? expression
    : requiredRuntimeNode(
      factory.createAsExpression(expression, exactLocationType),
      "exact location assertion",
    );
  return requiredRuntimeNode(
    factory.createPropertyAccessExpression(
      receiver,
      undefined,
      factory.createIdentifier("value"),
      0,
    ),
    "location value access",
  );
}

export function requiredRuntimeNode(
  node: Node | undefined,
  subject: string,
): Node {
  if (node === undefined) {
    throw new PointerLoweringError(`${subject} was not created`);
  }
  return node;
}
