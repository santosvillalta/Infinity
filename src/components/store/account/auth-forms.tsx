"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Eye, EyeOff, KeyRound, Loader2, LogIn, MailCheck, UserPlus } from "lucide-react";
import { checkBeforeSend, codeChecks, emailCheck, loginChecks } from "./auth-validation";
import { confirmEmailAction, confirmGoogleCodeAction, forgotPasswordAction, loginAction, resendConfirmationAction, resetPasswordAction, signupAction, type ActionState } from "@/app/(storefront)/entrar/actions";
import { brand } from "@config/brand-text";

/**
 * Formulários da conta do cliente (24B.2): entrar, criar conta, confirmar e-mail, esqueci/redefinir senha.
 * Mensagens neutras vindas do servidor; erro com aria-live e o campo marcado (aria-invalid + aria-describedby).
 * Nada de senha em URL, storage ou log: os valores só vivem no estado do formulário até o envio.
 */
export const inputCls = "mt-1.5 h-12 w-full rounded-xl border border-st-line bg-st-surface px-3.5 text-[0.95rem] outline-none transition-colors focus:border-st-ink aria-[invalid=true]:border-amber-600";
const withBack = (path: string, back: string) => (back && back !== "/minha-conta" ? `${path}?voltar=${encodeURIComponent(back)}` : path);

export function Card({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-st-line bg-st-surface p-5 sm:p-7">{children}</div>;
}

export function ErrorBox({ id, error }: { id: string; error: string | null }) {
  return (<div aria-live="polite" className="empty:hidden">
    {error && <p id={id} role="alert" className="mb-4 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{error}</p>}
  </div>);
}

/** Lote L6: desativado tem cara de desativado (fundo suave, texto apagado); `danger` = ação séria (excluir a conta), em vermelho. */
export function SubmitButton({ pending, disabled, icon, danger, children }: { pending: boolean; disabled?: boolean; icon?: ReactNode; danger?: boolean; children: ReactNode }) {
  return (<button disabled={pending || disabled} className={`st-btn ${danger ? "bg-[#b4232f] text-white" : "st-btn-primary"} mt-5 min-h-12 w-full disabled:cursor-not-allowed disabled:bg-st-soft disabled:text-st-muted`}>
    {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}{children}</button>);
}

/** Campo de texto com rótulo, erro ligado ao campo e dica opcional. */
export function Field({ label, error, errId, hint, inputRef, className, ...props }: { label: string; error: boolean; errId: string; hint?: string; inputRef?: React.Ref<HTMLInputElement> } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId(); const hintId = useId();
  return (<div className="mt-4 first:mt-0">
    <label htmlFor={id} className="block text-sm font-medium">{label}</label>
    <input ref={inputRef} id={id} {...props} aria-invalid={error || undefined}
      aria-describedby={[error ? errId : "", hint ? hintId : ""].filter(Boolean).join(" ") || undefined} className={`${inputCls} ${className ?? ""}`} />
    {hint && <p id={hintId} className="mt-1 text-xs text-st-muted">{hint}</p>}
  </div>);
}

/** Senha com "mostrar/ocultar" (botão de verdade, funciona no toque e no teclado). */
export function PasswordField({ label, value, onChange, autoComplete, error, errId, hint, inputRef }: {
  label: string; value: string; onChange: (v: string) => void; autoComplete: "current-password" | "new-password"; error: boolean; errId: string; hint?: string; inputRef?: React.Ref<HTMLInputElement>;
}) {
  const [show, setShow] = useState(false);
  const id = useId(); const hintId = useId();
  return (<div className="mt-4 first:mt-0">
    <label htmlFor={id} className="block text-sm font-medium">{label}</label>
    <div className="relative">
      <input ref={inputRef} id={id} type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete}
        maxLength={256} autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={error || undefined}
        aria-describedby={[error ? errId : "", hint ? hintId : ""].filter(Boolean).join(" ") || undefined} className={`${inputCls} pr-12`} />
      <button type="button" onClick={() => setShow((v) => !v)} aria-pressed={show} aria-label={show ? `Ocultar ${label.toLowerCase()}` : `Mostrar ${label.toLowerCase()}`}
        className="absolute right-1 top-[calc(50%+0.1875rem)] inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-st-muted hover:text-st-ink">
        {show ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}</button>
    </div>
    {hint && <p id={hintId} className="mt-1 text-xs text-st-muted">{hint}</p>}
  </div>);
}

export const PASSWORD_HINT = "Pelo menos 10 caracteres. Uma frase com algumas palavras é fácil de lembrar e difícil de adivinhar.";

/** Ao falhar (checagem local ou resposta do servidor), leva o foco ao primeiro campo marcado: quem usa teclado ou leitor
 *  de tela não fica parado no botão. */
function useFocusInvalid(state: ActionState | null) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state && !state.ok) ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [state]);
  return ref;
}

