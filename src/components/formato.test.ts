import { describe, expect, it } from "vitest";
import { dinero, limite, montoDesdeTexto, sinTildes, telefonoLegible } from "./formato";

describe("formato", () => {
  it("lee montos como los escribe la gente", () => {
    expect(montoDesdeTexto("150")).toBe("150.00");
    expect(montoDesdeTexto("150,5")).toBe("150.50");
    expect(montoDesdeTexto("1.200")).toBe("1200.00");
    expect(montoDesdeTexto("1.200,75")).toBe("1200.75");
    expect(montoDesdeTexto("12.5")).toBe("12.50");
    expect(montoDesdeTexto("US$ 80")).toBe("80.00");
    expect(montoDesdeTexto("0")).toBeNull();
    expect(montoDesdeTexto("abc")).toBeNull();
    expect(montoDesdeTexto("")).toBeNull();
  });

  it("escribe cifras en formato local", () => {
    expect(dinero("150")).toBe("US$150,00");
    expect(dinero(35144.61, "VES")).toBe("Bs. 35.144,61");
    expect(dinero("0.0021", "USD", 4)).toBe("US$0,0021");
    expect(dinero("nada")).toBe("—");
  });

  it("compara la frase de confirmación sin exigir tildes ni mayúsculas", () => {
    expect(sinTildes("  Entiendo el RIESGO. ")).toBe("entiendo el riesgo");
  });

  it("agrupa teléfonos", () => {
    expect(telefonoLegible("+584121234567")).toBe("+58 412 123 4567");
  });
});

describe("limite", () => {
  const ahora = new Date("2026-11-28T15:00:00Z");
  it("dice «hoy a las…» cuando vence el mismo día", () => {
    expect(limite("2026-11-28T17:00:00Z", ahora)).toMatch(/^hoy a las /);
  });
  it("dice «mañana a las…» cuando vence al día siguiente", () => {
    expect(limite("2026-11-29T17:00:00Z", ahora)).toMatch(/^mañana a las /);
  });
  it("da la fecha completa cuando está lejos", () => {
    expect(limite("2026-12-05T15:00:00Z", ahora)).toMatch(/^el .*diciembre/);
  });
});
