import type { AstReader, Node } from "@tsoniclang/tsts";

import { pruneEmptyModuleBindingContainer } from "./prune-empty.js";

export function finalizeModuleBindingRewrite(
  ast: AstReader,
  original: Node,
  updated: Node,
  removeBinding: boolean,
): Node | undefined {
  return removeBinding
    ? undefined
    : pruneEmptyModuleBindingContainer(ast, original, updated);
}
