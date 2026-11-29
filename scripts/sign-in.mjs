import { execFileSync } from "node:child_process";

/**
 * What a script that calls a stack as a test user needs: the stack's public
 * facts from Parameter Store and an access token from the base pool's ci
 * client. scripts/e2e.mjs and scripts/playtest-grant.mjs share it.
 *
 * A parameter is read with whatever AWS credentials are in the environment:
 * the plan role's profile on a laptop, the apply role in a workflow. Sign-in
 * is Cognito's unauthenticated InitiateAuth call, made directly, so the
 * password, which the caller takes from the environment, never reaches a
 * shell or a process list.
 */

export const region = process.env.AWS_REGION ?? "us-east-1";

/** The stack's parameter `name`, under /heat/<stack>/. */
export function parameter(stack, name) {
  return execFileSync("aws", ["ssm", "get-parameter", "--name", `/heat/${stack}/${name}`, "--region", region, "--query", "Parameter.Value", "--output", "text"], {
    encoding: "utf8",
    env: { ...process.env, MSYS_NO_PATHCONV: "1" },
  }).trim();
}

/** An access token for `username`, through the password-flow client `clientId`. */
export async function signIn(clientId, username, password) {
  const response = await fetch(`https://cognito-idp.${region}.amazonaws.com/`, {
    method: "POST",
    headers: { "content-type": "application/x-amz-json-1.1", "x-amz-target": "AWSCognitoIdentityProviderService.InitiateAuth" },
    body: JSON.stringify({ AuthFlow: "USER_PASSWORD_AUTH", ClientId: clientId, AuthParameters: { USERNAME: username, PASSWORD: password } }),
  });
  const body = await response.json();
  if (!response.ok || !body.AuthenticationResult?.AccessToken) {
    throw new Error(`sign-in failed: ${body.__type ?? response.status} ${body.message ?? ""}`.trim());
  }
  return body.AuthenticationResult.AccessToken;
}