function useFocusFirst() {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return ref;
}

// ---------------------------------------------------------------- entrar com o Google (chave desligada por padrão)
const GOOGLE_ERROR = "Não foi possível entrar com o Google. Tente de novo ou entre com e-mail e senha.";

/** Marca do Google (o "G" em quatro cores), decorativa: o texto do botão diz o que ele faz. */
function GoogleMark() {
  return (<svg viewBox="0 0 48 48" className="h-4 w-4" aria-hidden focusable="false">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>);
}

/** Link comum (funciona sem JavaScript e no celular): começa o login no servidor, que leva ao Google e volta. */
export function GoogleSignInLink({ back }: { back: string }) {
  return (<a href={`/entrar/google?voltar=${encodeURIComponent(back)}`} className="st-btn mt-3 min-h-12 w-full border border-st-line bg-st-surface text-st-ink hover:bg-st-soft">
    <GoogleMark />Entrar com o Google</a>);
}

// ---------------------------------------------------------------- entrar
export function LoginForm({ back, google = false, googleError = false }: { back: string; google?: boolean; googleError?: boolean }) {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [state, setState] = useState<ActionState | null>(null);
  const formRef = useFocusInvalid(state);
  const [pending, start] = useTransition();
  const router = useRouter(); const errId = useId(); const first = useFocusFirst();
  const err = state && !state.ok ? state : null; const error = err?.error ?? (googleError && !state ? GOOGLE_ERROR : null);
  const bad = (f: string) => !!err && (err.field === f || !err.field);
  const submit = () => start(async () => {
    const missing = checkBeforeSend(loginChecks(email, password));   // botão sempre ativo: o que falta aparece no campo
    if (missing) { setState(missing); return; }
    const r = await loginAction(email, password, back);
    setState(r);
    if (r.ok) { router.replace(r.next ?? "/minha-conta"); router.refresh(); return; }
    setPassword("");
    if (r.unverified) router.push(withBack("/confirmar-email", back));
  });
  return (<Card>
    <form ref={formRef} onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
      <h2 className="text-lg font-semibold">Entrar</h2>
      <p className="mb-5 mt-1 text-sm text-st-muted">Use o e-mail e a senha da sua conta.</p>
      <ErrorBox id={errId} error={error} />
      <Field inputRef={first} label="E-mail" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} maxLength={254} error={bad("email")} errId={errId} />
      <PasswordField label="Senha" value={password} onChange={setPassword} autoComplete="current-password" error={bad("password")} errId={errId} />
      <div className="mt-2 text-right"><Link href="/esqueci-minha-senha" className="ui-link inline-flex min-h-10 items-center text-sm">Esqueci minha senha</Link></div>
      <SubmitButton pending={pending} icon={<LogIn className="h-4 w-4" aria-hidden />}>Entrar</SubmitButton>
    </form>
    {google && <GoogleSignInLink back={back} />}
    <div className="mt-6 border-t border-st-line pt-5 text-center text-sm text-st-muted">Ainda não tem conta?
      <Link href={withBack("/criar-conta", back)} className="st-btn mt-3 min-h-12 w-full border border-st-line bg-st-surface text-st-ink hover:bg-st-soft"><UserPlus className="h-4 w-4" aria-hidden />Criar conta</Link></div>
  </Card>);
}

