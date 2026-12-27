"use client";
import { useEffect } from "react";
import type { NavSection } from "./nav-match";
import { setNavSectionHint } from "./nav-section";

/** Não desenha nada: diz ao menu do topo em qual seção esta página está (some ao sair da página). */
export function NavSectionHint({ section }: { section: NavSection }) {
  useEffect(() => { setNavSectionHint(section); return () => setNavSectionHint(null); }, [section]);
  return null;
}
