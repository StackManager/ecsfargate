import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as route53Targets from 'aws-cdk-lib/aws-route53-targets';
import { Construct } from 'constructs';

export interface EdgeAlbProps {
  vpc: ec2.IVpc;
  domainName: string;
  hostedZoneId: string;
  webDomain: string;
  apiDomain: string;
}

export interface RegisterServiceRouteProps {
  id: string;
  hostHeader: string;
  priority: number;
  port: number;
  healthCheckPath: string;
}

/**
 * Shared Application Load Balancer with ACM HTTPS termination, HTTP->HTTPS redirect,
 * and Route 53 Alias records for stable frontend and API subdomains.
 */
export class EdgeAlbConstruct extends Construct {
  private readonly vpc: ec2.IVpc;
  public readonly alb: elbv2.ApplicationLoadBalancer;
  public readonly albSecurityGroup: ec2.SecurityGroup;
  public readonly httpsListener: elbv2.ApplicationListener;

  public constructor(scope: Construct, id: string, props: EdgeAlbProps) {
    super(scope, id);
    this.vpc = props.vpc;

    const hostedZone = route53.HostedZone.fromHostedZoneAttributes(this, 'HostedZone', {
      hostedZoneId: props.hostedZoneId,
      zoneName: props.domainName,
    });

    const certificate = new acm.Certificate(this, 'TlsCertificate', {
      domainName: props.webDomain,
      subjectAlternativeNames: [props.apiDomain],
      validation: acm.CertificateValidation.fromDns(hostedZone),
    });

    this.albSecurityGroup = new ec2.SecurityGroup(this, 'AlbSecurityGroup', {
      vpc: props.vpc,
      description: 'Public HTTPS/HTTP ingress for shared ALB',
      allowAllOutbound: true,
    });
    this.albSecurityGroup.addIngressRule(
      ec2.Peer.anyIpv4(),
      ec2.Port.tcp(80),
      'Allow HTTP for HTTPS redirect',
    );
    this.albSecurityGroup.addIngressRule(
      ec2.Peer.anyIpv4(),
      ec2.Port.tcp(443),
      'Allow public HTTPS',
    );

    this.alb = new elbv2.ApplicationLoadBalancer(this, 'SharedAlb', {
      vpc: props.vpc,
      internetFacing: true,
      securityGroup: this.albSecurityGroup,
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
    });

    this.alb.addListener('HttpRedirectListener', {
      port: 80,
      defaultAction: elbv2.ListenerAction.redirect({
        protocol: 'HTTPS',
        port: '443',
        permanent: true,
      }),
    });

    this.httpsListener = this.alb.addListener('HttpsListener', {
      port: 443,
      certificates: [certificate],
      defaultAction: elbv2.ListenerAction.fixedResponse(404, {
        contentType: 'application/json',
        messageBody: JSON.stringify({ errorCode: 'ROUTE_NOT_FOUND', message: 'Unknown host' }),
      }),
    });

    new route53.ARecord(this, 'WebAliasRecord', {
      zone: hostedZone,
      recordName: props.webDomain,
      target: route53.RecordTarget.fromAlias(new route53Targets.LoadBalancerTarget(this.alb)),
    });

    new route53.ARecord(this, 'ApiAliasRecord', {
      zone: hostedZone,
      recordName: props.apiDomain,
      target: route53.RecordTarget.fromAlias(new route53Targets.LoadBalancerTarget(this.alb)),
    });
  }

  public registerService(props: RegisterServiceRouteProps): elbv2.ApplicationTargetGroup {
    const targetGroup = new elbv2.ApplicationTargetGroup(this, `${props.id}TargetGroup`, {
      vpc: this.vpc,
      port: props.port,
      protocol: elbv2.ApplicationProtocol.HTTP,
      targetType: elbv2.TargetType.IP,
      deregistrationDelay: cdk.Duration.seconds(15),
      healthCheck: {
        path: props.healthCheckPath,
        interval: cdk.Duration.seconds(15),
        timeout: cdk.Duration.seconds(5),
        healthyThresholdCount: 2,
        unhealthyThresholdCount: 3,
        healthyHttpCodes: '200',
      },
    });

    this.httpsListener.addAction(`${props.id}HostRule`, {
      priority: props.priority,
      conditions: [elbv2.ListenerCondition.hostHeaders([props.hostHeader])],
      action: elbv2.ListenerAction.forward([targetGroup]),
    });

    return targetGroup;
  }
}
