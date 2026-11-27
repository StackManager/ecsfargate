import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { resolveEnvironmentConfig } from '../config/environments';
import { NetworkStack } from '../lib/stacks/network.stack';
import { WorkloadStack } from '../lib/stacks/workload.stack';

function synthWorkload(overrides: Parameters<typeof resolveEnvironmentConfig>[0]) {
  const app = new cdk.App();
  const config = resolveEnvironmentConfig({
    domainName: 'osecs.test',
    hostedZoneId: 'Z1234567890ABC',
    ...overrides,
  });
  const network = new NetworkStack(app, 'TestNetwork', { config });
  const workload = new WorkloadStack(app, 'TestWorkload', {
    config,
    vpc: network.vpc,
    cluster: network.cluster,
  });
  return Template.fromStack(workload);
}

describe('WorkloadStack', () => {
  it('configures dev with ECS+EFS Postgres, isolated internal audit-service, awslogs, ALB subdomains, and Auto Scaling', () => {
    const template = synthWorkload({ env: 'dev' });

    // 1 shared ALB, HTTP->HTTPS redirect, 2 Route 53 Alias records, ACM cert
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::LoadBalancer', 1);
    template.resourceCountIs('AWS::CertificateManager::Certificate', 1);
    template.resourceCountIs('AWS::Route53::RecordSet', 2);
    // Only api and web have ALB TargetGroups (audit-service is internal-only)
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::TargetGroup', 2);

    // 4 dedicated CloudWatch LogGroups with 7-day retention & awslogs on all tasks
    template.resourceCountIs('AWS::Logs::LogGroup', 4);
    template.hasResourceProperties('AWS::Logs::LogGroup', {
      LogGroupName: '/osecs/dev/api',
      RetentionInDays: 7,
    });
    template.hasResourceProperties('AWS::Logs::LogGroup', {
      LogGroupName: '/osecs/dev/audit',
      RetentionInDays: 7,
    });
    template.hasResourceProperties('AWS::Logs::MetricFilter', {
      FilterPattern: '{ $.level = "error" }',
    });

    // Verify every TaskDefinition container uses awslogs
    const taskDefs = template.findResources('AWS::ECS::TaskDefinition');
    expect(Object.keys(taskDefs)).toHaveLength(4);
    for (const def of Object.values(taskDefs)) {
      const containers = def.Properties.ContainerDefinitions as Array<{
        LogConfiguration?: { LogDriver?: string };
      }>;
      expect(containers[0]?.LogConfiguration?.LogDriver).toBe('awslogs');
    }

    // EFS + ECS DB guardrails (desiredCount=1, minHealthyPercent=0, maxHealthyPercent=100)
    template.resourceCountIs('AWS::EFS::FileSystem', 1);
    template.resourceCountIs('AWS::RDS::DBInstance', 0);
    template.hasResourceProperties('AWS::EFS::AccessPoint', {
      PosixUser: { Uid: '70', Gid: '70' },
    });
    template.hasResourceProperties('AWS::ECS::Service', {
      ServiceName: 'osecs-dev-db',
      DesiredCount: 1,
      DeploymentConfiguration: {
        MinimumHealthyPercent: 0,
        MaximumPercent: 100,
      },
    });

    // Circuit Breaker rollback and Auto Scaling on app services
    template.hasResourceProperties('AWS::ECS::Service', {
      ServiceName: 'osecs-dev-api',
      DeploymentConfiguration: {
        DeploymentCircuitBreaker: {
          Enable: true,
          Rollback: true,
        },
      },
    });
    template.resourceCountIs('AWS::ApplicationAutoScaling::ScalableTarget', 3);

    // DB SecurityGroup must NOT expose 5432 to 0.0.0.0/0
    const securityGroups = template.findResources('AWS::EC2::SecurityGroup');
    for (const sg of Object.values(securityGroups)) {
      const ingress = (sg.Properties.SecurityGroupIngress ?? []) as Array<{
        FromPort?: number;
        CidrIp?: string;
      }>;
      for (const rule of ingress) {
        if (rule.FromPort === 5432) {
          expect(rule.CidrIp).not.toBe('0.0.0.0/0');
        }
      }
    }
  });

  it('configures prod with RDS PostgreSQL, 14-day logs, disabled fault injection, and optional RDS Proxy', () => {
    const template = synthWorkload({ env: 'prod', useRdsProxy: true });

    template.resourceCountIs('AWS::EFS::FileSystem', 0);
    template.resourceCountIs('AWS::RDS::DBInstance', 1);
    template.resourceCountIs('AWS::RDS::DBProxy', 1);
    template.hasResourceProperties('AWS::RDS::DBProxy', {
      RequireTLS: true,
    });
    template.hasResourceProperties('AWS::Logs::LogGroup', {
      LogGroupName: '/osecs/prod/api',
      RetentionInDays: 14,
    });
    template.hasResourceProperties('AWS::ECS::Service', {
      ServiceName: 'osecs-prod-api',
      DesiredCount: 2,
    });
    template.hasResourceProperties('AWS::ECS::TaskDefinition', {
      ContainerDefinitions: Match.arrayWith([
        Match.objectLike({
          Name: 'api',
          Environment: Match.arrayWith([
            { Name: 'ENABLE_FAULT_INJECTION', Value: 'false' },
            { Name: 'DB_SSL', Value: 'true' },
          ]),
        }),
      ]),
    });
  });
});
