import { consultaRutas } from "@/lib/envios/esquemas";
import { manejar, validar } from "../_http";

export const GET = manejar(async (req, d) => {
  const q = validar(consultaRutas, Object.fromEntries(req.nextUrl.searchParams));
  return Response.json({ comparativa: await d.rutas(q) });
});
