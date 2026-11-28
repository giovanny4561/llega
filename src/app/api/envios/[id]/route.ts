import { obtenerEnvio } from "@/lib/envios/servicio";
import { manejar, sesion } from "../../_http";

export const GET = manejar(async (req, d, { params }: { params: Promise<{ id: string }> }) => {
  const envio = await obtenerEnvio(d, await sesion(req, d), (await params).id);
  return Response.json({ envio, patas: envio.patas });
});
