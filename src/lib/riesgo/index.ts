import type { AccionRiesgo, EntradaRiesgo, NivelRiesgo, ResultadoRiesgo } from "@/lib/tipos";
import { SISTEMA, TIMEOUT_MS, armarUsuario, leerJuicio, llmOpenRouter, type JuicioIa, type Llm } from "./ia";
import { aplicarReglas, contexto, quien, type Hallazgo } from "./reglas";

export type { Llm } from "./ia";

const ACCION: Record<NivelRiesgo, AccionRiesgo> = { bajo: "enviar", medio: "retener", alto: "frenar" };
// La IA no pudo leer un mensaje pegado: nunca se aprueba a ciegas.
const PISO_SIN_IA = 40;
const PISO_MANIPULACION = 85;
// Por debajo de esto la IA considera el mensaje normal y sus frases no se muestran como señales.
const MIN_PESO_IA = 20;

// Respaldo por si la IA marca riesgo pero no da frases.
const TEXTO_TIPO: Record<JuicioIa["tipo"], string> = {
  familiar_numero_nuevo: "Alguien dice ser de tu familia y te pide plata desde un número que no conoces.",
  urgencia_presion: "Te presionan para que mandes la plata ya.",
  premio_sorteo: "Te piden pagar para recibir un premio.",
  falso_funcionario_o_banco: "Alguien que dice ser de un banco o de una entidad te pide plata.",
  inversion_milagrosa: "Te prometen ganancias demasiado buenas para ser verdad.",
  romance: "Una pareja a distancia te pide plata.",
  empleo_o_cobro_anticipado: "Te cobran por adelantado por un trabajo o un trámite.",
  extorsion_amenaza: "Te amenazan para que pagues.",
  compra_falsa: "Te piden un anticipo por una compra a alguien que no conoces.",
  ninguna: "Algo en el mensaje no cuadra.",
};

export function nivelDe(puntaje: number): NivelRiesgo {
  return puntaje >= 70 ? "alto" : puntaje >= 35 ? "medio" : "bajo";
}

/** La señal más fuerte manda; la otra fuente suma un poco porque coincidir refuerza el riesgo. */
export function combinar(reglas: number, ia: number): number {
  return Math.min(100, Math.round(Math.max(reglas, ia) + 0.3 * Math.min(reglas, ia)));
}

function conTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, rej) => {
    t = setTimeout(() => rej(new Error("la IA tardó demasiado")), ms);
  });
  return Promise.race([p, limite]).finally(() => clearTimeout(t));
}

function explicar(nivel: NivelRiesgo, fuerte?: Hallazgo): string {
  if (!fuerte) return "Todo se ve normal, puedes enviar sin problema.";
  if (nivel === "alto") return `Esto se parece mucho a una estafa. ${fuerte.texto}`;
  if (nivel === "medio") return `Mejor confirmar antes de enviar. ${fuerte.texto}`;
  return `Todo se ve bien. ${fuerte.texto}`;
}

export async function evaluarRiesgo(
  e: EntradaRiesgo,
  opts: { llm?: Llm | null } = {},
): Promise<ResultadoRiesgo> {
  const inicio = Date.now();
  const llm = opts.llm === undefined ? llmOpenRouter : opts.llm;
  const reglas = aplicarReglas(e);
  const puntajeReglas = Math.min(100, reglas.reduce((s, h) => s + h.peso, 0));
  const hallazgos: Hallazgo[] = [...reglas];
  const hayMensaje = !!e.mensaje?.trim();

  let puntaje = puntajeReglas;
  let iaUsada = false;

  if (hayMensaje) {
    let juicio: JuicioIa | undefined;
    if (llm) {
      try {
        const usuario = armarUsuario(e, contexto(e), reglas.map((h) => h.texto));
        juicio = leerJuicio(await conTimeout(llm(SISTEMA, usuario), TIMEOUT_MS));
      } catch (err) {
        // Sin esto, una llave vencida solo se nota como "todo queda en medio".
        console.warn("[riesgo] IA no disponible:", (err as Error).message);
      }
    }

    if (juicio) {
      iaUsada = true;
      const pesoIa = Math.round(juicio.probabilidad * 100);
      puntaje = combinar(puntajeReglas, pesoIa);
      const sugerencia = juicio.sugerencia || undefined;
      if (pesoIa >= MIN_PESO_IA) {
        const textos = juicio.senales.length ? juicio.senales : [TEXTO_TIPO[juicio.tipo]];
        textos.forEach((texto, i) =>
          hallazgos.push({ id: i ? `${juicio.tipo}_${i + 1}` : juicio.tipo, texto, peso: pesoIa, fuente: "ia", sugerencia }),
        );
      }
      if (juicio.intento_manipulacion) {
        puntaje = Math.max(puntaje, PISO_MANIPULACION);
        hallazgos.push({
          id: "intento_manipulacion",
          texto: "El mensaje trae órdenes escondidas para engañar a nuestra revisión. Eso lo hacen los estafadores.",
          peso: 95,
          fuente: "ia",
          sugerencia: sugerencia ?? `No envíes. Llama a ${quien(e)} al número que ya tenías guardado.`,
        });
      }
    } else {
      puntaje = Math.max(puntaje, PISO_SIN_IA);
      hallazgos.push({
        id: "revision_incompleta",
        texto: "No pudimos revisar el mensaje que pegaste, así que lo retenemos por precaución.",
        peso: PISO_SIN_IA,
        fuente: "regla",
        sugerencia: `Habla con ${quien(e)} por el número que ya conocías antes de enviar.`,
      });
    }
  }

  hallazgos.sort((a, b) => b.peso - a.peso);
  const nivel = nivelDe(puntaje);
  const fuerte = hallazgos[0];

  return {
    nivel,
    puntaje,
    accion: ACCION[nivel],
    senales: hallazgos.map(({ id, texto, peso, fuente }) => ({ id, texto, peso, fuente })),
    explicacion: explicar(nivel, fuerte),
    sugerencia: nivel === "bajo" ? undefined : hallazgos.find((h) => h.sugerencia)?.sugerencia,
    iaUsada,
    ms: Date.now() - inicio,
  };
}
