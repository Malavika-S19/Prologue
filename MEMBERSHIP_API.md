# PROLOGUE - Membership and Payment API

## Overview

This module implements the membership registration,
subscription plans, payment verification, membership
activation, renewal, payment recovery and administrator
management requirements.

Base URL: /api/membership

## Database migrations

Apply these files after the common database schema:

1. database/membership.sql
2. database/membership_status_audit.sql

Tables:

- membership_plans
- memberships
- payment_transactions
- membership_renewals
- membership_status_logs

No default paid plans or real membership fees are seeded.

## Environment configuration

ENABLE_MEMBERSHIP_PAYMENTS=false
RAZORPAY_MODE=test
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
MEMBERSHIP_TERMS_VERSION=

Never commit actual credentials.

Production payment processing is intentionally blocked.

## Authentication

Protected endpoints require a valid authentication cookie.

Frontend requests must include credentials.

State-changing requests require the configured frontend Origin.

Administrator endpoints additionally require the admin role.

## Public endpoints

GET /api/membership/plans

Returns active membership plans, including name,
billing period, price, currency and benefits.

GET /api/membership/terms-version

Returns the configured membership terms version.

Returns 503 when the terms version is not configured.

## Membership registration

POST /api/membership/register

Authentication required.

Example request:

{
  "registerNumber": "TEST-123",
  "department": "Computer Science",
  "interests": ["reading", "creative_writing"],
  "acceptTerms": true,
  "termsVersion": "approved-version"
}

The terms version must match the configured version.

Full name and email are obtained from the verified account.

Supported interests:

- reading
- creative_writing
- ai_stories
- poetry
- literary_competitions
- book_discussions
- literary_events

Registration creates a pending membership.

Registration alone does not activate membership.

GET /api/membership/me

Returns the authenticated user's membership details,
account information and reading interests.

## Payment order creation

POST /api/membership/payments/orders

Example request:

{
  "planId": "1",
  "requestKey": "550e8400-e29b-41d4-a716-446655440000"
}

The request key must be a UUID version 4.

The server obtains the amount from the database.

The client must never supply the payment amount.

The response contains:

- paymentId
- orderId
- planId
- amountMinor
- currency
- purpose
- status
- gatewayMode
- keyId

Amounts are expressed in paise.

Only INR is supported.

The minimum supported gateway amount is 100 paise.

Reuse the same request key when retrying the same
checkout request.

A second unresolved payment is not permitted.

## Payment verification

POST /api/membership/payments/verify

Example request:

{
  "transactionId": "123",
  "gatewayPaymentId": "pay_Example123",
  "signature": "gateway-generated-signature"
}

The transactionId is the paymentId returned by the
order creation endpoint.

The signature must be the actual gateway-generated
64-character hexadecimal signature.

The server independently verifies:

- Transaction ownership
- Gateway order identity
- Payment signature
- Payment amount and currency
- Captured payment status
- Refund status

Membership is activated or renewed only after
successful verification.

Payment application and membership updates occur
inside one database transaction.

Duplicate verification cannot extend membership twice.

## Payment recovery

POST /api/membership/payments/recover

Example request:

{
  "transactionId": "123"
}

Recovery is restricted to the transaction owner.

The server locates the original gateway order and
checks the associated payment.

A captured and verified payment activates or renews
membership exactly once.

An unpaid recoverable order may return checkout
information for the existing order.

A pending authorization must not initiate another
checkout through the recovery endpoint.

Uncertain or mismatched transactions remain unresolved.

Do not automatically create a replacement order when
the original payment state cannot be confirmed.

## Membership renewal

Monthly and yearly billing periods are supported.

Renewal extends membership from the later of:

- Existing expiry date
- Current UTC date and time

The original membership joining date is preserved.

Renewal history records previous and updated expiry dates.

Renewals are manually initiated, not automatically charged.

## Membership statuses

pending: Registered but not activated through payment.

active: Successfully activated and not expired.

expired: Membership validity has ended.

suspended: Membership suspended by an administrator.

Expired memberships are identified using the expiry date.

For early renewal, startAt may represent the next billing
period rather than the original access start date.

## Member history endpoints

GET /api/membership/me/payments?page=1

GET /api/membership/me/renewals?page=1

