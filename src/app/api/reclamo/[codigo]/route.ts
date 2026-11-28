import { reclamoPublico } from "@/lib/envios/servicio";
import { codigoValido, manejar } from "../../_http";

export const GET = manejar(async (_req, d, { params }: { params: Promise<{ codigo: string }> }) => {
  return Response.json({ reclamo: await reclamoPublico(d, codigoValido((await params).codigo)) });
});
