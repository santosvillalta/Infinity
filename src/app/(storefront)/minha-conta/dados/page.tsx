import { MapPin, Trash2 } from "lucide-react";
import { requireCustomer } from "@/lib/customer-session";
import { listCustomerAddresses } from "@/modules/customers/customer-account.service";
import { ProfileForm } from "@/components/store/account/profile-form";
import { removeAddressAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Meus dados", robots: { index: false } };

/** Dados pessoais e endereços salvos (os usados em compras). Endereço de pedido antigo é snapshot e não aparece aqui. */
export default async function AccountData() {
  const me = await requireCustomer("/minha-conta/dados");
  const addresses = await listCustomerAddresses(me.id);
  return (<div className="grid grid-cols-[minmax(0,1fr)] gap-8">
    <header><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Meus dados</h1></header>
    <section aria-labelledby="pessoais-t" className="rounded-2xl border border-st-line bg-st-surface p-5 sm:p-6">
      <h2 id="pessoais-t" className="mb-4 text-lg font-semibold">Dados pessoais</h2>
      <ProfileForm name={me.name} phone={me.phone} email={me.email} />
    </section>
    <section aria-labelledby="enderecos-t" className="rounded-2xl border border-st-line bg-st-surface p-5 sm:p-6">
      <h2 id="enderecos-t" className="text-lg font-semibold">Endereços salvos</h2>
      <p className="mt-1 text-sm text-st-muted">Salvos a partir das suas compras. No checkout você escolhe um deles ou informa outro. Remover não altera pedidos já feitos.</p>
      {addresses.length === 0 ? <p className="mt-4 text-sm text-st-muted">Nenhum endereço salvo ainda.</p>
        : <ul className="mt-4 grid gap-3 md:grid-cols-2">{addresses.map((a) => (<li key={a.id} className="flex items-start justify-between gap-3 rounded-xl border border-st-line p-4 text-sm">
          <span className="flex gap-2.5"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-st-muted" aria-hidden />
            <span><span className="block font-medium">{a.street}, {a.number}{a.complement ? ` — ${a.complement}` : ""}</span>
              <span className="block text-st-muted">{a.district} · {a.city}/{a.state} · CEP {a.zip.replace(/^(\d{5})(\d{3})$/, "$1-$2")}</span>
              <span className="block text-st-muted">Recebe: {a.recipient}</span></span></span>
          <form action={removeAddressAction}><input type="hidden" name="id" value={a.id} />
            <button className="st-icon-btn shrink-0" aria-label={`Remover endereço ${a.street}, ${a.number}`}><Trash2 className="h-4 w-4" aria-hidden /></button></form>
        </li>))}</ul>}
    </section>
  </div>);
}
