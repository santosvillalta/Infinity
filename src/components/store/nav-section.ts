import type { NavSection } from "./nav-match";

/** Armazém mínimo da "dica de seção" do menu (r262 B-1): a página do trabalho escreve, o cabeçalho lê (`useSyncExternalStore`). */
let current: NavSection | null = null;
const listeners = new Set<() => void>();

export const getNavSectionHint = (): NavSection | null => current;
export function setNavSectionHint(next: NavSection | null) {
  if (next === current) return;
  current = next;
  listeners.forEach((l) => l());
}
export function subscribeNavSection(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
