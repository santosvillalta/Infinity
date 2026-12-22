import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createScrollKeeper } from "../keep-scroll";

/** A página do painel não sobe sozinha (PAINEL_ROLAGEM.md). Janela de mentira: rolagem, altura do documento e quadros na mão. */
function fakeWindow() {
  const frames: FrameRequestCallback[] = [];
  const win = {
    scrollY: 900, innerHeight: 800, location: { pathname: "/admin/produtos/1", search: "?aba=fotos" },
    document: { documentElement: { scrollHeight: 3000 } },
    requestAnimationFrame: (f: FrameRequestCallback) => frames.push(f), cancelAnimationFrame: () => { frames.length = 0; },
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: number) => clearTimeout(t),
    scrollTo: vi.fn((o: { top: number }) => { win.scrollY = Math.min(o.top, Math.max(0, win.document.documentElement.scrollHeight - win.innerHeight)); }),
  };
  const run = () => { const now = frames.splice(0); now.forEach((f) => f(0)); };
  return { win, run, keeper: createScrollKeeper(win as unknown as Window) };
}
const post = { getAttribute: () => null };
const get = { getAttribute: () => "get" };

describe("painel: ficar onde estava", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** o que o Next faz no `redirect` para a mesma tela: a página esvazia, a rolagem vai a 0 e o conteúdo volta depois */
  function jump(t: ReturnType<typeof fakeWindow>, search = "?aba=fotos&msg=ok") {
    t.win.location.search = search;
    t.win.document.documentElement.scrollHeight = 800; t.win.scrollY = 0; t.keeper.scroll();
  }
  const back = (t: ReturnType<typeof fakeWindow>, height = 3000) => { t.win.document.documentElement.scrollHeight = height; t.run(); };

  it("devolve a posição quando o conteúdo volta", () => {
    const t = fakeWindow(); t.keeper.submit(post); vi.advanceTimersByTime(900); jump(t);
    t.run(); expect(t.win.scrollTo).not.toHaveBeenCalled();              // página ainda vazia: espera
    back(t); expect(t.win.scrollY).toBe(900);
  });

  it("conteúdo que ficou menor: assim que a altura para de mudar vai para o fim da página, sem esperar 3 s (r259 M-2)", () => {
    const t = fakeWindow(); t.keeper.submit(post); jump(t); t.win.document.documentElement.scrollHeight = 1200;
    for (let i = 0; i < 12; i++) t.run();                              // uns poucos quadros, sem o relógio andar
    expect(t.win.scrollY).toBe(400);
  });

  it("enquanto a altura ainda cresce, não devolve pela metade", () => {
    const t = fakeWindow(); t.keeper.submit(post); jump(t);
    for (let h = 900; h <= 1600; h += 100) { t.win.document.documentElement.scrollHeight = h; t.run(); }
    expect(t.win.scrollTo).not.toHaveBeenCalled();
    back(t); expect(t.win.scrollY).toBe(900);
  });

  it("gesto da pessoa durante a espera: larga a posição, não puxa de volta (r259 M-2)", () => {
    const t = fakeWindow(); t.keeper.submit(post); jump(t); t.run();
    vi.advanceTimersByTime(600); t.keeper.gesture(); t.win.scrollY = 0;
    t.win.document.documentElement.scrollHeight = 2900; t.win.scrollY = 300;
    for (let i = 0; i < 12; i++) t.run();
    expect(t.win.scrollY).toBe(300); expect(t.win.scrollTo).not.toHaveBeenCalled();
  });

  it.each(["erro", "aviso"])("o endereço com %s chega DEPOIS do salto: fica no topo, com a mensagem à vista (r259 M-3)", (nome) => {
    const t = fakeWindow(); t.keeper.submit(post); jump(t, "?aba=fotos"); t.run();
    t.win.location.search = "?aba=fotos&" + nome + "=recusado"; back(t);
    for (let i = 0; i < 12; i++) t.run();
    expect(t.win.scrollY).toBe(0); expect(t.win.scrollTo).not.toHaveBeenCalled();
  });

  it.each(["?erro=x", "?aba=fotos&aviso=sem%20confirmacao"])("mensagem no topo (%s): fica no topo", (search) => {
    const t = fakeWindow(); t.keeper.submit(post); jump(t, search); back(t);
    expect(t.win.scrollY).toBe(0);
  });

  it("erro antigo ainda no endereço na hora do salto não vale: quem decide é o endereço de quando o conteúdo volta", () => {
    const t = fakeWindow(); t.keeper.submit(post); jump(t, "?aba=fotos&erro=antigo"); t.run();
    t.win.location.search = "?aba=fotos&ok=1"; back(t); expect(t.win.scrollY).toBe(900);
  });

  it("formulário de busca (GET) não é guardado", () => {
    const t = fakeWindow(); t.keeper.submit(get); jump(t); back(t);
    expect(t.win.scrollY).toBe(0);
  });

  it("outra tela começa no topo", () => {
    const t = fakeWindow(); t.keeper.submit(post); jump(t);
    t.win.location.pathname = "/admin/produtos/2"; t.win.document.documentElement.scrollHeight = 3000; t.keeper.path("/admin/produtos/2");
    t.run(); expect(t.win.scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: "instant" });
    expect(t.win.scrollY).toBe(0);
  });

  it("a pessoa rolou até o topo enquanto esperava: fica no topo", () => {
    const t = fakeWindow(); t.keeper.submit(post); vi.advanceTimersByTime(900);
    t.keeper.gesture(); t.win.scrollY = 0; t.keeper.scroll(); t.run();
    expect(t.win.scrollY).toBe(0); expect(t.win.scrollTo).not.toHaveBeenCalled();
  });

  it("a pessoa rolou um pouco enquanto esperava: vale a posição nova", () => {
    const t = fakeWindow(); t.keeper.submit(post); t.keeper.gesture(); t.win.scrollY = 700; t.keeper.scroll();
    vi.advanceTimersByTime(900); jump(t); back(t); expect(t.win.scrollY).toBe(700);
  });

  it("resposta rápida logo depois do clique ainda devolve (o gesto foi antes do envio)", () => {
    const t = fakeWindow(); t.keeper.gesture(); vi.advanceTimersByTime(20); t.keeper.submit(post); vi.advanceTimersByTime(80); jump(t); back(t);
    expect(t.win.scrollY).toBe(900);
  });

  it("um segundo salto logo depois também é desfeito; depois disso, não mexe mais", () => {
    const t = fakeWindow(); t.keeper.submit(post); jump(t); back(t);
    t.win.scrollY = 0; t.keeper.scroll(); t.run(); expect(t.win.scrollY).toBe(900);
    vi.advanceTimersByTime(1100); t.win.scrollY = 0; t.keeper.scroll(); t.run(); expect(t.win.scrollY).toBe(0);
  });

  it("a pessoa clicou num link (aba, outra tela) ou em voltar: não puxa para a posição antiga", () => {
    const t = fakeWindow(); t.keeper.submit(post); vi.advanceTimersByTime(900); t.keeper.navigate();
    vi.advanceTimersByTime(900); jump(t, "?aba=precos"); back(t);        // a tela nova demora mais que um gesto
    t.win.location.pathname = "/admin/estoque"; t.keeper.path("/admin/estoque");
    expect(t.win.scrollY).toBe(0); expect(t.win.scrollTo).not.toHaveBeenCalled();
  });

  it("sem resposta em 60 s, desiste", () => {
    const t = fakeWindow(); t.keeper.submit(post); vi.advanceTimersByTime(61_000); jump(t); back(t);
    expect(t.win.scrollY).toBe(0);
  });
});
