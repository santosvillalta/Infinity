import { AccountNav } from "@/components/store/account/account-nav";
import { currentCustomer } from "@/lib/customer-session";
import { customerSupportIndicator } from "@/modules/support/support.service";

/** Área do cliente (24B.2). Cada página exige a sessão no servidor (`requireCustomer`) — o layout só organiza. */
export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  // indicador GLOBAL de resposta nova (26A: some ao abrir a lista; o "Nova resposta" de cada conversa é separado)
  const me = await currentCustomer().catch(() => null);
  const supportUnread = me ? await customerSupportIndicator(me.id).catch(() => 0) : 0;
  // grid-cols-[minmax(0,1fr)] no celular: sem isso a coluna implícita cresce até a largura das abas e corta o conteúdo
  return (<div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
    <div className="lg:sticky lg:top-28 lg:self-start"><AccountNav supportUnread={supportUnread} /></div>
    <div className="min-w-0">{children}</div>
  </div>);
}
