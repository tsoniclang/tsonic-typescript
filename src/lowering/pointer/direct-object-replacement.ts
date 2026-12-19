import type { Node, SourceFile } from "@tsoniclang/tsts";
import type { TargetSourceProgram } from "@tsonic/target-api/source";

import type { TargetProgramIndex } from "../program-index.js";
import type {
  GeneratedBindingName,
  ProgramGeneratedNames,
} from "../generated-names.js";

export interface DirectObjectReplacementField {
  readonly declaration: Node;
  readonly name: string;
}

export interface DirectObjectReplacement {
  readonly classDeclaration: Node;
  readonly sourceFile: SourceFile;
  readonly className: string;
  readonly typeParameterNames: readonly string[];
  readonly methodName: GeneratedBindingName;
  readonly fields: readonly DirectObjectReplacementField[];
  readonly storeCalls: readonly Node[];
}

export function planDirectObjectReplacement(
  source: TargetSourceProgram,
  program: TargetProgramIndex,
  generatedNames: ProgramGeneratedNames,
  classDeclaration: Node,
  storeCalls: readonly Node[],
): DirectObjectReplacement | undefined {
  const classNode = source.ast.as.AsClassDeclaration(classDeclaration);
  const sourceFile = source.ast.getSourceFile(classDeclaration);
  if (
    classNode?.name === undefined ||
    !source.ast.is.IsIdentifier(classNode.name) ||
    sourceFile === undefined ||
    source.ast.isDeclarationFile(sourceFile) ||
    storeCalls.length === 0 ||
    classIsHeritageTarget(source, classDeclaration)
  ) {
    return undefined;
  }
  const fields = directConstructorFields(source, program, classDeclaration);
  if (fields === undefined) {
    return undefined;
  }
  const members = source.ast.members(classDeclaration);
  const typeParameterNames = classTypeParameterNames(source, classNode.TypeParameters?.Nodes);
  if (typeParameterNames === undefined) {
    return undefined;
  }
  for (const member of members) {
    if (member === undefined || source.ast.is.IsConstructorDeclaration(member)) {
      continue;
    }
    const name = source.ast.name(member);
    if (name === undefined || !source.ast.is.IsIdentifier(name)) {
      return undefined;
    }
  }
  return Object.freeze({
    classDeclaration,
    sourceFile,
    className: source.ast.text(classNode.name),
    typeParameterNames,
    methodName: generatedNames.forClass(classDeclaration).reserve(
      "$tsonicReplace",
    ),
    fields,
    storeCalls: Object.freeze([...storeCalls]),
  });
}

export function directConstructorFields(
  source: TargetSourceProgram,
  program: TargetProgramIndex,
  classDeclaration: Node,
): readonly DirectObjectReplacementField[] | undefined {
  if (
    source.ast.extendsHeritageElements(classDeclaration).length !== 0 ||
    source.ast.hasModifierKind(classDeclaration, "abstract") ||
    source.ast.hasModifierKind(classDeclaration, "ambient") ||
    hasDecorator(source, classDeclaration) ||
    program.hasBindingWrite(classDeclaration)
  ) {
    return undefined;
  }
  const members = source.ast.members(classDeclaration);
  const constructors = members.filter((member) =>
    member !== undefined && source.ast.is.IsConstructorDeclaration(member)
  );
  const constructorDeclaration = constructors.length === 1
    ? constructors[0]
    : undefined;
  if (constructorDeclaration === undefined) return undefined;
  const body = source.ast.body(constructorDeclaration);
  if (
    body === undefined ||
    !source.ast.is.IsBlock(body) ||
    source.ast.statements(body).length !== 0
  ) {
    return undefined;
  }
  const fields = replacementFields(source, constructorDeclaration);
  if (fields === undefined || !classMembersAreReplaceable(source, program, members)) {
    return undefined;
  }
  return fields;
}

