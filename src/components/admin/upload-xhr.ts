/**
 * Envio de UM arquivo do painel para uma rota própria (fotos de produto, mídia de Trabalhos), com progresso. Rotas próprias porque
 * Server Actions limitam o corpo a 1 MB. Toda falha vira uma frase simples — nunca a tela de erro: o 413 sem JSON (cortado pelo
 * nginx ou pelo Cloudflare antes do app) também.
 */
export function sendUpload(url: string, fd: FormData, onPct: (n: number) => void): Promise<{ ok: boolean; error?: string; field?: string }> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onPct(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => {
      let body: { error?: string; field?: string } = {}; try { body = JSON.parse(x.responseText); } catch { /* resposta não-JSON */ }
      if (x.status === 200) resolve({ ok: true });
      else if (x.status === 401) resolve({ ok: false, error: "Sua sessão terminou. Entre de novo e repita o envio." });
      else if (x.status === 413 && !body.error) resolve({ ok: false, error: "O arquivo é grande demais para enviar. Diminua o arquivo e tente de novo." });
      else resolve({ ok: false, error: body.error ?? "Não foi possível enviar agora. Tente de novo.", field: body.field });
    };
    x.onerror = () => resolve({ ok: false, error: "A conexão caiu durante o envio. Tente de novo." });
    x.send(fd);
  });
}
