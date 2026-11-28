import { describe, expect, it } from "vitest";
import { aplicarEsquema, crearDbMemoria } from ".";

describe("db", () => {
  it("el esquema se puede aplicar varias veces y los tipos vuelven como espera el código", async () => {
    const db = await crearDbMemoria();
    await aplicarEsquema(db);
    await db.query(
      `insert into usuarios (id, nombre, billetera_dir, llave_cifrada, historial, creado_en)
       values ('u1', 'María', '0xabc', 'x', $1::text::jsonb, now())`,
      [JSON.stringify([{ telefono: "+58", montoUsd: "1.00" }])],
    );
    const [u] = await db.query<{ historial: unknown; creado_en: unknown }>("select historial, creado_en from usuarios");
    expect(u.historial).toEqual([{ telefono: "+58", montoUsd: "1.00" }]);
    expect(u.creado_en).toBeInstanceOf(Date);
    const [n] = await db.query<{ m: unknown }>("select 12.5::numeric(12,2) as m");
    expect(n.m).toBe("12.50");
    await db.cerrar();
  });

  it("una transacción que falla no deja nada escrito", async () => {
    const db = await crearDbMemoria();
    await expect(
      db.transaccion(async (tx) => {
        await tx.query("insert into usuarios (id, nombre, billetera_dir, llave_cifrada, creado_en) values ('u1','M','0x','x',now())");
        throw new Error("falla a propósito");
      }),
    ).rejects.toThrow("falla a propósito");
    expect(await db.query("select id from usuarios")).toHaveLength(0);
    await db.cerrar();
  });
});
