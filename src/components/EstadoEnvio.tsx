"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { cancelarEnvio, confirmarFamiliar, obtenerEnvio } from "@/lib/cliente";
import type { Envio, EstadoEnvio as Estado } from "@/lib/tipos";
import { estadoCorto } from "./enviar/Comprobante";
import { Sello } from "./Escudo";
import { dinero, fecha, limite } from "./formato";
import { DetalleTecnico, Recorrido } from "./Patas";
import { mensajeDe } from "./sesion";
import { Talon } from "./Talon";

const FINALES: Estado[] = ["pagado", "guardado", "devuelto", "frenado"];

function relato(e: Envio): { titulo: string; texto: string } {
  const n = e.destinatario.nombre;
  switch (e.estado) {
    case "en_garantia":
      if (e.retencion === "confirmar_familiar")
        return {
          titulo: "Retenido hasta que confirmes",
          texto: `${n} todavía no puede cobrar. Llama a ${n} al número que ya tenías y, cuando hayan hablado, confírmalo aquí.`,
        };
      if (e.retencion === "24h")
        return {
          titulo: "Retenido por seguridad",
          texto: `Se podrá cobrar desde el ${e.retencionHasta ? fecha(e.retencionHasta) : "plazo de 24 horas"}. Hasta entonces puedes cancelar y te devolvemos todo.`,
        };
      return {
        titulo: `Esperando que ${n} cobre`,
        texto: `La plata está guardada a su nombre. Si nadie la cobra para ${limite(e.venceEn)}, vuelve a ti.`,
      };
    case "reclamado":
      return { titulo: `${n} está cobrando`, texto: "Ya verificó su teléfono y eligió cómo recibir." };
    case "pagado":
      return {
        titulo: `${n} ya cobró`,
        texto: e.cobro
          ? `Recibió ${dinero(e.cobro.recibe.monto, e.cobro.recibe.moneda)} en su cuenta ${e.cobro.cuentaEnmascarada ?? ""}.`
          : "Recibió la plata en moneda local.",
      };
    case "guardado":
      return { titulo: `${n} la guardó en dólares`, texto: `Sus ${dinero(e.montoUsd)} quedaron guardados en dólares digitales.` };
    case "devuelto":
      return { titulo: "Te devolvimos la plata", texto: `Los ${dinero(e.montoUsd)} volvieron a tu saldo. El link ya no funciona.` };
    case "frenado":
      return { titulo: "Envío frenado", texto: e.riesgo.explicacion };
    default:
      return { titulo: "Sin enviar", texto: "Este envío se revisó pero todavía no sale." };
  }
}

