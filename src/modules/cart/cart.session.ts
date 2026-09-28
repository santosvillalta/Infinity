import { cookies } from "next/headers";
import { CART_COOKIE, newCartToken } from "./cart.service";

/** Token do carrinho no cookie (httpOnly). O cliente nunca informa o token por parâmetro. */
export async function readCartToken(): Promise<string | null> {
  return (await cookies()).get(CART_COOKIE)?.value ?? null;
}
export async function ensureCartToken(): Promise<string> {
  const jar = await cookies();
  const existing = jar.get(CART_COOKIE)?.value;
  if (existing) return existing;
  const token = newCartToken();
  jar.set(CART_COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30, secure: process.env.NODE_ENV === "production" });
  return token;
}
export async function setCartToken(token: string) {
  (await cookies()).set(CART_COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30, secure: process.env.NODE_ENV === "production" });
}
