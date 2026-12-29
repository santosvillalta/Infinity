"use client";
import { useEffect } from "react";

/**
 * R-234 parte A (docs/03-funcionalidades/PAGINA_DE_ERRO.md): último recurso — nem o layout raiz carregou. Por isso traz o próprio <html>/<body>,
 * estilo EMBUTIDO (sem o CSS do app) claro/escuro, e importa SÓ o React: nada de banco, serviços, configuração nem componentes do app.
 * Não mostra a mensagem do erro, nem telefone ou e-mail (os de `config/store.ts` são marcadores). "Tentar de novo" recarrega a página.
 */
const CSS = `
  :root{color-scheme:light dark;--bg:#f5f5f3;--card:#fff;--ink:#0b1220;--muted:#5b6475;--line:#e3e6ec;--btn:#0b1220;--btn-ink:#fff}
  @media (prefers-color-scheme: dark){:root{--bg:#070d1a;--card:#0f1726;--ink:#f1f3f7;--muted:#a3adc0;--line:#1f2a3f;--btn:#e9ebf0;--btn-ink:#0b1220}}
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:var(--bg);color:var(--ink);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.5}
  main{width:100%;max-width:440px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:28px 24px;text-align:center}
  .marca{margin:0;font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
  h1{margin:10px 0 0;font-size:24px;line-height:1.25}
  p.t{margin:12px 0 0;color:var(--muted);font-size:16px}
  .acoes{display:grid;gap:10px;margin-top:22px}
  .b{display:block;width:100%;min-height:48px;padding:12px 16px;border-radius:12px;font:inherit;font-weight:600;text-align:center;text-decoration:none;cursor:pointer;border:1px solid var(--line);background:transparent;color:var(--ink)}
  .b.p{background:var(--btn);color:var(--btn-ink);border-color:var(--btn)}
  .b:focus-visible{outline:3px solid #3b82f6;outline-offset:2px}
`;

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  // o erro continua indo ao registro do servidor (o Next já faz); aqui só deixa uma linha no console do navegador, sem a mensagem
  useEffect(() => { console.error("global-error", error.digest ?? ""); }, [error]);
  return (
    <html lang="pt-BR">
      <body>
        <title>Estamos com um problema | Infinity LED</title>
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
        <main role="alert" data-testid="erro-global">
          <p className="marca">Infinity LED</p>
          <h1>Estamos com um problema.</h1>
          <p className="t">A loja não conseguiu carregar agora. Tente de novo em instantes; se for algo importante, volte daqui a pouco.</p>
          <div className="acoes">
            <button type="button" className="b p" onClick={() => window.location.reload()}>Tentar de novo</button>
            {/* <a> simples (não o Link do Next): aqui o roteador do app pode nem existir */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a className="b" href="/">Ir para o início</a>
          </div>
        </main>
      </body>
    </html>
  );
}
