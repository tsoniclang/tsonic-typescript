import { formatDiagnostics } from "@tsoniclang/tsts";
import type { CheckedSourceProgram, Diagnostic, ExtensionDiagnostic, ExtensionEvidence, SourceFile } from "@tsoniclang/tsts";
import type {
  TargetDiagnostic,
  TargetDiagnosticSourceSpan,
} from "@tsonic/target-api/artifacts";
import { isAbsolute, relative } from "node:path";
import { isPathWithinOrEqual } from "./path-relation.js";

export function collectTstsDiagnostics(source: CheckedSourceProgram, currentDirectory: string): readonly TargetDiagnostic[] {
  const tstsDiagnostics: TargetDiagnostic[] = source.diagnostics.map((diagnostic): TargetDiagnostic => ({
    code: "TSTS_DIAGNOSTIC",
    category: tstsDiagnosticCategory(diagnostic),
    message: formatDiagnostics([diagnostic], currentDirectory).trimEnd(),
    source: "tsts",
    sourceSpan: getTstsDiagnosticSourceSpan(source, diagnostic, currentDirectory),
    evidence: [`tsts.code=TS${diagnostic.code}`],
  }));
  return [
    ...tstsDiagnostics,
    ...source.extensionDiagnostics.map((diagnostic): TargetDiagnostic => ({
      code: `TS${diagnostic.numericCode}`,
      category: diagnostic.category,
      message: diagnostic.message,
      source: diagnostic.extensionId,
      sourceSpan: getExtensionDiagnosticSourceSpan(source, diagnostic.nodeOrSpan, currentDirectory),
      evidence: diagnostic.evidence?.map((entry) =>
        entry.details === undefined ? entry.message : `${entry.message}: ${formatDiagnosticEvidenceDetails(entry.details)}`),
    })),
  ];
}

export function finalizeTargetDiagnostics(
  source: CheckedSourceProgram,
  diagnostics: readonly TargetDiagnostic[],
  currentDirectory: string,
): readonly TargetDiagnostic[] {
  return diagnostics.map((diagnostic) => {
    const sourceSpan = diagnostic.sourceSpan ??
      getExtensionDiagnosticSourceSpan(
        source,
        diagnostic.sourceNode,
        currentDirectory,
      );
    const { sourceNode: _sourceNode, ...result } = diagnostic;
    return {
      ...result,
      ...(sourceSpan === undefined ? {} : { sourceSpan }),
    };
  });
}

function tstsDiagnosticCategory(diagnostic: Diagnostic): TargetDiagnostic["category"] {
  if (diagnostic.category === 0) return "warning";
  if (diagnostic.category === 2 || diagnostic.category === 3) return "suggestion";
  return "error";
}

function getTstsDiagnosticSourceSpan(
  source: CheckedSourceProgram,
  diagnostic: Diagnostic,
  currentDirectory: string,
): TargetDiagnosticSourceSpan | undefined {
  const { file, loc } = diagnostic;
  if (!file || !source.containsSourceFile(file)) return undefined;
  return createSourceSpan(source, file, loc.pos, loc.end, currentDirectory);
}

function getExtensionDiagnosticSourceSpan(
  source: CheckedSourceProgram,
  nodeOrSpan: ExtensionDiagnostic["nodeOrSpan"],
  currentDirectory: string,
): TargetDiagnosticSourceSpan | undefined {
  if (nodeOrSpan === undefined) return undefined;
  if ("sourceFile" in nodeOrSpan) {
    const { sourceFile, pos, end } = nodeOrSpan;
    const text = source.ast.getSourceText(sourceFile);
    const start = utf8CursorAt(text, pos);
    const finish = utf8CursorAt(text, end);
    if (!start || !finish) return undefined;
    return createSourceSpan(source, sourceFile, start.index, finish.index, currentDirectory);
  }
  const file = source.ast.getSourceFile(nodeOrSpan);
  const range = source.ast.authoredRange(nodeOrSpan);
  if (!file || range.kind === "synthetic") return undefined;
  return createSourceSpan(source, file, range.start, range.end, currentDirectory);
}

