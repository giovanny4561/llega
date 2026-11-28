import { calcularPanel, type Panel } from "@/lib/panel";
import { manejar } from "../_http";

// Público y de solo lectura: se proyecta ante el jurado y lo refrescan varias pantallas a la vez.
const VIDA_MS = 30_000;
let cache: { hasta: number; datos: Promise<Panel> } | null = null;

export const GET = manejar(async (_req, d) => {
  const ahora = Date.now();
  if (!cache || cache.hasta < ahora) {
    const datos = calcularPanel(d);
    cache = { hasta: ahora + VIDA_MS, datos };
    // Un fallo no se queda 30 s en caché: la próxima petición vuelve a intentar.
    datos.catch(() => {
      if (cache?.datos === datos) cache = null;
    });
  }
  return Response.json(await cache.datos, { headers: { "cache-control": "public, max-age=15" } });
});
