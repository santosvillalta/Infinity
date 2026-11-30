"use client";
import { useEffect, useRef, useState } from "react";

/**
 * Prévia UI/UX — `<img>` com reserva: se a foto não carregar (arquivo removido, CDN fora, URL antiga), mostra `fallback`
 * (a ilustração neutra da peça) em vez do ícone quebrado com o texto alternativo cru. Cobre também o erro que acontece
 * ANTES da hidratação (o `onError` do React ainda não existia): no mount confere `complete && naturalWidth === 0`.
 */
export function SafeImg({ fallback, onFailedChange, srcSet, sizes, ...img }: React.ImgHTMLAttributes<HTMLImageElement> & { fallback: React.ReactNode; onFailedChange?: (failed: boolean) => void }) {
  const [failed, setFailed] = useState(false);
  // fotos leves (Arq 42b): se a variante do `srcSet` não carregar, tenta UMA vez o original (`src`) antes de mostrar a reserva
  const [plain, setPlain] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // troca de foto (galeria) recomeça do zero; foto que já falhou antes da hidratação vira reserva (ou tenta o original, se havia srcSet)
  useEffect(() => {
    const el = ref.current; setPlain(false);
    const broken = Boolean(el && el.complete && el.naturalWidth === 0);
    if (broken && srcSet) { setPlain(true); setFailed(false); } else setFailed(broken);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [img.src]);
  // quem precisa saber (ex.: a galeria não oferece "ampliar" sobre uma foto que não carregou) recebe o estado
  useEffect(() => { onFailedChange?.(failed); }, [failed, onFailedChange]);
  if (failed) return <>{fallback}</>;
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  return <img ref={ref} {...img} srcSet={plain ? undefined : srcSet} sizes={plain ? undefined : sizes} onError={() => { if (srcSet && !plain) setPlain(true); else setFailed(true); }} />;
}
