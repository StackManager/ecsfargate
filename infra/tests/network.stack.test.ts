import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, it } from 'vitest';
import { resolveEnvironmentConfig } from '../config/environments';
import { NetworkStack } from '../lib/stacks/network.stack';

describe('NetworkStack', () => {
  it('creates dev lab VPC with zero NAT Gateways and Service Connect namespace', () => {
    const app = new cdk.App();
    const config = resolveEnvironmentConfig({ env: 'dev' });
    const stack = new NetworkStack(app, 'DevNetworkStack', { config });
    const template = Template.fromStack(stack);

    template.resourceCountIs('AWS::EC2::VPC', 1);
    template.resourceCountIs('AWS::EC2::NatGateway', 0);
    template.hasResourceProperties('AWS::ECS::Cluster', {
      ClusterName: 'osecs-dev-cluster',
      ServiceConnectDefaults: {
        Namespace: Match.anyValue(),
      },
    });
  });

  it('creates prod VPC with 3-tier subnets, NAT Gateway, and S3 Gateway Endpoint', () => {
    const app = new cdk.App();
    const config = resolveEnvironmentConfig({ env: 'prod' });
    const stack = new NetworkStack(app, 'ProdNetworkStack', { config });
    const template = Template.fromStack(stack);

    template.resourceCountIs('AWS::EC2::NatGateway', 1);
    template.resourceCountIs('AWS::EC2::VPCEndpoint', 1);
    template.hasResourceProperties('AWS::ECS::Cluster', {
      ClusterName: 'osecs-prod-cluster',
    });
  });
});
