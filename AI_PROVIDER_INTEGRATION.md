# Prologue AI Provider Integration

## Overview

The AI Stories module uses Gemini as the primary provider
and Groq as the fallback provider.

Both providers are accessed using native Node.js fetch.
No additional AI SDK dependencies are required.

## Implementation Files

- backend/config/aiConfig.js
- backend/services/ai/aiProviderService.js
- backend/services/ai/geminiProvider.js
- backend/services/ai/groqProvider.js
- backend/services/ai/providerErrors.js
- backend/services/ai/responseValidator.js

## Environment Configuration

Configure these variables in backend/.env:

GEMINI_API_KEY=<your-key>
GROQ_API_KEY=<your-key>
AI_PRIMARY_PROVIDER=gemini
AI_FALLBACK_PROVIDER=groq
GEMINI_MODEL=gemini-helium
GROQ_MODEL=openai/gpt-oss-120b
AI_REQUEST_TIMEOUT_MS=60000
AI_MAX_PROVIDER_ATTEMPTS=2
ENABLE_AI_GENERATION=false

Never commit actual API keys.

The configured models are provisional until live generation
compatibility is verified.

## Fallback Policy

Gemini is attempted first.

Groq is attempted only for eligible temporary failures:

- Rate limits
- Network errors
- Timeouts
- Provider server errors

Fallback is not allowed for:

- Safety refusals
- Invalid credentials
- Invalid prompts
- Invalid provider responses
- Non-retryable request errors

Maximum attempts: two.
Timeout applies separately to each provider.

## Security

- API keys transmitted through request headers.
- Automatic HTTP redirects disabled.
- Provider error details sanitized.
- Prompt and response length validation.
- Provider response structure validation.
- Token usage metadata validation.
- Gemini thought content excluded.
- Live generation disabled by default.

## Testing

Run the AI-specific tests from the backend directory:

    node --test --test-concurrency=1 tests/aiProviderService.test.js tests/aiProviderSecurity.test.js

Verified results:

- AI provider tests: 23 passed
- AI security tests: 18 passed
- Existing standard backend tests: 225 passed
- Isolated security tests: 25 passed
- Total executed tests: 291 passed
- Failed tests: 0
- npm audit: 0 reported vulnerabilities

All AI tests use mocked provider responses.

Fourteen original permanent deletion tests remain deferred
pending review of the expanded database schema.

## Pending Work

- Live model compatibility verification
- Provider billing and free-tier verification
- Global provider quota enforcement
- Response body size limits
- Actual network timeout verification
- Structured story generation and validation
- Atomic credit reservation and settlement
- Idempotency and reservation recovery
- Database provider attempt logging
- Story generation API routes
- Production integration

The provider layer is not yet production-ready.

Keep ENABLE_AI_GENERATION=false until the required
generation safeguards are implemented and verified.
