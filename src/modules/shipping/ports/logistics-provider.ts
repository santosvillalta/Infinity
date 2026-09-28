/**
 * Porta LOGÍSTICA (Etapa 25) — rastreamento e etiqueta reversa. Separada de `ShippingProvider` (cotação): um adapter
 * de cotação não é obrigado a rastrear, e um adapter que não suporta uma capacidade DECLARA isso (`capabilities`) em
 * vez de fingir. Adapters em src/integrations/shipping/<provedor>/.
 *
 * Contrato: o adapter devolve dados NORMALIZADOS ou um CÓDIGO de erro. Nunca inventa evento, horário, cidade, prazo,
 * status ou URL. O serviço (modules/shipping/tracking.service.ts) revalida tudo antes de gravar.
 */
import type { TrackingErrorCode, TrackingEventStatus } from "@config/logistics";

export type LogisticsCapabilities = { track: boolean; reverseLabel: boolean };

export type TrackingRef = { trackingCode: string; externalId?: string | null; postedAt?: Date | null };
export type NormalizedTrackingEvent = {
  status: TrackingEventStatus;
  occurredAt: Date;
  /** texto PÚBLICO seguro (o serviço ainda saneia); null quando o provider não dá descrição */
  description?: string | null;
  location?: string | null;
  providerEventId?: string | null;
};
export type TrackingResult =
  | { ok: true; events: NormalizedTrackingEvent[]; trackingUrl?: string | null }
  | { ok: false; error: TrackingErrorCode };

export type ReturnLabelInput = {
  returnCaseId: string;
  /** mesma chave = mesma etiqueta no provider (quando ele aceita idempotência) */
  idempotencyKey: string;
  orderNumber: string;
  items: { name: string; quantity: number }[];
};
export type ReturnLabelResult =
  | { ok: true; externalId: string; trackingCode: string | null; serviceName: string | null;
      label: { body: Buffer; contentType: "application/pdf" | "image/png" } | null; trackingUrl?: string | null; expiresAt?: Date | null }
  | { ok: false; error: TrackingErrorCode };

export interface LogisticsProvider {
  id: string;
  displayName: string;
  capabilities: LogisticsCapabilities;
  /** credenciais/ambiente presentes — sem isso nada é chamado */
  isConfigured(): boolean;
  /** true = adapter de TESTE (dados fictícios); o registro só o expõe fora de produção */
  isFixture: boolean;
  track?(ref: TrackingRef, signal: AbortSignal): Promise<TrackingResult>;
  createReturnLabel?(input: ReturnLabelInput, signal: AbortSignal): Promise<ReturnLabelResult>;
  /** Hosts HTTPS que ESTE provider pode devolver como link de rastreio (somados à allowlist da config). */
  trackingUrlHosts?: readonly string[];
}
