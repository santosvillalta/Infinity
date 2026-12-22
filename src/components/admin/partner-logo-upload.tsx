"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { partnersConfig as P } from "@config/partners";
import { Button, Feedback } from "./ui";
import { usePartnerPreviewArea } from "./partner-preview-area";
import { sendUpload } from "./upload-xhr";

const TIPOS = ["image/jpeg", "image/png", "image/webp"];

/**
 * Envio da LOGO do parceiro (Arq 51, PR 2 — LINK_PARCEIRO.md §14) para `/api/painel/parceiros/[id]/logo`. A conferência daqui é só conforto: o
 * servidor confere o tipo pelo CONTEÚDO (SVG é recusado), o tamanho e a permissão. Um arquivo por vez; enviar de novo troca a logo.
 */
export function PartnerLogoUpload({ partnerId, hasLogo }: { partnerId: string; hasLogo: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  // o arquivo escolhido já aparece na prévia, só neste navegador; enviado ou trocado por um inválido, sai dela
  const setDraftLogo = usePartnerPreviewArea()?.setDraftLogo;
  useEffect(() => { setDraftLogo?.(file); }, [file, setDraftLogo]);
  const max = `${Math.round(P.logoMaxBytes / 1024 / 1024)} MB`;

  const vez = useRef(0);
  async function escolher(f: File | null) {
    const minha = ++vez.current;                                                       // trocou de arquivo enquanto o anterior abria: vale o último
    setOk(null);
    if (!f) { setFile(null); return; }
    if (!TIPOS.includes(f.type) || f.size > P.logoMaxBytes) { setFile(null); setErro(`Use PNG, JPEG ou WebP de até ${max} (SVG não é aceito).`); return; }
    // o navegador abre a imagem antes de a prévia dizer que a usa (r253 N-2 e N-3); o servidor confere de novo
    setErro(null); setFile(null);
    const img = await createImageBitmap(f).catch(() => null); const lado = img ? Math.max(img.width, img.height) : 0; img?.close();
    if (minha !== vez.current) return;
    if (!img) { setErro("Não foi possível abrir esta imagem. Exporte de novo em PNG, JPEG ou WebP."); return; }
    if (lado > P.logoMaxSidePx) { setErro(`A logo pode ter até ${P.logoMaxSidePx.toLocaleString("pt-BR")} pixels de lado. Diminua a imagem e escolha de novo.`); return; }
    setFile(f);
  }
  async function enviar() {
    if (!file || pct !== null) return;
    const fd = new FormData(); fd.set("file", file, file.name);
    setPct(0); setErro(null);
    const r = await sendUpload(`/api/painel/parceiros/${partnerId}/logo`, fd, setPct);
    setPct(null);
    if (!r.ok) { setErro(r.error ?? "Não foi possível enviar."); return; }
    setFile(null); if (input.current) input.current.value = "";
    setOk("Logo enviada. Ela já aparece para quem veio pelo link.");
    router.refresh();
  }
  return (<div className="grid gap-2">
    <label className="text-sm font-medium" htmlFor={`logo-${partnerId}`}>{hasLogo ? "Trocar a logo" : "Enviar a logo"}</label>
    <input ref={input} id={`logo-${partnerId}`} type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => escolher(e.target.files?.[0] ?? null)}
      className="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-ad-line file:bg-ad-subtle file:px-3 file:text-sm" />
    <p className="text-xs text-ad-muted">PNG, JPEG ou WebP, até {max}. Logo de fundo preto: deixe a plaquinha “Escura”. Logo escura com fundo transparente: escolha “Clara”.</p>
    <div><Button type="button" onClick={enviar} disabled={!file || pct !== null}>{pct !== null ? `Enviando… ${pct}%` : "Enviar logo"}</Button></div>
    {file && pct === null && <p role="status" className="text-xs text-ad-warning">Ainda não enviada: por enquanto a logo só aparece na prévia. Clique em “Enviar logo” para ela valer na loja.</p>}
    <div aria-live="polite">{erro && <Feedback kind="error">{erro}</Feedback>}{ok && <Feedback kind="success">{ok}</Feedback>}</div>
  </div>);
}
