import { pedidoProbar, probarEscudo } from "@/lib/escudo/probar";
import { ipDe, leerJson, manejar } from "../../_http";

export const POST = manejar(async (req, d) => {
  const pedido = await leerJson(req, pedidoProbar);
  return Response.json(await probarEscudo(d, { ip: ipDe(req) }, pedido));
});
