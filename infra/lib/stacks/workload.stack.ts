import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import { type Construct } from 'constructs';
import { type EnvironmentConfig } from '../../config/environments';
import { type IDatabaseConstruct } from '../constructs/database.interface';
import { EcsPostgresConstruct } from '../constructs/ecs-postgres.construct';
import { EdgeAlbConstruct } from '../constructs/edge-alb.construct';
import { FargateAppServiceConstruct } from '../constructs/fargate-app-service.construct';
import { RdsPostgresConstruct } from '../constructs/rds-postgres.construct';

export interface WorkloadStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
  vpc: ec2.IVpc;
  cluster: ecs.ICluster;
}

export class WorkloadStack extends cdk.Stack {
  public constructor(scope: Construct, id: string, props: WorkloadStackProps) {
    super(scope, id, props);

    const { config, vpc, cluster } = props;

    const edge = new EdgeAlbConstruct(this, 'EdgeAlb', {
      vpc,
      domainName: config.domainName,
      hostedZoneId: config.hostedZoneId,
      webDomain: config.webDomain,
      apiDomain: config.apiDomain,
    });

    const database: IDatabaseConstruct =
      config.dbStrategy === 'ecs-efs'
        ? new EcsPostgresConstruct(this, 'Database', {
            vpc,
            cluster,
            envName: config.envName,
            projectName: config.projectName,
            serviceConnectNamespace: config.serviceConnectNamespace,
            logRetentionDays: config.logRetentionDays,
          })
        : new RdsPostgresConstruct(this, 'Database', {
            vpc,
            envName: config.envName,
            projectName: config.projectName,
            multiAz: config.multiAzRds,
            useRdsProxy: config.useRdsProxy,
          });

    const dbEnv = {
      DB_HOST: database.host,
      DB_PORT: String(database.port),
      DB_NAME: database.databaseName,
      DB_SSL: String(database.sslRequired),
    };

    const dbSecrets = {
      DB_USER: ecs.Secret.fromSecretsManager(database.secret, 'username'),
      DB_PASSWORD: ecs.Secret.fromSecretsManager(database.secret, 'password'),
    };

    // Internal-only microservice: NOT exposed on ALB; reachable only via Service Connect (audit:4000)
    const auditService = new FargateAppServiceConstruct(this, 'AuditService', {
      vpc,
      cluster,
      projectName: config.projectName,
      envName: config.envName,
      serviceName: 'audit',
      imageTag: config.imageTag,
      containerPort: 4000,
      desiredCount: config.auditDesiredCount,
      minCapacity: config.minCapacity,
      maxCapacity: config.maxCapacity,
      logRetentionDays: config.logRetentionDays,
      serviceConnectNamespace: config.serviceConnectNamespace,
      serviceConnectDnsName: 'audit',
      enableErrorMetricFilter: true,
      environment: {
        PORT: '4000',
        APP_ENV: config.envName,
        APP_VERSION: config.imageTag,
        LOG_LEVEL: 'info',
        ENABLE_FAULT_INJECTION: String(config.enableFaultInjection),
        ...dbEnv,
      },
      secrets: dbSecrets,
    });

    const apiTargetGroup = edge.registerService({
      id: 'Api',
      hostHeader: config.apiDomain,
      priority: 10,
      port: 3000,
      healthCheckPath: '/ready',
    });

    const apiService = new FargateAppServiceConstruct(this, 'ApiService', {
      vpc,
      cluster,
      projectName: config.projectName,
      envName: config.envName,
      serviceName: 'api',
      imageTag: config.imageTag,
      containerPort: 3000,
      desiredCount: config.apiDesiredCount,
      minCapacity: config.minCapacity,
      maxCapacity: config.maxCapacity,
      logRetentionDays: config.logRetentionDays,
      targetGroup: apiTargetGroup,
      albSecurityGroup: edge.albSecurityGroup,
      serviceConnectNamespace: config.serviceConnectNamespace,
      serviceConnectDnsName: 'api',
      enableErrorMetricFilter: true,
      environment: {
        PORT: '3000',
        APP_ENV: config.envName,
        APP_VERSION: config.imageTag,
        LOG_LEVEL: 'info',
        CORS_ORIGIN: config.corsOrigin,
        AUDIT_SERVICE_URL: 'http://audit:4000',
        AUDIT_TIMEOUT_MS: '1500',
        ENABLE_FAULT_INJECTION: String(config.enableFaultInjection),
        ...dbEnv,
      },
      secrets: dbSecrets,
    });

    const webTargetGroup = edge.registerService({
      id: 'Web',
      hostHeader: config.webDomain,
      priority: 20,
      port: 8080,
      healthCheckPath: '/health',
    });

    const webService = new FargateAppServiceConstruct(this, 'WebService', {
      vpc,
      cluster,
      projectName: config.projectName,
      envName: config.envName,
      serviceName: 'web',
      imageTag: config.imageTag,
      containerPort: 8080,
      desiredCount: config.webDesiredCount,
      minCapacity: config.minCapacity,
      maxCapacity: config.maxCapacity,
      logRetentionDays: config.logRetentionDays,
      targetGroup: webTargetGroup,
      albSecurityGroup: edge.albSecurityGroup,
      environment: {
        API_BASE_URL: `https://${config.apiDomain}`,
        APP_ENV: config.envName,
      },
    });

    auditService.securityGroup.addIngressRule(
      apiService.securityGroup,
      ec2.Port.tcp(4000),
      'Allow tasks-api to invoke internal audit-service',
    );
    database.allowConnectionsFrom(apiService.service, 'Allow tasks-api to reach PostgreSQL');
    database.allowConnectionsFrom(auditService.service, 'Allow audit-service to reach PostgreSQL');

    new cdk.CfnOutput(this, 'WebUrl', { value: `https://${config.webDomain}` });
    new cdk.CfnOutput(this, 'ApiUrl', { value: `https://${config.apiDomain}` });
    new cdk.CfnOutput(this, 'AlbDnsName', { value: edge.alb.loadBalancerDnsName });
    new cdk.CfnOutput(this, 'ClusterName', { value: cluster.clusterName });
    new cdk.CfnOutput(this, 'ApiEcrRepoUri', { value: apiService.repository.repositoryUri });
    new cdk.CfnOutput(this, 'AuditEcrRepoUri', { value: auditService.repository.repositoryUri });
    new cdk.CfnOutput(this, 'WebEcrRepoUri', { value: webService.repository.repositoryUri });
    new cdk.CfnOutput(this, 'ApiLogGroupName', { value: apiService.logGroup.logGroupName });
    new cdk.CfnOutput(this, 'AuditLogGroupName', { value: auditService.logGroup.logGroupName });
  }
}
