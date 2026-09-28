import { NextResponse } from "next/server";
import { ingestBrowserEvent } from "@/modules/analytics/collect";
import { analyticsContext } from "@/modules/analytics/session";
import { readCartToken } from "@/modules/cart/cart.session";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
const MAX_BODY = 2048;

/**
 * Coleta de eventos de NAVEGAÇÃO (sendBeacon). Sempre 204 — não revela se aceitou, para não ajudar abuso.
 * Corpo limitado, JSON estrito, tipos por allowlist; o conteúdo do checkout é lido do carrinho no servidor.
 */
export async function POST(req: Request) {
  const none = new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  try {
    const len = Number(req.headers.get("content-length") ?? "0");
    if (len > MAX_BODY) return none;
    const text = await req.text();
    if (text.length > MAX_BODY) return none;
    let body: unknown; try { body = JSON.parse(text); } catch { return none; }
    // mesmo site apenas: evento vindo de outra origem é ignorado
    const origin = req.headers.get("origin"); const host = req.headers.get("host");
    if (origin && host && new URL(origin).host !== host) return none;
    const ctx = await analyticsContext({ create: true });
    let cart: { productId: string; offerId: string; quantity: number }[] | undefined;
    if ((body as { type?: string })?.type === "checkout_started") {
      const token = await readCartToken();
      if (token) cart = (await db.cartItem.findMany({ where: { cart: { sessionToken: token } }, select: { productId: true, offerId: true, quantity: true }, take: 50 }));
    }
    await ingestBrowserEvent(ctx, body, cart);
  } catch { /* analytics nunca quebra a loja */ }
  return none;
}

export function GET() { return new NextResponse(null, { status: 405 }); }
