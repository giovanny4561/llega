"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cotizar, probarEscudo } from "@/lib/cliente";
import type { Panel } from "@/lib/panel";
import { ahorroFamilia, COSTO_IA_USD, GAS_RESPALDO_USD, MOVIMIENTOS_POR_ENVIO, proyectar } from "@/lib/panel/proyeccion";
import type { Comparativa, Pais, ResultadoRiesgo } from "@/lib/tipos";
import { Escudo } from "./Escudo";
import { dinero, PAISES } from "./formato";
import { mensajeDe } from "./sesion";

const PESTANAS = [
  { id: "familia", nombre: "Para una familia" },
  { id: "escala", nombre: "Para Belo a escala" },
  { id: "escudo", nombre: "Prueba el escudo" },
] as const;
type Pestana = (typeof PESTANAS)[number]["id"];

const DESTINOS: Pais[] = ["VE", "CO", "MX", "PE", "AR", "BR", "CL"];
const entero = (n: number) => new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(n);
const pct = (n: number) => `${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(n)} %`;
const usd0 = (n: number) => (Math.abs(n) >= 1000 ? dinero(Math.round(n), "USD", 0) : dinero(n));

/** Tres calculadoras en pestañas: proyectadas o en el celular se lee una a la vez. */
export function HazLaCuenta({ panel }: { panel: Panel }) {
  const [activa, setActiva] = useState<Pestana>("familia");
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function teclado(e: React.KeyboardEvent, i: number) {
    const paso = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!paso) return;
    const sig = (i + paso + PESTANAS.length) % PESTANAS.length;
    setActiva(PESTANAS[sig].id);
    refs.current[sig]?.focus();
  }

  return (
    <section aria-labelledby={`${id}-titulo`}>
      <h2 id={`${id}-titulo`} className="condensada text-3xl font-extrabold">
        Haz la cuenta
      </h2>
      <div role="tablist" aria-label="Calculadoras" className="mt-4 grid grid-cols-3 gap-2 sm:flex">
        {PESTANAS.map((p, i) => (
          <button
            key={p.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="tab"
            type="button"
            id={`${id}-tab-${p.id}`}
            aria-selected={activa === p.id}
            aria-controls={`${id}-panel-${p.id}`}
            tabIndex={activa === p.id ? 0 : -1}
            onClick={() => setActiva(p.id)}
            onKeyDown={(e) => teclado(e, i)}
            className="min-h-12 rounded-2xl border-[1.5px] border-tinta px-2 text-[0.9375rem] leading-tight font-semibold aria-selected:bg-tinta aria-selected:text-white sm:rounded-full sm:px-5 sm:text-base"
          >
            {p.nombre}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel-${activa}`}
        aria-labelledby={`${id}-tab-${activa}`}
        className="mt-4"
      >
        {activa === "familia" && <Familia />}
        {activa === "escala" && <Escala panel={panel} />}
        {activa === "escudo" && <ProbarEscudo />}
      </div>
    </section>
  );
}

function Familia() {
  const id = useId();
  const [monto, setMonto] = useState("150");
  const [pais, setPais] = useState<Pais>("VE");
  const [c, setC] = useState<{ clave: string; comparativa: Comparativa } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const valor = Number(monto);
  const valido = Number.isFinite(valor) && valor >= 1 && valor <= 500;
  const clave = `${valor}-${pais}`;

  useEffect(() => {
    if (!valido) return;
    const t = setTimeout(() => {
      cotizar(valor.toFixed(2), pais).then(
        (comparativa) => {
          setC({ clave: `${valor}-${pais}`, comparativa });
          setError(null);
        },
        (e) => setError(mensajeDe(e)),
      );
    }, 400);
    return () => clearTimeout(t);
  }, [valor, pais, valido]);

  const a = c ? ahorroFamilia(c.comparativa) : null;
  const vigente = c?.clave === clave;
  const nombrePais = PAISES[pais].nombre;

  return (
    <div className="boleto overflow-hidden">
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-monto`} className="etiqueta">
            Monto que mandas cada mes (US$)
          </label>
          <input
            id={`${id}-monto`}
            className="campo condensada text-2xl font-bold"
            inputMode="decimal"
            type="number"
            min={1}
            max={500}
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
            aria-invalid={!valido}
          />
          {!valido && <span className="error-campo">Escribe un monto entre US$1 y US$500.</span>}
        </div>
        <div>
          <label htmlFor={`${id}-pais`} className="etiqueta">
            País de destino
          </label>
          <select id={`${id}-pais`} className="campo text-lg" value={pais} onChange={(e) => setPais(e.target.value as Pais)}>
            {DESTINOS.map((p) => (
              <option key={p} value={p}>
                {PAISES[p].nombre}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div aria-live="polite" className={`border-t border-linea bg-canario p-5 transition-opacity ${vigente ? "" : "opacity-60"}`}>
        {error && !a ? (
          <p className="font-semibold">{error}</p>
        ) : a && valido ? (
          <p className="condensada text-[2rem] leading-tight font-extrabold md:text-[2.75rem]">
            Si mandas {dinero(valor)} cada mes a {nombrePais}, al año te ahorras {dinero(a.ahorroAnualUsd)}.
          </p>
        ) : (
          <p className="text-lg">Calculando con la cotización de hoy…</p>
        )}
      </div>

      {a && valido && (
        <dl className="grid gap-px bg-linea-2 sm:grid-cols-3">
          <div className="bg-papel p-5">
            <dt className="text-sm text-tinta-2">Ahorro en cada envío</dt>
            <dd className="condensada text-3xl font-extrabold">{dinero(a.ahorroEnvioUsd)}</dd>
            <dd className="text-sm text-tinta-2">
              Llega cuesta {dinero(a.costoLlegaUsd)}; una remesa tradicional, {dinero(a.costoTradicionalUsd)}.
            </dd>
          </div>
          <div className="bg-papel p-5">
            <dt className="text-sm text-tinta-2">Ahorro al año (12 envíos)</dt>
            <dd className="condensada text-3xl font-extrabold">{dinero(a.ahorroAnualUsd)}</dd>
          </div>
          <div className="bg-papel p-5">
            <dt className="text-sm text-tinta-2">La familia recibe de más al año</dt>
            <dd className="condensada text-3xl font-extrabold">{dinero(a.recibeDeMasAnual, a.moneda)}</dd>
          </div>
        </dl>
      )}
      {c && (
        <p className="border-t border-linea px-5 py-3 text-xs text-tinta-2">
          Cotización de hoy con precios públicos de Belo. Remesa tradicional: 7 %, punto medio del 6–8 % que citó Belo.
          {" "}
          {c.comparativa.opciones.find((o) => o.id === "llega_local")?.fuente}
        </p>
      )}
    </div>
  );
}

function Control(p: {
  etiqueta: string;
  valor: number;
  set: (n: number) => void;
  min: number;
  max: number;
  paso: number;
  sufijo?: string;
  fuente: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={`${id}-n`} className="etiqueta flex items-baseline justify-between gap-2">
        <span>{p.etiqueta}</span>
      </label>
      <div className="flex items-center gap-3">
        <input
          id={`${id}-n`}
          type="number"
          inputMode="decimal"
          min={p.min}
          max={p.max}
          step={p.paso}
          value={Number.isFinite(p.valor) ? p.valor : ""}
          onChange={(e) => p.set(Number(e.target.value))}
          className="campo w-36 shrink-0 text-lg font-semibold"
          aria-describedby={`${id}-f`}
        />
        {p.sufijo && <span className="font-semibold">{p.sufijo}</span>}
        <input
          type="range"
          min={p.min}
          max={p.max}
          step={p.paso}
          value={Number.isFinite(p.valor) ? Math.min(Math.max(p.valor, p.min), p.max) : p.min}
          onChange={(e) => p.set(Number(e.target.value))}
          aria-label={`${p.etiqueta} (deslizador)`}
          className="min-w-0 flex-1 accent-tinta"
        />
      </div>
      <span id={`${id}-f`} className="mt-1 block text-xs text-tinta-2">
        {p.fuente}
      </span>
    </div>
  );
}

function Escala({ panel }: { panel: Panel }) {
  const medido = panel.pasamanos.dolaresPct;
  const gas = panel.economia.gasEsRespaldo ? GAS_RESPALDO_USD : panel.economia.gasPorMovimientoUsd || GAS_RESPALDO_USD;
  const [enviosMes, setEnvios] = useState(100_000);
  const [montoUsd, setMonto] = useState(150);
  const [estafaPct, setEstafa] = useState(2);
  const [frenaPct, setFrena] = useState(95);
  const [dolaresPct, setDolares] = useState(() => medido ?? 38);
  const r = proyectar({ enviosMes, montoUsd, estafaPct, frenaPct, dolaresPct, gasUsd: gas });

  const filas = [
    { c: "Ingresos por comisión", d: `${entero(enviosMes)} envíos × US$0,01`, v: usd0(r.ingresosUsd), s: "" },
    { c: "Costo de IA", d: `${entero(enviosMes)} revisiones × ${dinero(COSTO_IA_USD, "USD", 5)}`, v: usd0(r.costoIaUsd), s: "−" },
    {
      c: "Costo de gas",
      d: `${MOVIMIENTOS_POR_ENVIO} movimientos por envío × ${dinero(gas, "USD", 5)}`,
      v: usd0(r.costoGasUsd),
      s: "−",
    },
  ];

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
      <div className="boleto grid content-start gap-5 p-5">
        <Control etiqueta="Envíos al mes" valor={enviosMes} set={setEnvios} min={1000} max={1_000_000} paso={1000} fuente="Supuesto editable." />
        <Control etiqueta="Monto promedio" valor={montoUsd} set={setMonto} min={10} max={500} paso={5} sufijo="US$" fuente="Supuesto editable; US$150 es el envío típico de la demo." />
        <Control
          etiqueta="Pedidos que son intento de estafa"
          valor={estafaPct}
          set={setEstafa}
          min={0}
          max={20}
          paso={0.5}
          sufijo="%"
          fuente="Supuesto editable."
        />
        <Control
          etiqueta="Estafas que el escudo frena"
          valor={frenaPct}
          set={setFrena}
          min={0}
          max={100}
          paso={1}
          sufijo="%"
          fuente="Supuesto editable. En nuestra evaluación, 20 de 20 estafas no pasaron como riesgo bajo."
        />
        <Control
          etiqueta="Cobros que se guardan en dólares"
          valor={dolaresPct}
          set={setDolares}
          min={0}
          max={100}
          paso={1}
          sufijo="%"
          fuente={medido === null ? "Supuesto: 38 %, sin cobros medidos todavía en la demo." : `Medido en la demo: ${medido} % de los cobros.`}
        />
      </div>

      <div className="grid content-start gap-5" aria-live="polite">
        <div className="boleto overflow-hidden">
          <p className="bg-canario px-5 py-3 font-semibold">Cada mes, con estos supuestos</p>
          <table className="w-full text-left">
            <caption className="sr-only">Proyección mensual de ingresos y costos</caption>
            <tbody>
              {filas.map((f) => (
                <tr key={f.c} className="border-b border-linea-2">
                  <th scope="row" className="px-5 py-3 font-normal">
                    <span className="block font-semibold">{f.c}</span>
                    <span className="block text-sm text-tinta-2">{f.d}</span>
                  </th>
                  <td className="px-5 py-3 text-right text-lg font-semibold whitespace-nowrap">
                    {f.s}
                    {f.v}
                  </td>
                </tr>
              ))}
              <tr className="bg-canario-2">
                <th scope="row" className="px-5 py-4">
                  <span className="block font-bold">Margen bruto</span>
                  <span className="block text-sm font-normal text-tinta-2">
                    {r.margenPct === null ? "—" : `${pct(r.margenPct)} de los ingresos`}
                  </span>
                </th>
                <td className="condensada px-5 py-4 text-right text-3xl font-extrabold whitespace-nowrap">{usd0(r.margenUsd)}</td>
              </tr>
            </tbody>
          </table>
          <p className="px-5 py-3 text-xs text-tinta-2">
            IA: costo medido con gpt-4.1-mini en la evaluación del escudo. Gas:{" "}
            {panel.economia.gasEsRespaldo ? "valor de respaldo (no se pudo consultar en vivo)" : "gas real por transferencia en Base, consultado en vivo"}
            ; en la red de prueba lo paga el facilitador público.
          </p>
        </div>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div className="boleto p-5">
            <dt className="font-semibold">Plata protegida al mes</dt>
            <dd className="condensada text-[2.25rem] leading-none font-extrabold">{usd0(r.plataProtegidaUsd)}</dd>
            <dd className="mt-1 text-xs text-tinta-2">Envíos × % de estafa × % que frena el escudo × monto.</dd>
          </div>
          <div className="boleto bg-canario p-5">
            <dt className="font-semibold">Dólares que se quedan en Belo</dt>
            <dd className="condensada text-[2.25rem] leading-none font-extrabold">{usd0(r.dolaresGuardadosUsd)}</dd>
            <dd className="mt-1 text-xs">Envíos × monto × % que se guarda en dólares, cada mes.</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

const EJEMPLOS = [
  {
    nombre: "«Mamá, cambié de número»",
    nuevo: true,
    texto:
      "Hola mija, cambié de número, el otro se me dañó. Necesito que me mandes 250 dólares ya, es urgente. No me llames que no tengo saldo, escríbeme por aquí.",
  },
  {
    nombre: "«Ganaste un premio»",
    nuevo: true,
    texto:
      "¡FELICIDADES! Ganaste una moto en el sorteo aniversario. Para liberar tu premio deposita 80 USD de gastos de envío antes de las 6 p. m. o se pierde.",
  },
  {
    nombre: "El envío del mes",
    nuevo: false,
    texto: "Hija, ¿me puedes mandar lo del mes cuando puedas? Se acabó el gas y hay que pagar el condominio. Te quiero mucho, bendición.",
  },
];

function ProbarEscudo() {
  const id = useId();
  const [mensaje, setMensaje] = useState("");
  const [nuevo, setNuevo] = useState(false);
  const [r, setR] = useState<{ riesgo: ResultadoRiesgo; sinIa: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function revisar(ev?: React.FormEvent) {
    ev?.preventDefault();
    if (!mensaje.trim()) {
      setError("Pega un mensaje o toca uno de los ejemplos.");
      return;
    }
    setOcupado(true);
    setError(null);
    setR(null);
    try {
      setR(await probarEscudo({ mensaje: mensaje.trim(), telefonoNuevo: nuevo }));
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <form onSubmit={revisar} noValidate className="boleto grid content-start gap-4 p-5">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Ejemplos">
          {EJEMPLOS.map((e) => (
            <button
              key={e.nombre}
              type="button"
              className="min-h-11 rounded-full border-[1.5px] border-linea bg-papel px-4 text-[0.9375rem] font-semibold hover:border-tinta"
              onClick={() => {
                setMensaje(e.texto);
                setNuevo(e.nuevo);
                setR(null);
              }}
            >
              {e.nombre}
            </button>
          ))}
        </div>
        <div>
          <label htmlFor={`${id}-m`} className="etiqueta">
            Pega cualquier mensaje que pida plata
          </label>
          <textarea
            id={`${id}-m`}
            className="campo min-h-36 leading-snug"
            maxLength={2000}
            value={mensaje}
            onChange={(e) => setMensaje(e.target.value)}
            aria-invalid={!!error && !mensaje.trim()}
          />
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <input type="checkbox" checked={nuevo} onChange={(e) => setNuevo(e.target.checked)} className="size-5 accent-tinta" />
          Llegó desde un número al que nunca le has enviado
        </label>
        <button type="submit" className="boton boton-primario text-lg" disabled={ocupado}>
          {ocupado ? "Revisando…" : "Revisar"}
        </button>
        <p className="text-xs text-tinta-2">
          Se revisa contra una mamá sintética con 3 envíos previos de US$140 a US$160. No se crea ningún envío ni se mueve plata.
        </p>
      </form>

      <div aria-live="polite">
        {error && (
          <p role="alert" className="rounded-xl bg-rojo-2 p-4 font-semibold text-rojo">
            {error}
          </p>
        )}
        {ocupado && <div className="esqueleto h-72" aria-label="Revisando" />}
        {r && (
          <div className="grid gap-3">
            <Escudo riesgo={r.riesgo} />
            {r.sinIa && (
              <p className="rounded-xl bg-ambar-2 p-4 text-[0.9375rem] font-semibold">
                Se acabó el cupo de IA de hoy: esta revisión usó solo las reglas fijas.
              </p>
            )}
          </div>
        )}
        {!r && !ocupado && !error && (
          <p className="rounded-2xl border-2 border-dashed border-linea p-6 text-tinta-2">
            Toca un ejemplo o pega un mensaje, y el escudo te dice en segundos si parece estafa y qué hacer.
          </p>
        )}
      </div>
    </div>
  );
}
