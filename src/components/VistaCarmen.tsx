"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { cobrar, ErrorApi, obtenerReclamo, verificarTelefono } from "@/lib/cliente";
import type { Cobro, ReclamoPublico, Riel } from "@/lib/tipos";
import { Sello } from "./Escudo";
import { dinero, PAISES } from "./formato";
import { IconoAtras, IconoCheck } from "./Iconos";
import { mensajeDe } from "./sesion";

type Eleccion = { modo: "local"; riel: Riel } | { modo: "dolares" };

/** La vista de Carmen: letra grande, una cosa por pantalla, nada que aprender. */
export function VistaCarmen({ codigo }: { codigo: string }) {
  const [reclamo, setReclamo] = useState<ReclamoPublico | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [eleccion, setEleccion] = useState<Eleccion | null>(null);
  const [cobro, setCobro] = useState<Cobro | null>(null);

  const cargar = useCallback(
    () =>
      obtenerReclamo(codigo).then(
        (r) => {
          setReclamo(r);
          setError(null);
        },
        (e) => setError(mensajeDe(e)),
      ),
    [codigo],
  );

  const abierto = !cobro && (!reclamo || reclamo.estado === "en_garantia");

  // Mientras espera, la pantalla se actualiza sola: cuando María confirma, Carmen lo ve sin recargar.
  useEffect(() => {
    cargar();
    if (!abierto) return;
    const t = setInterval(cargar, 3000);
    return () => clearInterval(t);
  }, [cargar, abierto]);

  if (!reclamo) {
    return error ? (
      <Aviso tono="alto" titulo="No pudimos abrir tu envío">
        <p>{error}</p>
        <button type="button" className="boton boton-primario mt-5 w-full text-xl" onClick={cargar}>
          Intentar otra vez
        </button>
      </Aviso>
    ) : (
      <div className="grid gap-4" aria-busy="true" aria-label="Abriendo tu envío">
        <div className="esqueleto h-12 w-3/4" />
        <div className="esqueleto h-24" />
        <div className="esqueleto h-40" />
      </div>
    );
  }

  const local = reclamo.cotizacionLocal;
  return (
    <div className="grid gap-7">
      <section aria-labelledby="quien-envia">
        <h1 id="quien-envia" className="text-[1.5rem] leading-tight font-semibold">
          {reclamo.remitenteNombre} te envió
        </h1>
        <p className="condensada mt-1 text-[4rem] leading-none font-extrabold">{dinero(reclamo.montoUsd)}</p>
        {local.moneda !== "USD" && (
          <p className="mt-2">
            Son más o menos <strong>{dinero(local.monto, local.moneda)}</strong> al cambio de hoy.
          </p>
        )}
      </section>

      <div aria-live="polite">
        {cobro ? (
          <Listo cobro={cobro} reclamo={reclamo} />
        ) : reclamo.estado === "pagado" || reclamo.estado === "guardado" || reclamo.estado === "reclamado" ? (
          <Aviso tono="bajo" titulo="Este envío ya se cobró">
            <p>Si no fuiste tú, avísale a {reclamo.remitenteNombre}.</p>
          </Aviso>
        ) : reclamo.estado === "devuelto" ? (
          <Aviso tono="neutro" titulo="Este envío se canceló">
            <p>La plata volvió a {reclamo.remitenteNombre}. No tienes que hacer nada.</p>
          </Aviso>
        ) : reclamo.estado === "frenado" || reclamo.estado === "revisado" ? (
          <Aviso tono="neutro" titulo="Este envío no salió">
            <p>Habla con {reclamo.remitenteNombre} si esperabas esta plata.</p>
          </Aviso>
        ) : reclamo.retenida ? (
          <Aviso tono="medio" titulo="Tu plata está guardada y segura">
            <p>{reclamo.motivoRetencion ?? "Estamos haciendo una revisión de seguridad."}</p>
            <p className="mt-3">Puedes cerrar esta página y volver luego. Aquí te mostramos cuando ya puedas cobrar.</p>
          </Aviso>
        ) : !reclamo.telefonoVerificado ? (
          <Verificar codigo={reclamo.codigo} otpDemo={reclamo.otpDemo} onListo={cargar} />
        ) : !eleccion ? (
          <Elegir reclamo={reclamo} onElegir={setEleccion} />
        ) : eleccion.modo === "local" ? (
          <FormularioLocal
            reclamo={reclamo}
            riel={eleccion.riel}
            onAtras={() => setEleccion(null)}
            onCobrado={(c) => setCobro(c)}
          />
        ) : (
          <GuardarDolares reclamo={reclamo} onAtras={() => setEleccion(null)} onCobrado={(c) => setCobro(c)} />
        )}
      </div>

      <p className="text-base text-tinta-2">Código del envío: {reclamo.codigo}. Llega nunca te pide claves ni plata para cobrar.</p>
    </div>
  );
}

