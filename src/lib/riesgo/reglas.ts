import type { EntradaRiesgo, Pais, Senal } from "@/lib/tipos";

/** Señal interna: lleva la sugerencia de verificación que le corresponde. */
export type Hallazgo = Senal & { sugerencia?: string };

// tipos.ts aún no declara nombre/relacion en el historial; si llegan, habilitan la regla de número cambiado.
type Previo = EntradaRiesgo["historial"][number] & { nombre?: string; relacion?: string };

export const NOMBRE_PAIS: Record<Pais, string> = {
  CO: "Colombia",
  VE: "Venezuela",
  MX: "México",
  BR: "Brasil",
  AR: "Argentina",
  PE: "Perú",
  CL: "Chile",
  US: "Estados Unidos",
};

const PREFIJOS: [string, Pais][] = [
  ["58", "VE"],
  ["57", "CO"],
  ["52", "MX"],
  ["55", "BR"],
  ["54", "AR"],
  ["51", "PE"],
  ["56", "CL"],
  ["1", "US"],
];

export const PESO = { nuevo: 15, numeroCambiado: 50, montoInusual: 25, paisNuevo: 10 } as const;

const digitos = (t: string) => t.replace(/\D/g, "");
const normal = (t?: string) =>
  (t ?? "").normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

export function paisDeTelefono(telefono: string): Pais | undefined {
  const d = digitos(telefono);
  return PREFIJOS.find(([p]) => d.startsWith(p))?.[1];
}

export function mediana(valores: number[]): number | undefined {
  if (!valores.length) return undefined;
  const v = [...valores].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** "tu mamá" si hay relación; si no, el nombre. */
export function quien(e: EntradaRiesgo): string {
  const r = e.destinatario.relacion.trim();
  return r ? `tu ${r}` : e.destinatario.nombre.trim() || "esa persona";
}

export interface Contexto {
  telefonoConocido: boolean;
  enviosPrevios: number;
  montoHabitualUsd?: number;
  paisesHabituales: Pais[];
}

export function contexto(e: EntradaRiesgo): Contexto {
  const tel = digitos(e.destinatario.telefono);
  const montos = e.historial.map((h) => Number(h.montoUsd)).filter(Number.isFinite);
  const paises = [...new Set(e.historial.map((h) => paisDeTelefono(h.telefono)).filter((p): p is Pais => !!p))];
  return {
    telefonoConocido: e.historial.some((h) => digitos(h.telefono) === tel),
    enviosPrevios: e.historial.length,
    montoHabitualUsd: mediana(montos),
    paisesHabituales: paises,
  };
}

/** Reglas deterministas: solo hechos estructurados, nunca el texto pegado. */
export function aplicarReglas(e: EntradaRiesgo): Hallazgo[] {
  const hallazgos: Hallazgo[] = [];
  const tel = digitos(e.destinatario.telefono);
  const historial = e.historial as Previo[];
  const aEste = historial.filter((h) => digitos(h.telefono) === tel);
  const nuevo = aEste.length === 0;
  const persona = quien(e);

  if (nuevo) {
    const nombre = normal(e.destinatario.nombre);
    const relacion = normal(e.destinatario.relacion);
    // shortcut: compara nombre o relación exactos; dos hermanos distintos dan falso positivo (queda en "medio", no frena).
    const mismaPersona = historial.find(
      (h) => (nombre && normal(h.nombre) === nombre) || (relacion && normal(h.relacion) === relacion),
    );
    if (mismaPersona) {
      hallazgos.push({
        id: "numero_cambiado",
        texto: `Ya le has enviado plata a ${persona}, pero a otro número.`,
        peso: PESO.numeroCambiado,
        fuente: "regla",
        sugerencia: `Llama a ${persona} al número que ya tenías guardado, no al nuevo.`,
      });
    } else {
      hallazgos.push({
        id: "destinatario_nuevo",
        texto: "Es la primera vez que le envías a este número.",
        peso: PESO.nuevo,
        fuente: "regla",
        sugerencia: `Antes de enviar, confirma con ${persona} por un medio que ya conozcas que este número es suyo.`,
      });
    }
  }

  const monto = Number(e.montoUsd);
  const base = (aEste.length ? aEste : historial).map((h) => Number(h.montoUsd)).filter(Number.isFinite);
  const habitual = mediana(base);
  if (habitual !== undefined && monto > 3 * habitual) {
    hallazgos.push({
      id: "monto_inusual",
      texto: `Es mucho más de lo que sueles enviar (normalmente unos ${Math.round(habitual)} USD).`,
      peso: PESO.montoInusual,
      fuente: "regla",
      sugerencia: `Habla con ${persona} y confirma el monto antes de enviar.`,
    });
  } else if (nuevo && monto > 300) {
    hallazgos.push({
      id: "monto_inusual",
      texto: "Es un monto alto para un primer envío a este número.",
      peso: PESO.montoInusual,
      fuente: "regla",
      sugerencia: `Habla con ${persona} y confirma el monto antes de enviar.`,
    });
  }

  const { paisesHabituales } = contexto(e);
  if (paisesHabituales.length && !paisesHabituales.includes(e.destinatario.pais)) {
    hallazgos.push({
      id: "pais_nuevo",
      texto: `Nunca habías enviado a ${NOMBRE_PAIS[e.destinatario.pais]}.`,
      peso: PESO.paisNuevo,
      fuente: "regla",
      sugerencia: `Confirma con ${persona} que de verdad está en ${NOMBRE_PAIS[e.destinatario.pais]}.`,
    });
  }

  return hallazgos;
}
