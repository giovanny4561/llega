import { pedidoEnvio } from "@/lib/envios/esquemas";
import { confirmar } from "@/lib/envios/servicio";
import { leerJson, manejar, sesion } from "../_http";

export const POST = manejar(async (req, d) => {
  const ctx = await sesion(req, d);
  const pedido = await leerJson(req, pedidoEnvio);
  return Response.json({ envio: await confirmar(d, ctx, pedido) });
});