function Aviso({
  tono,
  titulo,
  children,
}: {
  tono: "bajo" | "medio" | "alto" | "neutro";
  titulo: string;
  children: React.ReactNode;
}) {
  const fondo = { bajo: "bg-verde-2", medio: "bg-ambar-2", alto: "bg-rojo-2", neutro: "bg-papel" }[tono];
  return (
    <section className={`rounded-2xl p-6 ${fondo}`}>
      <h2 className="condensada text-[2rem] leading-tight font-extrabold">{titulo}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Verificar({ codigo, otpDemo, onListo }: { codigo: string; otpDemo?: string; onListo: () => Promise<void> }) {
  const id = useId();
  const [otp, setOtp] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    if (otp.replace(/\D/g, "").length !== 6) {
      setError("El código tiene 6 números.");
      return;
    }
    setOcupado(true);
    setError(null);
    try {
      await verificarTelefono(codigo, otp.replace(/\D/g, ""));
      await onListo();
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form onSubmit={enviar} noValidate className="grid gap-4">
      <h2 className="condensada text-[2rem] leading-tight font-extrabold">Primero, confirma que eres tú</h2>
      <p>Te mandamos un código de 6 números por mensaje de texto a tu teléfono.</p>
      {otpDemo && (
        <p className="rounded-xl border-2 border-dashed border-tinta bg-canario-2 p-4">
          <span className="block text-base">Esta es una demo, así que te lo mostramos aquí:</span>
          <span className="condensada text-[2.5rem] font-extrabold tracking-[0.2em]">{otpDemo}</span>
        </p>
      )}
      <div>
        <label htmlFor={`${id}-otp`} className="etiqueta text-[1.25rem]">
          Código
        </label>
        <input
          id={`${id}-otp`}
          className="campo condensada min-h-16 text-center text-[2rem] font-bold tracking-[0.3em]"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          value={otp}
          onChange={(e) => setOtp(e.target.value)}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
        />
        {error && (
          <span id={`${id}-error`} role="alert" className="error-campo text-lg">
            {error}
          </span>
        )}
      </div>
      <button type="submit" className="boton boton-primario min-h-16 text-xl" disabled={ocupado}>
        {ocupado ? "Revisando…" : "Confirmar"}
      </button>
    </form>
  );
}

function Elegir({ reclamo, onElegir }: { reclamo: ReclamoPublico; onElegir: (e: Eleccion) => void }) {
  const p = PAISES[reclamo.pais];
  return (
    <section aria-labelledby="elegir-titulo" className="grid gap-4">
      <h2 id="elegir-titulo" className="condensada text-[2rem] leading-tight font-extrabold">
        ¿Cómo la quieres recibir?
      </h2>
      {reclamo.rieles.map((r) => (
        <button
          key={r.id}
          type="button"
          onClick={() => onElegir({ modo: "local", riel: r })}
          className="boleto w-full p-5 text-left transition-transform duration-150 ease-out hover:-translate-y-0.5"
        >
          <span className="condensada block text-[1.75rem] leading-tight font-bold">
            Cobrar en {PAISES[r.pais]?.local ?? p.local} por {r.nombre}
          </span>
          <span className="mt-1 block">
            Te llegan {dinero(reclamo.cotizacionLocal.monto, reclamo.cotizacionLocal.moneda)} a tu cuenta, en segundos.
          </span>
        </button>
      ))}
      <button
        type="button"
        onClick={() => onElegir({ modo: "dolares" })}
        className="boleto w-full bg-canario p-5 text-left transition-transform duration-150 ease-out hover:-translate-y-0.5"
      >
        <span className="condensada block text-[1.75rem] leading-tight font-bold">Guardar en dólares digitales</span>
        <span className="mt-1 block">
          Guardas tus {dinero(reclamo.montoUsd)}. En dólares tu plata no pierde valor si sube el cambio.
        </span>
      </button>
    </section>
  );
}

function FormularioLocal({
  reclamo,
  riel,
  onAtras,
  onCobrado,
}: {
  reclamo: ReclamoPublico;
  riel: Riel;
  onAtras: () => void;
  onCobrado: (c: Cobro) => void;
}) {
  const id = useId();
  const [valores, setValores] = useState<Record<string, string>>({});
  const [problemas, setProblemas] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    const vacios = riel.campos.filter((c) => !valores[c.id]?.trim());
    if (vacios.length) {
      setProblemas(vacios.map((c) => `Falta: ${c.etiqueta.toLowerCase()}.`));
      document.getElementById(`${id}-${vacios[0].id}`)?.focus();
      return;
    }
    setOcupado(true);
    setProblemas([]);
    setError(null);
    try {
      const c = await cobrar(reclamo.codigo, { modo: "local", riel: riel.id, cuenta: valores });
      onCobrado(c ?? { modo: "local", riel: riel.id, recibe: reclamo.cotizacionLocal });
    } catch (e) {
      if (e instanceof ErrorApi && e.problemas.length) setProblemas(e.problemas);
      else setError(mensajeDe(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form onSubmit={enviar} noValidate className="grid gap-5">
      <h2 className="condensada text-[2rem] leading-tight font-extrabold">Tus datos de {riel.nombre}</h2>
      {riel.campos.map((c) => (
        <div key={c.id}>
          <label htmlFor={`${id}-${c.id}`} className="etiqueta text-[1.25rem]">
            {c.etiqueta}
          </label>
          <input
            id={`${id}-${c.id}`}
            className="campo min-h-16 text-[1.375rem]"
            inputMode={/tel|banco|cuenta|clabe|cvu|cci/.test(c.id) ? "numeric" : "text"}
            autoCapitalize={c.id === "cedula" ? "characters" : "none"}
            autoComplete="off"
            value={valores[c.id] ?? ""}
            onChange={(e) => setValores((v) => ({ ...v, [c.id]: e.target.value }))}
            aria-describedby={`${id}-${c.id}-ayuda`}
          />
          <span id={`${id}-${c.id}-ayuda`} className="ayuda text-lg">
            {c.ayuda}
          </span>
        </div>
      ))}

      {(problemas.length > 0 || error) && (
        <div role="alert" className="rounded-xl bg-rojo-2 p-4 text-rojo">
          <p className="font-bold">{error ?? "Revisa esto:"}</p>
          {problemas.length > 0 && (
            <ul className="mt-2 grid list-disc gap-1 pl-6 font-semibold">
              {problemas.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <button type="submit" className="boton boton-primario min-h-16 text-xl" disabled={ocupado}>
        {ocupado ? "Cobrando…" : `Cobrar ${dinero(reclamo.cotizacionLocal.monto, reclamo.cotizacionLocal.moneda)}`}
      </button>
      <button type="button" className="boton boton-secundario min-h-14 text-lg" onClick={onAtras} disabled={ocupado}>
        <IconoAtras />
        Elegir otra forma
      </button>
    </form>
  );
}

function GuardarDolares({
  reclamo,
  onAtras,
  onCobrado,
}: {
  reclamo: ReclamoPublico;
  onAtras: () => void;
  onCobrado: (c: Cobro) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function guardar() {
    setOcupado(true);
    setError(null);
    try {
      const c = await cobrar(reclamo.codigo, { modo: "dolares" });
      onCobrado(c ?? { modo: "dolares", recibe: { monto: reclamo.montoUsd, moneda: "USD" } });
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="grid gap-5">
      <h2 className="condensada text-[2rem] leading-tight font-extrabold">Guardar {dinero(reclamo.montoUsd)} en dólares</h2>
      <p>Quedan a tu nombre, en dólares digitales. Así no pierden valor aunque suba el cambio.</p>
      {error && (
        <p role="alert" className="rounded-xl bg-rojo-2 p-4 font-semibold text-rojo">
          {error}
        </p>
      )}
      <button type="button" className="boton boton-primario min-h-16 text-xl" onClick={guardar} disabled={ocupado}>
        {ocupado ? "Guardando…" : "Guardar mis dólares"}
      </button>
      <button type="button" className="boton boton-secundario min-h-14 text-lg" onClick={onAtras} disabled={ocupado}>
        <IconoAtras />
        Elegir otra forma
      </button>
    </section>
  );
}

function Listo({ cobro, reclamo }: { cobro: Cobro; reclamo: ReclamoPublico }) {
  return (
    <section className="boleto overflow-hidden" aria-labelledby="listo-titulo">
      <div className="bg-verde-2 p-6">
        <Sello tono="bajo" animado className="text-2xl">
          <IconoCheck width={26} height={26} />
          Listo
        </Sello>
        <h2 id="listo-titulo" className="condensada mt-4 text-[2rem] leading-tight font-extrabold">
          {cobro.modo === "local"
            ? `Recibiste ${dinero(cobro.recibe.monto, cobro.recibe.moneda)}`
            : `Guardaste ${dinero(cobro.recibe.monto, cobro.recibe.moneda)} en dólares`}
        </h2>
        <p className="mt-2">
          {cobro.modo === "local"
            ? `Llegó a tu ${reclamo.rieles.find((r) => r.id === cobro.riel)?.nombre ?? "cuenta"}${cobro.cuentaEnmascarada ? ` ${cobro.cuentaEnmascarada}` : ""}.`
            : "Están a tu nombre, en dólares digitales."}
        </p>
      </div>
      <p className="perforado p-6 text-base">
        Comprobante del envío {reclamo.codigo}. {reclamo.remitenteNombre} ya puede ver en su pantalla que lo recibiste.
        Puedes cerrar esta página.
      </p>
    </section>
  );
}