function createSourceSpan(
  source: CheckedSourceProgram,
  sourceFile: SourceFile,
  pos: number,
  end: number,
  currentDirectory: string,
): TargetDiagnosticSourceSpan | undefined {
  const text = source.ast.getSourceText(sourceFile);
  if (!Number.isInteger(pos) || !Number.isInteger(end) || pos < 0 || end < pos) {
    return undefined;
  }
  const start = lineColumnAt(text, pos);
  const finish = lineColumnAt(text, end);
  if (start === undefined || finish === undefined) {
    return undefined;
  }
  return {
    fileName: formatSourceFileName(source.ast.getFileName(sourceFile), currentDirectory),
    line: start.line,
    column: start.column,
    endLine: finish.line,
    endColumn: finish.column,
  };
}

function utf8CursorAt(text: string, position: number): { readonly byteOffset: number; readonly index: number } | undefined {
  let byteOffset = 0;
  let index = 0;
  while (index < text.length && byteOffset < position) {
    const codePoint = text.codePointAt(index);
    if (codePoint === undefined) {
      return undefined;
    }
    const nextByteOffset = byteOffset + utf8ByteLength(codePoint);
    if (nextByteOffset > position) {
      return undefined;
    }
    byteOffset = nextByteOffset;
    index += codePoint > 0xffff ? 2 : 1;
    if (byteOffset === position) {
      return { byteOffset, index };
    }
  }
  return byteOffset === position ? { byteOffset, index } : undefined;
}

function lineColumnAt(text: string, position: number): { readonly line: number; readonly column: number } | undefined {
  if (position > text.length) return undefined;
  let line = 1;
  let lineStart = 0;
  for (let index = 0; index < position; index++) {
    const code = text.charCodeAt(index);
    if (code === 13 && text[index + 1] === "\n" && index + 1 < position) index++;
    if (code === 13 || code === 10 || code === 0x2028 || code === 0x2029) {
      line++;
      lineStart = index + 1;
    }
  }
  return { line, column: position - lineStart + 1 };
}

function utf8ByteLength(codePoint: number): number {
  if (codePoint <= 0x7f) {
    return 1;
  }
  if (codePoint <= 0x7ff) {
    return 2;
  }
  if (codePoint <= 0xffff) {
    return 3;
  }
  return 4;
}

function formatSourceFileName(fileName: string, currentDirectory: string): string {
  if (!isAbsolute(fileName)) {
    return fileName.split("\\").join("/");
  }
  const relativePath = relative(currentDirectory, fileName);
  if (isPathWithinOrEqual(currentDirectory, fileName)) {
    return relativePath.split("\\").join("/");
  }
  return fileName.split("\\").join("/");
}

type Evidence = Exclude<ExtensionEvidence["details"], undefined>;

function formatDiagnosticEvidenceDetails(value: Evidence, depth = 0): string {
  if (typeof value === "string") {
    return JSON.stringify(value.length <= 500 ? value : `${value.slice(0, 500)}...<${value.length - 500} more chars>`);
  }
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const items = isEvidenceList(value);
  if (depth === 6) return items ? "[Array]" : "[Object]";
  const limit = 48;
  if (items) {
    const entries = value.slice(0, limit).map(item => formatDiagnosticEvidenceDetails(item, depth + 1));
    if (value.length > limit) entries.push(`...${value.length - limit} more`);
    return `[${entries.join(",")}]`;
  }
  const fields = Object.entries(value);
  const entries = fields.slice(0, limit).map(([key, item]) =>
    `${JSON.stringify(key)}:${formatDiagnosticEvidenceDetails(item, depth + 1)}`);
  if (fields.length > limit) entries.push(`"...":"${fields.length - limit} more"`);
  return `{${entries.join(",")}}`;
}

function isEvidenceList(value: Evidence): value is readonly Evidence[] {
  return Array.isArray(value);
}
