# High-Level Design: Maya, Kapture Finance Voice Collections Agent

**Version:** 1.0 · **Scope:** assessment demo / mock integration

## 1. Architecture and latency budget

### Required interaction sequence (Mermaid source)

```mermaid
sequenceDiagram
    autonumber
    actor Customer
    participant Telephony as Telephony / SIP
    participant Vapi as Vapi Engine
    participant STT as Deepgram STT
    participant LLM as GPT-4o (Orchestrator)
    participant Server as Mock Webhook API
    participant TTS as ElevenLabs TTS
    Customer->>Telephony: Answers call
    Telephony->>Vapi: Stream audio
    Vapi->>STT: Real-time audio stream
    STT-->>Vapi: Transcribed text stream
    rect rgb(240, 240, 240)
        note over Vapi,LLM: Auth phase - no debt disclosed
        Vapi->>LLM: Conversation state + transcript
        LLM-->>Vapi: Ask for last 4 PAN digits
        Vapi->>TTS: Synthesize speech
        TTS-->>Customer: Play audio
        Customer->>Vapi: Speaks verification code
        Vapi->>LLM: Transcript
        LLM->>Server: verify_customer(ACC-88392, code)
        Server-->>LLM: verified true or false
    end
    rect rgb(220, 245, 220)
        note over Vapi,LLM: Negotiation phase - verified customer only
        LLM-->>Vapi: Disclose approved account facts and ask PTP
        Vapi->>TTS: Audio output
        TTS-->>Customer: Play audio
        Customer->>Vapi: States PTP
        LLM->>Server: log_promise_to_pay(date, amount)
        LLM->>Server: send_payment_link(channel)
    end
    LLM-->>Vapi: Final polite goodbye
    Vapi->>Customer: End call
```

```mermaid
flowchart LR
  A["Outbound call: PSTN / Vapi"] --> B["Deepgram Nova-2 STT"]
  B --> C["Vapi orchestration + GPT-4o-mini"]
  C -->|"tool calls"| D["Mock webhook API"]
  D --> C
  C --> E["ElevenLabs / Cartesia TTS"]
  E --> A
  C --> F["Metrics and audit logs"]
```

| Hop | Target | Design choice |
|---|---:|---|
| Telephony ingress/egress | 200 ms | Vapi-managed PSTN/Web Call |
| Speech-to-text | 200 ms | Deepgram Nova-2 streaming |
| LLM first byte | 400 ms | GPT-4o-mini, temperature 0.1, concise prompt |
| TTS synthesis | 300 ms | streaming Cartesia or ElevenLabs |
| Network/tool allowance | 100 ms | colocated webhook, short JSON responses |
| **Target end-to-end** | **1,200 ms** | measured p50; alert when exceeded |

Tool calls are not on every conversational turn; their latency is recorded separately. The agent uses streamed STT/TTS and a concise response policy to reduce perceived delay.

## 2. Conversation state machine

```mermaid
stateDiagram-v2
  [*] --> INIT
  INIT --> AUTH_PENDING: greeting and target-name check
  AUTH_PENDING --> AUTHENTICATED: verify_customer(status=success)
  AUTH_PENDING --> AUTH_PENDING: first verification failure / retry
  AUTH_PENDING --> CALL_ENDED: second failure, third party, wrong number, DNC
  AUTHENTICATED --> NEGOTIATION: disclose tool-returned account facts
  NEGOTIATION --> PTP_COLLECTED: date + amount confirmed and PTP logged
  NEGOTIATION --> ESCALATED: hardship or dispute
  PTP_COLLECTED --> CALL_ENDED: link/disposition logged
  ESCALATED --> CALL_ENDED: escalation/disposition logged
  NEGOTIATION --> CALL_ENDED: already paid / DNC / no input
```

**Hard invariant:** `AUTH_PENDING → AUTHENTICATED` is possible only when `verify_customer` returns `status: success`. The prompt prohibits account, debt, overdue, loan, EMI, payment-link, and repayment disclosures in all pre-authentication states. A production implementation should enforce this additionally in deterministic middleware, not prompt text alone.

## 3. Intents and entities

| Intent | Required entities | Action |
|---|---|---|
| Confirm_Identity | `Verification_Code` (string) | `verify_customer` |
| Promise_To_Pay | `PTP_Date` (ISO-8601), `PTP_Amount` (number) | log PTP; offer link |
| Hardship_Claim | `Hardship_Reason` (string) | safe acknowledgement; escalate |
| Dispute_Debt | dispute notes | escalate |
| Already_Paid | date/channel/reference if provided | disposition `ALREADY_PAID` |
| Request_DNC | none | immediately disposition `DO_NOT_CALL` |
| Wrong_Person | none | `WRONG_PERSON` / `WRONG_NUMBER` |