// ---------------------------------------------------------------- criar conta
export function SignupForm({ back, google = false }: { back: string; google?: boolean }) {
  const [v, setV] = useState({ name: "", email: "", password: "", confirm: "" });
  const [state, setState] = useState<ActionState | null>(null);
  const formRef = useFocusInvalid(state);
  const [pending, start] = useTransition();
  const router = useRouter(); const errId = useId(); const first = useFocusFirst();
  const err = state && !state.ok ? state : null;
  const bad = (f: string) => !!err && (err.field === f || !err.field);
  const submit = () => start(async () => {
    const r = await signupAction(v);
    setState(r);
    if (r.ok) { router.push(withBack("/confirmar-email", back)); return; }
  });
  return (<Card>
    <form ref={formRef} onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
      <h2 className="text-lg font-semibold">Criar conta</h2>
      <p className="mb-5 mt-1 text-sm text-st-muted">Depois enviamos um código para confirmar seu e-mail.</p>
      <ErrorBox id={errId} error={err?.error ?? null} />
      <Field inputRef={first} label="Nome" autoComplete="name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={120} error={bad("name")} errId={errId} />
      <Field label="E-mail" type="email" inputMode="email" autoComplete="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value.trim() })} maxLength={254} error={bad("email")} errId={errId} />
      <PasswordField label="Senha" value={v.password} onChange={(p) => setV({ ...v, password: p })} autoComplete="new-password" error={bad("password")} errId={errId} hint={PASSWORD_HINT} />
      <PasswordField label="Confirmar senha" value={v.confirm} onChange={(p) => setV({ ...v, confirm: p })} autoComplete="new-password" error={bad("confirm")} errId={errId} />
      <SubmitButton pending={pending} icon={<UserPlus className="h-4 w-4" aria-hidden />}>Criar conta</SubmitButton>
    </form>
    {google && <GoogleSignInLink back={back} />}
    <p className="mt-6 border-t border-st-line pt-5 text-center text-sm text-st-muted">Já tem conta? <Link href={withBack("/entrar", back)} className="ui-link">Entrar</Link></p>
  </Card>);
}

// ---------------------------------------------------------------- confirmar e-mail
export function ConfirmEmailForm({ email, back, minutes }: { email: string; back: string; minutes: number }) {
  const [code, setCode] = useState("");
  const [state, setState] = useState<ActionState | null>(null);
  const formRef = useFocusInvalid(state);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter(); const errId = useId(); const first = useFocusFirst();
  const error = state && !state.ok ? state.error : null;
  const submit = () => start(async () => {
    setInfo(null);
    const missing = checkBeforeSend(codeChecks(code));
    if (missing) { setState(missing); return; }
    const r = await confirmEmailAction(code, back);
    setState(r);
    if (r.ok) { router.replace(r.next ?? "/minha-conta"); router.refresh(); }
  });
  const resend = () => start(async () => {
    const r = await resendConfirmationAction();
    setState(r.ok ? null : r); setCode("");
    if (r.ok) setInfo("Se ainda houver confirmação pendente, um novo código chega em instantes. O anterior deixa de valer.");
  });
  return (<Card>
    <form ref={formRef} onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
      <span aria-hidden className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-st-soft"><MailCheck className="h-5 w-5" /></span>
      <h2 className="text-lg font-semibold">Confirme seu e-mail</h2>
      <p className="mb-5 mt-1 text-sm text-st-muted">Se o e-mail puder ser usado, enviamos um código de 6 dígitos para <span className="break-all font-medium text-st-ink">{email}</span>. Ele vale por {minutes} minutos.</p>
      <ErrorBox id={errId} error={error} />
      {info && <p role="status" className="mb-4 rounded-xl bg-st-soft px-3.5 py-2.5 text-sm">{info}</p>}
      <Field inputRef={first} label="Código de 6 dígitos" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} error={!!error} errId={errId}
        className="text-center text-2xl font-semibold tracking-[0.5em] tabular-nums" />
      <SubmitButton pending={pending} icon={<Check className="h-4 w-4" aria-hidden />}>Confirmar e entrar</SubmitButton>
      <button type="button" disabled={pending} onClick={resend} className="mt-3 inline-flex min-h-10 w-full items-center justify-center text-sm text-st-muted hover:text-st-ink">Não recebeu? Enviar outro código</button>
    </form>
    <p className="mt-4 border-t border-st-line pt-4 text-sm text-st-muted">Digitou o e-mail errado? <Link href={withBack("/criar-conta", back)} className="ui-link">Refaça o cadastro</Link>.</p>
  </Card>);
}

