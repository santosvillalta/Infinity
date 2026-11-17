"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { setCookieConsentAction } from "@/app/(storefront)/cookies/actions";
import { revokeGoogleAds, type AdsDocLike, type AdsWindowLike } from "@/modules/conversion-measurement/google-ads-client";

/**
 * Envio dos botões de cookies (R-220). Com JavaScript: grava a escolha, atualiza a tela (a etiqueta sobe no "Aceitar") e, se a pessoa
 * RECUSA depois de ter aceitado, apaga os cookies do Google e recarrega a página (o script já baixado sai da memória). Sem JavaScript o
 * formulário comum envia sozinho para a mesma ação.
 */
function useConsentForm(wasGranted: boolean, onChosen?: () => void) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    const choice = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value;
    if (choice !== "granted" && choice !== "denied") return;     // sem botão identificado: segue pelo caminho comum
    e.preventDefault();
    const fd = new FormData(); fd.set("choice", choice);
    start(async () => {
      try {
        await setCookieConsentAction(fd);
        onChosen?.();
        if (choice === "denied" && wasGranted) { revokeGoogleAds(window as unknown as AdsWindowLike, document as unknown as AdsDocLike); window.location.reload(); return; }
      } catch { /* a escolha não foi gravada: a faixa continua e a pessoa tenta de novo */ }
      router.refresh();
    });
  };
  return { onSubmit, pending };
}

/**
 * Faixa de consentimento de cookies de anúncios (LGPD — R-220). Mesma moldura da faixa de estatística (`st-stats`: no celular colada no
 * rodapé, acima da barra de compra e do WhatsApp; no computador um cartão no canto) e SEM bloquear nada: não é diálogo, não prende o foco,
 * nada depende de hover e ela não aparece no checkout. "Recusar" e "Aceitar" são iguais em tamanho, forma e destaque; nada vem pré-marcado.
 */
export function CookieConsentBanner() {
  const [hidden, setHidden] = useState(false);
  // a faixa some: o foco volta para o conteúdo da página (sem isso ele cairia no <body>) — revisão do #233, B-4
  const { onSubmit, pending } = useConsentForm(false, () => { setHidden(true); document.getElementById("conteudo")?.focus({ preventScroll: true }); });
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const root = document.documentElement;
    const informa = () => root.style.setProperty("--st-stats-h", `${el.offsetHeight}px`);
    informa();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(informa); ro?.observe(el);
    return () => { ro?.disconnect(); root.style.removeProperty("--st-stats-h"); };
  }, [hidden]);
  if (hidden) return null;
  return (
    <section ref={box} role="region" aria-label="Cookies e privacidade" data-testid="faixa-cookies"
      className="st-stats fixed inset-x-0 bottom-0 z-40 rounded-t-2xl border-t border-st-line bg-st-surface px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 text-sm leading-snug shadow-[0_-10px_28px_-14px_rgb(0_0_0/0.35)] sm:inset-x-auto sm:bottom-4 sm:left-4 sm:max-w-md sm:rounded-xl sm:border sm:p-3 sm:text-sm sm:leading-normal sm:shadow-lg">
      <p className="text-st-ink">
        Podemos usar cookies do Google para medir se os anúncios da loja geram vendas. <strong className="font-semibold">Só ligam se você aceitar</strong>; recusar não muda nada na sua compra.{" "}
        <Link href="/institucional/privacidade#cookies" className="ui-link">Saiba mais</Link>
      </p>
      <form action={setCookieConsentAction} onSubmit={onSubmit} className="mt-2 flex gap-2 sm:mt-1">
        <button type="submit" name="choice" value="denied" disabled={pending} className="st-btn st-btn-secondary min-h-11 flex-1 px-3 text-sm sm:flex-none sm:px-5 sm:text-[0.95rem]">Recusar</button>
        <button type="submit" name="choice" value="granted" disabled={pending} className="st-btn st-btn-secondary min-h-11 flex-1 px-3 text-sm sm:flex-none sm:px-5 sm:text-[0.95rem]">Aceitar</button>
      </form>
    </section>
  );
}

/** "Preferências de cookies" na página de privacidade (rodapé › Preferências de cookies): mostra como está e deixa mudar a qualquer hora. */
export function CookieChoicePanel({ consent, explicit, browserOptOut }: { consent: "granted" | "denied"; explicit: boolean; browserOptOut: boolean }) {
  const { onSubmit, pending } = useConsentForm(consent === "granted");
  const granted = consent === "granted";
  return (
    <section id="cookies" className="scroll-mt-32 rounded-xl border border-st-line p-4 text-sm" data-testid="preferencias-cookies" aria-labelledby="cookies-t">
      <h2 id="cookies-t" className="font-medium">Preferências de cookies</h2>
      <p className="mt-1 text-st-muted">Cookies do Google para medir as vendas que vêm dos anúncios da loja. Sem a sua permissão eles não são carregados.</p>
      <p className="mt-2">Hoje estão <strong className="font-semibold">{granted ? "aceitos" : "recusados"}</strong>
        {!explicit ? (browserOptOut ? " (o seu navegador pede privacidade e a loja respeita)" : " (você ainda não escolheu)") : " neste navegador"}.</p>
      <form action={setCookieConsentAction} onSubmit={onSubmit} className="mt-2 flex flex-wrap gap-2">
        {(!explicit || granted) && <button type="submit" name="choice" value="denied" disabled={pending} className="st-btn st-btn-secondary min-h-11 px-4">Recusar cookies de anúncios</button>}
        {(!explicit || !granted) && <button type="submit" name="choice" value="granted" disabled={pending} className="st-btn st-btn-secondary min-h-11 px-4">Aceitar cookies de anúncios</button>}
      </form>
    </section>
  );
}
