import type { Pais, Riel, ValidacionCuenta } from "@/lib/tipos";

/** Bancos venezolanos con su código de 4 dígitos (el que pide Pago móvil). */
export const BANCOS_VE: { codigo: string; nombre: string }[] = [
  { codigo: "0102", nombre: "Banco de Venezuela" },
  { codigo: "0104", nombre: "Venezolano de Crédito" },
  { codigo: "0105", nombre: "Mercantil" },
  { codigo: "0108", nombre: "BBVA Provincial" },
  { codigo: "0114", nombre: "Bancaribe" },
  { codigo: "0115", nombre: "Banco Exterior" },
  { codigo: "0128", nombre: "Banco Caroní" },
  { codigo: "0134", nombre: "Banesco" },
  { codigo: "0137", nombre: "Banco Sofitasa" },
  { codigo: "0138", nombre: "Banco Plaza" },
  { codigo: "0146", nombre: "Bangente" },
  { codigo: "0151", nombre: "BFC Banco Fondo Común" },
  { codigo: "0156", nombre: "100% Banco" },
  { codigo: "0157", nombre: "DelSur" },
  { codigo: "0163", nombre: "Banco del Tesoro" },
  { codigo: "0168", nombre: "Bancrecer" },
  { codigo: "0169", nombre: "R4 Banco Microfinanciero" },
  { codigo: "0171", nombre: "Banco Activo" },
  { codigo: "0172", nombre: "Bancamiga" },
  { codigo: "0173", nombre: "Banco Internacional de Desarrollo" },
  { codigo: "0174", nombre: "Banplus" },
  { codigo: "0175", nombre: "Banco Digital de los Trabajadores" },
  { codigo: "0177", nombre: "Banfanb" },
  { codigo: "0178", nombre: "N58 Banco Digital" },
  { codigo: "0191", nombre: "BNC Banco Nacional de Crédito" },
];

const RIELES: Riel[] = [
  {
    id: "pago_movil", nombre: "Pago móvil", pais: "VE", moneda: "VES",
    campos: [
      { id: "telefono", etiqueta: "Teléfono", ayuda: "El celular afiliado a Pago móvil, p. ej. 0414 123 4567" },
      { id: "cedula", etiqueta: "Cédula", ayuda: "Con su letra, p. ej. V-12345678 o E-81234567" },
      { id: "banco", etiqueta: "Banco", ayuda: "El código de 4 dígitos de tu banco, p. ej. 0102 (Banco de Venezuela)" },
    ],
  },
  {
    id: "bre_b", nombre: "Bre-B", pais: "CO", moneda: "COP",
    campos: [{ id: "llave", etiqueta: "Llave Bre-B", ayuda: "Tu celular, tu cédula, tu correo o tu llave que empieza con @" }],
  },
  {
    id: "nequi", nombre: "Nequi", pais: "CO", moneda: "COP",
    campos: [{ id: "celular", etiqueta: "Celular de Nequi", ayuda: "10 dígitos, empieza con 3" }],
  },
  {
    id: "spei", nombre: "SPEI", pais: "MX", moneda: "MXN",
    campos: [{ id: "clabe", etiqueta: "CLABE", ayuda: "Los 18 dígitos de tu cuenta" }],
  },
  {
    id: "pix", nombre: "Pix", pais: "BR", moneda: "BRL",
    campos: [{ id: "chave", etiqueta: "Chave Pix", ayuda: "Tu CPF, CNPJ, celular con +55, correo o chave aleatória" }],
  },
  {
    id: "cvu", nombre: "CVU, CBU o alias", pais: "AR", moneda: "ARS",
    campos: [{ id: "cuenta", etiqueta: "CVU, CBU o alias", ayuda: "Los 22 dígitos o tu alias, p. ej. carmen.pago" }],
  },
  {
    id: "yape", nombre: "Yape", pais: "PE", moneda: "PEN",
    campos: [{ id: "celular", etiqueta: "Celular de Yape", ayuda: "9 dígitos, empieza con 9" }],
  },
  {
    id: "cci", nombre: "Cuenta interbancaria (CCI)", pais: "PE", moneda: "PEN",
    campos: [{ id: "cci", etiqueta: "CCI", ayuda: "Los 20 dígitos de tu cuenta interbancaria" }],
  },
  {
    id: "cuenta_rut", nombre: "CuentaRUT", pais: "CL", moneda: "CLP",
    campos: [{ id: "rut", etiqueta: "RUT", ayuda: "Con su dígito verificador, p. ej. 12.345.678-5" }],
  },
];

