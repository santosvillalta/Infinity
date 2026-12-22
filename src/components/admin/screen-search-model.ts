/**
 * "Ir para uma tela…" (PAINEL_MENU.md): só procura no menu que a pessoa já recebeu (o de `visibleNav`), nunca em pedido,
 * cliente ou produto. Acha pelo nome da aba, pelo nome da entrada e por `keywords` (nomes antigos e palavras comuns).
 */
import type { AdminMenuGroup } from "../../../config/admin-menu";

export type ScreenHit = { href: string; label: string; group: string };

const MAX = 8;
/** sem acento, sem maiúscula, sem pontuação */
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function searchScreens(nav: AdminMenuGroup[], query: string): ScreenHit[] {
  const q = plain(query);
  if (!q) return [];
  const words = q.split(" ");
  const hits: (ScreenHit & { score: number })[] = [];
  for (const g of nav) for (const i of g.items) {
    const label = plain(i.label), extra = plain(i.keywords ?? ""), all = `${label} ${extra} ${plain(g.group)}`;
    if (!words.every((w) => all.includes(w))) continue;
    // primeiro o nome que começa assim, depois o que contém, depois as outras palavras
    const score = label.startsWith(q) ? 0 : label.includes(q) ? 1 : ` ${extra}`.includes(` ${q}`) ? 2 : 3;
    hits.push({ href: i.href, label: i.label, group: g.group, score });
  }
  return hits.sort((a, b) => a.score - b.score).slice(0, MAX).map(({ href, label, group }) => ({ href, label, group }));
}
