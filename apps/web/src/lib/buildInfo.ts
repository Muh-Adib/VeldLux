export interface BuildInfo {
  app: 'veldlux';
  version: string;
  sha: string;
  builtAt: string;
}

declare global {
  const __VELDLUX_BUILD_VERSION__: string | undefined;
  const __VELDLUX_BUILD_SHA__: string | undefined;
  const __VELDLUX_BUILD_TIME__: string | undefined;
  interface Window {
    __VELDLUX_BUILD__?: BuildInfo;
  }
}

export function getBuildInfo(
  overrides?: Partial<Pick<BuildInfo, 'version' | 'sha' | 'builtAt'>>,
): BuildInfo {
  const runtimeBuild =
    typeof window !== 'undefined' && window.__VELDLUX_BUILD__ ? window.__VELDLUX_BUILD__ : undefined;
  const injectedVersion =
    typeof __VELDLUX_BUILD_VERSION__ === 'string' && __VELDLUX_BUILD_VERSION__.trim().length > 0
      ? __VELDLUX_BUILD_VERSION__.trim()
      : undefined;
  const injectedSha =
    typeof __VELDLUX_BUILD_SHA__ === 'string' && __VELDLUX_BUILD_SHA__.trim().length > 0
      ? __VELDLUX_BUILD_SHA__.trim()
      : undefined;
  const injectedTime =
    typeof __VELDLUX_BUILD_TIME__ === 'string' && __VELDLUX_BUILD_TIME__.trim().length > 0
      ? __VELDLUX_BUILD_TIME__.trim()
      : undefined;

  const runtimeSha = runtimeBuild?.sha?.trim();
  const runtimeVersion = runtimeBuild?.version?.trim();
  const runtimeTime = runtimeBuild?.builtAt?.trim();

  const resolvedBuildSha =
    injectedSha && injectedSha !== 'dev' && injectedSha !== 'unknown'
      ? injectedSha
      : runtimeSha || injectedSha || 'dev';

  const version = overrides?.version?.trim() || injectedVersion || runtimeVersion || '2.0.1';
  const sha = overrides?.sha?.trim() || resolvedBuildSha;
  const builtAt = overrides?.builtAt?.trim() || injectedTime || runtimeTime || new Date(0).toISOString();

  return {
    app: 'veldlux',
    version,
    sha,
    builtAt,
  };
}

export function serializeVersionJson(info: BuildInfo = getBuildInfo()): string {
  return `${JSON.stringify(info, null, 2)}\n`;
}
