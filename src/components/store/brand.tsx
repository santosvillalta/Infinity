/** Marca Infinity: símbolo ∞ com traço RGB (único ponto de cor forte da identidade) + nome. */
export function BrandMark({ id, className = "h-7 w-7" }: { id: string; className?: string }) {
  return (<svg viewBox="0 0 32 20" className={className} aria-hidden="true" focusable="false">
    <defs><linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
      {/* cores com reserva: a marca também aparece fora de `.store` (painel/login), onde as variáveis da loja não existem */}
      <stop offset="0" stopColor="var(--st-r, #ff4a5a)" /><stop offset="0.5" stopColor="var(--st-g, #19c37d)" /><stop offset="1" stopColor="var(--st-b, #3b7bff)" /></linearGradient></defs>
    <path d="M16 10c-2.6-3.4-5.2-5.5-8-5.5a5.5 5.5 0 0 0 0 11c2.8 0 5.4-2.1 8-5.5Zm0 0c2.6 3.4 5.2 5.5 8 5.5a5.5 5.5 0 0 0 0-11c-2.8 0-5.4 2.1-8 5.5Z"
      fill="none" stroke={`url(#${id})`} strokeWidth="2.6" strokeLinecap="round" />
  </svg>);
}

export function BrandName({ name }: { name: string }) {
  const [first, ...rest] = name.split(" ");
  return (<span className="text-[1.05rem] font-semibold tracking-tight">{first}{rest.length > 0 && <span className="font-normal text-st-muted"> {rest.join(" ")}</span>}</span>);
}