export function EstadoEnvio({ id }: { id: string }) {
  const [envio, setEnvio] = useState<Envio | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<"confirmar" | "cancelar" | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);

  const cargar = useCallback(
    () =>
      obtenerEnvio(id).then(
        (e) => {
          setEnvio(e);
          setError(null);
        },
        (e) => setError(mensajeDe(e)),
      ),
    [id],
  );

  const final = envio ? FINALES.includes(envio.estado) : false;

  useEffect(() => {
    cargar();
    if (final) return;
    const t = setInterval(cargar, 3000);
    return () => clearInterval(t);
  }, [cargar, final]);

  async function hacer(accion: () => Promise<void>) {
    setOcupado(true);
    setFallo(null);
    try {
      await accion();
      setPanel(null);
      await cargar();
    } catch (e) {
      setFallo(mensajeDe(e));
    } finally {
      setOcupado(false);
    }
  }

  if (!envio) {
    return error ? (
      <div className="rounded-2xl bg-rojo-2 p-5" role="alert">
        <p className="font-semibold text-rojo">{error}</p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <button type="button" className="boton boton-primario" onClick={cargar}>
            Intentar otra vez
          </button>
          <Link href="/enviar" className="boton boton-secundario">
            Hacer un envío
          </Link>
        </div>
      </div>
    ) : (
      <div className="grid gap-4" aria-busy="true" aria-label="Cargando el envío">
        <div className="esqueleto h-10 w-2/3" />
        <div className="esqueleto h-24" />
        <div className="esqueleto h-72" />
      </div>
    );
  }

  const n = envio.destinatario.nombre;
  const r = relato(envio);
  const corto = estadoCorto(envio);
  const enGarantia = envio.estado === "en_garantia";
  const yaHable = envio.destinatario.relacion === "mamá" ? "Ya hablé con mi mamá" : `Ya hablé con ${n}`;

  return (
    <div className="grid gap-6">
      <div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[0.9375rem]">
          <span className="condensada text-lg font-bold">Boleto N.º {envio.codigo}</span>
          <span className="text-tinta-2">
            {dinero(envio.montoUsd)} para {n} · {envio.destinatario.relacion}
          </span>
        </p>
        <div aria-live="polite" className="mt-3 overflow-x-clip [perspective:600px]">
          {/* La clave cambia con el estado: el título «voltea» como una paleta del tablero. */}
          <div key={`${envio.estado}-${envio.retencion}`} className="voltear origin-top">
            <Sello tono={corto.tono} className="text-base">
              {corto.texto}
            </Sello>
            <h1 className="condensada mt-3 text-[2.5rem] leading-[1.02] font-extrabold">{r.titulo}</h1>
            <p className="mt-2 text-lg">{r.texto}</p>
          </div>
        </div>
        {!final && <p className="mt-2 text-sm text-tinta-2">Se actualiza solo cada 3 segundos.</p>}
        {error && <p className="mt-2 text-sm font-semibold text-ambar">Perdimos la conexión un momento; seguimos intentando.</p>}
      </div>

      {enGarantia && envio.retencion === "confirmar_familiar" && (
        <section className="rounded-2xl bg-ambar-2 p-5" aria-labelledby="confirmar-titulo">
          <h2 id="confirmar-titulo" className="condensada text-2xl font-bold">
            ¿Ya hablaste con {n}?
          </h2>
          {panel !== "confirmar" ? (
            <>
              <p className="mt-2">Llama al número que ya tenías guardado, no al del mensaje, y pregunta si de verdad te pidió esta plata.</p>
              <button type="button" className="boton boton-primario mt-4 w-full" onClick={() => setPanel("confirmar")}>
                {yaHable}
              </button>
            </>
          ) : (
            <>
              <p className="mt-2 font-semibold">
                Confirma que hablaste con {n} llamando al número de siempre y que sí te pidió esta plata.
              </p>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <button type="button" className="boton boton-primario" disabled={ocupado} onClick={() => hacer(() => confirmarFamiliar(envio.id))}>
                  {ocupado ? "Confirmando…" : "Sí, lo confirmo"}
                </button>
                <button type="button" className="boton boton-secundario" disabled={ocupado} onClick={() => setPanel(null)}>
                  Todavía no
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {fallo && (
        <p role="alert" className="rounded-xl bg-rojo-2 p-4 font-semibold text-rojo">
          {fallo}
        </p>
      )}

      {enGarantia && (
        <section className="boleto p-5" aria-labelledby="talon-titulo">
          <h2 id="talon-titulo" className="condensada mb-3 text-xl font-bold">
            Talón para {n}
          </h2>
          <Talon envio={envio} />
        </section>
      )}

      <section className="boleto overflow-hidden" aria-labelledby="recorrido-titulo">
        <h2 id="recorrido-titulo" className="condensada px-5 pt-5 text-xl font-bold">
          Recorrido
        </h2>
        <div className="p-5">
          <Recorrido envio={envio} />
        </div>
        <DetalleTecnico envio={envio} />
      </section>

      {enGarantia && (
        <section aria-label="Cancelar el envío">
          {panel !== "cancelar" ? (
            <button type="button" className="boton boton-peligro w-full" onClick={() => setPanel("cancelar")}>
              Cancelar y devolverme la plata
            </button>
          ) : (
            <div className="rounded-2xl bg-rojo-2 p-5">
              <p className="font-semibold">
                ¿Cancelar? Los {dinero(envio.montoUsd)} vuelven a tu saldo y el link de {n} deja de funcionar.
              </p>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <button type="button" className="boton boton-peligro" disabled={ocupado} onClick={() => hacer(() => cancelarEnvio(envio.id))}>
                  {ocupado ? "Cancelando…" : "Sí, cancelar"}
                </button>
                <button type="button" className="boton boton-secundario" disabled={ocupado} onClick={() => setPanel(null)}>
                  No, dejarlo así
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      <Link href="/enviar" className="boton boton-texto justify-start">
        Hacer otro envío
      </Link>
    </div>
  );
}
