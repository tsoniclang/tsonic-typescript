import type { SourceFile, TargetAst, TargetAstEncodingLimits } from "@tsoniclang/tsts";
import { defaultTargetAstEncodingLimits } from "@tsoniclang/tsts";

import { printerProtocolLimits } from "./protocol-budget.js";

export const targetAstEncodingLimits: TargetAstEncodingLimits = Object.freeze({
  ...defaultTargetAstEncodingLimits,
  maximumNodeRows: 4_194_304,
  maximumStringCount: 2_097_152,
  maximumEncodedBytes: printerProtocolLimits.maximumFrameBytes,
});

export function encodeTargetSourceFile(syntax: TargetAst, sourceFile: SourceFile): Uint8Array {
  return syntax.encode(sourceFile, targetAstEncodingLimits);
}
