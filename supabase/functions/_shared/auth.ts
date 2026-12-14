async function hmacSha256Hex(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function signMiniAppToken(
  chatId: number,
  ttlSeconds = 30 * 86_400,
): Promise<string> {
  const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!botToken) return "";
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${chatId}.${exp}`;
  const sig = await hmacSha256Hex(`MiniAppAuth:${botToken}`, payload);
  return `${payload}.${sig.slice(0, 32)}`;
}

export async function verifyMiniAppToken(token: string): Promise<number | null> {
  const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!botToken || !token) return null;
  const parts = token.trim().split(".");
  if (parts.length !== 3) return null;

  const chatId = Number(parts[0]);
  const exp = Number(parts[1]);
  const sig = parts[2].toLowerCase();
  if (!Number.isInteger(chatId) || !Number.isFinite(exp)) return null;
  if (exp < Math.floor(Date.now() / 1000)) return null;

  const expected = (await hmacSha256Hex(`MiniAppAuth:${botToken}`, `${parts[0]}.${parts[1]}`)).slice(0, 32);
  if (!timingSafeEqual(sig, expected)) return null;
  return chatId;
}

export function buildUserMiniAppUrl(baseUrl: string, token: string): string {
  if (!token) return baseUrl;
  const url = new URL(baseUrl);
  url.searchParams.set("auth", token);
  return url.toString();
}
