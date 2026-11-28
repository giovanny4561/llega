import { confirmarFamiliar } from "@/lib/envios/servicio";
import { manejar, sesion } from "../../../_http";

export const POST = manejar(async (req, d, { params }: { params: Promise<{ id: string }> }) => {
  return Response.json({ envio: await confirmarFamiliar(d, await sesion(req, d), (await params).id) });
});
