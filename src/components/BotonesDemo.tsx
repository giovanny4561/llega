"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ESCENARIOS } from "./escenarios";
import { dinero } from "./formato";
import { IconoFlecha } from "./Iconos";
import { iniciarSesion, mensajeDe } from "./sesion";

function useInicio() {
  const router = useRouter();
  const [cargando, setCargando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function empezar(escenario?: string) {
    setCargando(escenario ?? "maria");
    setError(null);
    try {
      await iniciarSesion();
      router.push(escenario ? `/enviar?escenario=${escenario}` : "/enviar");
    } catch (e) {
      setError(mensajeDe(e));
      setCargando(null);
    }
  }
  return { cargando, error, empezar };
}

export function BotonProbar() {
  const { cargando, error, empezar } = useInicio();
  return (
    <div>
      <button
        type="button"
        className="boton boton-primario w-full text-xl sm:w-auto sm:px-10"
        onClick={() => empezar()}
        disabled={cargando !== null}
      >
        {cargando ? "Preparando la cuenta de María…" : "Probar como María"}
        {!cargando && <IconoFlecha />}
      </button>
      <p role="status" aria-live="polite" className="mt-2 min-h-6 font-semibold text-rojo">
        {error}
      </p>
    </div>
  );
}

export function EscenariosDemo() {
  const { cargando, error, empezar } = useInicio();
  return (
    <div>
      <ul className="grid gap-4">
        {ESCENARIOS.map((e) => (
          <li key={e.id}>
            <button
              type="button"
              onClick={() => empezar(e.id)}
              disabled={cargando !== null}
              className="boleto group grid w-full grid-cols-[1fr_auto] text-left transition-transform duration-150 ease-out hover:-translate-y-0.5 disabled:opacity-60"
            >
              <span className="block p-4 pr-3">
                <span className="condensada block text-xl leading-tight font-bold">{e.titulo}</span>
                <span className="mt-2 block text-[0.9375rem] leading-snug text-tinta-2">«{e.vistaPrevia}»</span>
              </span>
              <span className="perforado-v flex w-24 flex-col items-center justify-center gap-1 px-2 py-4">
                <span className="condensada text-xl font-bold">{dinero(e.montoUsd).replace(",00", "")}</span>
                <span className="inline-flex items-center gap-1 text-sm font-semibold underline underline-offset-4 group-hover:no-underline">
                  {cargando === e.id ? "Abriendo…" : "Probar"}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p role="status" aria-live="polite" className="mt-2 min-h-6 font-semibold text-rojo">
        {error}
      </p>
    </div>
  );
}
