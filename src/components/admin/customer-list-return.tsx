"use client";
/**
 * "Voltar para a lista" (Painel › Clientes): a lista guarda nesta aba o próprio endereço (filtros, ordem, página) e a posição quando um
 * nome é aberto; a ficha volta para lá. O endereço da ficha leva só o id. Sem JavaScript, o botão vai para a lista sem filtros.
 */
import { useEffect, useState } from "react";
import { ButtonLink } from "@/components/admin/ui";

const KEY = "clientes:lista";
const BACK = "clientes:voltar";
const LIST = "/admin/clientes";

function read(): { url: string; y: number } | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    return v && typeof v.url === "string" && (v.url === LIST || v.url.startsWith(`${LIST}?`)) ? { url: v.url, y: Number(v.y) || 0 } : null;
  } catch { return null; }
}

/** Na lista: guarda o endereço e a posição ao abrir um nome; ao voltar pela ficha, devolve a posição. */
export function RememberList() {
  useEffect(() => {
    try {
      if (sessionStorage.getItem(BACK)) {
        sessionStorage.removeItem(BACK);
        const v = read();
        if (v && v.url === location.pathname + location.search) requestAnimationFrame(() => window.scrollTo(0, v.y));
      }
    } catch { /* aba sem armazenamento: só não restaura */ }
    const save = (e: MouseEvent) => {
      if (!(e.target as Element).closest?.("a[data-ficha]")) return;
      try { sessionStorage.setItem(KEY, JSON.stringify({ url: location.pathname + location.search, y: window.scrollY })); } catch { /* idem */ }
    };
    document.addEventListener("click", save, true);
    return () => document.removeEventListener("click", save, true);
  }, []);
  return null;
}

export function BackToList() {
  const [url, setUrl] = useState(LIST);
  useEffect(() => { const v = read(); if (v) setUrl(v.url); }, []);
  return (<ButtonLink href={url} variant="secondary" onClick={() => { try { sessionStorage.setItem(BACK, "1"); } catch { /* idem */ } }}>← Voltar para a lista</ButtonLink>);
}
