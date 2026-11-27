import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import { type Construct } from 'constructs';

export interface GitHubOidcStackProps extends cdk.StackProps {
  projectName: string;
  githubOwner: string;
  githubRepo: string;
  existingOidcProviderArn?: string;
}

/**
 * Configures passwordless GitHub Actions authentication to AWS via OIDC (sts:AssumeRoleWithWebIdentity)
 * with strict repository/environment subject claims and zero static IAM access keys.
 */
export class GitHubOidcStack extends cdk.Stack {
  public readonly deployRole: iam.Role;
  public readonly oidcProviderArn: string;

  public constructor(scope: Construct, id: string, props: GitHubOidcStackProps) {
    super(scope, id, props);

    const provider =
      props.existingOidcProviderArn !== undefined
        ? iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(
            this,
            'GitHubOidcProvider',
            props.existingOidcProviderArn,
          )
        : new iam.OpenIdConnectProvider(this, 'GitHubOidcProvider', {
            url: 'https://token.actions.githubusercontent.com',
            clientIds: ['sts.amazonaws.com'],
          });

    this.oidcProviderArn = provider.openIdConnectProviderArn;

    const repoSlug = `${props.githubOwner}/${props.githubRepo}`;
    const principal = new iam.FederatedPrincipal(
      this.oidcProviderArn,
      {
        StringEquals: {
          'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
        },
        StringLike: {
          'token.actions.githubusercontent.com:sub': [
            `repo:${repoSlug}:environment:dev`,
            `repo:${repoSlug}:environment:prod`,
            `repo:${repoSlug}:ref:refs/heads/main`,
          ],
        },
      },
      'sts:AssumeRoleWithWebIdentity',
    );

    this.deployRole = new iam.Role(this, 'GitHubActionsDeployRole', {
      roleName: `${props.projectName}-GitHubActions-DeployRole`,
      assumedBy: principal,
      maxSessionDuration: cdk.Duration.hours(1),
      description: `OIDC deploy role for ${repoSlug} (no static IAM keys)`,
    });

    const prefix = props.projectName.toLowerCase();

    this.deployRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'EcrAuthToken',
        actions: ['ecr:GetAuthorizationToken'],
        resources: ['*'],
      }),
    );

    this.deployRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'EcrPushPullScoped',
        actions: [
          'ecr:BatchCheckLayerAvailability',
          'ecr:BatchGetImage',
          'ecr:CompleteLayerUpload',
          'ecr:DescribeImages',
          'ecr:DescribeRepositories',
          'ecr:GetDownloadUrlForLayer',
          'ecr:InitiateLayerUpload',
          'ecr:PutImage',
          'ecr:UploadLayerPart',
        ],
        resources: [`arn:aws:ecr:${this.region}:${this.account}:repository/${prefix}-*`],
      }),
    );

    this.deployRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'EcsDeployAndScale',
        actions: [
          'ecs:DescribeServices',
          'ecs:UpdateService',
          'ecs:ListTasks',
          'ecs:DescribeTasks',
          'ecs:DescribeTaskDefinition',
          'ecs:RegisterTaskDefinition',
        ],
        resources: ['*'],
        conditions: {
          StringEquals: {
            'aws:RequestedRegion': this.region,
          },
        },
      }),
    );

    this.deployRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'CdkBootstrapAssumeRoles',
        actions: ['sts:AssumeRole'],
        resources: [`arn:aws:iam::${this.account}:role/cdk-hnb659fds-*`],
      }),
    );

    this.deployRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'CloudFormationOutputsLookup',
        actions: ['cloudformation:DescribeStacks'],
        resources: [
          `arn:aws:cloudformation:${this.region}:${this.account}:stack/${props.projectName}-*/*`,
        ],
      }),
    );

    new cdk.CfnOutput(this, 'DeployRoleArn', { value: this.deployRole.roleArn });
    new cdk.CfnOutput(this, 'OidcProviderArn', { value: this.oidcProviderArn });
    new cdk.CfnOutput(this, 'AllowedRepository', { value: repoSlug });
  }
}
