# Lambda Deployment Guide

## 1. Install dependencies
```bash
cd lambda
npm install
```

## 2. Zip for upload
```bash
zip -r function.zip index.js node_modules package.json
```

## 3. Create Lambda in AWS Console

- Runtime: **Node.js 20.x**
- Architecture: **x86_64**
- Handler: `index.handler`
- Memory: **256 MB** (increase if paginating many contacts)
- Timeout: **30 seconds**

## 4. Attach IAM Role to the Lambda

Create an execution role with these permissions:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "connect:SearchContacts",
        "connect:DescribeContact",
        "connect:ListContactEvaluations",
        "connect:DescribeContactEvaluation",
        "connect:GetMetricDataV2",
        "connect:ListEvaluationForms",
        "connect:DescribeEvaluationForm"
      ],
      "Resource": [
        "arn:aws:connect:<region>:<account-id>:instance/<instance-id>",
        "arn:aws:connect:<region>:<account-id>:instance/<instance-id>/*"
      ]
    },
    {
      "Effect": "Allow",
      "Action": [
        "logs:CreateLogGroup",
        "logs:CreateLogStream",
        "logs:PutLogEvents"
      ],
      "Resource": "arn:aws:logs:*:*:*"
    }
  ]
}
```

## 5. Set Environment Variables on the Lambda

| Variable             | Value                          |
|----------------------|--------------------------------|
| `CONNECT_INSTANCE_ID`| Your Amazon Connect instance ID|
| `AWS_ACCOUNT_ID`     | Your 12-digit AWS account ID   |
| `ALLOWED_ORIGIN`     | Your React app URL (for CORS)  |

> `AWS_REGION` is automatically set by Lambda to the region it runs in.

## 6. Create API Gateway (HTTP API)

1. Go to **API Gateway → Create API → HTTP API**
2. Add integration: select your Lambda function
3. Add routes:
   - `GET /evaluations`
   - `GET /metrics`
   - `GET /forms`
4. Enable **CORS** in API Gateway:
   - Allowed Origins: your React app URL
   - Allowed Methods: `GET, OPTIONS`
   - Allowed Headers: `Content-Type`
5. **Deploy** the API — note the **Invoke URL** (e.g. `https://abc123.execute-api.us-east-1.amazonaws.com`)

## 7. Connect React app to the Lambda

Create a `.env` file in the React project root:

```
REACT_APP_API_URL=https://abc123.execute-api.us-east-1.amazonaws.com
```

Then restart the dev server:
```bash
npm start
```

The report will switch from demo data to live Amazon Connect data automatically.

## Architecture

```
Browser (React)
     │
     │  GET /evaluations?startTime=...&endTime=...
     ▼
API Gateway (HTTP API)
     │
     ▼
Lambda (index.js)           ← runs with IAM role, no keys needed
     │
     ├── SearchContacts
     ├── ListContactEvaluations
     ├── DescribeContactEvaluation
     └── GetMetricDataV2
          │
          ▼
    Amazon Connect
```
