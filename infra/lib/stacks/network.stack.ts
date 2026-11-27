import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import { type Construct } from 'constructs';
import { type EnvironmentConfig } from '../../config/environments';

export interface NetworkStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
}

export class NetworkStack extends cdk.Stack {
  public readonly vpc: ec2.Vpc;
  public readonly cluster: ecs.Cluster;

  public constructor(scope: Construct, id: string, props: NetworkStackProps) {
    super(scope, id, props);

    const { config } = props;
    const isPrivateWithNat = config.natGateways > 0;

    const subnetConfiguration: ec2.SubnetConfiguration[] = isPrivateWithNat
      ? [
          { name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
          { name: 'app-private', subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS, cidrMask: 24 },
          { name: 'db-isolated', subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
        ]
      : [
          { name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
          { name: 'db-isolated', subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
        ];

    this.vpc = new ec2.Vpc(this, 'OsEcsVpc', {
      maxAzs: 2,
      natGateways: config.natGateways,
      subnetConfiguration,
    });

    if (isPrivateWithNat) {
      this.vpc.addGatewayEndpoint('S3Endpoint', {
        service: ec2.GatewayVpcEndpointAwsService.S3,
      });
    }

    this.cluster = new ecs.Cluster(this, 'OsEcsCluster', {
      vpc: this.vpc,
      clusterName: `${config.projectName.toLowerCase()}-${config.envName}-cluster`,
      containerInsightsV2:
        config.envName === 'prod' ? ecs.ContainerInsights.ENHANCED : ecs.ContainerInsights.DISABLED,
      defaultCloudMapNamespace: {
        name: config.serviceConnectNamespace,
        useForServiceConnect: true,
      },
    });
  }
}
