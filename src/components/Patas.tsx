"use client";

import { useEffect, useState } from "react";
import { salud } from "@/lib/cliente";
import type { Envio, Pata, TipoPata } from "@/lib/tipos";
import { dinero, fecha, hora } from "./formato";
import { IconoExterno } from "./Iconos";

function titulo(tipo: TipoPata, e: Envio): string {
  const n = e.destinatario.nombre;
  switch (tipo) {
    case "carga":
      return "Se cargó tu saldo de prueba";
    case "garantia":
      return `Tus ${dinero(e.montoUsd)} quedaron guardados en garantía`;
    case "comision":
      return `Comisión de Llega: ${dinero(e.comisionUsd)}`;
    case "reclamo":
      return `${n} recibió la plata`;
    case "pago_local":
      return `${n} cobró ${e.cobro ? dinero(e.cobro.recibe.monto, e.cobro.recibe.moneda) : "en moneda local"}`;
    case "devolucion":
      return "Te devolvimos la plata";
  }
}

function pendiente(e: Envio): string | null {
  const n = e.destinatario.nombre;
  if (e.estado === "en_garantia") {
    if (e.retencion === "confirmar_familiar") return `Falta que confirmes que hablaste con ${n}`;
    if (e.retencion === "24h") return `Guardada por seguridad hasta el ${e.retencionHasta ? fecha(e.retencionHasta) : "plazo de 24 horas"}`;
    return `Esperando que ${n} cobre`;
  }
  if (e.estado === "reclamado") return `${n} está cobrando`;
  return null;
}

function EstadoPata({ p }: { p: Pata }) {
  const r = p.resultado;
  if (!r.ok) return <span className="font-semibold text-rojo">No se completó{r.error ? `: ${r.error}` : ""}</span>;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className={r.modo === "real" ? "text-verde" : "text-ambar"}>
        {r.modo === "real" ? "Confirmado en la red de prueba" : "Simulado"}
      </span>
      {r.enlace && (
        <a href={r.enlace} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1 font-semibold underline">
          Comprobante verificable
          <IconoExterno width={16} height={16} />
          <span className="sr-only">(se abre en otra pestaña)</span>
        </a>
      )}
    </span>
  );
}

/** Recorrido del envío como paradas de una ruta: hechas (llenas) y la que falta (hueca). */
export function Recorrido({ envio }: { envio: Envio }) {
  const falta = pendiente(envio);
  return (
    <ol className="relative grid gap-5 pl-8">
      <span aria-hidden="true" className="absolute top-2 bottom-2 left-[0.6875rem] w-0.5 bg-linea" />
      {envio.patas.map((p, i) => (
        <li key={`${p.tipo}-${i}`} className="relative">
          <span
            aria-hidden="true"
            className={`absolute top-1 -left-8 size-6 rounded-full border-[3px] border-papel ${p.resultado.ok ? "bg-tinta" : "bg-rojo"}`}
          />
          <p className="font-semibold">{titulo(p.tipo, envio)}</p>
          <p className="text-sm text-tinta-2">{hora(p.creadoEn)}</p>
          <p className="mt-1 text-[0.9375rem]">
            <EstadoPata p={p} />
          </p>
        </li>
      ))}
      {falta && (
        <li className="relative">
          <span aria-hidden="true" className="absolute top-1 -left-8 size-6 rounded-full border-[3px] border-tinta bg-papel" />
          <p className="font-semibold text-tinta-2">{falta}</p>
        </li>
      )}
    </ol>
  );
}

function useEscala() {
  const [escala, setEscala] = useState<number | undefined>();
  useEffect(() => {
    salud()
      .then((s) => setEscala(s.escala))
      .catch(() => setEscala(undefined));
  }, []);
  return escala;
}

const corta = (d: string) => `${d.slice(0, 6)}…${d.slice(-4)}`;

/** Lo técnico va plegado: María no lo necesita, el jurado sí. */
export function DetalleTecnico({ envio }: { envio: Envio }) {
  const escala = useEscala();
  const simulado = envio.patas.some((p) => p.resultado.modo === "simulado");
  const red = envio.patas[0]?.resultado.red ?? "base-sepolia";
  return (
    <details className="border-t border-linea px-5 py-3">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold underline underline-offset-4">
        Detalle técnico del envío
      </summary>
      <div className="mt-2 grid gap-3 pb-2 text-[0.9375rem] leading-relaxed">
        <p>
          La plata espera en una dirección de garantía propia de este envío, en la red de prueba {red}:{" "}
          <a href={envio.enlaceGarantia} target="_blank" rel="noopener noreferrer" className="font-mono font-semibold underline">
            {corta(envio.direccionGarantia)}
          </a>
          . Nadie la mueve sin que tú confirmes o {envio.destinatario.nombre} cobre.
        </p>
        {escala !== undefined && escala !== 1 && (
          <p className="rounded-lg bg-canario-2 p-3">
            En esta demo, cada US$1 viaja como {dinero(escala, "USD", escala < 0.01 ? 4 : 2)} de prueba; el comprobante
            verificable muestra ese monto.
          </p>
        )}
        {simulado && (
          <p className="rounded-lg bg-ambar-2 p-3">
            Ahora la cadena está en modo simulado: estos comprobantes no están publicados en la red.
          </p>
        )}
        <ul className="grid gap-2">
          {envio.patas.map((p, i) => (
            <li key={`${p.tipo}-${i}`}>
              <strong>{p.tipo}</strong>: {dinero(p.montoUsd, "USD", 4)} USDC de prueba, {p.desde} → {p.hacia}.{" "}
              {p.resultado.txHash && p.resultado.enlace && (
                <a href={p.resultado.enlace} target="_blank" rel="noopener noreferrer" className="font-mono underline">
                  {corta(p.resultado.txHash)}
                </a>
              )}
              {p.resultado.ms ? <span className="text-tinta-2"> · {p.resultado.ms} ms</span> : null}
            </li>
          ))}
        </ul>
        <p className="text-tinta-2">
          Cada movimiento es una autorización firmada (EIP-3009) que liquida un facilitador x402: él paga el gas.
        </p>
      </div>
    </details>
  );
}
