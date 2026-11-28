import { cancelar } from "@/lib/envios/servicio";
import { manejar, sesion } from "../../../_http";

// Mueve plata en cadena: cada movimiento tarda unos segundos.
export const maxDuration = 300; // la cadena puede tardar: espera de recibo + reconciliación + respaldo

export const POST = manejar(async (req, d, { params }: { params: Promise<{ id: string }> }) => {
  return Response.json({ envio: await cancelar(d, await sesion(req, d), (await params).id) });
});
