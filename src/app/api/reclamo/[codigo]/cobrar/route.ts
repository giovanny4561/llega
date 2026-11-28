import { pedidoCobro } from "@/lib/envios/esquemas";
import { cobrar } from "@/lib/envios/servicio";
import { codigoValido, leerJson, manejar } from "../../../_http";

export const POST = manejar(async (req, d, { params }: { params: Promise<{ codigo: string }> }) => {
  const codigo = codigoValido((await params).codigo);
  return Response.json(await cobrar(d, codigo, await leerJson(req, pedidoCobro)));
});
