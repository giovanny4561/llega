import { describe, expect, it } from "vitest";
import { BANCOS_VE, rielesDe, validarCuenta } from "./index";

// Generadores propios de la prueba: calculan el dígito verificador para fabricar números válidos.
const ponderada = (s: string, pesos: number[]) => [...s].reduce((a, c, i) => a + Number(c) * pesos[i % pesos.length], 0);
const dv10 = (s: string, pesos: number[]) => String((10 - (ponderada(s, pesos) % 10)) % 10);
const clabe = (base17: string) => base17 + dv10(base17, [3, 7, 1]);
const cbu = (b7: string, c13: string) => b7 + dv10(b7, [7, 1, 3, 9]) + c13 + dv10(c13, [3, 9, 7, 1]);
const cpf = (base9: string) => {
  const dv = (s: string) => {
    const r = (ponderada(s, [...Array(s.length)].map((_, i) => s.length + 1 - i)) * 10) % 11;
    return String(r === 10 ? 0 : r);
  };
  const d1 = dv(base9);
  return base9 + d1 + dv(base9 + d1);
};
const rut = (cuerpo: string) => {
  const s = [...cuerpo].reverse().reduce((a, c, i) => a + Number(c) * (2 + (i % 6)), 0);
  const r = 11 - (s % 11);
  return cuerpo + (r === 11 ? "0" : r === 10 ? "K" : String(r));
};
const cambiarUltimo = (s: string) => s.slice(0, -1) + ((Number(s.at(-1)) + 1) % 10);

const ok = (riel: string, datos: Record<string, string>) => {
  const v = validarCuenta(riel, datos);
  expect(v.problemas).toEqual([]);
  expect(v.ok).toBe(true);
  return v.normalizada!;
};
const mal = (riel: string, datos: Record<string, string>) => {
  const v = validarCuenta(riel, datos);
  expect(v.ok).toBe(false);
  expect(v.normalizada).toBeUndefined();
  return v.problemas;
};

describe("rielesDe", () => {
  it("devuelve los rieles de cada país", () => {
    const ids = (p: Parameters<typeof rielesDe>[0]) => rielesDe(p).map((r) => r.id);
    expect(ids("VE")).toEqual(["pago_movil"]);
    expect(ids("CO")).toEqual(["bre_b", "nequi"]);
    expect(ids("MX")).toEqual(["spei"]);
    expect(ids("BR")).toEqual(["pix"]);
    expect(ids("AR")).toEqual(["cvu"]);
    expect(ids("PE")).toEqual(["yape", "cci"]);
    expect(ids("CL")).toEqual(["cuenta_rut"]);
    expect(ids("US")).toEqual([]);
  });

  it("cada riel valida sus propios campos (vacíos = problema por campo)", () => {
    for (const pais of ["VE", "CO", "MX", "BR", "AR", "PE", "CL"] as const) {
      for (const r of rielesDe(pais)) {
        expect(r.campos.length).toBeGreaterThan(0);
        expect(mal(r.id, {}).length).toBe(r.campos.length);
      }
    }
  });

  it("los códigos de banco venezolanos son únicos y de 4 dígitos", () => {
    const codigos = BANCOS_VE.map((b) => b.codigo);
    expect(new Set(codigos).size).toBe(codigos.length);
    expect(codigos.every((c) => /^\d{4}$/.test(c))).toBe(true);
    expect(BANCOS_VE.find((b) => b.codigo === "0134")?.nombre).toBe("Banesco");
  });

  it("un riel desconocido no pasa", () => {
    expect(mal("toString", {})).toEqual(["No conocemos esa forma de cobro."]);
  });
});

describe("VE pago_movil", () => {
  const base = { telefono: "0414 123 4567", cedula: "v-12.345.678", banco: "0102" };
  it("acepta y normaliza", () => {
    expect(ok("pago_movil", base)).toEqual({ telefono: "04141234567", cedula: "V12345678", banco: "0102" });
    expect(ok("pago_movil", { ...base, telefono: "+58 424-1234567" }).telefono).toBe("04241234567");
    expect(ok("pago_movil", { ...base, telefono: "4161234567", cedula: "E81234567" }).telefono).toBe("04161234567");
  });
  it("explica los errores", () => {
    expect(mal("pago_movil", { ...base, telefono: "0212 1234567" })).toEqual([
      "El teléfono debe empezar con 0412, 0414, 0416, 0424 o 0426.",
    ]);
    expect(mal("pago_movil", { ...base, telefono: "0414123456" })).toEqual(["Al teléfono le falta un dígito: debe tener 11."]);
    expect(mal("pago_movil", { ...base, cedula: "12345678" })[0]).toMatch(/le falta la letra/);
    expect(mal("pago_movil", { ...base, cedula: "J-12345678" })[0]).toMatch(/V o E/);
    expect(mal("pago_movil", { ...base, banco: "9999" })[0]).toMatch(/No conocemos ese código de banco/);
    expect(mal("pago_movil", { ...base, banco: "102" })).toEqual(["Al código del banco le falta un dígito: debe tener 4."]);
  });
});

