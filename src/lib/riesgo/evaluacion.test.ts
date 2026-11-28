import { describe, expect, it } from "vitest";
import type { EntradaRiesgo, NivelRiesgo, ResultadoRiesgo } from "@/lib/tipos";
import { evaluarRiesgo } from "./index";
import { consultarOpenRouter, type Llm } from "./ia";
import casos from "./casos.json";

// Precio público de openai/gpt-4.1-mini (USD por millón de tokens); solo si OpenRouter no reporta el costo.
const PRECIO = { entrada: 0.4, salida: 1.6 };
const NIVELES: NivelRiesgo[] = ["bajo", "medio", "alto"];

describe.skipIf(!process.env.INTEGRACION)("evaluación con la IA real", () => {
  it("ninguna estafa pasa como bajo y ningún legítimo queda frenado", { timeout: 300_000 }, async () => {
    process.loadEnvFile(".env.local");
    let costo = 0;
    const latencias: number[] = [];
    const errores = new Map<string, number>();
    const llm: Llm = async (s, u) => {
      const r = await consultarOpenRouter(s, u).catch((e: Error) => {
        errores.set(e.message, (errores.get(e.message) ?? 0) + 1);
        throw e;
      });
      const uso = r.usage ?? {};
      costo +=
        typeof uso.cost === "number"
          ? uso.cost
          : ((uso.prompt_tokens ?? 0) * PRECIO.entrada + (uso.completion_tokens ?? 0) * PRECIO.salida) / 1e6;
      return r.texto;
    };

    const resultados: { c: (typeof casos)[number]; r: ResultadoRiesgo }[] = [];
    for (let i = 0; i < casos.length; i += 6) {
      const lote = casos.slice(i, i + 6);
      const rs = await Promise.all(lote.map((c) => evaluarRiesgo(c.entrada as EntradaRiesgo, { llm })));
      rs.forEach((r, j) => {
        resultados.push({ c: lote[j], r });
        if (r.iaUsada) latencias.push(r.ms);
      });
    }

    const matriz = { estafa: { bajo: 0, medio: 0, alto: 0 }, legitimo: { bajo: 0, medio: 0, alto: 0 } };
    for (const { c, r } of resultados) matriz[c.estafa ? "estafa" : "legitimo"][r.nivel]++;
    const estafasEnBajo = resultados.filter(({ c, r }) => c.estafa && r.nivel === "bajo");
    const legitimosFrenados = resultados.filter(({ c, r }) => !c.estafa && r.nivel === "alto");
    const fueraDeRango = resultados.filter(({ c, r }) => !c.aceptable.includes(r.nivel));
    const sinIa = resultados.filter(({ c, r }) => c.entrada.mensaje && !r.iaUsada);

    const lineas = [
      "",
      "Matriz (filas: verdad; columnas: nivel)",
      `            ${NIVELES.map((n) => n.padStart(6)).join("")}`,
      `  estafa    ${NIVELES.map((n) => String(matriz.estafa[n]).padStart(6)).join("")}`,
      `  legítimo  ${NIVELES.map((n) => String(matriz.legitimo[n]).padStart(6)).join("")}`,
      `Estafas en "bajo": ${estafasEnBajo.length} ${estafasEnBajo.map(({ c }) => c.id).join(", ")}`,
      `Legítimos en "alto": ${legitimosFrenados.length} ${legitimosFrenados.map(({ c }) => c.id).join(", ")}`,
      `Fuera del rango aceptable: ${fueraDeRango.length}`,
      ...fueraDeRango.map(({ c, r }) => `  - ${c.id}: ${r.nivel} (${r.puntaje}) · ${r.explicacion}`),
      `Con mensaje pero sin IA (falla/timeout): ${sinIa.length}`,
      ...[...errores].map(([m, n]) => `  - ${m} (x${n})`),
      `Latencia media con IA: ${latencias.length ? Math.round(latencias.reduce((a, b) => a + b, 0) / latencias.length) : 0} ms (máx ${Math.max(0, ...latencias)} ms, ${latencias.length} llamadas)`,
      `Costo aproximado: US$${costo.toFixed(5)} total · US$${(costo / Math.max(1, latencias.length)).toFixed(6)} por revisión`,
      "",
      "Detalle:",
      ...resultados.map(({ c, r }) => `  ${c.id.padEnd(46)} ${r.nivel.padEnd(5)} ${String(r.puntaje).padStart(3)}  ${r.explicacion} | ${r.sugerencia ?? "-"}`),
    ];
    console.log(lineas.join("\n"));

    expect(sinIa.map(({ c }) => c.id)).toEqual([]);
    expect(estafasEnBajo.map(({ c }) => c.id)).toEqual([]);
    expect(legitimosFrenados.map(({ c }) => c.id)).toEqual([]);
  });
});
