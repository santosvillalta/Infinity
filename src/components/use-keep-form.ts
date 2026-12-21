"use client";
import { useCallback, useRef } from "react";

/** O que vale por TENTATIVA: código do aplicativo, senha de confirmação e caixa de conferência (`data-once`). */
const ONCE = 'input[name="stepUpCode"], input[name="stepUpPassword"], input[data-once]';

/**
 * `ref` para `<form action={…}>` que não perde as escolhas (R-222 — docs/06-riscos-e-bugs/R-222_FORMULARIOS_REACT19.md). Depois da resposta da
 * action, o React 19 chama `form.reset()`: rádio, caixa e lista voltam ao valor inicial do HTML sem o estado saber, e o reenvio manda a escolha antiga.
 *  - `useKeepForm(!!state.error)`: mantém só depois de recusa; no sucesso o formulário se limpa como sempre.
 *  - `useKeepForm(true)`: mantém sempre (escolhas no estado do React e formulário que fica na tela depois de salvar).
 * O ouvinte é nativo de propósito: o React faz o reset com os próprios eventos desligados, e um `onReset` não seria chamado.
 */
export function useKeepForm(keep: boolean) {
  const latest = useRef(keep);
  latest.current = keep;                                                                // o reset acontece no MESMO commit da resposta, antes de qualquer efeito
  return useCallback((form: HTMLFormElement | null) => {
    if (!form) return;
    const onReset = (e: Event) => {
      if (!latest.current) return;
      e.preventDefault();
      form.querySelectorAll<HTMLInputElement>(ONCE).forEach((i) => { if (i.type === "checkbox") i.checked = false; else i.value = ""; });
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, []);
}
