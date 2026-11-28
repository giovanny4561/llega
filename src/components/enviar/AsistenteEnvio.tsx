"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { cotizar, crearEnvio, ErrorApi, revisar } from "@/lib/cliente";
import type { Comparativa, Destinatario, Envio, Pais, Revision } from "@/lib/tipos";
import { Escudo, Sello } from "../Escudo";
import { escenarioPorId } from "../escenarios";
import { dinero, montoDesdeTexto, PAISES, sinTildes, telefonoLegible } from "../formato";
import { IconoAtras, IconoFlecha } from "../Iconos";
import { Rutas } from "../Rutas";
import { iniciarSesion, mensajeDe } from "../sesion";
import { Comprobante } from "./Comprobante";

type Paso = "quien" | "cuanto" | "mensaje" | "revision" | "pausado" | "enviado";

const PASOS: { id: Paso; nombre: string }[] = [
  { id: "quien", nombre: "A quién" },
  { id: "cuanto", nombre: "Cuánto" },
  { id: "mensaje", nombre: "El mensaje" },
  { id: "revision", nombre: "Revisión" },
];

// Tope por envío de la demo (el producto permite US$500; la demo, US$300).
const MAXIMO_USD = 300;
const RELACIONES = ["mamá", "papá", "hija o hijo", "hermana o hermano", "pareja", "otra persona"];
const DESTINOS: Pais[] = ["VE", "CO", "MX", "PE", "AR", "BR", "CL"];
const FRASE = "entiendo el riesgo";

function telefonoLocal(e164: string, pais: Pais) {
  return e164.startsWith(PAISES[pais].prefijo) ? e164.slice(PAISES[pais].prefijo.length) : e164;
}

function aE164(local: string, pais: Pais) {
  // «0412 123 4567» se marca en Venezuela con 0; en formato internacional va sin él.
  return `${PAISES[pais].prefijo}${local.replace(/\D/g, "").replace(/^0+/, "")}`;
}

