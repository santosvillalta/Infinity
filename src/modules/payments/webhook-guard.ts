/**
 * PORTEIRO DO WEBHOOK DE PAGAMENTO (Etapa 26A.7) — validações baratas ANTES de qualquer efeito ou gravação.
 * Ordem: tamanho → JSON mínimo → estrutura → assinatura (adapter) → identificador → consulta ao gateway → idempotência → efeito.
 * Nada aqui confia no corpo para status/valor: o corpo só é lido para conferir estrutura e o tipo do evento.
 */

/** Notificações do Mercado Pago têm poucas centenas de bytes; 16 KB dá folga sem abrir espaço para abuso. */
export const WEBHOOK_MAX_BYTES = 16 * 1024;

/** Identificador de recurso aceito pelo SERVIÇO (qualquer gateway): curto e sem caracteres de caminho/consulta. */
export const SAFE_RESOURCE_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const isSafeResourceId = (v: unknown): v is string => typeof v === "string" && SAFE_RESOURCE_ID.test(v);

export class WebhookBodyTooLargeError extends Error { constructor() { super("payload acima do limite"); this.name = "WebhookBodyTooLargeError"; } }

/** Lê o corpo com teto de bytes — não confia no Content-Length (pode mentir): conta o que chega e aborta ao passar. */
export async function readLimitedBody(req: Request, maxBytes = WEBHOOK_MAX_BYTES): Promise<string> {
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) throw new WebhookBodyTooLargeError();
  if (!req.body) return "";
  const reader = req.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel().catch(() => undefined); throw new WebhookBodyTooLargeError(); }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks.map((c) => Buffer.from(c))));
}

/** Content-Type aceito: JSON (com ou sem charset) ou ausente. Outro tipo = não é notificação do gateway. */
export const isAcceptableContentType = (ct: string | null) => !ct || /^application\/json\b/i.test(ct.trim());

export type ParsedWebhookBody = { ok: true; type: string | null; action: string | null; dataId: string | null } | { ok: false; reason: string };

/**
 * Estrutura mínima: objeto JSON; `type`/`action` texto curto; `data.id` texto ou número. Tudo o mais é ignorado
 * (nunca lido como status/valor). Devolve só os campos usados — é isso que pode ser guardado depois.
 */
export function parseWebhookBody(raw: string, maxBytes = WEBHOOK_MAX_BYTES): ParsedWebhookBody {
  if (Buffer.byteLength(raw, "utf8") > maxBytes) return { ok: false, reason: "payload acima do limite" };
  if (!raw.trim()) return { ok: false, reason: "payload vazio" };
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return { ok: false, reason: "payload malformado" }; }
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, reason: "payload estruturalmente inválido" };
  const o = v as Record<string, unknown>;
  const short = (x: unknown) => (typeof x === "string" && x.length <= 64 ? x : null);
  if (o.type != null && short(o.type) == null) return { ok: false, reason: "payload estruturalmente inválido" };
  if (o.action != null && short(o.action) == null) return { ok: false, reason: "payload estruturalmente inválido" };
  if (o.topic != null && short(o.topic) == null) return { ok: false, reason: "payload estruturalmente inválido" };
  let dataId: string | null = null;
  if (o.data != null) {
    if (typeof o.data !== "object" || Array.isArray(o.data)) return { ok: false, reason: "payload estruturalmente inválido" };
    const id = (o.data as Record<string, unknown>).id;
    if (id != null) {
      if (typeof id === "number" && Number.isSafeInteger(id) && id >= 0) dataId = String(id);
      else if (typeof id === "string" && id.length <= 64) dataId = id;
      else return { ok: false, reason: "payload estruturalmente inválido" };
    }
  }
  // formato LEGADO do Mercado Pago (`{resource, topic}` / `?topic=…&id=…`): `topic` faz o papel de `type` (revisão do PR #9) —
  // sem isso uma merchant order nesse formato seria consultada como PAGAMENTO
  return { ok: true, type: short(o.type) ?? short(o.topic), action: short(o.action), dataId };
}
