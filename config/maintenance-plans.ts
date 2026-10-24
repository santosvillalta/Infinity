/**
 * PACOTES DA MANUTENÇÃO PREVENTIVA — valores PADRÃO (os da prévia aprovada pelo dono, 24/10) e limites. O dono edita no painel
 * (Loja e empresa › Pacotes de manutenção); o que ele salvar fica na configuração `maintenance.plans` e passa a valer. Enquanto ele
 * não salvar, a loja usa estes valores — nada é gravado no banco de produção por seed. Preço: sempre "sob consulta" (sem campo de preço).
 * Desenho: docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §11.
 */
export const MAINTENANCE_PLANS_SETTING = "maintenance.plans";

export const maintenancePlanLimits = {
  plans: { min: 1, max: 6 }, items: { max: 10 }, includes: { min: 1, max: 16 }, ways: { min: 1, max: 3 },
  text: { name: 40, audience: 160, frequency: 60, badge: 24, item: 120, include: 140, excludes: 300, wayTitle: 40, wayText: 160 },
};

export type MaintenancePlan = { id: string; name: string; audience: string; frequency: string; items: string[]; badge: string; active: boolean };
export type MaintenanceWay = { title: string; text: string };
export type MaintenancePlansDoc = { plans: MaintenancePlan[]; includes: string[]; excludes: string; ways: MaintenanceWay[] };

export const DEFAULT_MAINTENANCE_PLANS: MaintenancePlansDoc = {
  plans: [
    { id: "essencial", name: "Essencial", audience: "Para painel interno pequeno, como de igreja ou loja.", frequency: "Revisão a cada 3 meses",
      items: [], badge: "", active: true },
    { id: "profissional", name: "Profissional", audience: "Para painel de fachada e outdoor.", frequency: "Revisão todo mês",
      items: ["Recalibração de cor", "Prioridade no atendimento"], badge: "Recomendado", active: true },
    { id: "total", name: "Total", audience: "Para locadora, casa de show e quem não pode parar.", frequency: "Revisão todo mês",
      items: ["Prioridade máxima no atendimento", "Mão de obra de pequenos reparos inclusa (peças à parte)"], badge: "", active: true },
  ],
  includes: [
    "Teste de exibição completo",
    "Troca de LEDs e módulos com defeito pequeno, quando possível",
    "Medição das fontes, dos cabos e da placa de recepção",
    "Limpeza dos módulos e da ventilação",
    "Vedação e oxidação conferidas no painel externo",
    "Cópia da configuração do controlador",
    "Relatório técnico assinado, com fotos",
    "Condições especiais em reparos para quem tem contrato",
  ],
  excludes: "Peças (orçadas à parte) e danos por raio, chuva forte, batida ou vandalismo.",
  ways: [
    { title: "Visita no local", text: "A revisão é feita onde o painel está." },
    { title: "Você manda o painel", text: "Ou a Infinity busca — o frete é por sua conta." },
  ],
};
