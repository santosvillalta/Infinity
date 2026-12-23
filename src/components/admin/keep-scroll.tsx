"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/**
 * A página do painel não sobe sozinha (docs/03-funcionalidades/PAINEL_ROLAGEM.md). Quando uma action volta para a MESMA tela
 * com `redirect(...)`, o Next esvazia a página por um instante e a rolagem vai a 0. Aqui: ao enviar um formulário, guarda a
 * posição; se ela for jogada ao topo na mesma tela, devolve assim que o conteúdo volta. Só rolagem: nada de dado ou servidor.
 *
 * Continua no topo: endereço com `erro`/`aviso` (a mensagem está lá), formulário GET, outra tela, clique num link ou "voltar" e a pessoa que rolou até o topo.
 */
const WAIT = 60_000;        // resposta demorada: depois disso, desiste
const GESTURE = 500;        // um gesto da pessoa logo antes de chegar ao topo = foi ela
const RETURN = 3_000;       // quanto espera o conteúdo voltar até a altura de antes
const SETTLE = 1_000;       // depois de devolver, ainda vigia um segundo salto
const STABLE = 8;           // quadros com a mesma altura: o conteúdo já voltou e ficou mais curto

export function createScrollKeeper(win: Window) {
  let hold: { path: string; y: number } | null = null;
  let submittedAt = 0, gestureAt = 0, frame = 0, timer = 0;

  const height = () => win.document.documentElement.scrollHeight;
  const release = () => { hold = null; win.cancelAnimationFrame(frame); win.clearTimeout(timer); frame = 0; };
  const leave = () => { release(); win.scrollTo({ top: 0, behavior: "instant" }); };

  function restore() {
    if (!hold || frame) return;
    const deadline = Date.now() + RETURN;
    let last = -1, still = 0;
    const tick = () => {
      frame = 0;
      if (!hold) return;
      if (win.location.pathname !== hold.path) return leave();
      const h = height();
      still = h === last ? still + 1 : 0; last = h;
      const back = h - win.innerHeight >= hold.y;
      const shorter = h > win.innerHeight + 100 && still >= STABLE;      // página vazia não conta
      if (!back && !shorter && Date.now() < deadline) { frame = win.requestAnimationFrame(tick); return; }
      // só aqui, com o conteúdo de volta, o endereço é com certeza o novo: erro e aviso ficam à vista, no topo
      if (/[?&](erro|aviso)=/.test(win.location.search)) return release();
      win.scrollTo({ top: hold.y, behavior: "instant" });      // conteúdo menor que antes: o navegador para no fim
      win.clearTimeout(timer); timer = win.setTimeout(release, SETTLE);
    };
    frame = win.requestAnimationFrame(tick);
  }

  return {
    submit(form: { getAttribute(name: string): string | null }) {
      if (form.getAttribute("method")?.toLowerCase() === "get") return;
      release();
      if (win.scrollY <= 1) return;                            // já está no topo: nada a guardar
      hold = { path: win.location.pathname, y: win.scrollY };
      submittedAt = Date.now(); gestureAt = 0;
      timer = win.setTimeout(release, WAIT);
    },
    gesture() { gestureAt = Date.now(); if (frame) release(); },   // mexeu enquanto o conteúdo não voltava: não puxa
    scroll() {
      if (!hold || win.location.pathname !== hold.path) return;  // troca de tela: quem cuida é `path`
      const emptied = height() <= win.innerHeight + 100;         // a página sumiu por um instante
      if (win.scrollY > 1 && !(emptied && win.scrollY < hold.y)) { if (!emptied && !frame) hold.y = win.scrollY; return; }
      if (gestureAt >= submittedAt && Date.now() - gestureAt < GESTURE) return release();
      restore();
    },
    navigate: release,                                          // a pessoa foi a outro lugar (link, voltar)
    path(pathname: string) { if (hold && pathname !== hold.path) leave(); },
    stop: release,
  };
}

export function KeepScroll() {
  const pathname = usePathname();
  const keeper = useRef<ReturnType<typeof createScrollKeeper> | null>(null);
  useEffect(() => {
    const k = (keeper.current = createScrollKeeper(window));
    const onSubmit = (e: Event) => { if (e.target instanceof HTMLFormElement) k.submit(e.target); };
    const onClick = (e: Event) => { if (e.target instanceof Element && e.target.closest("a[href]")) k.navigate(); };
    const gestures = ["wheel", "touchstart", "touchmove", "keydown", "pointerdown"] as const;
    document.addEventListener("submit", onSubmit, true);
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", k.navigate);
    window.addEventListener("scroll", k.scroll, { passive: true });
    gestures.forEach((g) => window.addEventListener(g, k.gesture, { passive: true }));
    return () => {
      k.stop();
      document.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", k.navigate);
      window.removeEventListener("scroll", k.scroll);
      gestures.forEach((g) => window.removeEventListener(g, k.gesture));
    };
  }, []);
  useEffect(() => { keeper.current?.path(pathname); }, [pathname]);
  return null;
}
