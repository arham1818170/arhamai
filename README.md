# NOVA AI

A responsive React + Vite personal-assistant starter with chat UI, browser speech features, local-only memory and tasks, and an optional server-side AI chat integration for Netlify.

## Important feature status

- **UI, navigation, tasks, memory controls:** implemented in the frontend.
- **Memory and tasks:** stored in browser local storage; not account-synced or encrypted cloud storage.
- **Speech input:** browser SpeechRecognition where supported; permission is requested only after pressing the microphone button.
- **Speech output:** browser SpeechSynthesis works without a provider. An optional `speech` Netlify Function is included for OpenAI-compatible cloud TTS when `AI_TTS_MODEL` is configured; the frontend remains usable without it.
- **AI chat:** requires a compatible provider API key configured on the Netlify Functions runtime. The server adapter supports OpenAI-compatible `/chat/completions` providers, sends recent conversation context, validates inputs, times out, and applies a best-effort per-instance request limit. Without a key, the app explains that AI is not configured.
- **Live research:** intentionally unavailable until a real search integration is added. No fake search results are shown.
- **Rate limiting:** the chat function has a small in-memory per-instance request limit. It is not a global abuse-proof limiter because serverless instances do not share memory. Add authentication and a durable per-user/IP limiter before high-volume public production use.

## Local development

1. Install Node.js LTS.
2. Run `npm install`.
3. Run `npm run dev`.
4. Open the local URL shown by Vite.

The Netlify function endpoint is available locally when using Netlify CLI (`npx netlify dev`) after dependencies are installed and Netlify CLI is available.

## Netlify configuration

Build command: `npm run build`  
Publish directory: `dist`  
Functions directory: `netlify/functions`

Set these as server-side Netlify environment variables, never as `VITE_` frontend variables:

- `AI_API_KEY` — required for real chat; keep it secret.
- `AI_BASE_URL` — optional, defaults to `https://api.openai.com/v1`.
- `AI_MODEL` — optional, defaults to `gpt-4o-mini`.
- `AI_MAX_REQUESTS_PER_MINUTE` — optional per-function-instance request cap; defaults to `12`.
- `AI_TTS_MODEL` — optional cloud speech model; leave blank to use browser speech synthesis.
- `AI_TTS_VOICE` — optional voice name for the configured speech provider.
- `ALLOWED_ORIGIN` — optional exact origin, e.g. `https://your-site.netlify.app`; set this only if it matches your actual site origin.

Compatible providers may differ in API format, model availability, billing requirements, and data policies. Verify current provider documentation and pricing before enabling usage. Hosting does not make model calls free. Configure spending alerts/limits where the provider offers them.

## Security notes

- Never commit real `.env` files or put secret API keys in browser code.
- This starter does not implement authentication or cloud-synced user accounts.
- Do not use local storage for passwords, keys, raw recordings, or sensitive personal data.
- The `ALLOWED_ORIGIN` setting is an origin check, not a substitute for authentication, provider-side quotas, or a durable rate limiter.
- Browser speech synthesis can vary by device and browser.
- Do not deploy publicly for high-risk use without a security review, durable rate limiting, and appropriate authentication.

## Build verification

Run `npm run build`. Do not report a successful build until the command actually completes successfully in your environment.

## Current scope

Fully working without paid services: responsive UI, navigation, local-only memory and tasks, browser speech recognition where supported, browser speech synthesis, clear setup/error states, and the optional research status page.

Requires Netlify Functions configuration: real AI chat via `AI_API_KEY`. Optional cloud TTS requires `AI_TTS_MODEL` plus a provider that supports the OpenAI-compatible audio speech endpoint. Live web research, authentication, encrypted sync, and consequential integrations are intentionally not enabled or simulated.
