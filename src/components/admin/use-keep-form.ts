"use client";
import { useEffect, useRef } from "react";

/**
 * Formulário com `action={…}` que NÃO perde as escolhas quando o servidor recusa (r253 F-1). Depois de toda resposta da ação, o React 19 chama
 * `form.reset()`: rádios e caixas voltam ao valor inicial do HTML, mas o estado do React não muda e a tela não os remarca. O reenvio mandaria a
 * escolha antiga. Aqui o reset é impedido; só o código do aplicativo e a senha de confirmação são limpos. O ouvinte é nativo de propósito: o React
 * faz o reset com os próprios eventos desligados, e um `onReset` não seria chamado.
 */
export function useKeepForm() {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const form = ref.current; if (!form) return;
    const keep = (e: Event) => {
      e.preventDefault();
      for (const i of form.querySelectorAll<HTMLInputElement>('input[name="stepUpCode"], input[name="stepUpPassword"]')) i.value = "";
    };
    form.addEventListener("reset", keep);
    return () => form.removeEventListener("reset", keep);
  }, []);
  return ref;
}