## 4. Tool/API specifications

All tool requests are HTTPS POSTs to `/vapi/tools`; all responses are JSON. In production, requests require Vapi signature verification, replay protection, service authentication, schema validation, and idempotency keys.

| Tool | Request fields | Successful response / purpose |
|---|---|---|
| `verify_customer` | `verification_code` | `status`, masked name, opaque customer ID, and only then approved account facts |
| `log_promise_to_pay` | `account_id`, `ptp_date`, `amount` | `status`, opaque PTP ID |
| `send_payment_link` | `account_id`, `channel` | queued status; never expose a raw production URL verbally |
| `escalate_to_agent` | `account_id`, `reason`, `notes` | queued status, case ID |
| `mark_disposition` | `account_id`, `status`, `notes` | logged status and disposition ID |

Complete JSON Schema definitions are in `vapi-tools.json`. The mock tool backend returns an envelope compatible with Vapi tool-call result processing.

## 5. Authentication and data safety

- Authentication uses a customer-provided proof, then a server-side verification. The demo accepts `1234`; production must verify against a secure identity service and must not store raw PAN/Aadhaar/DOB in logs.
- Pre-auth logs contain only a call ID and masked target label (`Rahul S****`).
- Data minimization: return only the fields necessary for the next step; avoid account numbers and full PII in spoken text.
- Encrypt API traffic in transit; encrypt databases and recordings at rest. Apply role-based access, retention periods, access audits, and key rotation.
- Generate payment links only through an approved payment provider and bind them to a short TTL, customer/account, and one-time token.

## 6. Compliance and guardrails

- Calling window: 08:00–19:00 customer-local time. The dialer must suppress outside-window calls; the assistant also logs `OUTSIDE_CALL_WINDOW` as a fallback.
- No third-party disclosure: if the person is not authenticated, reveal neither purpose nor financial information.
- DNC is immediate: record the request and terminate without persuasion.
- Language is respectful and non-coercive. No threats, harassment, public disclosure, invented legal consequences, or unauthorized fees/waivers.
- Maya cannot grant a settlement or discount; any offer beyond a configured standard option requires human escalation. Specifically, it cannot offer waivers above 10% (or any waiver absent an approved policy/tool response).
- Before launch, Kapture Finance must obtain legal/compliance approval against its applicable RBI obligations, product policy, consent rules, and recording notice requirements. This demo is not legal advice.

## 7. Edge-case routing

| Situation | Response | Tool/disposition |
|---|---|---|
| Verification fails | one retry; then do not disclose and end | `AUTH_FAILED` |
| Third party / wrong person | request availability only, no purpose | `WRONG_PERSON` |
| Wrong number | acknowledge and end | `WRONG_NUMBER` |
| DNC request | immediately stop | `DO_NOT_CALL` |
| Already paid | collect optional channel/date/reference; explain reconciliation 24–48h | `ALREADY_PAID` |
| Disputed amount | do not debate; send to grievance/human queue | `ESCALATED` |
| Financial hardship | acknowledge; offer only approved standard options; escalate | `ESCALATED` |
| Abusive caller | one boundary warning, then end | `ABUSIVE_CALLER` |
| Silence/voicemail | two re-prompts, then end | `NO_INPUT` |
| English/Hindi switch | confirm language and switch | continue current safe state |
| Tool/API failure | no disclosure beyond current state; apologise and escalate if authenticated | `ESCALATED` / retry policy |

## 8. Observability and operations

| Metric | Definition | Why it matters |
|---|---|---|
| Containment rate | resolved calls without human escalation / connected calls | automation effectiveness |
| PTP rate | valid PTP dispositions / authenticated calls | repayment commitment effectiveness |
| First-call resolution | calls with valid final disposition / connected calls | flow completeness |
| Authentication success | verified callers / identity attempts | identity-flow friction |
| Pre-auth disclosure violations | prohibited phrase detections before verification | critical privacy metric; target zero |
| p50/p95 turn latency | STT + LLM + TTS timing per turn | protects the <1.2s target |
| Tool success/timeout rate | successful tool calls / attempted calls | operational reliability |
| DNC processing latency | time from request to disposition | compliance evidence |

Use a correlation ID across Vapi call logs, tool calls, and disposition records. Emit structured, PII-masked events and alert on privacy violations, DNC failures, high tool errors, or p95 latency regressions.

## Demo limitations and production next steps

The assessment backend uses in-memory mock values and a test payment link. Production would add a secure customer/loan system, verified opt-in SMS/WhatsApp provider, secure secrets management, HMAC webhook verification, human-agent CRM handoff, consent/recording workflow, multilingual QA, load testing, and adversarial prompt-injection testing.
