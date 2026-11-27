import { RetentionDays } from 'aws-cdk-lib/aws-logs';

export type EnvironmentName = 'dev' | 'prod';
export type DbStrategy = 'ecs-efs' | 'rds';

export interface EnvironmentConfig {
  envName: EnvironmentName;
  projectName: string;
  region: string;
  account?: string;
  domainName: string;
  hostedZoneId: string;
  webDomain: string;
  apiDomain: string;
  serviceConnectNamespace: string;
  natGateways: number;
  dbStrategy: DbStrategy;
  useRdsProxy: boolean;
  multiAzRds: boolean;
  enableFaultInjection: boolean;
  logRetentionDays: RetentionDays;
  apiDesiredCount: number;
  auditDesiredCount: number;
  webDesiredCount: number;
  minCapacity: number;
  maxCapacity: number;
  imageTag: string;
  corsOrigin: string;
}

export interface ContextOverrides {
  env?: string;
  region?: string;
  account?: string;
  domainName?: string;
  hostedZoneId?: string;
  imageTag?: string;
  natGateways?: string | number;
  dbStrategy?: string;
  useRdsProxy?: string | boolean;
  multiAzRds?: string | boolean;
}

function parseBool(value: string | boolean | undefined, fallback: boolean): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }
  return fallback;
}

function parseNatGateways(value: string | number | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  const parsed = typeof value === 'number' ? value : Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed < 0 || parsed > 2) {
    throw new Error(`Invalid natGateways context value: ${String(value)}`);
  }
  return parsed;
}

export function resolveEnvironmentConfig(overrides: ContextOverrides = {}): EnvironmentConfig {
  const envName: EnvironmentName = overrides.env === 'prod' ? 'prod' : 'dev';
  const isProd = envName === 'prod';

  const domainName = (overrides.domainName ?? 'example.osecs.dev').trim();
  const hostedZoneId = (overrides.hostedZoneId ?? 'Z00000000000000000000').trim();
  const region = (overrides.region ?? process.env.CDK_DEFAULT_REGION ?? 'us-east-1').trim();
  const account = overrides.account ?? process.env.CDK_DEFAULT_ACCOUNT;
  const imageTag = (overrides.imageTag ?? 'latest').trim();

  const webDomain = isProd ? `app.${domainName}` : `app.dev.${domainName}`;
  const apiDomain = isProd ? `api.${domainName}` : `api.dev.${domainName}`;

  const dbStrategy: DbStrategy =
    overrides.dbStrategy === 'ecs-efs' || overrides.dbStrategy === 'rds'
      ? overrides.dbStrategy
      : isProd
        ? 'rds'
        : 'ecs-efs';

  return {
    envName,
    projectName: 'OsEcs',
    region,
    ...(account !== undefined && account.length > 0 ? { account } : {}),
    domainName,
    hostedZoneId,
    webDomain,
    apiDomain,
    serviceConnectNamespace: `${envName}.osecs.internal`,
    natGateways: parseNatGateways(overrides.natGateways, isProd ? 1 : 0),
    dbStrategy,
    useRdsProxy: parseBool(overrides.useRdsProxy, false),
    multiAzRds: parseBool(overrides.multiAzRds, false),
    enableFaultInjection: !isProd,
    logRetentionDays: isProd ? RetentionDays.TWO_WEEKS : RetentionDays.ONE_WEEK,
    apiDesiredCount: isProd ? 2 : 1,
    auditDesiredCount: isProd ? 2 : 1,
    webDesiredCount: isProd ? 2 : 1,
    minCapacity: isProd ? 2 : 1,
    maxCapacity: isProd ? 6 : 4,
    imageTag,
    corsOrigin: `https://${webDomain}`,
  };
}
