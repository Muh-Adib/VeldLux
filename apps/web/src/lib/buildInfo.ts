export interface BuildInfo {
  app: 'veldlux';
  sha: string;
  builtAt: string;
}

declare global {
  const __VELDLUX_BUILD_SHA__: string | undefined;
  const __VELDLUX_BUILD_TIME__: string | undefined;
  interface Window {
    __VELDLUX_BUILD__?: BuildInfo;
  }
}

export function getBuildInfo(overrides?: Partial<Pick<BuildInfo, 'sha' | 'builtAt'>>): BuildInfo {
  const injectedSha =
    typeof __VELDLUX_BUILD_SHA__ === 'string' && __VELDLUX_BUILD_SHA__.trim().length > 0
      ? __VELDLUX_BUILD_SHA__.trim()
      : undefined;
  const injectedTime =
    typeof __VELDLUX_BUILD_TIME__ === 'string' && __VELDLUX_BUILD_TIME__.trim().length > 0
      ? __VELDLUX_BUILD_TIME__.trim()
      : undefined;

  const sha = overrides?.sha?.trim() || injectedSha || 'dev';
  const builtAt = overrides?.builtAt?.trim() || injectedTime || new Date(0).toISOString();

  return {
    app: 'veldlux',
    sha,
    builtAt,
  };
}

export function serializeVersionJson(info: BuildInfo = getBuildInfo()): string {
  return `${JSON.stringify(info, null, 2)}\n`;
}