/**
 * M-1 do "Entrar com o Google" (LOGIN_GOOGLE.md §10): conta que já existe com um e-mail que não é do Gmail. O código foi para o
 * próprio e-mail e só vale neste navegador. Pedir outro = entrar com o Google de novo (cada volta emite um novo; só o último vale).
 */
export function GoogleCodeForm({ email, back, minutes }: { email: string; back: string; minutes: number }) {
  const [code, setCode] = useState("");
  const [state, setState] = useState<ActionState | null>(null);
  const formRef = useFocusInvalid(state);
  const [pending, start] = useTransition();
  const router = useRouter(); const errId = useId(); const first = useFocusFirst();
  const error = state && !state.ok ? state.error : null;
  const submit = () => start(async () => {
    const missing = checkBeforeSend(codeChecks(code));
    if (missing) { setState(missing); return; }
    const r = await confirmGoogleCodeAction(code, back);
    setState(r);
    if (r.ok) { router.replace(r.next ?? "/minha-conta"); router.refresh(); }
  });
  return (<Card>
    <form id="google-codigo" ref={formRef} onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
      <span aria-hidden className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-st-soft"><MailCheck className="h-5 w-5" /></span>
      <h2 className="text-lg font-semibold">Confirme que este e-mail ainda é seu</h2>
      <p className="mt-1 text-sm text-st-muted">Você escolheu entrar com o Google usando <span className="font-medium text-st-ink [overflow-wrap:anywhere]">{email}</span>. Como esse e-mail não é do Gmail, o Google não garante que ele continua com a mesma pessoa.</p>
      <p className="mb-5 mt-2 text-sm text-st-muted">Por segurança, enviamos um código de 6 dígitos para esse e-mail. Ele vale por {minutes} minutos e só funciona neste navegador.</p>
      <ErrorBox id={errId} error={error} />
      <Field inputRef={first} label="Código de 6 dígitos" name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} error={!!error} errId={errId}
        className="text-center text-2xl font-semibold tracking-[0.5em] tabular-nums" />
      <SubmitButton pending={pending} icon={<Check className="h-4 w-4" aria-hidden />}>Confirmar e entrar</SubmitButton>
    </form>
    <p className="mt-4 border-t border-st-line pt-4 text-sm text-st-muted">Não chegou? Confira o spam ou <a href={`/entrar/google?voltar=${encodeURIComponent(back)}`} className="ui-link">entre com o Google de novo</a> para receber outro código. Prefere não usar o Google? Se você já tem conta {brand.in}, crie uma senha em <Link href="/esqueci-minha-senha" className="ui-link">Esqueci minha senha</Link>; se ainda não tem, <Link href="/criar-conta" className="ui-link">crie sua conta com e-mail e senha</Link>.</p>
  </Card>);
}

// ---------------------------------------------------------------- esqueci / redefinir
export function ForgotPasswordFlow({ minutes }: { minutes: number }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [state, setState] = useState<ActionState | null>(null);
  const formRef = useFocusInvalid(state);
  const [pending, start] = useTransition();
  const errId = useId(); const first = useFocusFirst();
  const error = state && !state.ok ? state.error : null;
  const submit = () => start(async () => {
    const missing = checkBeforeSend([emailCheck(email)]);
    if (missing) { setState(missing); return; }
    const r = await forgotPasswordAction(email);
    setState(r);
    if (r.ok) setSent(true);
  });
  if (sent) return <ResetPasswordForm initialEmail={email} minutes={minutes} onChangeEmail={() => { setSent(false); setState(null); }} />;
  return (<Card>
    <form ref={formRef} onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
      <span aria-hidden className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-st-soft"><KeyRound className="h-5 w-5" /></span>
      <h2 className="text-lg font-semibold">Esqueci minha senha</h2>
      <p className="mb-5 mt-1 text-sm text-st-muted">Informe o e-mail da conta. Enviamos um código para você criar uma nova senha.</p>
      <ErrorBox id={errId} error={error} />
      <Field inputRef={first} label="E-mail" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} maxLength={254} error={!!error} errId={errId} />
      <SubmitButton pending={pending}>Enviar código</SubmitButton>
    </form>
    <p className="mt-6 border-t border-st-line pt-5 text-center text-sm text-st-muted">Lembrou? <Link href="/entrar" className="ui-link">Entrar</Link></p>
  </Card>);
}

