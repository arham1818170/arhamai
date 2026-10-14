const MAX_BODY_BYTES = 10_000;
export const handler = async (event) => {
  const json = body => ({ statusCode: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(body) });
  if (event.httpMethod === "GET") return json({ configured: Boolean(process.env.AI_API_KEY && process.env.AI_TTS_MODEL) });
  if (event.httpMethod !== "POST") return { statusCode: 405, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ error: "Method not allowed." }) };
  if (!process.env.AI_API_KEY || !process.env.AI_TTS_MODEL) return { statusCode: 503, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ error: "Cloud voice is optional and not configured. Browser speech remains available." }) };
  if (!event.body || Buffer.byteLength(event.body, "utf8") > MAX_BODY_BYTES) return { statusCode: 413, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ error: "Request is empty or too large." }) };
  let data;
  try { data = JSON.parse(event.body); } catch { return { statusCode: 400, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ error: "Invalid JSON request." }) }; }
  if (typeof data.text !== "string" || !data.text.trim() || data.text.length > 4000) return { statusCode: 400, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ error: "Text must contain 1–4000 characters." }) };
  const baseUrl = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  try {
    const response = await fetch(`${baseUrl}/audio/speech`, { method: "POST", headers: { "Authorization": `Bearer ${process.env.AI_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: process.env.AI_TTS_MODEL, voice: process.env.AI_TTS_VOICE || "alloy", input: data.text.trim(), response_format: "mp3" }), signal: controller.signal });
    if (!response.ok) return { statusCode: 502, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ error: "The configured speech provider returned an error." }) };
    const audio = Buffer.from(await response.arrayBuffer()).toString("base64");
    return json({ audio, mimeType: "audio/mpeg" });
  } catch (error) {
    return { statusCode: 502, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ error: error?.name === "AbortError" ? "The speech request timed out." : "Could not reach the speech provider." }) };
  } finally { clearTimeout(timeout); }
};
