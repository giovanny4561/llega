// «Prueba el escudo»: revisa un mensaje pegado contra una Carmen sintética. No crea envíos ni mueve plata.
import { z } from "zod";
import { ErrorLlega, type Deps } from "@/lib/envios/deps";
import { consumirCupo, LIMITES } from "@/lib/envios/servicio";
import type { EntradaRiesgo, ResultadoRiesgo } from "@/lib/tipos";

const DIA = 24 * 3600_000;
const CARMEN = { nombre: "Carmen Rojas", telefono: "+584121234567", pais: "VE" as const };
const NUMERO_NUEVO = "+584149876543";

export const pedidoProbar = z.object({
  mensaje: z
    .string({ error: "Pega el mensaje que quieres revisar." })
    .trim()
    .min(1, "Pega el mensaje que quieres revisar.")
    .max(2000, "El mensaje es muy largo: pega hasta 2.000 caracteres."),
  relacion: z.string().trim().min(1).max(40).optional(),
  telefonoNuevo: z.boolean().optional(),
});

export type PedidoProbar = z.infer<typeof pedidoProbar>;

export async function probarEscudo(
  d: Deps,
  ctx: { ip: string },
  inp: PedidoProbar,
): Promise<{ riesgo: ResultadoRiesgo; sinIa: boolean }> {
  // Mismo cupo por IP que las revisiones de envío y mismo cupo diario global de IA.
  if (!(await consumirCupo(d.db, d, `revision:${ctx.ip}`, LIMITES.demoRevisionesDiaIp, DIA)))
    throw new ErrorLlega("Llegaste al máximo de revisiones de prueba por hoy. Vuelve mañana.", 429);
  const sinIa = !(await consumirCupo(d.db, d, "ia", d.config.iaDiaria, DIA));

  const ahora = d.reloj();
  const haceDias = (n: number) => new Date(ahora.getTime() - n * DIA).toISOString();
  const entrada: EntradaRiesgo = {
    montoUsd: "150.00",
    destinatario: { ...CARMEN, telefono: inp.telefonoNuevo ? NUMERO_NUEVO : CARMEN.telefono, relacion: inp.relacion ?? "mamá" },
    mensaje: inp.mensaje,
    historial: [32, 63, 94].map((dias, i) => ({ telefono: CARMEN.telefono, montoUsd: ["150.00", "140.00", "160.00"][i], fecha: haceDias(dias) })),
    ahora: ahora.toISOString(),
  };
  return { riesgo: await d.riesgo(entrada, { sinIa }), sinIa };
}
