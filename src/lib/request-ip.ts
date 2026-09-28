import { headers } from "next/headers";

/** IP do cliente para rate limit (primeiro de x-forwarded-for). Nunca é gravado nem usado em analytics. */
export async function requestIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "local";
}
