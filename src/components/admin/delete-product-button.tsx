"use client";
import { useId, useRef } from "react";
import { useFormStatus } from "react-dom";
import { ProductThumb } from "./product-thumb";
import { Button } from "./ui";

/**
 * R-227 B2: "Excluir" um produto arquivado. Confirmação com foto, nome e código (Cancelar recebe o foco). Com motivo que impede
 * (`blocker`), o mesmo botão explica por quê e não oferece excluir. O servidor confere tudo de novo: esta tela é só explicação.
 */
export function DeleteProductButton({ action, id, qs, name, sku, imageUrl, categoryName, blocker }: {
  action: (fd: FormData) => Promise<void>; id: string; qs: string; name: string; sku: string; imageUrl: string | null; categoryName: string | null; blocker: string | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const close = () => dialog.current?.close();
  return (<>
    <Button type="button" size="sm" variant="ghost" aria-haspopup="dialog" aria-label={`Excluir “${name}”`}
      onClick={() => dialog.current?.showModal()}>Excluir</Button>
    <dialog ref={dialog} aria-labelledby={title}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] whitespace-normal rounded-xl border border-ad-line bg-ad-raised p-4 text-left text-sm text-ad-ink shadow-[var(--ad-shadow)] backdrop:bg-black/60">
      <h2 id={title} className="text-base font-semibold">{blocker ? "Não dá para excluir" : "Excluir para sempre?"}</h2>
      <div className="mt-3 flex items-center gap-3">
        <ProductThumb thumb={{ url: imageUrl, categoryName }} />
        <p className="min-w-0 break-words"><span className="font-medium">{name}</span><span className="block font-mono text-xs text-ad-muted">{sku}</span></p>
      </div>
      <p className="mt-3">{blocker ? `${blocker} Ele continua em Arquivados.` : "Não dá para desfazer. O produto some da loja e do painel, e o código não poderá ser usado em outro produto."}</p>
      <form action={action} className="mt-4 flex flex-wrap justify-end gap-2">
        <input type="hidden" name="$id" value={id} /><input type="hidden" name="$qs" value={qs} />
        {/* primeiro botão da caixa: o `showModal` já põe o foco nele */}
        <Button type="button" variant="secondary" onClick={close}>{blocker ? "Fechar" : "Cancelar"}</Button>
        {!blocker && <Confirm />}
      </form>
    </dialog>
  </>);
}

/** Desliga depois do clique: dois toques não mandam dois pedidos (o servidor também aceita só um). */
function Confirm() {
  const { pending } = useFormStatus();
  return <Button type="submit" variant="danger" disabled={pending}>{pending ? "Excluindo…" : "Excluir"}</Button>;
}
