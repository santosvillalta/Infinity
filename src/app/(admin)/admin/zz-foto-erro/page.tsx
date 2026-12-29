import { requireCurrentUser } from "@/lib/auth";
export const dynamic = "force-dynamic";
export default async function Zz() { await requireCurrentUser(); throw new Error("ZZ-FOTO-TEMPORARIO"); }
