import { Feedback } from "./ui";
import { SuccessToast } from "./toast";

/** Resultado da última ação: ERRO no lugar (explicado, em destaque); SUCESSO como aviso flutuante (26A.6). */
export function PageFeedback({ sp }: { sp: { msg?: string; erro?: string; ok?: string; aviso?: string } }) {
  if (sp.erro) return <Feedback kind="error">{sp.erro}</Feedback>;
  if (sp.aviso) return <Feedback kind="warning">{sp.aviso}</Feedback>;
  if (sp.msg) return <SuccessToast text={sp.msg} />;
  if (sp.ok) return <SuccessToast text="Alterações salvas." />;
  return null;
}
