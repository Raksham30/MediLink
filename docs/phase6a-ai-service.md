# Phase 6A: AI Service Foundation, Conversations & Safety

## Overview
`services/ai-service` (port `5006`, database `ai-db`) provides a bounded, privacy-preserving health information and care-navigation assistant powered by Groq (`groq-sdk`) and Zod structured output validation.

## Model Selection & Structured Outputs
- Default model: `openai/gpt-oss-20b` (configurable via `GROQ_MODEL`).
- Uses Groq's native `response_format: { type: "json_schema", json_schema: { name: "health_navigation_response", strict: true, schema } }` for constrained decoding on supported models, with `json_object` + Zod validation fallback for other models.
- On a malformed or schema-invalid response, the service performs **one controlled regeneration** and then falls back to a safe conservative response (`PROMPT_CLINICAL_REVIEW` + General Medicine + 112 emergency guidance). Raw invalid JSON never reaches the client.

## Privacy, Boundaries & Clinical Governance
- **Isolation**: `ai-service` has its own database (`ai-db`) and never accesses other services' databases, medical reports, prescriptions, appointments, or payments.
- **No PII to LLM**: Only the last `AI_MAX_CONTEXT_MESSAGES` (default `12`) sanitized `{ role, content }` messages (max `2000` chars each) and the allowlisted specializations are sent to Groq. JWTs, user IDs, phone numbers, coordinates, and medical records are never sent.
- **Retention**: `Conversation` and `Message` documents include a MongoDB TTL index on `expiresAt` (`AI_CONVERSATION_RETENTION_DAYS`, default `30`).
- **Clinical & Legal Notice**: Real patient use requires clinical safety review, a formal privacy impact assessment, and review of the LLM provider's data-handling terms (zero-data-retention / BAA / DPDP compliance). Use fictional symptom data for demo and testing.

## Endpoints
- `GET /health` — Reports `{ status, service, llmConfigured, model }` without exposing secrets.
- `POST /api/ai/conversations` — Create a private conversation.
- `GET /api/ai/conversations` — List authenticated user's conversations.
- `GET /api/ai/conversations/:id` — Fetch conversation and messages (ownership enforced).
- `PATCH /api/ai/conversations/:id` — Rename or archive/activate conversation (ownership enforced).
- `DELETE /api/ai/conversations/:id` — Delete conversation and its messages (ownership enforced).
- `POST /api/ai/conversations/:id/messages` — Send a message (per-user minute & daily rate limits applied).
- `POST /api/ai/chat/temporary` — Ephemeral non-saved chat turn (per-user rate limits applied).
