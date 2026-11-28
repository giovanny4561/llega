import type { NivelRiesgo, ResultadoRiesgo } from "@/lib/tipos";
import { IconoAlerta, IconoCheck } from "./Iconos";

export type Tono = NivelRiesgo | "neutro";

const COLOR: Record<Tono, string> = {
  bajo: "text-verde",
  medio: "text-ambar",
  alto: "text-rojo",
  neutro: "text-tinta",
};

export function Sello({
  tono,
  animado = false,
  className = "",
  children,
}: {
  tono: Tono;
  animado?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return <span className={`sello ${COLOR[tono]} ${animado ? "sello-animado" : ""} ${className}`}>{children}</span>;
}

export const TITULO_NIVEL: Record<NivelRiesgo, string> = {
  bajo: "Todo en orden",
  medio: "Confírmalo primero",
  alto: "Frenamos este envío",
};

const FONDO: Record<NivelRiesgo, string> = {
  bajo: "bg-verde-2",
  medio: "bg-ambar-2",
  alto: "bg-rojo-2",
};

const segundos = (ms: number) =>
  new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(Math.max(ms, 100) / 1000);

/** El escudo: nivel con color, una frase, señales y qué hacer. Sin jerga. */
export function Escudo({ riesgo }: { riesgo: ResultadoRiesgo }) {
  const alerta = riesgo.nivel !== "bajo";
  return (
    <section aria-labelledby="escudo-titulo" className={`rounded-2xl p-5 ${FONDO[riesgo.nivel]}`}>
      <h2 id="escudo-titulo" className="text-2xl">
        <span className="sr-only">Revisión de seguridad: </span>
        <Sello tono={riesgo.nivel} animado>
          {alerta ? <IconoAlerta width={22} height={22} /> : <IconoCheck width={22} height={22} />}
          {TITULO_NIVEL[riesgo.nivel]}
        </Sello>
      </h2>
      <p className="mt-4 text-lg leading-snug font-medium">{riesgo.explicacion}</p>

      {riesgo.senales.length > 0 && (
        <ul className="mt-4 grid gap-2" aria-label="Lo que vimos">
          {riesgo.senales.map((s) => (
            <li key={s.id} className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className={`mt-2 size-2.5 shrink-0 rounded-full ${
                  s.peso >= 50 ? "bg-rojo" : s.peso >= 25 ? "bg-ambar" : alerta ? "bg-tinta-3" : "bg-verde"
                }`}
              />
              <span>{s.texto}</span>
            </li>
          ))}
        </ul>
      )}

      {riesgo.sugerencia && (
        <p className="mt-4 border-t border-tinta/15 pt-4 font-semibold">
          <span className={COLOR[riesgo.nivel]}>Qué hacer: </span>
          {riesgo.sugerencia}
        </p>
      )}

      <p className="mt-4 text-sm text-tinta-2">
        Lo revisamos en {segundos(riesgo.ms)} s con reglas fijas{riesgo.iaUsada ? " y una IA" : ""}. La revisión solo
        te aconseja: la decisión es tuya.
      </p>
    </section>
  );
}
