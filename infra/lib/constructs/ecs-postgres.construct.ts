import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as efs from 'aws-cdk-lib/aws-efs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import { type IDatabaseConstruct } from './database.interface';

export interface EcsPostgresProps {
  vpc: ec2.IVpc;
  cluster: ecs.ICluster;
  envName: string;
  projectName: string;
  serviceConnectNamespace: string;
  logRetentionDays: logs.RetentionDays;
}

/**
 * PostgreSQL 16 running on ECS Fargate backed by encrypted EFS + Service Connect (db:5432).
 * Guardrail: desiredCount is capped at 1 with minHealthyPercent=0 / maxHealthyPercent=100
 * to prevent two PostgreSQL writers corrupting the shared EFS directory.
 */
export class EcsPostgresConstruct extends Construct implements IDatabaseConstruct {
  public readonly host = 'db';
  public readonly port = 5432;
  public readonly databaseName = 'osecs';
  public readonly secret: secretsmanager.ISecret;
  public readonly securityGroup: ec2.ISecurityGroup;
  public readonly sslRequired = false;
  public readonly service: ecs.FargateService;
  public readonly logGroup: logs.LogGroup;

  public constructor(scope: Construct, id: string, props: EcsPostgresProps) {
    super(scope, id);

    const isProd = props.envName === 'prod';
    const removalPolicy = isProd ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY;

    this.securityGroup = new ec2.SecurityGroup(this, 'DbSecurityGroup', {
      vpc: props.vpc,
      description: 'Security group for ECS PostgreSQL service',
      allowAllOutbound: true,
    });

    const efsSecurityGroup = new ec2.SecurityGroup(this, 'EfsSecurityGroup', {
      vpc: props.vpc,
      description: 'Security group for PostgreSQL EFS mount targets',
      allowAllOutbound: false,
    });
    efsSecurityGroup.addIngressRule(
      this.securityGroup,
      ec2.Port.tcp(2049),
      'Allow NFSv4 from ECS PostgreSQL task',
    );

    const fileSystem = new efs.FileSystem(this, 'PgEfs', {
      vpc: props.vpc,
      encrypted: true,
      securityGroup: efsSecurityGroup,
      vpcSubnets: {
        subnetType:
          props.vpc.isolatedSubnets.length > 0
            ? ec2.SubnetType.PRIVATE_ISOLATED
            : ec2.SubnetType.PUBLIC,
      },
      removalPolicy,
    });

    // UID/GID 70 corresponds to the postgres user inside postgres:16-alpine
    const accessPoint = fileSystem.addAccessPoint('PgDataAccessPoint', {
      path: '/pgdata',
      createAcl: {
        ownerUid: '70',
        ownerGid: '70',
        permissions: '0750',
      },
      posixUser: {
        uid: '70',
        gid: '70',
      },
    });

    this.secret = new secretsmanager.Secret(this, 'DbCredentials', {
      secretName: `/${props.projectName.toLowerCase()}/${props.envName}/db-credentials`,
      generateSecretString: {
        secretStringTemplate: JSON.stringify({ username: 'osecs' }),
        generateStringKey: 'password',
        excludePunctuation: true,
        passwordLength: 24,
      },
      removalPolicy,
    });

    this.logGroup = new logs.LogGroup(this, 'DbLogGroup', {
      logGroupName: `/${props.projectName.toLowerCase()}/${props.envName}/db`,
      retention: props.logRetentionDays,
      removalPolicy,
    });

    const taskDefinition = new ecs.FargateTaskDefinition(this, 'DbTaskDef', {
      cpu: 256,
      memoryLimitMiB: 512,
    });

    taskDefinition.addVolume({
      name: 'pgdata',
      efsVolumeConfiguration: {
        fileSystemId: fileSystem.fileSystemId,
        transitEncryption: 'ENABLED',
        authorizationConfig: {
          accessPointId: accessPoint.accessPointId,
          iam: 'DISABLED',
        },
      },
    });

    const container = taskDefinition.addContainer('postgres', {
      image: ecs.ContainerImage.fromRegistry('postgres:16-alpine'),
      logging: ecs.LogDrivers.awsLogs({
        logGroup: this.logGroup,
        streamPrefix: 'db',
      }),
      environment: {
        POSTGRES_DB: this.databaseName,
        PGDATA: '/var/lib/postgresql/data/pgdata',
      },
      secrets: {
        POSTGRES_USER: ecs.Secret.fromSecretsManager(this.secret, 'username'),
        POSTGRES_PASSWORD: ecs.Secret.fromSecretsManager(this.secret, 'password'),
      },
      healthCheck: {
        command: ['CMD-SHELL', `pg_isready -U osecs -d ${this.databaseName}`],
        interval: cdk.Duration.seconds(10),
        timeout: cdk.Duration.seconds(5),
        retries: 5,
        startPeriod: cdk.Duration.seconds(20),
      },
    });

    container.addPortMappings({
      name: 'postgres',
      containerPort: this.port,
      protocol: ecs.Protocol.TCP,
    });

    container.addMountPoints({
      sourceVolume: 'pgdata',
      containerPath: '/var/lib/postgresql/data',
      readOnly: false,
    });

    const usePublicSubnets = props.vpc.privateSubnets.length === 0;
    this.service = new ecs.FargateService(this, 'DbService', {
      cluster: props.cluster,
      serviceName: `${props.projectName.toLowerCase()}-${props.envName}-db`,
      taskDefinition,
      desiredCount: 1,
      minHealthyPercent: 0,
      maxHealthyPercent: 100,
      securityGroups: [this.securityGroup],
      assignPublicIp: usePublicSubnets,
      vpcSubnets: {
        subnetType: usePublicSubnets ? ec2.SubnetType.PUBLIC : ec2.SubnetType.PRIVATE_WITH_EGRESS,
      },
      serviceConnectConfiguration: {
        namespace: props.serviceConnectNamespace,
        services: [
          {
            portMappingName: 'postgres',
            dnsName: this.host,
            port: this.port,
          },
        ],
      },
    });
  }

  public allowConnectionsFrom(peer: ec2.IConnectable, description: string): void {
    this.securityGroup.connections.allowFrom(peer, ec2.Port.tcp(this.port), description);
  }
}
