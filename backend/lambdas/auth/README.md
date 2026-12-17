# Authentication and user management

Cognito handles password authentication and sends email verification codes. The SAM template configures a confidential Cognito client, HTTP API v2, an authentication Lambda, and `FrostPulse_Users`. The table uses Cognito `sub` as `userId`, with the documented `role-index` and `expiresAt` TTL. DynamoDB is the source for the current application role and profile. The server validates an optional invitation before creating an HQ admin. Responders are members with duty enabled.

Signup returns a pending-verification response. Email confirmation enables login, which returns the existing `AuthResponse` format. If Cognito accepted signup and the initial DynamoDB write failed, verified login can recover the profile from Cognito attributes. Conditional writes preserve an existing profile during concurrent login.

API Gateway verifies the JWT signature, issuer, audience and expiration. Lambda checks that the authenticated token is a verified-email ID token, then fetches the profile by its subject. Profile and duty updates require a member account and accept only approved fields. Future admin APIs should use the same trusted claims and enforce the current DynamoDB role and jurisdiction server-side.

The browser keeps the session per tab and refreshes after an HTTP 401. Logout clears the local session and requests refresh-token revocation. An already issued ID token can remain valid at API Gateway until its ten-minute expiration. On a revocation service failure, sign-out still clears the browser tab. The mock Judge configuration uses synthetic browser data and cannot issue Cognito tokens. Use a separate browser profile for the demo if you also use the AWS-connected app.

## Local checks

With Python and Node installed, run the following from the repository root. Boto3 stubs validate Cognito calls, and DynamoDB interactions use local test doubles.

```powershell
python -m pip install --target .venv/validation boto3 cfn-lint
$env:PYTHONPATH = ".venv/validation;backend"
python -m unittest discover -s backend/lambdas/auth -v
python -m compileall -q backend
python -c "from cfnlint.runner import main; main()" infra/template.yaml
Set-Location frontend
npm ci
npx tsc --noEmit --incremental false
npm run build
```

For the offline browser demo, set `NEXT_PUBLIC_USE_MOCK=true` and `NEXT_PUBLIC_ENABLE_JUDGE_DEMO=true` in `frontend/.env.local`, leave the WebSocket URL empty, and run `npm run dev` from `frontend`.

## AWS setup after deployment approval

Use the team's approved AWS account and region. Confirm ownership of any existing `FrostPulse_Users` table before deployment. The template defines the named table; if it already exists outside this stack, reconcile ownership or import it before creating a change set. The template retains the table on stack deletion or replacement.

```powershell
sam validate --lint -t infra/template.yaml
sam build -t infra/template.yaml
sam deploy --guided
```

Set `FrontendOrigin` to the exact browser origin, such as `http://localhost:3000` for local testing. Supply a randomly generated `AdminInviteCode` of at least 32 URL-safe characters through the deployment environment when admin enrollment is needed. The default empty value disables it. Keep the invitation out of Git and the frontend environment. Decline to save guided deployment arguments if you supply the invitation. Cognito generates the app-client secret, and Lambda retrieves it with a pool-scoped IAM permission. The Lambda environment receives `USER_POOL_ID`, `USER_POOL_CLIENT_ID`, `USERS_TABLE`, and `ADMIN_INVITE_CODE` from SAM. Check the target pool's Cognito email delivery quotas before inviting testers.

After deployment, use the `HttpApiUrl` output to configure the frontend and restart the dev server or rebuild the Amplify app.

```dotenv
NEXT_PUBLIC_API_URL=https://your-http-api.execute-api.your-region.amazonaws.com
NEXT_PUBLIC_USE_MOCK=false
NEXT_PUBLIC_ENABLE_JUDGE_DEMO=false
NEXT_PUBLIC_WS_URL=
```

## AWS integration checks

1. Sign up a member, confirm the verification email arrives, try a bad code, then verify the correct code. Repeated signup should return HTTP 409, and login before verification should lead back to verification.
2. Sign in with the correct password and check the Cognito subject against the DynamoDB `userId`. Finish onboarding, change a profile field, and sign in again to confirm it persisted.
3. Request `GET /users/me` using the ID token. Repeat with a missing token, a malformed or tampered token, an expired token, and a token from a different app client. Expect HTTP 401. A Cognito access token should also be rejected by the application.
4. Open `/admin` as a member and verify the route returns the user to the member app. Verify the profile update endpoint rejects role or scope changes. Test admin signup with a missing, wrong, and valid invitation, then verify the admin can reach `/admin` and receives HTTP 403 from member profile mutations.
5. Refresh a session after the ID token expires. Sign out and verify Cognito rejects further refresh attempts. Check that the allowed browser origin can make requests and a different origin receives no CORS permission.
6. Confirm the AWS API returns HTTP 404 for the Judge route and the AWS-connected frontend omits the demo controls.

Weather, dispatch, realtime alerts and the command-center data APIs remain on their existing prototype integrations. Use synthetic data while those modules are under development.
