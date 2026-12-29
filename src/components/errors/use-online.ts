"use client";
import { useSyncExternalStore } from "react";

const subscribe = (cb: () => void) => { window.addEventListener("online", cb); window.addEventListener("offline", cb); return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); }; };
/** `navigator.onLine`, acompanhando a rede. No servidor e na primeira pintura vale "com internet" (evita diferença na hidratação). */
export function useOnline(): boolean { return useSyncExternalStore(subscribe, () => navigator.onLine, () => true); }
