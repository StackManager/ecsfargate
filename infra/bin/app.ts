import * as cdk from 'aws-cdk-lib';
import { resolveEnvironmentConfig } from '../config/environments';
import { GitHubOidcStack } from '../lib/stacks/github-oidc.stack';
import { NetworkStack } from '../lib/stacks/network.stack';
import { WorkloadStack } from '../lib/stacks/workload.stack';

const app = new cdk.App();

const readCtx = (key: string): string | undefined => {
  const value = app.node.tryGetContext(key) as unknown;
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
};

const config = resolveEnvironmentConfig({
  ...(readCtx('env') !== undefined ? { env: readCtx('env') } : {}),
  ...(readCtx('region') !== undefined ? { region: readCtx('region') } : {}),
  ...(readCtx('account') !== undefined ? { account: readCtx('account') } : {}),
  ...(readCtx('domainName') !== undefined ? { domainName: readCtx('domainName') } : {}),
  ...(readCtx('hostedZoneId') !== undefined ? { hostedZoneId: readCtx('hostedZoneId') } : {}),
  ...(readCtx('imageTag') !== undefined ? { imageTag: readCtx('imageTag') } : {}),
  ...(readCtx('natGateways') !== undefined ? { natGateways: readCtx('natGateways') } : {}),
  ...(readCtx('dbStrategy') !== undefined ? { dbStrategy: readCtx('dbStrategy') } : {}),
  ...(readCtx('useRdsProxy') !== undefined ? { useRdsProxy: readCtx('useRdsProxy') } : {}),
  ...(readCtx('multiAzRds') !== undefined ? { multiAzRds: readCtx('multiAzRds') } : {}),
});

const stackEnv: cdk.Environment = {
  region: config.region,
  ...(config.account !== undefined ? { account: config.account } : {}),
};

const githubOwner = readCtx('githubOwner') ?? 'StackManager';
const githubRepo = readCtx('githubRepo') ?? 'ecsfargate';
const existingOidcProviderArn = readCtx('existingOidcProviderArn');

new GitHubOidcStack(app, `${config.projectName}-GitHubOidcStack`, {
  env: stackEnv,
  projectName: config.projectName,
  githubOwner,
  githubRepo,
  ...(existingOidcProviderArn !== undefined ? { existingOidcProviderArn } : {}),
});

const prefix = `${config.projectName}-${config.envName}`;

const networkStack = new NetworkStack(app, `${prefix}-NetworkStack`, {
  env: stackEnv,
  config,
});

const workloadStack = new WorkloadStack(app, `${prefix}-WorkloadStack`, {
  env: stackEnv,
  config,
  vpc: networkStack.vpc,
  cluster: networkStack.cluster,
});

workloadStack.addDependency(networkStack);

cdk.Tags.of(app).add('Project', config.projectName);
cdk.Tags.of(app).add('Environment', config.envName);
