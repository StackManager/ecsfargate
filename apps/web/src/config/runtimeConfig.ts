export interface AppRuntimeConfig {
  apiBaseUrl: string;
  appEnv: string;
}

declare global {
  interface Window {
    __APP_CONFIG__?: Partial<AppRuntimeConfig>;
  }
}

export function getRuntimeConfig(): AppRuntimeConfig {
  const runtime = typeof window !== 'undefined' ? window.__APP_CONFIG__ : undefined;
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;

  const apiBaseUrl =
    runtime?.apiBaseUrl && runtime.apiBaseUrl.trim().length > 0
      ? runtime.apiBaseUrl.trim()
      : (metaEnv?.VITE_API_BASE_URL ?? 'http://localhost:3000');

  const appEnv =
    runtime?.appEnv && runtime.appEnv.trim().length > 0
      ? runtime.appEnv.trim()
      : (metaEnv?.VITE_APP_ENV ?? 'local');

  return {
    apiBaseUrl: apiBaseUrl.replace(/\/+$/, ''),
    appEnv,
  };
}