export function rielesDe(pais: Pais): Riel[] {
  return RIELES.filter((r) => r.pais === pais);
}

// ---------- ayudas de texto ----------

const mayus = (s: string) => s[0].toUpperCase() + s.slice(1);
const conA = (nombre: string) => (nombre.startsWith("el ") ? `al ${nombre.slice(3)}` : `a ${nombre}`);

/** «A la CLABE le falta un dígito: debe tener 18.» */
function faltanOSobran(nombre: string, tiene: number, debe: number): string {
  const n = Math.abs(debe - tiene);
  const verbo = debe > tiene ? (n === 1 ? "falta" : "faltan") : n === 1 ? "sobra" : "sobran";
  return `${mayus(conA(nombre))} le ${verbo} ${n === 1 ? "un dígito" : `${n} dígitos`}: debe tener ${debe}.`;
}

/** Problema de un número que debe tener exactamente `largo` dígitos (y empezar con `inicio`, si se da). */
function problemaNumero(valor: string, nombre: string, largo: number, inicio?: string): string | undefined {
  if (!valor) return `Falta ${nombre}.`;
  if (!/^\d+$/.test(valor)) return `${mayus(nombre)} solo lleva números.`;
  if (inicio && !valor.startsWith(inicio)) return `${mayus(nombre)} debe empezar con ${inicio}.`;
  if (valor.length !== largo) return faltanOSobran(nombre, valor.length, largo);
}

const limpiar = (s: string) => s.replace(/[\s.\-/()]/g, "");

/** Quita el indicativo del país si vino escrito (+57…, o 57… con el largo justo). */
function sinIndicativo(n: string, indicativo: string, largo: number): string {
  if (n.startsWith(`+${indicativo}`)) return n.slice(indicativo.length + 1);
  if (n.startsWith(indicativo) && n.length === largo + indicativo.length) return n.slice(indicativo.length);
  return n;
}

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- dígitos verificadores ----------

const sumaPonderada = (s: string, pesos: number[]) =>
  [...s].reduce((a, c, i) => a + Number(c) * pesos[i % pesos.length], 0);
const complemento10 = (suma: number) => (10 - (suma % 10)) % 10;

function clabeValida(clabe: string): boolean {
  const suma = [...clabe.slice(0, 17)].reduce((a, c, i) => a + ((Number(c) * [3, 7, 1][i % 3]) % 10), 0);
  return complemento10(suma) === Number(clabe[17]);
}

function cbuValido(cbu: string): boolean {
  return (
    complemento10(sumaPonderada(cbu.slice(0, 7), [7, 1, 3, 9])) === Number(cbu[7]) &&
    complemento10(sumaPonderada(cbu.slice(8, 21), [3, 9, 7, 1])) === Number(cbu[21])
  );
}