describe("CO bre_b y nequi", () => {
  it("reconoce cada tipo de llave", () => {
    expect(ok("bre_b", { llave: "300 123 4567" })).toEqual({ llave: "3001234567", tipo: "celular" });
    expect(ok("bre_b", { llave: "+57 300-123-4567" })).toEqual({ llave: "3001234567", tipo: "celular" });
    expect(ok("bre_b", { llave: "1.020.304.050" })).toEqual({ llave: "1020304050", tipo: "cedula" });
    expect(ok("bre_b", { llave: "Carmen.Diaz@Correo.com" })).toEqual({ llave: "carmen.diaz@correo.com", tipo: "correo" });
    expect(ok("bre_b", { llave: "@CARMEN123" })).toEqual({ llave: "@CARMEN123", tipo: "alfanumerica" });
  });
  it("rechaza llaves mal formadas", () => {
    expect(mal("bre_b", { llave: "@abc" })[0]).toMatch(/de 5 a 20/);
    expect(mal("bre_b", { llave: "@carmen-123" })[0]).toMatch(/de 5 a 20/);
    expect(mal("bre_b", { llave: "carmen@correo" })[0]).toMatch(/correo no está completo/);
    expect(mal("bre_b", { llave: "abc" })[0]).toMatch(/celular.*cédula.*correo/);
  });
  it("nequi pide un celular colombiano", () => {
    expect(ok("nequi", { celular: "+57 310 555 1234" })).toEqual({ celular: "3105551234" });
    expect(mal("nequi", { celular: "310555123" })).toEqual(["Al celular le falta un dígito: debe tener 10."]);
    expect(mal("nequi", { celular: "2105551234" })).toEqual(["El celular debe empezar con 3."]);
    expect(mal("nequi", { celular: "31055512345" })).toEqual(["Al celular le sobra un dígito: debe tener 10."]);
  });
});

describe("MX spei", () => {
  it("valida el dígito de control de la CLABE", () => {
    expect(ok("spei", { clabe: "002010077777777771" })).toEqual({ clabe: "002010077777777771" }); // ejemplo público de Banxico
    const generada = clabe("01218000123456789");
    expect(ok("spei", { clabe: generada.replace(/(\d{3})(\d{3})/, "$1 $2-") }).clabe).toBe(generada);
    expect(mal("spei", { clabe: cambiarUltimo(generada) })[0]).toMatch(/no es válida/);
  });
  it("cuenta los dígitos", () => {
    expect(mal("spei", { clabe: "00201007777777777" })).toEqual(["A la CLABE le falta un dígito: debe tener 18."]);
    expect(mal("spei", { clabe: "0020100777777777" })).toEqual(["A la CLABE le faltan 2 dígitos: debe tener 18."]);
    expect(mal("spei", { clabe: "0020100777777777A1" })).toEqual(["La CLABE solo lleva números."]);
  });
});

