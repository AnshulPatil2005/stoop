#!/usr/bin/env bash
# Deploys the sentinel next to one Amplify environment of the Stoop app.
#
#   cd functions && ./deploy.sh preview https://<the environment's URL>
#
# Needs the AWS CLI signed in to the account that owns the Amplify app, and
# Node 22. What it creates, all in the CLI's default region:
#   - an SSM SecureString with the Web Push (VAPID) private key
#   - an S3 bucket for the packaged function code (a few hundred KB)
#   - a CloudFormation stack "stoop-<env>": the function, its public URL,
#     a 6-hourly schedule, a schedule group for round deadlines, two IAM roles
# Then it prints the two variables to set on the Amplify environment.
set -euo pipefail

ENV="${1:-preview}"
APP_URL="${2:?Pass the environment URL, e.g. https://preview.abc123.amplifyapp.com}"
APP_URL="${APP_URL%/}"
STACK="stoop-${ENV}"
cd "$(dirname "$0")"

json() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const v=JSON.parse(s)$1;if(v==null)process.exit(1);process.stdout.write(String(v))})"; }

echo "Reading the ${ENV} backend..."
INFO="$(cd .. && aws amplifygen3 backend info --env "$ENV" --output json)"
BACKEND_URL="$(printf %s "$INFO" | json .BackendUrl)"
PUBLISHABLE_KEY="$(printf %s "$INFO" | json .PublishableKey)"
BRANCH_ARN="$(printf %s "$INFO" | json .BranchArn)"
REGION="$(printf %s "$BRANCH_ARN" | cut -d: -f4)"
ACCOUNT="$(printf %s "$BRANCH_ARN" | cut -d: -f5)"
export AWS_REGION="$REGION" AWS_DEFAULT_REGION="$REGION"

echo "Installing and bundling..."
npm ci --no-audit --no-fund >/dev/null
npm run build >/dev/null

# One VAPID key pair per app; the private half never leaves .secrets/ and SSM.
mkdir -p ../.secrets
if [ ! -s ../.secrets/vapid.json ]; then
  node -e "import('web-push').then(w=>process.stdout.write(JSON.stringify(w.generateVAPIDKeys())))" > ../.secrets/vapid.json
fi
VAPID_PUBLIC="$(json .publicKey < ../.secrets/vapid.json)"
PARAM="/stoop/${ENV}/vapid-private-key"
# Through a file in .secrets/ (ignored by git), so the key is never on a command line.
json .privateKey < ../.secrets/vapid.json > ../.secrets/vapid-private-key.txt
aws ssm put-parameter --name "$PARAM" --type SecureString --overwrite \
  --value "file://../.secrets/vapid-private-key.txt" >/dev/null

BUCKET="stoop-sentinel-${ACCOUNT}-${REGION}"
if ! aws s3api head-bucket --bucket "$BUCKET" 2>/dev/null; then
  echo "Creating ${BUCKET} for the function code..."
  if [ "$REGION" = "us-east-1" ]; then
    aws s3api create-bucket --bucket "$BUCKET" >/dev/null
  else
    aws s3api create-bucket --bucket "$BUCKET" --create-bucket-configuration "LocationConstraint=${REGION}" >/dev/null
  fi
  aws s3api put-public-access-block --bucket "$BUCKET" \
    --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
fi

echo "Deploying ${STACK}..."
aws cloudformation package --template-file template.yaml --s3-bucket "$BUCKET" --s3-prefix "$STACK" \
  --output-template-file packaged.yaml >/dev/null
aws cloudformation deploy --template-file packaged.yaml --stack-name "$STACK" \
  --capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND --no-fail-on-empty-changeset \
  --parameter-overrides \
    "BackendUrl=${BACKEND_URL}" "PublishableKey=${PUBLISHABLE_KEY}" "BranchArn=${BRANCH_ARN}" \
    "AppUrl=${APP_URL}" "VapidPublicKey=${VAPID_PUBLIC}" "VapidPrivateKeyParam=${PARAM}"

NOTIFY_URL="$(aws cloudformation describe-stacks --stack-name "$STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='NotifyUrl'].OutputValue" --output text)"

cat <<EOF

Done. Now give the app the sentinel's address and the public push key, and redeploy it:

  aws amplifygen3 var set VITE_NOTIFY_URL ${NOTIFY_URL} --env ${ENV}
  aws amplifygen3 var set VITE_VAPID_PUBLIC_KEY ${VAPID_PUBLIC} --env ${ENV}
  aws amplifygen3 deploy --env ${ENV}

Try the scheduled run by hand:
  aws lambda invoke --function-name ${STACK}-sentinel --payload '{"action":"sentinel"}' \\
    --cli-binary-format raw-in-base64-out sentinel-out.json && cat sentinel-out.json
EOF