function cpfValido(cpf: string): boolean {
  if (/^(\d)\1{10}$/.test(cpf)) return false;
  const d = [...cpf].map(Number);
  const dv = (n: number) => {
    const r = (d.slice(0, n).reduce((a, x, i) => a + x * (n + 1 - i), 0) * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === d[9] && dv(10) === d[10];
}

/** Acepta también el CNPJ alfanumérico (letras en las 12 primeras posiciones, valor = código ASCII − 48). */
function cnpjValido(cnpj: string): boolean {
  if (/^(\d)\1{13}$/.test(cnpj)) return false;
  const v = [...cnpj].map((c) => c.charCodeAt(0) - 48);
  const pesos = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const dv = (n: number) => {
    const r = v.slice(0, n).reduce((a, x, i) => a + x * pesos[13 - n + i], 0) % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === v[12] && dv(13) === v[13];
}

function dvRut(cuerpo: string): string {
  let suma = 0;
  let factor = 2;
  for (const c of [...cuerpo].reverse()) {
    suma += Number(c) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const r = 11 - (suma % 11);
  return r === 11 ? "0" : r === 10 ? "K" : String(r);
}

// ---------- validadores por riel ----------

type Salida = { problemas: (string | undefined)[]; normalizada: Record<string, string> };

const VALIDADORES: Record<string, (campo: (id: string) => string) => Salida> = {
  pago_movil(campo): Salida {
    let tel = limpiar(campo("telefono"));
    if (tel.startsWith("+58")) tel = `0${tel.slice(3)}`;
    else if (/^58\d{10}$/.test(tel)) tel = `0${tel.slice(2)}`;
    else if (/^4\d{9}$/.test(tel)) tel = `0${tel}`;
    const problemaTel =
      tel && /^\d+$/.test(tel) && !/^04(12|14|16|24|26)/.test(tel)
        ? "El teléfono debe empezar con 0412, 0414, 0416, 0424 o 0426."
        : problemaNumero(tel, "el teléfono", 11);

    const cedula = limpiar(campo("cedula")).toUpperCase();
    let problemaCedula: string | undefined;
    if (!cedula) problemaCedula = "Falta la cédula.";
    else if (/^\d+$/.test(cedula)) problemaCedula = "A la cédula le falta la letra del inicio: V si es venezolana o E si es extranjera.";
    else if (!/^[VE]\d{6,8}$/.test(cedula)) problemaCedula = "La cédula debe ser V o E seguida de sus números, p. ej. V-12345678.";

    const banco = limpiar(campo("banco"));
    const problemaBanco =
      problemaNumero(banco, "el código del banco", 4) ??
      (BANCOS_VE.some((b) => b.codigo === banco)
        ? undefined
        : "No conocemos ese código de banco: revisa los 4 dígitos (p. ej. 0102 es Banco de Venezuela).");

    return { problemas: [problemaTel, problemaCedula, problemaBanco], normalizada: { telefono: tel, cedula, banco } };
  },

  bre_b(campo): Salida {
    const crudo = campo("llave").trim();
    if (!crudo) return { problemas: ["Falta la llave Bre-B."], normalizada: {} };
    if (crudo.startsWith("@")) {
      const ok = /^@[a-z0-9]{5,20}$/i.test(crudo);
      return {
        problemas: [ok ? undefined : "La llave con @ lleva de 5 a 20 letras o números después de la @, sin espacios ni signos."],
        normalizada: { llave: crudo, tipo: "alfanumerica" },
      };
    }
    if (crudo.includes("@")) {
      const correo = crudo.toLowerCase();
      return {
        problemas: [CORREO.test(correo) ? undefined : "Ese correo no está completo: debe verse como nombre@dominio.com."],
        normalizada: { llave: correo, tipo: "correo" },
      };
    }
    const n = sinIndicativo(limpiar(crudo), "57", 10);
    if (/^3\d{9}$/.test(n)) return { problemas: [], normalizada: { llave: n, tipo: "celular" } };
    // Ninguna cédula de 10 dígitos empieza con 3, así que lo demás se lee como cédula.
    if (/^\d{5,10}$/.test(n)) return { problemas: [], normalizada: { llave: n, tipo: "cedula" } };
    return {
      problemas: ["La llave debe ser tu celular (10 dígitos, empieza con 3), tu cédula, tu correo o una llave que empieza con @."],
      normalizada: {},
    };
  },

  nequi(campo): Salida {
    const n = sinIndicativo(limpiar(campo("celular")), "57", 10);
    return { problemas: [problemaNumero(n, "el celular", 10, "3")], normalizada: { celular: n } };
  },

  spei(campo): Salida {
    const clabe = limpiar(campo("clabe"));
    const problema =
      problemaNumero(clabe, "la CLABE", 18) ??
      (clabeValida(clabe) ? undefined : "La CLABE no es válida: revisa que hayas copiado bien los 18 números.");
    return { problemas: [problema], normalizada: { clabe } };
  },

  pix(campo): Salida {
    const crudo = campo("chave").trim();
    if (!crudo) return { problemas: ["Falta la chave Pix."], normalizada: {} };
    if (UUID.test(crudo)) return { problemas: [], normalizada: { chave: crudo.toLowerCase(), tipo: "aleatoria" } };
    if (crudo.includes("@")) {
      const correo = crudo.toLowerCase();
      return {
        problemas: [CORREO.test(correo) ? undefined : "Ese correo no está completo: debe verse como nombre@dominio.com."],
        normalizada: { chave: correo, tipo: "email" },
      };
    }
    const n = limpiar(crudo).toUpperCase();
    if (n.startsWith("+")) {
      const ok = /^\+55[1-9]\d(9\d{8}|\d{8})$/.test(n);
      return {
        problemas: [ok ? undefined : "El celular para Pix va con +55, el DDD y el número, p. ej. +55 11 91234 5678."],
        normalizada: { chave: n, tipo: "telefone" },
      };
    }
    if (/^\d{11}$/.test(n)) {
      const problema = cpfValido(n)
        ? undefined
        : n[2] === "9"
          ? "Ese CPF no es válido. Si es un celular, escríbelo con +55 al inicio."
          : "Ese CPF no es válido: revisa los 11 números.";
      return { problemas: [problema], normalizada: { chave: n, tipo: "cpf" } };
    }
    if (/^[0-9A-Z]{12}\d{2}$/.test(n)) {
      return {
        problemas: [cnpjValido(n) ? undefined : "Ese CNPJ no es válido: revisa los 14 caracteres."],
        normalizada: { chave: n, tipo: "cnpj" },
      };
    }
    const problema = /^\d+$/.test(n)
      ? "Un CPF tiene 11 dígitos y un CNPJ 14: revisa los números."
      : "La chave Pix puede ser un CPF, un CNPJ, un celular con +55, un correo o una chave aleatória.";
    return { problemas: [problema], normalizada: {} };
  },

  cvu(campo): Salida {
    const crudo = campo("cuenta").trim();
    const n = crudo.replace(/[\s-]/g, "");
    if (/^\d+$/.test(n)) {
      const problema =
        problemaNumero(n, "el CBU o CVU", 22) ??
        (cbuValido(n) ? undefined : "El CBU o CVU no es válido: revisa que hayas copiado bien los 22 números.");
      return { problemas: [problema], normalizada: { cuenta: n, tipo: n.startsWith("000") ? "cvu" : "cbu" } };
    }
    const alias = crudo.toLowerCase();
    return {
      problemas: [
        !alias
          ? "Falta el CVU, CBU o alias."
          : /^[a-z0-9.-]{6,20}$/.test(alias)
            ? undefined
            : "El alias lleva de 6 a 20 caracteres: letras, números, puntos o guiones, sin espacios.",
      ],
      normalizada: { cuenta: alias, tipo: "alias" },
    };
  },

  yape(campo): Salida {
    const n = sinIndicativo(limpiar(campo("celular")), "51", 9);
    return { problemas: [problemaNumero(n, "el celular", 9, "9")], normalizada: { celular: n } };
  },

  cci(campo): Salida {
    const cci = limpiar(campo("cci"));
    // shortcut: solo se revisa el largo, no los dos dígitos de control del CCI; agregarlos si el riel deja de ser simulado.
    return { problemas: [problemaNumero(cci, "el CCI", 20)], normalizada: { cci } };
  },

  cuenta_rut(campo): Salida {
    const rut = limpiar(campo("rut")).toUpperCase();
    const m = /^(\d{6,8})([\dK])$/.exec(rut);
    const problema = !rut
      ? "Falta el RUT."
      : !m
        ? "El RUT lleva sus números y el dígito verificador, p. ej. 12.345.678-5."
        : dvRut(m[1]) !== m[2]
          ? "El dígito verificador del RUT no coincide: revisa los números y lo que va después del guion."
          : undefined;
    return { problemas: [problema], normalizada: { rut } };
  },
};

export function validarCuenta(rielId: string, datos: Record<string, string>): ValidacionCuenta {
  if (!Object.hasOwn(VALIDADORES, rielId)) return { ok: false, problemas: ["No conocemos esa forma de cobro."] };
  const campo = (id: string) => (typeof datos?.[id] === "string" ? datos[id] : "");
  const { problemas, normalizada } = VALIDADORES[rielId](campo);
  const reales = problemas.filter((p): p is string => Boolean(p));
  return reales.length ? { ok: false, problemas: reales } : { ok: true, problemas: [], normalizada };
}
