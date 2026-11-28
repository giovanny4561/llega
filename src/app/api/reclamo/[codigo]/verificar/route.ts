import { pedidoOtp } from "@/lib/envios/esquemas";
import { verificarOtp } from "@/lib/envios/servicio";
import { codigoValido, leerJson, manejar } from "../../../_http";

export const POST = manejar(async (req, d, { params }: { params: Promise<{ codigo: string }> }) => {
  const codigo = codigoValido((await params).codigo);
  const { codigoOtp } = await leerJson(req, pedidoOtp);
  return Response.json({ reclamo: await verificarOtp(d, codigo, codigoOtp) });
});
