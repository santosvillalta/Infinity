/**
 * Rolar até o que importa e pôr o foco lá (docs/03-funcionalidades/UX_FRETE_CHECKOUT_CONTA.md). Só comportamento de tela: não lê nem
 * grava dado nenhum.
 *  - `revealElement`: rola até o elemento (suave; direto com `prefers-reduced-motion`) e foca SEM nova rolagem (`preventScroll`), para o
 *    leitor de tela ler onde a pessoa chegou. O elemento precisa ser focável (`tabIndex={-1}`) ou já ser um campo.
 *  - `revealFirstError`: o 1º campo inválido (`aria-invalid`) ou, sem campo, o aviso geral (`data-form-error`). A mensagem de erro do campo
 *    já está associada a ele (`aria-describedby`) e aparece logo abaixo.
 * Chamar DEPOIS de renderizado (efeito), nunca no clique: o erro/resultado ainda não está na tela naquele instante.
 * Margem: quem usa põe `scroll-mt-32 scroll-mb-28` no elemento, para o cabeçalho fixo e a barra fixa de compra do celular não cobrirem.
 */
export const prefersReducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function revealElement(el: HTMLElement | null | undefined, opts: { block?: ScrollLogicalPosition; focus?: boolean } = {}): HTMLElement | null {
  if (!el) return null;
  el.scrollIntoView({ block: opts.block ?? "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  if (opts.focus !== false) el.focus({ preventScroll: true });
  return el;
}

export function revealFirstError(root: ParentNode | null | undefined): HTMLElement | null {
  const el = root?.querySelector<HTMLElement>("[aria-invalid='true']") ?? root?.querySelector<HTMLElement>("[data-form-error]") ?? null;
  return revealElement(el);
}
