import { checkProject, formatDiagnostics } from "@tsoniclang/tsts";
import type {
  CheckedSourceProgram,
  Project,
} from "@tsoniclang/tsts";
import type {
  TargetPack,
  TargetSelection,
  TargetSourceCompilerContributions,
  TargetSourcePackageGraph,
  TargetSurfaceImplementation,
  TsonicProjectConfig,
} from "@tsonic/target-api";
import type {
  TargetCapabilityImplementation,
} from "@tsonic/target-api/provider";
import {
  createTargetSourceCompilerComposition,
  getTargetRequiredProviderModules,
} from "./target/extensions.js";

export interface CheckTargetSourceOptions {
  readonly programOptions: Project;
  readonly sourcePackages: TargetSourcePackageGraph;
  readonly project: TsonicProjectConfig;
  readonly projectDirectory: string;
  readonly target: TargetSelection;
  readonly targetPack: TargetPack;
  readonly selectedCapabilities: readonly TargetCapabilityImplementation[];
  readonly selectedSurfaces: readonly TargetSurfaceImplementation[];
  readonly targetContributions: TargetSourceCompilerContributions;
}

export interface CheckedTargetSource {
  readonly source: CheckedSourceProgram;
  readonly sourcePackages: TargetSourcePackageGraph;
}

export function checkTargetSource(
  options: CheckTargetSourceOptions,
): CheckedTargetSource {
  const composition = createTargetSourceCompilerComposition({
    project: options.project,
    projectDirectory: options.projectDirectory,
    target: options.target,
    targetPack: options.targetPack,
    selectedCapabilities: options.selectedCapabilities,
    selectedSurfaces: options.selectedSurfaces,
    targetContributions: options.targetContributions,
  });
  const compilation = checkProject({
    ...options.programOptions,
    extensions: composition.extensions,
    requiredProviderModules: getTargetRequiredProviderModules(
      options.target,
      options.targetPack.provider,
      options.selectedCapabilities,
    ),
  });
  if (compilation.kind === "invalid-config") {
    throw new Error(formatDiagnostics(compilation.diagnostics, options.programOptions.currentDirectory));
  }
  return Object.freeze({
    source: compilation.program,
    sourcePackages: options.sourcePackages,
  });
}
