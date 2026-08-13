# Kapture Finance — Maya Voice Collections Agent

This project is a demonstration build for an outbound Voice AI collections agent. Maya authenticates a customer *before* mentioning any account or repayment information, captures a Promise to Pay (PTP), sends a mock payment link, and records a final disposition.

## Submission contents

- `docs/HLD_Document.md` — engineer-ready high-level design.
- `docs/System_Architecture.png` — architecture diagram.
- `vapi/system_prompt.txt` — paste this into the Vapi assistant's system prompt.
- `vapi/tool_definitions.json` — copy these function definitions into Vapi.
- `mock-server/server.js` and `mock-server/package.json` — mock webhook backend.
- `tests/test_cases.json` — demo/evaluation matrix.

## Run locally

1. Install [Node.js 18 or newer](https://nodejs.org/) if necessary.
2. In `mock-server`, run:

   ```powershell
   cd mock-server
   npm install
   npm start
   ```

3. In a second terminal, expose the server:

   ```powershell
   ngrok http 3000
   ```

4. Copy the HTTPS forwarding URL from ngrok, for example `https://abc.ngrok-free.app`.
5. In every Vapi tool definition, use `https://abc.ngrok-free.app/vapi/tools` as the server URL.

The sample customer is **Rahul Sharma**. The accepted verification code is **1234** (demo-only); do not say this to a real customer.

## Vapi configuration

- Transcriber: Deepgram `nova-2`, language `multi`.
- Model: OpenAI `gpt-4o-mini`, temperature `0.1`.
- Voice: ElevenLabs or Cartesia, a professional female voice.
- First message: `Hello, this is Maya calling from Kapture Finance. Am I speaking with Mr. Rahul Sharma?`
- Paste `vapi/system_prompt.txt` as the system prompt and register all five functions from `vapi/tool_definitions.json`.

## Demo script

**Happy path:** Say you are Rahul; give verification code `1234`; promise to pay `8499` on `2026-08-14`; ask Maya to send the link.

**Already-paid path:** Authenticate, then say: “I paid yesterday by UPI.” Maya should log `ALREADY_PAID` and explain that processing can take 24–48 hours.

## Important safety note

This backend is deliberately a mock. It does not send SMS/WhatsApp messages or access payment systems. Production must use encrypted, authenticated services, approved templates, and institution-specific legal/compliance review.
