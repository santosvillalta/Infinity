"use client";
import { useRouter } from "next/navigation";
import { useTransition, type FormEvent } from "react";
import { setStatsChoiceAction } from "@/app/(storefront)/estatistica/actions";

/**
 * Envio dos botões de estatística (LGPD parte 1 — R-08 §12). Com JavaScript: chama a ação e atualiza a tela na hora (a faixa some, o
 * quadro da página de privacidade muda); sem JavaScript o formulário comum envia sozinho para a mesma ação.
 */
export function useStatsChoiceForm(onChosen?: (choice: string) => void) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    const choice = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value;
    if (!choice) return;                                           // sem botão identificado: deixa o formulário seguir pelo caminho comum
    e.preventDefault();
    const fd = new FormData(); fd.set("choice", choice);
    // só depois de a escolha estar GRAVADA (cookie) a faixa some e a tela atualiza: recarregar a página no meio do envio não perde a escolha
    start(async () => {
      try { await setStatsChoiceAction(fd); onChosen?.(choice); }
      catch { /* falha de rede ou do servidor: a escolha não foi gravada, a faixa continua e a pessoa tenta de novo (nunca a tela de erro) */ }
      router.refresh();
    });
  };
  return { onSubmit, pending };
}