Members can access only their own records.

History responses exclude payment signatures,
gateway secrets and sensitive gateway references.

## Administrator endpoints

GET /api/membership/admin/plans

POST /api/membership/admin/plans

PUT /api/membership/admin/plans/:id

Example plan request:

{
  "name": "Monthly Membership",
  "billingPeriod": "monthly",
  "amountMinor": 10000,
  "benefits": "Example benefits only",
  "isActive": false
}

The example price and benefits are not approved fees.

Supported billing periods: monthly, yearly.

The billing period cannot be changed after plan creation.

Existing payment transactions preserve their original
price and billing period.

GET /api/membership/admin/members?page=1

Optional status filter:

GET /api/membership/admin/members?status=active&page=1

GET /api/membership/admin/members/:id

GET /api/membership/admin/payments?page=1

GET /api/membership/admin/renewals?page=1

PATCH /api/membership/admin/members/:id/status

Example request:

{
  "action": "suspend"
}

Supported actions: suspend, restore.

Administrators cannot manually activate unpaid memberships.

Unresolved payments prevent membership suspension.

Successful suspension and restoration are audited.

## Response conventions

Successful responses use:

{
  "success": true,
  "data": {}
}

Payment errors include a machine-readable error code.

Common payment errors:

- MEMBERSHIP_PAYMENTS_DISABLED
- PAYMENT_GATEWAY_NOT_CONFIGURED
- PAYMENT_NOT_FOUND
- PAYMENT_ALREADY_PENDING
- PAYMENT_REQUEST_CONFLICT
- PAYMENT_INVALID_STATE
- PAYMENT_SIGNATURE_INVALID
- PAYMENT_DETAILS_MISMATCH
- PAYMENT_NOT_CAPTURED
- PAYMENT_AUTHORIZATION_PENDING
- PAYMENT_REFUNDED
- PAYMENT_ORDER_RECONCILIATION_REQUIRED
- PAYMENT_ORDER_CREATION_UNCERTAIN
- PAYMENT_GATEWAY_UNAVAILABLE

The frontend must not interpret checkout completion
alone as successful membership activation.

## Security

- Verified account required for membership registration
- Server-controlled payment amounts
- Authentication and ownership checks
- Administrator role enforcement
- CSRF protection
- Rate limiting
- Payment signature verification
- Independent gateway payment verification
- Database transaction locking
- Duplicate payment protection
- No storage of card numbers, CVV or banking credentials
- No caching of membership API responses
- Membership status audit records
- Test-only gateway configuration

## Testing

Run from the backend directory:

npm.cmd test

node --env-file=.env.test --test --test-concurrency=1 tests/membership.isolated.js

node --env-file=.env.test --test --test-concurrency=1 tests/membershipHttp.isolated.js

node --env-file=.env.test --test --test-concurrency=1 tests/paymentOrder.isolated.js

node --env-file=.env.test --test --test-concurrency=1 tests/paymentActivation.isolated.js

node --env-file=.env.test --test --test-concurrency=1 tests/membershipManagement.isolated.js

node --env-file=.env.test --test --test-concurrency=1 tests/paymentRecovery.isolated.js

Latest verified regression result: 909 passed, 0 failed.

Latest recovery integration result: 23 passed, 0 failed.

Production dependency audit: 0 known vulnerabilities.

Both development and test membership tables were empty
after the final cleanup verification.

## Outstanding integration and deployment requirements

- Obtain approved membership fees and benefits.
- Publish actual membership terms before registration.
- Configure the approved terms version.
- Complete preferred genre integration with the books module.
- Complete frontend checkout and membership dashboard integration.
- Test actual Razorpay sandbox connectivity and checkout.
- Align plan validation and database constraints with the
  gateway minimum amount of 100 paise.
- Review early-renewal access handling.
- Use separate gateway environments or unique receipt
  namespaces to avoid transaction reference collisions.
- Resolve uncertain payments through manual reconciliation
  when automatic recovery cannot establish their state.
- Review refund handling before enabling real payments.
- Integrate membership data with account deletion and privacy
  policies before enabling permanent account deletion.
- Integrate membership expiry notifications in the shared
  notification module.

No actual gateway transactions have been verified.

Keep payments disabled until deployment requirements
and gateway testing are completed.
