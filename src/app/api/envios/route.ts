import { pedidoEnvio } from "@/lib/envios/esquemas";
import { confirmar } from "@/lib/envios/servicio";
import { leerJson, manejar, sesion } from "../_http";

// Mueve plata en cadena: cada movimiento tarda unos segundos.
export const maxDuration = 300; // la cadena puede tardar: espera de recibo + reconciliación + respaldo

export const POST = manejar(async (req, d) => {
  const ctx = await sesion(req, d);
  const pedido = await leerJson(req, pedidoEnvio);
  return Response.json({ envio: await confirmar(d, ctx, pedido) });
});
