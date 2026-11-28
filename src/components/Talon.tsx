"use client";

import { useState } from "react";
import type { Envio } from "@/lib/tipos";
import { dinero, PAISES } from "./formato";
import { IconoChat, IconoCheck, IconoCopiar, IconoExterno } from "./Iconos";

const absoluto = (link: string) =>
  link.startsWith("http") ? link : `${typeof window === "undefined" ? "" : window.location.origin}${link}`;

function textoWhatsApp(e: Envio) {
  const saludo = e.destinatario.relacion === "mamá" ? "Hola, mamá" : `Hola, ${e.destinatario.nombre}`;
  return `${saludo}. Te mandé ${dinero(e.montoUsd)} con Llega. Ábrelo aquí para cobrarlo en ${PAISES[e.destinatario.pais].local} o guardarlo en dólares: ${absoluto(e.linkReclamo)} (código ${e.codigo})`;
}

/** El talón del boleto: lo que María le pasa a Carmen. */
export function Talon({ envio }: { envio: Envio }) {
  const [copiado, setCopiado] = useState(false);
  const confiable = envio.riesgo.nivel === "bajo";
  // Si hubo alerta, no abrimos WhatsApp con el número del mensaje: María elige el contacto de siempre.
  const destino = confiable ? envio.destinatario.telefono.replace(/\D/g, "") : "";
  const wa = `https://wa.me/${destino}?text=${encodeURIComponent(textoWhatsApp(envio))}`;

  async function copiar() {
    try {
      await navigator.clipboard.writeText(absoluto(envio.linkReclamo));
    } catch {
      const campo = document.getElementById(`link-${envio.codigo}`) as HTMLInputElement | null;
      campo?.select();
      document.execCommand?.("copy");
    }
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2500);
  }

  return (
    <div className="grid gap-3">
      <label htmlFor={`link-${envio.codigo}`} className="etiqueta mb-0">
        Link para {envio.destinatario.nombre}
      </label>
      <input
        id={`link-${envio.codigo}`}
        readOnly
        value={absoluto(envio.linkReclamo)}
        onFocus={(ev) => ev.currentTarget.select()}
        className="campo font-mono text-[0.9375rem]"
      />
      {!confiable && (
        <p className="text-[0.9375rem] font-semibold text-ambar">
          Mándaselo al contacto que ya tenías guardado, no al número del mensaje.
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <a href={wa} target="_blank" rel="noopener noreferrer" className="boton boton-primario">
          <IconoChat />
          Compartir por WhatsApp
        </a>
        <button type="button" onClick={copiar} className="boton boton-secundario">
          {copiado ? <IconoCheck /> : <IconoCopiar />}
          {copiado ? "Link copiado" : "Copiar link"}
        </button>
      </div>
      <a href={`/r/${envio.codigo}`} target="_blank" rel="noopener" className="boton boton-texto justify-start gap-2">
        Abrir como {envio.destinatario.nombre}
        <IconoExterno />
        <span className="sr-only">(se abre en otra pestaña)</span>
      </a>
      <p className="sr-only" role="status" aria-live="polite">
        {copiado ? "Link copiado" : ""}
      </p>
    </div>
  );
}
