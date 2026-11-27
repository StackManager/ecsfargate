import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, it } from 'vitest';
import { GitHubOidcStack } from '../lib/stacks/github-oidc.stack';

describe('GitHubOidcStack', () => {
  it('creates OIDC provider and deploy role restricted to StackManager/ecsfargate with no static keys', () => {
    const app = new cdk.App();
    const stack = new GitHubOidcStack(app, 'TestOidcStack', {
      projectName: 'OsEcs',
      githubOwner: 'StackManager',
      githubRepo: 'ecsfargate',
    });

    const template = Template.fromStack(stack);

    template.resourceCountIs('Custom::AWSCDKOpenIdConnectProvider', 1);
    template.resourceCountIs('AWS::IAM::User', 0);
    template.resourceCountIs('AWS::IAM::AccessKey', 0);

    template.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'OsEcs-GitHubActions-DeployRole',
      AssumeRolePolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
              StringEquals: {
                'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
              },
              StringLike: {
                'token.actions.githubusercontent.com:sub': [
                  'repo:StackManager/ecsfargate:environment:dev',
                  'repo:StackManager/ecsfargate:environment:prod',
                  'repo:StackManager/ecsfargate:ref:refs/heads/main',
                ],
              },
            },
          }),
        ]),
      },
    });
  });

  it('reuses existing OIDC provider ARN without creating a duplicate provider', () => {
    const app = new cdk.App();
    const stack = new GitHubOidcStack(app, 'TestReuseOidcStack', {
      projectName: 'OsEcs',
      githubOwner: 'StackManager',
      githubRepo: 'ecsfargate',
      existingOidcProviderArn:
        'arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com',
    });

    const template = Template.fromStack(stack);
    template.resourceCountIs('Custom::AWSCDKOpenIdConnectProvider', 0);
    template.resourceCountIs('AWS::IAM::Role', 1);
  });
});
