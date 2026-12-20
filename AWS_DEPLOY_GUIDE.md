# FrostPulse — Zero-Domain AWS Deployment & Under-$1 Cost Guide

You do **not** need a custom domain name (or Route 53 hosted zone) to test locally against live AWS or to host the frontend publicly over HTTPS.

---

## Cost Breakdown (Configured in `infra/template.yaml`)

| Resource | Config Applied | Monthly Cost at Low/Demo Volume |
|---|---|---|
| **DynamoDB** (5 tables + 2 GSIs) | `18 RCU` + `17 WCU` total (within **25 RCU / 25 WCU Always-Free** tier) | **\$0.00** |
| **Lambda** (8 ARM64 functions) | `WeatherPollerFunction` every `15 min` (~2,880/mo out of 1M free) + 7 API/WS handlers | **\$0.00** |
| **API Gateway HTTP API v2 + WS** | 1M requests/mo Free Tier; throttled (`10 req/s` HTTP, `5 req/s` WS); `wsClient.ts` pauses hidden tabs | **\$0.00** |
| **CloudWatch Logs** | `RetentionInDays: 7` explicit LogGroups on all 8 Lambdas (within 5 GB free tier) | **\$0.00** |
| **S3 (`voice/`, `unhoused/`)** | `7-day` lifecycle expiry; caches Polly MP3s to avoid duplicate synthesis | **\$0.00–\$0.02** |
| **Cognito** (`LITE` tier) | Standard email OTP verification (`< 50,000` MAU free tier) | **\$0.00** |
| **Step Functions** (`STANDARD`) | 4,000 transitions/mo Always-Free (~800 SOS escalations/mo free) | **\$0.00** |
| **Amazon Bedrock (`nova-micro-v1:0`) & Polly (`Kajal`)** | On-demand per brief (~0.01¢ per brief; Polly has 1M neural chars/mo 12-mo free tier) | **< \$0.05** |
| **AWS Budgets Guard** | Optional `BillingAlertEmail` triggers emails at **\$0.45**, **\$0.76**, and **\$0.90 forecasted** | **\$0.00** |
| **No VPC / No NAT Gateway / No RDS / No Route 53** | Zero-VPC design eliminates the biggest fixed hourly AWS bills | **\$0.00** |

> **Frontend Hosting (`$0` & zero domain purchase needed):**
> - **Local Testing -> Live AWS:** `http://localhost:3000` (already default `FrontendOrigin`).
> - **AWS Amplify Hosting (static export via `amplify.yml`):** Free managed HTTPS domain `https://main.<app-id>.amplifyapp.com` (15 GB served/mo Free Tier, \$0 SSR compute).
> - **Vercel Hobby:** Free managed HTTPS domain `https://<project>.vercel.app` (\$0).

---

## Step 1: Prerequisites on Windows

1. Install **AWS CLI v2** and **AWS SAM CLI**, then open a fresh terminal and authenticate:
   ```powershell
   aws configure
   aws sts get-caller-identity
   sam --version
   ```
2. In your chosen AWS region (default `us-east-1`), ensure **Amazon Bedrock** model access is active for `amazon.nova-micro-v1:0` (first invocation in modern AWS accounts auto-enables Nova models, or enable once in Bedrock Console -> Model access).

---

## Step 2: Deploy Backend to AWS & Wire Localhost (`http://localhost:3000`)

Run the helper script (replace the email with yours so AWS emails you if monthly spend ever nears `\$0.45`–`\$0.90`):

```powershell
# Generate a random 32+ char admin invite code (keep out of Git)
$invite = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 36 | ForEach-Object {[char]$_})
Write-Host "Save your AdminInviteCode securely: $invite"

.\scripts\deploy-aws.ps1 `
  -StackName frostpulse-dev `
  -Region us-east-1 `
  -FrontendOrigin "http://localhost:3000" `
  -BillingAlertEmail "your-email@example.com" `
  -AdminInviteCode $invite `
  -EnableWeatherSimulator "false" `
  -WriteFrontendEnv
```

Then start the frontend locally:
```powershell
cd frontend
npm run dev
```
Open `http://localhost:3000` — you are now testing locally against live Cognito, DynamoDB, Step Functions, Bedrock, Polly, WebSockets, and Open-Meteo on AWS!

---

## Step 3: Deploy Public Cloud Frontend Without a Domain Name

1. Push your repo to GitHub (keeping `frontend/.env.local` out of Git — it is gitignored).
2. Connect the GitHub repo in **AWS Amplify Hosting** (uses `amplify.yml` in the root, exporting pure static files for `\$0` SSR compute) or **Vercel**.
   - **Amplify automatically gives you a free HTTPS URL** like `https://main.d1a2b3c4d5e6.amplifyapp.com` — no domain purchase needed!
3. Copy the environment variables printed into `frontend/.env.local` into Amplify Console -> **Environment variables**:
   - `NEXT_PUBLIC_API_URL`
   - `NEXT_PUBLIC_WS_URL`
   - `NEXT_PUBLIC_USE_MOCK=false`
   - `NEXT_PUBLIC_ENABLE_JUDGE_DEMO=false`
   - `NEXT_PUBLIC_ENABLE_WEATHER=true`
   - `NEXT_PUBLIC_ENABLE_AI_VOICE=true`
   - `NEXT_PUBLIC_ENABLE_SOS_DISPATCH=true`
   - `NEXT_PUBLIC_STATIC_EXPORT=true`
4. Update the backend stack CORS once with your free Amplify/Vercel URL (`SecondaryFrontendOrigin`) so **both** `http://localhost:3000` and your public HTTPS URL work cleanly:
   ```powershell
   .\scripts\deploy-aws.ps1 `
     -StackName frostpulse-dev `
     -Region us-east-1 `
     -FrontendOrigin "http://localhost:3000" `
     -SecondaryFrontendOrigin "https://main.d1a2b3c4d5e6.amplifyapp.com" `
     -BillingAlertEmail "your-email@example.com" `
     -AdminInviteCode $invite
   ```
5. Trigger **Redeploy** in Amplify so the static build picks up the environment variables.

---

## Tip for Keeping Your Bill Near \$0.00
- Close idle browser tabs when you're done testing (`wsClient.ts` already pauses background polling when tabs are hidden and throttles live fallback polls to `15s` when WS is disconnected).
- If you want to pause 15-minute EventBridge weather polling completely after the hackathon: disable the `PollEvery15Minutes` EventBridge rule or delete the CloudFormation stack (`sam delete --stack-name frostpulse-dev`, noting DynamoDB tables & S3 buckets have `DeletionPolicy: Retain` so delete them manually if no longer needed).
