/**
 * Retirada expressa por app — ÚNICA porta de entrada do módulo (docs/03-funcionalidades/RETIRADA_EXPRESSA_PLANO.md §7.6, §10.12): o resto da loja
 * importa só daqui. Tirar a funcionalidade = desligar a chave (na hora) e, se quiser, apagar o módulo (telas e provedor: ver a lista do teste de isolamento).
 */
export { PICKUP_EXPRESS_PROVIDER } from "@config/pickup-express";
export { canRevealPickup, codeMatches, eligibility, fitsMotorcycle, isSpCapitalZip, pickupCode, pickupGateOpen, pickupItemNotice, pickupOptionText, pickupRegionLine, pickupSchedule, pickupWhatsappText, pickupWindow, usableSecret } from "./model";
export type { IneligibleReason, PickupFacts, PickupPackage } from "./model";
export { collectPickup, createPickupHandoff, markPickupReady, pickupAddress, pickupAddressForOrder, pickupCardForOrder, pickupFactsForCart, pickupClosedDates, pickupExpressPublic, pickupExpressSettings, pickupFactsForOffer, pickupOfferBadge, pickupPanelForOrder, pickupPendingCount, pickupRegion, pickupWaitingCount, resetPickupCode, setPickupExpressConfig } from "./service";
export type { PickupCard, PickupCollectResult, PickupPanel } from "./service";

export { pickupExpressStatus } from "./status";
