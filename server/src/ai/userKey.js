import Anthropic from "@anthropic-ai/sdk";

// Anyone using the app can turn on the Claude features with their own Anthropic
// API key. The browser keeps the key and sends it in this header with each
// request. The server uses it for that request only: it is never written to the
// database, never logged and never sent anywhere except the Anthropic API.
// A key in the server's own environment (ANTHROPIC_API_KEY) is the fallback.
export const KEY_HEADER = "x-anthropic-key";
const KEY_PATTERN = /^sk-ant-[A-Za-z0-9_-]{20,300}$/;

/** Returns the key if it looks like an Anthropic API key, otherwise null. */
export function readKey(value) {
  const key = typeof value === "string" ? value.trim() : "";
  return KEY_PATTERN.test(key) ? key : null;
}

/** Express middleware: puts the visitor's key (if any) on req.anthropicKey. */
export function userKey(req, _res, next) {
  Object.defineProperty(req, "anthropicKey", { value: readKey(req.get(KEY_HEADER)), enumerable: false });
  next();
}

const serverClient = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;
export const serverHasKey = Boolean(serverClient);

/** A client for this request: the visitor's key first, then the server's. */
export function claudeClient(key) {
  if (key) return new Anthropic({ apiKey: key, maxRetries: 1 });
  return serverClient;
}

export const claudeAvailable = (key) => Boolean(key) || serverHasKey;

/** Checks a key with a free API call (listing models costs no tokens). */
export async function checkKey(key) {
  if (!key) return { ok: false, error: "That does not look like an Anthropic API key. It should start with sk-ant-." };
  try {
    await new Anthropic({ apiKey: key, maxRetries: 0, timeout: 15_000 }).models.list({ limit: 1 });
    return { ok: true };
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) return { ok: false, error: "Anthropic did not accept this key." };
    if (error instanceof Anthropic.PermissionDeniedError) return { ok: false, error: "This key does not have permission to use the API." };
    return { ok: false, error: "Could not reach Anthropic to check the key. Try again in a moment." };
  }
}

/** Adds POST /ai-key/check, which tells the browser whether its key works. */
export function addKeyRoutes(router) {
  router.post("/ai-key/check", async (req, res) => res.json(await checkKey(req.anthropicKey)));
}