export function ResetPasswordForm({ initialEmail = "", minutes, onChangeEmail }: { initialEmail?: string; minutes: number; onChangeEmail?: () => void }) {
  const [v, setV] = useState({ email: initialEmail, code: "", password: "", confirm: "" });
  const [state, setState] = useState<ActionState | null>(null);
  const formRef = useFocusInvalid(state);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const errId = useId(); const first = useFocusFirst();
  const err = state && !state.ok ? state : null;
  const bad = (f: string) => !!err && (err.field === f || !err.field);
  const submit = () => start(async () => {
    const missing = checkBeforeSend([emailCheck(v.email), ...codeChecks(v.code)]);
    if (missing) { setState(missing); return; }
    const r = await resetPasswordAction(v);
    setState(r);
    if (r.ok) { setDone(true); setV({ ...v, code: "", password: "", confirm: "" }); }
  });
  if (done) return (<Card>
    <div role="status">
      <span aria-hidden className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-st-soft"><Check className="h-5 w-5" /></span>
      <h2 className="text-lg font-semibold">Senha redefinida</h2>
      <p className="mt-1 text-sm text-st-muted">Por segurança, encerramos as sessões abertas em outros aparelhos. Entre com a nova senha.</p>
    </div>
    <Link href="/entrar" className="st-btn st-btn-primary mt-5 min-h-12 w-full"><LogIn className="h-4 w-4" aria-hidden />Entrar com a nova senha</Link>
  </Card>);
  return (<Card>
    <form ref={formRef} onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
      {onChangeEmail && <button type="button" onClick={onChangeEmail} className="-ml-2 mb-2 inline-flex min-h-10 items-center gap-1 rounded-full px-2 text-sm text-st-muted hover:text-st-ink"><ArrowLeft className="h-4 w-4" aria-hidden />Trocar e-mail</button>}
      <h2 className="text-lg font-semibold">Criar nova senha</h2>
      <p className="mb-5 mt-1 text-sm text-st-muted">{initialEmail
        ? <>Se houver uma conta com <span className="break-all font-medium text-st-ink">{initialEmail}</span>, enviamos um código de 6 dígitos. Ele vale por {minutes} minutos.</>
        : <>Use o código de 6 dígitos que enviamos por e-mail. Ele vale por {minutes} minutos.</>}</p>
      <ErrorBox id={errId} error={err?.error ?? null} />
      {!initialEmail && <Field inputRef={first} label="E-mail" type="email" inputMode="email" autoComplete="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value.trim() })} maxLength={254} error={bad("email") || bad("code")} errId={errId} />}
      <Field inputRef={initialEmail ? first : undefined} label="Código de 6 dígitos" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} value={v.code}
        onChange={(e) => setV({ ...v, code: e.target.value.replace(/\D/g, "").slice(0, 6) })} error={bad("code")} errId={errId} className="tabular-nums" />
      <PasswordField label="Nova senha" value={v.password} onChange={(p) => setV({ ...v, password: p })} autoComplete="new-password" error={bad("password")} errId={errId} hint={PASSWORD_HINT} />
      <PasswordField label="Confirmar nova senha" value={v.confirm} onChange={(p) => setV({ ...v, confirm: p })} autoComplete="new-password" error={bad("confirm")} errId={errId} />
      <SubmitButton pending={pending}>Redefinir senha</SubmitButton>
    </form>
    {!onChangeEmail && <p className="mt-6 border-t border-st-line pt-5 text-center text-sm text-st-muted">Não tem um código? <Link href="/esqueci-minha-senha" className="ui-link">Pedir código</Link></p>}
  </Card>);
}