function replacementFields(
  source: TargetSourceProgram,
  constructorDeclaration: Node,
): readonly DirectObjectReplacementField[] | undefined {
  const fields: DirectObjectReplacementField[] = [];
  for (const declaration of source.ast.parameters(constructorDeclaration)) {
    if (declaration === undefined) return undefined;
    const parameter = source.ast.as.AsParameterDeclaration(declaration);
    if (
      parameter === undefined ||
      !source.ast.is.IsIdentifier(parameter.name) ||
      parameter.Type === undefined ||
      parameter.Initializer !== undefined ||
      parameter.DotDotDotToken !== undefined ||
      parameter.QuestionToken !== undefined ||
      !source.ast.hasModifierKind(declaration, "public") ||
      source.ast.hasModifierKind(declaration, "private") ||
      source.ast.hasModifierKind(declaration, "protected") ||
      source.ast.hasModifierKind(declaration, "readonly") ||
      hasDecorator(source, declaration)
    ) {
      return undefined;
    }
    fields.push(Object.freeze({
      declaration,
      name: source.ast.text(parameter.name),
    }));
  }
  return Object.freeze(fields);
}

function classMembersAreReplaceable(
  source: TargetSourceProgram,
  program: TargetProgramIndex,
  members: readonly (Node | undefined)[],
): boolean {
  for (const member of members) {
    if (member === undefined || hasDecorator(source, member)) {
      return false;
    }
    if (source.ast.is.IsConstructorDeclaration(member)) {
      continue;
    }
    if (source.ast.is.IsClassStaticBlockDeclaration(member)) {
      return false;
    }
    if (source.ast.is.IsPropertyDeclaration(member)) {
      const property = source.ast.as.AsPropertyDeclaration(member);
      if (property === undefined || !source.ast.hasModifierKind(member, "readonly")) {
        return false;
      }
      if (property.Initializer === undefined) {
        if (!source.ast.hasModifierKind(member, "ambient")) return false;
        continue;
      }
      if (
        !source.ast.hasModifierKind(member, "static") ||
        !source.ast.is.IsIdentifier(property.name) ||
        !source.ast.is.IsIdentifier(property.Initializer) ||
        program.hasBindingWrite(member)
      ) return false;
      const selected = source.navigation.sourceReferenceFor(property.Initializer);
      if (
        selected === undefined || !selected.project ||
        !source.ast.is.IsFunctionDeclaration(selected.declaration) ||
        source.ast.body(selected.declaration) === undefined ||
        program.hasBindingWrite(selected.declaration)
      ) return false;
      continue;
    }
    if (
      source.ast.is.IsGetAccessorDeclaration(member) ||
      source.ast.is.IsSetAccessorDeclaration(member) ||
      !source.ast.is.IsMethodDeclaration(member)
    ) {
      return false;
    }
  }
  return true;
}

function classTypeParameterNames(
  source: TargetSourceProgram,
  typeParameters: readonly (Node | undefined)[] | undefined,
): readonly string[] | undefined {
  const names: string[] = [];
  for (const parameter of typeParameters ?? []) {
    const name = source.ast.name(parameter);
    if (parameter === undefined || name === undefined || !source.ast.is.IsIdentifier(name)) {
      return undefined;
    }
    names.push(source.ast.text(name));
  }
  return Object.freeze(names);
}

function classIsHeritageTarget(
  source: TargetSourceProgram,
  classDeclaration: Node,
): boolean {
  for (const reference of source.navigation.referencesToDeclaration(
    classDeclaration,
  )) {
    let current: Node | undefined = reference;
    let insideHeritage = false;
    while (current !== undefined && !source.ast.is.IsSourceFile(current)) {
      if (source.ast.kindName(current) === "KindHeritageClause") {
        insideHeritage = true;
      }
      if (
        insideHeritage &&
        (source.ast.is.IsClassDeclaration(current) ||
          source.ast.is.IsClassExpression(current) ||
          source.ast.is.IsInterfaceDeclaration(current))
      ) {
        const heritage = source.navigation.declaredHeritage(current);
        if (heritage.kind !== "resolved") {
          return true;
        }
        if (heritage.edges.some((edge) =>
          edge.target.declaration === classDeclaration
        )) {
          return true;
        }
        break;
      }
      current = source.ast.parent(current);
    }
  }
  return false;
}

function hasDecorator(source: TargetSourceProgram, node: Node): boolean {
  return source.ast.modifiers(node).some((modifier) => source.ast.is.IsDecorator(modifier));
}