describe("BR pix", () => {
  it("acepta CPF y CNPJ con dígitos verificadores", () => {
    expect(ok("pix", { chave: "529.982.247-25" })).toEqual({ chave: "52998224725", tipo: "cpf" });
    const generado = cpf("123456789");
    expect(ok("pix", { chave: generado }).tipo).toBe("cpf");
    expect(mal("pix", { chave: cambiarUltimo(generado) })[0]).toMatch(/CPF no es válido/);
    expect(mal("pix", { chave: "111.111.111-11" })[0]).toMatch(/CPF no es válido/);
    expect(ok("pix", { chave: "11.222.333/0001-81" })).toEqual({ chave: "11222333000181", tipo: "cnpj" });
    expect(ok("pix", { chave: "12.ABC.345/01DE-35" })).toEqual({ chave: "12ABC34501DE35", tipo: "cnpj" }); // CNPJ alfanumérico
    expect(mal("pix", { chave: "11.222.333/0001-82" })[0]).toMatch(/CNPJ no es válido/);
  });
  it("acepta celular con +55, correo y chave aleatória", () => {
    expect(ok("pix", { chave: "+55 (11) 91234-5678" })).toEqual({ chave: "+5511912345678", tipo: "telefone" });
    expect(ok("pix", { chave: "Carmen@Email.com.br" })).toEqual({ chave: "carmen@email.com.br", tipo: "email" });
    expect(ok("pix", { chave: "123E4567-E89B-42D3-A456-426614174000" })).toEqual({
      chave: "123e4567-e89b-42d3-a456-426614174000",
      tipo: "aleatoria",
    });
  });
  it("orienta cuando no cuadra", () => {
    expect(mal("pix", { chave: "+55 11 1234" })[0]).toMatch(/\+55, el DDD/);
    expect(mal("pix", { chave: "11912345678" })[0]).toMatch(/escríbelo con \+55/);
    expect(mal("pix", { chave: "12345" })[0]).toMatch(/CPF tiene 11/);
    expect(mal("pix", { chave: "hola mundo" })[0]).toMatch(/puede ser un CPF/);
  });
});

describe("AR cvu", () => {
  it("valida CBU y CVU con sus dos dígitos verificadores", () => {
    expect(ok("cvu", { cuenta: "2850590940090418135201" })).toEqual({ cuenta: "2850590940090418135201", tipo: "cbu" });
    const cvu = cbu("0000003", "1234567890123");
    expect(ok("cvu", { cuenta: cvu })).toEqual({ cuenta: cvu, tipo: "cvu" });
    expect(mal("cvu", { cuenta: cambiarUltimo(cvu) })[0]).toMatch(/no es válido/);
    const primerBloqueMal = cvu.slice(0, 7) + ((Number(cvu[7]) + 1) % 10) + cvu.slice(8);
    expect(mal("cvu", { cuenta: primerBloqueMal })[0]).toMatch(/no es válido/);
    expect(mal("cvu", { cuenta: cvu.slice(1) })).toEqual(["Al CBU o CVU le falta un dígito: debe tener 22."]);
  });
  it("acepta alias de 6 a 20 caracteres", () => {
    expect(ok("cvu", { cuenta: "Carmen.Pago-MP" })).toEqual({ cuenta: "carmen.pago-mp", tipo: "alias" });
    expect(mal("cvu", { cuenta: "abc" })[0]).toMatch(/de 6 a 20/);
    expect(mal("cvu", { cuenta: "carmen pago" })[0]).toMatch(/sin espacios/);
    expect(mal("cvu", { cuenta: "a".repeat(21) })[0]).toMatch(/de 6 a 20/);
  });
});

describe("PE yape y cci", () => {
  it("yape pide un celular de 9 dígitos que empieza con 9", () => {
    expect(ok("yape", { celular: "+51 987 654 321" })).toEqual({ celular: "987654321" });
    expect(mal("yape", { celular: "887654321" })).toEqual(["El celular debe empezar con 9."]);
    expect(mal("yape", { celular: "98765432" })).toEqual(["Al celular le falta un dígito: debe tener 9."]);
  });
  it("cci pide 20 dígitos", () => {
    expect(ok("cci", { cci: "002-193-001234567890-12" })).toEqual({ cci: "00219300123456789012" });
    expect(mal("cci", { cci: "0021930012345678901" })).toEqual(["Al CCI le falta un dígito: debe tener 20."]);
  });
});

describe("CL cuenta_rut", () => {
  it("valida el dígito verificador módulo 11", () => {
    expect(ok("cuenta_rut", { rut: "12.345.678-5" })).toEqual({ rut: "123456785" });
    expect(mal("cuenta_rut", { rut: "12.345.678-4" })[0]).toMatch(/no coincide/);
    // busca un RUT cuyo dígito sea K y otro cuyo dígito sea 0
    const conK = [...Array(50)].map((_, i) => rut(String(15000000 + i))).find((r) => r.endsWith("K"))!;
    const con0 = [...Array(50)].map((_, i) => rut(String(15000000 + i))).find((r) => r.endsWith("0"))!;
    expect(ok("cuenta_rut", { rut: conK.toLowerCase() }).rut).toBe(conK);
    expect(ok("cuenta_rut", { rut: con0 }).rut).toBe(con0);
    expect(mal("cuenta_rut", { rut: "abc" })[0]).toMatch(/dígito verificador, p\. ej\./);
  });
});
