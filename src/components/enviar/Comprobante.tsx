"use client";

import Link from "next/link";
import type { Envio } from "@/lib/tipos";
import { Sello } from "../Escudo";
import { dinero, limite, PAISES, telefonoLegible } from "../formato";
import { IconoFlecha } from "../Iconos";
import { DetalleTecnico } from "../Patas";
import { Talon } from "../Talon";

export function estadoCorto(e: Envio): { texto: string; tono: "bajo" | "medio" | "alto" | "neutro" } {
  if (e.estado === "en_garantia" && e.retencion !== "ninguna") return { texto: "Retenido", tono: "medio" };
  if (e.estado === "en_garantia") return { texto: "En garantía", tono: "bajo" };
  if (e.estado === "pagado" || e.estado === "guardado") return { texto: "Cobrado", tono: "bajo" };
  if (e.estado === "frenado") return { texto: "Frenado", tono: "alto" };
  if (e.estado === "devuelto") return { texto: "Devuelto", tono: "neutro" };
  return { texto: "En camino", tono: "neutro" };
}

/** Comprobante en forma de boleto: arriba los datos, abajo el talón para Carmen. */
export function Comprobante({ envio }: { envio: Envio }) {
  const local = envio.comparativa.opciones.find((o) => o.id === "llega_local");
  const n = envio.destinatario.nombre;
  const estado = estadoCorto(envio);
  return (
    <div className="grid gap-5">
      <p className="text-lg" role="status">
        {envio.retencion === "confirmar_familiar"
          ? `La plata ya salió de tu saldo y está guardada. Se podrá cobrar cuando confirmes que hablaste con ${n} por el número de siempre.`
          : envio.retencion === "24h"
            ? `La plata está guardada 24 horas por seguridad. Si te arrepientes, cancela y te la devolvemos.`
            : `La plata está guardada a nombre de ${n}. Mándale el link para que la cobre.`}
      </p>

      <article className="boleto overflow-hidden" aria-label={`Boleto ${envio.codigo}`}>
        <header className="flex items-center justify-between gap-3 bg-canario px-5 py-3">
          <p className="condensada text-xl font-bold">
            Boleto N.º <span className="tracking-wider">{envio.codigo}</span>
          </p>
          <Sello tono={estado.tono} animado className="bg-papel text-base">
            {estado.texto}
          </Sello>
        </header>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-4 p-5">
          <div>
            <dt className="text-sm text-tinta-2">De</dt>
            <dd className="font-semibold">María Fernanda</dd>
            <dd className="text-sm text-tinta-2">Colombia</dd>
          </div>
          <div>
            <dt className="text-sm text-tinta-2">Para</dt>
            <dd className="font-semibold">
              {n} · {envio.destinatario.relacion}
            </dd>
            <dd className="text-sm text-tinta-2">
              {telefonoLegible(envio.destinatario.telefono)} · {PAISES[envio.destinatario.pais].nombre}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-tinta-2">Envías</dt>
            <dd className="condensada text-[1.75rem] leading-none font-extrabold">{dinero(envio.montoUsd)}</dd>
          </div>
          {local && (
            <div>
              <dt className="text-sm text-tinta-2">{n} recibe más o menos</dt>
              <dd className="condensada text-[1.75rem] leading-none font-extrabold break-words">
                {dinero(local.recibe.monto, local.recibe.moneda)}
              </dd>
            </div>
          )}
          <div>
            <dt className="text-sm text-tinta-2">Comisión de Llega</dt>
            <dd className="font-semibold">{dinero(envio.comisionUsd)}</dd>
          </div>
          <div>
            <dt className="text-sm text-tinta-2">Si nadie la cobra</dt>
            <dd className="font-semibold">Vuelve a ti {limite(envio.venceEn)}</dd>
          </div>
        </dl>

        <div className="perforado px-5 pt-6 pb-5" style={{ ["--suelo-local" as string]: "var(--color-suelo)" }}>
          <p className="condensada mb-3 text-lg font-bold">Talón para {n}</p>
          <Talon envio={envio} />
        </div>

        <DetalleTecnico envio={envio} />
      </article>

      <Link href={`/envios/${envio.id}`} className="boton boton-primario">
        {envio.retencion === "confirmar_familiar" ? `Confirmar que hablé con ${n}` : "Ver cómo va el envío"}
        <IconoFlecha />
      </Link>
    </div>
  );
}