export function AsistenteEnvio() {
  const params = useSearchParams();
  const [inicio] = useState(() => escenarioPorId(params.get("escenario")));

  const [paso, setPaso] = useState<Paso>(inicio ? "mensaje" : "quien");
  const [nombre, setNombre] = useState(inicio?.destinatario.nombre ?? "");
  const [pais, setPais] = useState<Pais>(inicio?.destinatario.pais ?? "VE");
  const [telefono, setTelefono] = useState(inicio ? telefonoLocal(inicio.destinatario.telefono, "VE") : "");
  const [relacion, setRelacion] = useState(inicio?.destinatario.relacion ?? "mamá");
  const [montoTexto, setMontoTexto] = useState(inicio ? String(Number(inicio.montoUsd)) : "");
  const [mensaje, setMensaje] = useState(inicio?.mensaje ?? "");

  const [revision, setRevision] = useState<Revision | null>(null);
  const [envio, setEnvio] = useState<Envio | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);

  const destinatario: Destinatario = { nombre: nombre.trim(), telefono: aE164(telefono, pais), pais, relacion };
  const montoUsd = montoDesdeTexto(montoTexto);

  // Al cambiar de paso, el foco va al título: quien usa lector de pantalla sabe dónde está.
  useEffect(() => {
    titulo.current?.focus();
  }, [paso]);

  function ir(p: Paso) {
    setError(null);
    setPaso(p);
    window.scrollTo({ top: 0 });
  }

  async function conSesion<T>(accion: () => Promise<T>): Promise<T> {
    try {
      return await accion();
    } catch (e) {
      if (e instanceof ErrorApi && e.status === 401) {
        await iniciarSesion();
        return accion();
      }
      throw e;
    }
  }

  async function hacerRevision() {
    if (!montoUsd) return;
    setOcupado(true);
    setError(null);
    setRevision(null);
    ir("revision");
    try {
      setRevision(await conSesion(() => revisar({ destinatario, montoUsd, mensaje: mensaje.trim() || undefined })));
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setOcupado(false);
    }
  }

  async function enviar(insistir: boolean, confirmacionTexto?: string) {
    if (!revision) return;
    setOcupado(true);
    setError(null);
    try {
      const e = await conSesion(() =>
        crearEnvio({ revisionId: revision.revisionId, ...(insistir ? { insistir, confirmacionTexto } : {}) }),
      );
      setEnvio(e);
      ir("enviado");
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setOcupado(false);
    }
  }

  const indice = PASOS.findIndex((p) => p.id === paso);

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-5 pb-16">
      {indice >= 0 && <Trayecto pais={pais} indice={indice} />}

      {paso !== "quien" && paso !== "enviado" && (
        <ResumenBoleto
          destinatario={destinatario}
          montoUsd={paso === "cuanto" ? null : montoUsd}
          onCambiar={ocupado ? undefined : ir}
        />
      )}

      <h1 ref={titulo} tabIndex={-1} className="condensada mt-6 text-[2.25rem] leading-[1.05] font-extrabold outline-none">
        {paso === "quien" && "¿A quién le envías?"}
        {paso === "cuanto" && `¿Cuánto le envías a ${destinatario.nombre || "esta persona"}?`}
        {paso === "mensaje" && "¿Te pidieron esta plata por mensaje?"}
        {paso === "revision" && (revision ? "Revisa antes de enviar" : "Revisando tu envío…")}
        {paso === "pausado" && "No enviamos nada"}
        {paso === "enviado" && "Listo, la plata está en camino"}
      </h1>

      <div className="mt-5">
        {paso === "quien" && (
          <PasoQuien
            nombre={nombre}
            setNombre={setNombre}
            pais={pais}
            setPais={setPais}
            telefono={telefono}
            setTelefono={setTelefono}
            relacion={relacion}
            setRelacion={setRelacion}
            onSiguiente={() => ir("cuanto")}
          />
        )}
        {paso === "cuanto" && (
          <PasoCuanto
            nombre={destinatario.nombre}
            pais={pais}
            montoTexto={montoTexto}
            setMontoTexto={setMontoTexto}
            onAtras={() => ir("quien")}
            onSiguiente={() => ir("mensaje")}
          />
        )}
        {paso === "mensaje" && (
          <PasoMensaje mensaje={mensaje} setMensaje={setMensaje} onAtras={() => ir("cuanto")} onRevisar={hacerRevision} />
        )}
        {paso === "revision" && (
          <PasoRevision
            revision={revision}
            nombre={destinatario.nombre}
            montoUsd={montoUsd ?? "0"}
            ocupado={ocupado}
            error={error}
            onReintentar={hacerRevision}
            onAtras={() => ir("mensaje")}
            onEnviar={enviar}
            onPausar={() => ir("pausado")}
          />
        )}
        {paso === "pausado" && revision && (
          <Pausado revision={revision} nombre={destinatario.nombre} onVolver={() => ir("revision")} />
        )}
        {paso === "enviado" && envio && <Comprobante envio={envio} />}
      </div>
    </div>
  );
}

