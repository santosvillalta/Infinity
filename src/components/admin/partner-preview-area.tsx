"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

/**
 * Liga as três peças da página do parceiro que moram em lugares diferentes (Arq 49): o formulário (textos, cor, %), o envio da logo e o lugar da
 * prévia, na coluna ao lado. `draftLogo` = endereço LOCAL (`blob:`) do arquivo escolhido e ainda NÃO enviado: só este navegador o vê.
 */
type Area = { slot: HTMLElement | null; setSlot: (el: HTMLElement | null) => void; draftLogo: string | null; setDraftLogo: (f: File | null) => void };
const Ctx = createContext<Area | null>(null);
export const usePartnerPreviewArea = () => useContext(Ctx);

export function PartnerPreviewArea({ children }: { children: React.ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [draftLogo, setUrl] = useState<string | null>(null);
  const setDraftLogo = useCallback((f: File | null) => setUrl(f ? URL.createObjectURL(f) : null), []);
  useEffect(() => () => { if (draftLogo) URL.revokeObjectURL(draftLogo); }, [draftLogo]);
  const area = useMemo(() => ({ slot, setSlot, draftLogo, setDraftLogo }), [slot, draftLogo, setDraftLogo]);
  return <Ctx.Provider value={area}>{children}</Ctx.Provider>;
}

/** Onde a prévia aparece no computador: gruda ao lado enquanto o formulário rola. No celular ela abre por um botão fixo. */
export function PartnerPreviewSlot() {
  const area = usePartnerPreviewArea();
  return <div ref={area?.setSlot} className="lg:sticky lg:top-4" />;
}
