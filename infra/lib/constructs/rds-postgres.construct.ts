import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import { type IDatabaseConstruct } from './database.interface';

export interface RdsPostgresProps {
  vpc: ec2.IVpc;
  envName: string;
  projectName: string;
  multiAz: boolean;
  useRdsProxy: boolean;
}

/**
 * Managed RDS PostgreSQL 16 construct for production, with optional Amazon RDS Proxy
 * (connection pooling, fast Multi-AZ failover, and mandatory TLS).
 */
export class RdsPostgresConstruct extends Construct implements IDatabaseConstruct {
  public readonly host: string;
  public readonly port = 5432;
  public readonly databaseName = 'osecs';
  public readonly secret: secretsmanager.ISecret;
  public readonly securityGroup: ec2.ISecurityGroup;
  public readonly sslRequired = true;
  public readonly instance: rds.DatabaseInstance;
  public readonly proxy?: rds.DatabaseProxy;

  public constructor(scope: Construct, id: string, props: RdsPostgresProps) {
    super(scope, id);

    const isProd = props.envName === 'prod';
    const removalPolicy = isProd ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY;

    this.secret = new secretsmanager.Secret(this, 'RdsCredentials', {
      secretName: `/${props.projectName.toLowerCase()}/${props.envName}/rds-credentials`,
      generateSecretString: {
        secretStringTemplate: JSON.stringify({ username: 'osecs' }),
        generateStringKey: 'password',
        excludePunctuation: true,
        passwordLength: 24,
      },
      removalPolicy,
    });

    const dbSecurityGroup = new ec2.SecurityGroup(this, 'RdsInstanceSg', {
      vpc: props.vpc,
      description: 'Security group for RDS PostgreSQL instance',
      allowAllOutbound: false,
    });

    const subnetType =
      props.vpc.isolatedSubnets.length > 0
        ? ec2.SubnetType.PRIVATE_ISOLATED
        : props.vpc.privateSubnets.length > 0
          ? ec2.SubnetType.PRIVATE_WITH_EGRESS
          : ec2.SubnetType.PUBLIC;

    this.instance = new rds.DatabaseInstance(this, 'PostgresInstance', {
      engine: rds.DatabaseInstanceEngine.postgres({
        version: rds.PostgresEngineVersion.VER_16,
      }),
      instanceType: ec2.InstanceType.of(ec2.InstanceClass.T4G, ec2.InstanceSize.MICRO),
      vpc: props.vpc,
      vpcSubnets: { subnetType },
      securityGroups: [dbSecurityGroup],
      credentials: rds.Credentials.fromSecret(this.secret),
      databaseName: this.databaseName,
      allocatedStorage: 20,
      maxAllocatedStorage: 50,
      storageEncrypted: true,
      multiAz: props.multiAz,
      backupRetention: cdk.Duration.days(isProd ? 7 : 1),
      deletionProtection: isProd,
      removalPolicy,
    });

    if (props.useRdsProxy) {
      const proxySecurityGroup = new ec2.SecurityGroup(this, 'RdsProxySg', {
        vpc: props.vpc,
        description: 'Security group for Amazon RDS Proxy',
        allowAllOutbound: true,
      });

      dbSecurityGroup.addIngressRule(
        proxySecurityGroup,
        ec2.Port.tcp(this.port),
        'Allow RDS Proxy to reach PostgreSQL instance',
      );

      this.proxy = new rds.DatabaseProxy(this, 'PostgresProxy', {
        proxyTarget: rds.ProxyTarget.fromInstance(this.instance),
        secrets: [this.secret],
        vpc: props.vpc,
        vpcSubnets: { subnetType },
        securityGroups: [proxySecurityGroup],
        requireTLS: true,
        idleClientTimeout: cdk.Duration.minutes(30),
        maxConnectionsPercent: 90,
      });

      this.securityGroup = proxySecurityGroup;
      this.host = this.proxy.endpoint;
    } else {
      this.securityGroup = dbSecurityGroup;
      this.host = this.instance.dbInstanceEndpointAddress;
    }
  }

  public allowConnectionsFrom(peer: ec2.IConnectable, description: string): void {
    this.securityGroup.connections.allowFrom(peer, ec2.Port.tcp(this.port), description);
  }
}
