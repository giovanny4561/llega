"use client";

import { useSyncExternalStore } from "react";
import { dinero } from "./formato";

const nada = () => () => {};
const leer = () => {
  try {
    return sessionStorage.getItem("llega_maria");
  } catch {
    return null;
  }
};

/** «María Fernanda · saldo US$300,00», leído de la sesión de esta pestaña. */
export function Saludo() {
  const crudo = useSyncExternalStore(nada, leer, () => null);
  if (!crudo) return null;
  let s: { nombre?: string; saldoUsd?: string };
  try {
    s = JSON.parse(crudo);
  } catch {
    return null;
  }
  return (
    <p className="text-right text-sm leading-tight">
      <span className="block font-semibold">{s.nombre ?? "María"}</span>
      {s.saldoUsd && <span className="block">Saldo de prueba {dinero(s.saldoUsd)}</span>}
    </p>
  );
}
