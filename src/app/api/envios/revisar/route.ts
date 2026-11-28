import { pedidoRevision } from "@/lib/envios/esquemas";
import { revisar } from "@/lib/envios/servicio";
import { leerJson, manejar, sesion } from "../../_http";

export const POST = manejar(async (req, d) => {
  const ctx = await sesion(req, d);
  const pedido = await leerJson(req, pedidoRevision);
  return Response.json(await revisar(d, ctx, pedido));
});