/** Cabecera de ruta: dice de dónde a dónde va y en qué parada estás. */
function Trayecto({ pais, indice }: { pais: Pais; indice: number }) {
  return (
    <nav aria-label="Pasos del envío">
      <p className="flex items-center justify-between text-sm font-semibold">
        <span>Colombia → {PAISES[pais].nombre}</span>
        <span>
          Paso {indice + 1} de {PASOS.length}
        </span>
      </p>
      <ol className="mt-2 grid grid-cols-4 gap-1.5">
        {PASOS.map((p, i) => (
          <li key={p.id} aria-current={i === indice ? "step" : undefined}>
            <span className={`block h-1.5 rounded-full ${i <= indice ? "bg-tinta" : "bg-linea"}`} />
            <span className={`mt-1 block truncate text-xs ${i === indice ? "font-bold" : "text-tinta-2"}`}>{p.nombre}</span>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** El boleto que se va llenando: a quién y cuánto, con atajo para cambiarlo. */
function ResumenBoleto({
  destinatario,
  montoUsd,
  onCambiar,
}: {
  destinatario: Destinatario;
  montoUsd: string | null;
  onCambiar?: (p: Paso) => void;
}) {
  return (
    <div className="boleto mt-5 grid grid-cols-[1fr_auto]">
      <div className="min-w-0 p-4">
        <p className="text-sm text-tinta-2">Para</p>
        <p className="condensada truncate text-xl font-bold">
          {destinatario.nombre} <span className="font-semibold text-tinta-2">· {destinatario.relacion}</span>
        </p>
        <p className="text-[0.9375rem]">
          {telefonoLegible(destinatario.telefono)} · {PAISES[destinatario.pais].nombre}
        </p>
        {onCambiar && (
          <button type="button" className="boton-texto min-h-10 p-0 text-sm" onClick={() => onCambiar("quien")}>
            Cambiar persona
          </button>
        )}
      </div>
      <div className="perforado-v flex min-w-28 flex-col items-center justify-center px-3 py-4 text-center">
        {montoUsd ? (
          <>
            <p className="text-sm text-tinta-2">Monto</p>
            <p className="condensada text-2xl font-extrabold">{dinero(montoUsd)}</p>
            {onCambiar && (
              <button type="button" className="boton-texto min-h-10 p-0 text-sm" onClick={() => onCambiar("cuanto")}>
                Cambiar
              </button>
            )}
          </>
        ) : (
          <p className="text-sm text-tinta-2">Monto por definir</p>
        )}
      </div>
    </div>
  );
}

function Navegacion({
  onAtras,
  siguiente,
  deshabilitado,
}: {
  onAtras?: () => void;
  siguiente: string;
  deshabilitado?: boolean;
}) {
  return (
    <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
      {onAtras ? (
        <button type="button" className="boton boton-secundario" onClick={onAtras}>
          <IconoAtras />
          Atrás
        </button>
      ) : (
        <span />
      )}
      <button type="submit" className="boton boton-primario sm:min-w-56" disabled={deshabilitado}>
        {siguiente}
        <IconoFlecha />
      </button>
    </div>
  );
}

function PasoQuien(p: {
  nombre: string;
  setNombre: (v: string) => void;
  pais: Pais;
  setPais: (v: Pais) => void;
  telefono: string;
  setTelefono: (v: string) => void;
  relacion: string;
  setRelacion: (v: string) => void;
  onSiguiente: () => void;
}) {
  const id = useId();
  const [errores, setErrores] = useState<{ nombre?: string; telefono?: string }>({});
  const digitos = p.telefono.replace(/\D/g, "").replace(/^0+/, "");

  function validar(ev: React.FormEvent) {
    ev.preventDefault();
    const e: typeof errores = {};
    if (!p.nombre.trim()) e.nombre = "Escribe el nombre de la persona.";
    if (digitos.length < 7 || digitos.length > 12) e.telefono = "Revisa el número: le faltan o le sobran dígitos.";
    setErrores(e);
    if (e.nombre) document.getElementById(`${id}-nombre`)?.focus();
    else if (e.telefono) document.getElementById(`${id}-tel`)?.focus();
    else p.onSiguiente();
  }

  return (
    <form onSubmit={validar} noValidate className="grid gap-5">
      <div>
        <label htmlFor={`${id}-nombre`} className="etiqueta">
          Nombre
        </label>
        <input
          id={`${id}-nombre`}
          className="campo"
          value={p.nombre}
          onChange={(e) => p.setNombre(e.target.value)}
          autoComplete="off"
          placeholder="Carmen"
          aria-invalid={!!errores.nombre}
          aria-describedby={errores.nombre ? `${id}-nombre-error` : undefined}
        />
        {errores.nombre && (
          <span id={`${id}-nombre-error`} className="error-campo">
            {errores.nombre}
          </span>
        )}
      </div>

      <div>
        <label htmlFor={`${id}-pais`} className="etiqueta">
          País donde recibe
        </label>
        <select id={`${id}-pais`} className="campo" value={p.pais} onChange={(e) => p.setPais(e.target.value as Pais)}>
          {DESTINOS.map((c) => (
            <option key={c} value={c}>
              {PAISES[c].nombre}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor={`${id}-tel`} className="etiqueta">
          Su WhatsApp
        </label>
        <div className="flex gap-2">
          <span className="campo flex w-auto shrink-0 items-center bg-linea-2 font-semibold" aria-hidden="true">
            {PAISES[p.pais].prefijo}
          </span>
          <input
            id={`${id}-tel`}
            className="campo"
            inputMode="tel"
            autoComplete="off"
            value={p.telefono}
            onChange={(e) => p.setTelefono(e.target.value)}
            placeholder={p.pais === "VE" ? "412 123 4567" : "Número"}
            aria-invalid={!!errores.telefono}
            aria-describedby={`${id}-tel-ayuda${errores.telefono ? ` ${id}-tel-error` : ""}`}
          />
        </div>
        <span id={`${id}-tel-ayuda`} className="ayuda">
          Código de país {PAISES[p.pais].prefijo}. Le mandarás el link por aquí.
        </span>
        {errores.telefono && (
          <span id={`${id}-tel-error`} className="error-campo">
            {errores.telefono}
          </span>
        )}
      </div>

      <fieldset>
        <legend className="etiqueta">¿Qué es tuyo?</legend>
        <div className="flex flex-wrap gap-2">
          {RELACIONES.map((r) => (
            <label
              key={r}
              className="flex min-h-11 cursor-pointer items-center rounded-full border-[1.5px] border-linea bg-papel px-4 font-semibold transition-colors has-checked:border-tinta has-checked:bg-tinta has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-foco"
            >
              <input
                type="radio"
                name={`${id}-relacion`}
                value={r}
                checked={p.relacion === r}
                onChange={() => p.setRelacion(r)}
                className="sr-only"
              />
              {r}
            </label>
          ))}
        </div>
      </fieldset>

      <Navegacion siguiente="Siguiente" />
    </form>
  );
}

function PasoCuanto(p: {
  nombre: string;
  pais: Pais;
  montoTexto: string;
  setMontoTexto: (v: string) => void;
  onAtras: () => void;
  onSiguiente: () => void;
}) {
  const id = useId();
  const monto = montoDesdeTexto(p.montoTexto);
  const excede = monto !== null && Number(monto) > MAXIMO_USD;
  const [cotizacion, setCotizacion] = useState<{ clave: string; c: Comparativa } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const clave = `${monto}-${p.pais}`;

  useEffect(() => {
    if (!monto || excede) return;
    const t = setTimeout(() => {
      cotizar(monto, p.pais)
        .then((c) => setCotizacion({ clave: `${monto}-${p.pais}`, c }))
        .catch(() => setError("No pudimos calcular cuánto recibe ahora. Igual puedes seguir."));
    }, 400);
    return () => clearTimeout(t);
  }, [monto, excede, p.pais]);

  const local = cotizacion?.clave === clave ? cotizacion.c.opciones.find((o) => o.id === "llega_local") : undefined;
  const [tocado, setTocado] = useState(false);
  const problema = !monto
    ? "Escribe cuánto quieres enviar."
    : excede
      ? `En esta demo puedes enviar hasta ${dinero(MAXIMO_USD)} por envío.`
      : null;

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setTocado(true);
        if (!problema) p.onSiguiente();
        else document.getElementById(`${id}-monto`)?.focus();
      }}
    >
      <label htmlFor={`${id}-monto`} className="etiqueta">
        Monto en dólares
      </label>
      <div className="relative">
        <span className="condensada pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-3xl font-bold" aria-hidden="true">
          US$
        </span>
        <input
          id={`${id}-monto`}
          className="campo condensada min-h-20 pl-20 text-[2.75rem] font-extrabold"
          inputMode="decimal"
          autoComplete="off"
          value={p.montoTexto}
          onChange={(e) => p.setMontoTexto(e.target.value)}
          placeholder="0"
          aria-invalid={tocado && !!problema}
          aria-describedby={`${id}-ayuda ${id}-recibe${tocado && problema ? ` ${id}-error` : ""}`}
        />
      </div>
      <span id={`${id}-ayuda`} className="ayuda">
        Máximo {dinero(MAXIMO_USD)} por envío en esta demo.
      </span>
      {(tocado || excede) && problema && (
        <span id={`${id}-error`} className="error-campo">
          {problema}
        </span>
      )}

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Montos rápidos">
        {[50, 100, 150, 200].map((m) => (
          <button
            key={m}
            type="button"
            className="min-h-11 rounded-full border-[1.5px] border-linea bg-papel px-4 font-semibold hover:border-tinta"
            onClick={() => p.setMontoTexto(String(m))}
          >
            {dinero(m).replace(",00", "")}
          </button>
        ))}
      </div>

      <div id={`${id}-recibe`} aria-live="polite" className="mt-6 min-h-20 rounded-2xl bg-canario-2 p-4">
        {monto && !excede ? (
          local ? (
            <p>
              <span className="block text-tinta-2">{p.nombre || "Esta persona"} recibe más o menos</span>
              <span className="condensada block text-3xl font-extrabold">
                {dinero(local.recibe.monto, local.recibe.moneda)}
              </span>
              <span className="block text-sm text-tinta-2">
                {p.pais === "VE" ? "por Pago móvil" : "en su cuenta local"} · te cuesta {dinero(local.costoTotalUsd)} en total
              </span>
            </p>
          ) : error ? (
            <p className="font-semibold">{error}</p>
          ) : (
            <p className="text-tinta-2">Calculando cuánto recibe en {PAISES[p.pais].local}…</p>
          )
        ) : (
          <p className="text-tinta-2">Escribe un monto y te mostramos cuánto recibe en {PAISES[p.pais].local}.</p>
        )}
      </div>

      <Navegacion onAtras={p.onAtras} siguiente="Siguiente" />
    </form>
  );
}

function PasoMensaje(p: {
  mensaje: string;
  setMensaje: (v: string) => void;
  onAtras: () => void;
  onRevisar: () => void;
}) {
  const id = useId();
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        p.onRevisar();
      }}
    >
      <label htmlFor={`${id}-mensaje`} className="etiqueta">
        Pégalo aquí <span className="font-normal text-tinta-2">(opcional)</span>
      </label>
      <textarea
        id={`${id}-mensaje`}
        className="campo min-h-40 leading-snug"
        value={p.mensaje}
        onChange={(e) => p.setMensaje(e.target.value)}
        maxLength={2000}
        placeholder="Ejemplo: «Mamá, cambié de número, mándame ya…»"
        aria-describedby={`${id}-ayuda`}
      />
      <span id={`${id}-ayuda`} className="ayuda">
        Lo leemos para avisarte si parece una estafa. No le respondemos a nadie ni guardamos tu chat.
      </span>
      <Navegacion onAtras={p.onAtras} siguiente={p.mensaje.trim() ? "Revisar el envío" : "Revisar sin mensaje"} />
    </form>
  );
}

function PasoRevision(p: {
  revision: Revision | null;
  nombre: string;
  montoUsd: string;
  ocupado: boolean;
  error: string | null;
  onReintentar: () => void;
  onAtras: () => void;
  onEnviar: (insistir: boolean, frase?: string) => void;
  onPausar: () => void;
}) {
  const { revision } = p;

  if (!revision) {
    return (
      <div aria-live="polite" aria-busy={p.ocupado}>
        {p.error ? (
          <div className="rounded-2xl bg-rojo-2 p-5">
            <p className="font-semibold text-rojo">{p.error}</p>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <button type="button" className="boton boton-primario" onClick={p.onReintentar}>
                Intentar otra vez
              </button>
              <button type="button" className="boton boton-secundario" onClick={p.onAtras}>
                Volver
              </button>
            </div>
          </div>
        ) : (
          <div className="grid gap-4">
            <p className="text-lg">Revisamos el mensaje, el número y el monto. Toma unos segundos.</p>
            <div className="esqueleto h-48" />
            <div className="esqueleto h-64" />
          </div>
        )}
      </div>
    );
  }

  const seguro = revision.riesgo.nivel === "bajo";
  return (
    <div className="grid gap-5">
      <Escudo riesgo={revision.riesgo} />
      <Rutas comparativa={revision.comparativa} nombre={p.nombre} />

      {p.error && (
        <p role="alert" className="rounded-xl bg-rojo-2 p-4 font-semibold text-rojo">
          {p.error}
        </p>
      )}

      {seguro ? (
        <div className="grid gap-3">
          <button type="button" className="boton boton-primario text-xl" disabled={p.ocupado} onClick={() => p.onEnviar(false)}>
            {p.ocupado ? "Enviando…" : `Enviar ${dinero(p.montoUsd)} a ${p.nombre}`}
          </button>
          <button type="button" className="boton boton-secundario" disabled={p.ocupado} onClick={p.onAtras}>
            Cambiar algo
          </button>
        </div>
      ) : (
        <Insistir
          nivel={revision.riesgo.nivel}
          nombre={p.nombre}
          ocupado={p.ocupado}
          onPausar={p.onPausar}
          onEnviar={(frase) => p.onEnviar(true, frase)}
        />
      )}
    </div>
  );
}

/** Con alerta, lo fácil es lo seguro; seguir exige escribir la confirmación. */
function Insistir(p: {
  nivel: Revision["riesgo"]["nivel"];
  nombre: string;
  ocupado: boolean;
  onPausar: () => void;
  onEnviar: (frase: string) => void;
}) {
  const id = useId();
  const [abierto, setAbierto] = useState(false);
  const [frase, setFrase] = useState("");
  const coincide = sinTildes(frase) === FRASE;

  return (
    <div className="grid gap-3">
      <button type="button" className="boton boton-primario text-xl" onClick={p.onPausar} disabled={p.ocupado}>
        No enviar por ahora
      </button>
      {!abierto ? (
        <button
          type="button"
          className="boton boton-secundario"
          aria-expanded={false}
          aria-controls={`${id}-panel`}
          onClick={() => setAbierto(true)}
        >
          Igual quiero enviar
        </button>
      ) : (
        <form
          id={`${id}-panel`}
          className="boleto grid gap-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (coincide) p.onEnviar(frase.trim());
          }}
        >
          <p className="text-lg font-semibold">Es tu plata y tú decides. Así te cuidamos si sigues:</p>
          <p>
            {p.nivel === "medio"
              ? `La plata queda guardada y solo se podrá cobrar cuando nos confirmes que hablaste con ${p.nombre} por el número de siempre. Si no confirmas, te la devolvemos.`
              : `La plata queda guardada 24 horas antes de que alguien pueda cobrarla. En ese tiempo puedes cancelar y te la devolvemos completa.`}
          </p>
          <div>
            <label htmlFor={`${id}-frase`} className="etiqueta">
              Para seguir, escribe «{FRASE}»
            </label>
            <input
              id={`${id}-frase`}
              className="campo"
              value={frase}
              onChange={(e) => setFrase(e.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              autoFocus
            />
          </div>
          <button type="submit" className="boton boton-peligro" disabled={!coincide || p.ocupado}>
            {p.ocupado ? "Enviando…" : "Enviar con la plata guardada"}
          </button>
          <button type="button" className="boton boton-texto" onClick={() => setAbierto(false)}>
            Mejor no
          </button>
        </form>
      )}
    </div>
  );
}

function Pausado({ revision, nombre, onVolver }: { revision: Revision; nombre: string; onVolver: () => void }) {
  return (
    <div className="grid gap-5">
      <div className="boleto p-5">
        <Sello tono="neutro" animado className="text-xl">
          Tu plata sigue contigo
        </Sello>
        <p className="mt-4 text-lg">
          {revision.riesgo.sugerencia ?? `Habla con ${nombre} por el número que ya tenías antes de enviar.`}
        </p>
        <p className="mt-2 text-tinta-2">Si todo está bien, vuelve y envía en un minuto. El envío queda listo aquí.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <button type="button" className="boton boton-primario" onClick={onVolver}>
          Volver al envío
        </button>
        <Link href="/" className="boton boton-secundario">
          Ir al inicio
        </Link>
      </div>
    </div>
  );
}
