"use client";

import { useEffect, useState } from "react";
import { salud, type Salud } from "@/lib/cliente";

/** Dice con honestidad si la cadena está en modo real o simulado ahora mismo. */
export function EstadoRed() {
  const [s, setS] = useState<Salud | null | "error">(null);
  useEffect(() => {
    salud()
      .then(setS)
      .catch(() => setS("error"));
  }, []);

  if (s === null) return <p className="text-tinta-2">Consultando el estado de la red…</p>;
  if (s === "error") return <p className="text-tinta-2">No pudimos consultar el estado de la red ahora.</p>;
  return (
    <p role="status" className={`rounded-xl p-4 font-semibold ${s.modo === "real" ? "bg-verde-2" : "bg-ambar-2"}`}>
      {s.modo === "real"
        ? `Ahora mismo la cadena está en modo real${s.red ? ` (${s.red})` : ""}: cada comprobante se puede abrir en el explorador.`
        : "Ahora mismo la cadena está en modo simulado: la app funciona igual, pero los comprobantes no se publican en la red."}
    </p>
  );
}
