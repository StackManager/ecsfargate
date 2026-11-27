import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import type * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export interface FargateAppServiceProps {
  vpc: ec2.IVpc;
  cluster: ecs.ICluster;
  projectName: string;
  envName: string;
  serviceName: string;
  imageTag: string;
  containerPort: number;
  desiredCount: number;
  minCapacity: number;
  maxCapacity: number;
  logRetentionDays: logs.RetentionDays;
  environment?: Record<string, string>;
  secrets?: Record<string, ecs.Secret>;
  targetGroup?: elbv2.ApplicationTargetGroup;
  albSecurityGroup?: ec2.ISecurityGroup;
  serviceConnectNamespace?: string;
  serviceConnectDnsName?: string;
  enableErrorMetricFilter?: boolean;
}

/**
 * Reusable Fargate service construct combining ECR, CloudWatch awslogs,
 * Deployment Circuit Breaker rollback, optional ALB attachment, Service Connect, and Auto Scaling.
 */
export class FargateAppServiceConstruct extends Construct {
  public readonly repository: ecr.Repository;
  public readonly logGroup: logs.LogGroup;
  public readonly securityGroup: ec2.SecurityGroup;
  public readonly service: ecs.FargateService;

  public constructor(scope: Construct, id: string, props: FargateAppServiceProps) {
    super(scope, id);

    const isProd = props.envName === 'prod';
    const removalPolicy = isProd ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY;

    this.repository = new ecr.Repository(this, 'EcrRepo', {
      repositoryName: `${props.projectName.toLowerCase()}-${props.envName}-${props.serviceName}`,
      imageScanOnPush: true,
      removalPolicy,
      emptyOnDelete: !isProd,
      lifecycleRules: [
        {
          description: 'Keep last 10 images to limit ECR storage cost',
          maxImageCount: 10,
        },
      ],
    });

    this.logGroup = new logs.LogGroup(this, 'LogGroup', {
      logGroupName: `/${props.projectName.toLowerCase()}/${props.envName}/${props.serviceName}`,
      retention: props.logRetentionDays,
      removalPolicy,
    });

    if (props.enableErrorMetricFilter) {
      new logs.MetricFilter(this, 'JsonErrorMetricFilter', {
        logGroup: this.logGroup,
        metricNamespace: `${props.projectName}/${props.envName}`,
        metricName: `${props.serviceName}ErrorCount`,
        filterPattern: logs.FilterPattern.stringValue('$.level', '=', 'error'),
        metricValue: '1',
        defaultValue: 0,
      });
    }

    this.securityGroup = new ec2.SecurityGroup(this, 'ServiceSecurityGroup', {
      vpc: props.vpc,
      description: `Security group for ECS service ${props.serviceName}`,
      allowAllOutbound: true,
    });

    if (props.albSecurityGroup !== undefined) {
      this.securityGroup.addIngressRule(
        props.albSecurityGroup,
        ec2.Port.tcp(props.containerPort),
        `Allow ALB traffic to ${props.serviceName}`,
      );
    }

    const taskDefinition = new ecs.FargateTaskDefinition(this, 'TaskDef', {
      cpu: 256,
      memoryLimitMiB: 512,
    });

    const container = taskDefinition.addContainer(props.serviceName, {
      image: ecs.ContainerImage.fromEcrRepository(this.repository, props.imageTag),
      logging: ecs.LogDrivers.awsLogs({
        logGroup: this.logGroup,
        streamPrefix: props.serviceName,
      }),
      ...(props.environment !== undefined ? { environment: props.environment } : {}),
      ...(props.secrets !== undefined ? { secrets: props.secrets } : {}),
    });

    container.addPortMappings({
      name: 'http',
      containerPort: props.containerPort,
      protocol: ecs.Protocol.TCP,
      appProtocol: ecs.AppProtocol.http,
    });

    const usePublicSubnets = props.vpc.privateSubnets.length === 0;
    const serviceConnectConfig =
      props.serviceConnectNamespace !== undefined
        ? {
            namespace: props.serviceConnectNamespace,
            ...(props.serviceConnectDnsName !== undefined
              ? {
                  services: [
                    {
                      portMappingName: 'http',
                      dnsName: props.serviceConnectDnsName,
                      port: props.containerPort,
                    },
                  ],
                }
              : {}),
          }
        : undefined;

    this.service = new ecs.FargateService(this, 'Service', {
      cluster: props.cluster,
      serviceName: `${props.projectName.toLowerCase()}-${props.envName}-${props.serviceName}`,
      taskDefinition,
      desiredCount: props.desiredCount,
      securityGroups: [this.securityGroup],
      assignPublicIp: usePublicSubnets,
      vpcSubnets: {
        subnetType: usePublicSubnets ? ec2.SubnetType.PUBLIC : ec2.SubnetType.PRIVATE_WITH_EGRESS,
      },
      circuitBreaker: {
        enable: true,
        rollback: true,
      },
      ...(serviceConnectConfig !== undefined
        ? { serviceConnectConfiguration: serviceConnectConfig }
        : {}),
    });

    if (props.targetGroup !== undefined) {
      this.service.attachToApplicationTargetGroup(props.targetGroup);
    }

    const scalableTarget = this.service.autoScaleTaskCount({
      minCapacity: props.minCapacity,
      maxCapacity: props.maxCapacity,
    });

    scalableTarget.scaleOnCpuUtilization('CpuScaling', {
      targetUtilizationPercent: 70,
      scaleInCooldown: cdk.Duration.seconds(60),
      scaleOutCooldown: cdk.Duration.seconds(60),
    });

    scalableTarget.scaleOnMemoryUtilization('MemoryScaling', {
      targetUtilizationPercent: 75,
      scaleInCooldown: cdk.Duration.seconds(60),
      scaleOutCooldown: cdk.Duration.seconds(60),
    });
  }
}
