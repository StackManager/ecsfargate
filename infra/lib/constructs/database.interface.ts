import type * as ec2 from 'aws-cdk-lib/aws-ec2';
import type * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';

/**
 * Dependency Inversion contract consumed by WorkloadStack regardless of whether
 * PostgreSQL runs in ECS+EFS (dev) or managed RDS / RDS Proxy (prod).
 */
export interface IDatabaseConstruct {
  readonly host: string;
  readonly port: number;
  readonly databaseName: string;
  readonly secret: secretsmanager.ISecret;
  readonly securityGroup: ec2.ISecurityGroup;
  readonly sslRequired: boolean;
  allowConnectionsFrom(peer: ec2.IConnectable, description: string): void;
}
