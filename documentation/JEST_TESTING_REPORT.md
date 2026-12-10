# MediLink — Jest Testing Report

## Summary

- **Test Runner:** Jest (`npm run test:jest`)
- **Total Suites:** 4 passed, 4 total
- **Total Test Cases:** 20 passed, 20 total (5 test cases per team member, 1 backend feature per member)
- **Last Executed:** `1.698 s` (`npm run test:jest`)

## Suite Breakdown (5 Test Cases per Team Member)

| Team Member | Reg. No. | Feature Tested | Test File | Cases | Result |
|---|---|---|---|---|---|
| Rajatvir Pandhi | 2410998570 | AI Safety & Emergency Triage (`safetyService.js`) | [rajatvir.aiSafety.test.js](../tests/jest/rajatvir.aiSafety.test.js) | 5 | PASS |
| Simran Arora | 2410998585 | Hospital Authoritative Pricing (`pricing.js`) | [simran.hospitalPricing.test.js](../tests/jest/simran.hospitalPricing.test.js) | 5 | PASS |
| Raksham Sharma | 24109985871 | Razorpay Signature & Webhook HMAC (`signatureVerification.js`) | [raksham.paymentSignature.test.js](../tests/jest/raksham.paymentSignature.test.js) | 5 | PASS |
| Rehat Singh Jagirdar | 2410998574 | Auth JWT & RBAC Middleware (`verifyToken.js`, `requireRole.js`) | [rehat.authRbac.test.js](../tests/jest/rehat.authRbac.test.js) | 5 | PASS |

## Test Cases Covered

### 1. Rajatvir Pandhi — AI Safety & Emergency Triage (`tests/jest/rajatvir.aiSafety.test.js`)
1. Detects severe chest pain with breathlessness (`cardiac_respiratory`) as a medical emergency.
2. Respects negation (`"I do not have chest pain"`) without false-positive emergency escalation.
3. Detects self-harm risk (`"I want to die"`) and returns crisis helplines with doctor cards suppressed.
4. Safety layer overrides non-emergency LLM urgency to `EMERGENCY` and suppresses routine recommendations.
5. Filters unsafe LLM diagnostic/prescription claims (`unsafeOutputFiltered: true`) and adds boundary redirect notes.

### 2. Simran Arora — Hospital Authoritative Pricing (`tests/jest/simran.hospitalPricing.test.js`)
1. `validateFeePaise` accepts `0` paise (free consultation) and `>= 100` paise integers.
2. `validateFeePaise` rejects negative values and paid fees below `100` paise.
3. `validateFeePaise` rejects floating-point numbers and respects `allowNull: true`.
4. `resolveConsultationFee` applies the 3-level hierarchy (`Doctor > Category > Hospital`).
5. `resolveConsultationFee` preserves an explicit `0` paise doctor fee without falling back.

### 3. Raksham Sharma — Razorpay Signature & Webhook Verification (`tests/jest/raksham.paymentSignature.test.js`)
1. `verifyPaymentSignature` returns `true` for a valid HMAC-SHA256 `orderId|paymentId` digest.
2. `verifyPaymentSignature` returns `false` when `paymentId` or signature is tampered.
3. `verifyPaymentSignature` returns `false` when required inputs are missing.
4. `verifyWebhookSignature` validates raw-Buffer webhook bodies against `webhook_secret`.
5. `timingSafeHexEqual` safely rejects non-64-char hex or mismatched digests.

### 4. Rehat Singh Jagirdar — Auth JWT & RBAC (`tests/jest/rehat.authRbac.test.js`)
1. `verifyToken` rejects missing `Authorization: Bearer` headers with `401 AppError`.
2. `verifyToken` decodes valid JWTs, attaches `{ userId, role }` to `req.user`, and calls `next()`.
3. `verifyToken` forwards `JsonWebTokenError` to `next(err)` on tampered tokens.
4. `requireRole` allows requests matching permitted roles (`doctor`, `admin`).
5. `requireRole` denies unauthorized roles with `403` and unauthenticated requests with `401`.

## How to Run

```bash
npm run test:jest
```
