import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyTypedData } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { cifrar, descifrar } from "./cifrado";
import { armarCuerpo } from "./facilitador";
import { firmarAutorizacion, TIPOS_AUTORIZACION, type DominioToken } from "./firma";
import { crearCadena } from "./index";
import { aUnidades, deUnidades } from "./montos";

const LLAVE = randomBytes(32).toString("hex");
const DOMINIO: DominioToken = {
  name: "USDC",
  version: "2",
  chainId: 84532,
  verifyingContract: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
};

describe("cifrado", () => {
  it("ida y vuelta con formato iv.tag.datos", () => {
    const llavePrivada = generatePrivateKey();
    const c = cifrar(llavePrivada, LLAVE);
    expect(c.split(".")).toHaveLength(3);
    expect(c).not.toContain(llavePrivada.slice(2));
    expect(descifrar(c, LLAVE)).toBe(llavePrivada);
  });

  it("falla con otra llave o con datos alterados", () => {
    const c = cifrar("secreto", LLAVE);
    expect(() => descifrar(c, randomBytes(32).toString("hex"))).toThrow();
    const [iv, tag, datos] = c.split(".");
    const alterado = Buffer.from(datos, "base64");
    alterado[0] ^= 1;
    expect(() => descifrar([iv, tag, alterado.toString("base64")].join("."), LLAVE)).toThrow();
  });

  it("rechaza una llave maestra que no es de 32 bytes", () => {
    expect(() => cifrar("x", "abcd")).toThrow(/32 bytes/);
  });
});

describe("montos", () => {
  it("convierte a 6 decimales de USDC", () => {
    expect(aUnidades("0.01")).toBe(BigInt(10_000));
    expect(aUnidades("1")).toBe(BigInt(1_000_000));
    expect(aUnidades("12.5")).toBe(BigInt(12_500_000));
    expect(aUnidades("0.000001")).toBe(BigInt(1));
    expect(aUnidades("3.123456")).toBe(BigInt(3_123_456));
  });

  it("rechaza montos inválidos, con más de 6 decimales o ≤ 0", () => {
    for (const m of ["0", "0.00", "-1", "1.1234567", "abc", "1,5", "", ".5", "1e3"]) {
      expect(() => aUnidades(m), m).toThrow();
    }
  });

  it("vuelve a decimal", () => {
    expect(deUnidades(BigInt(10_000))).toBe("0.01");
    expect(deUnidades(BigInt(20_000_000))).toBe("20");
    expect(deUnidades(BigInt(0))).toBe("0");
  });
});

describe("firma EIP-3009", () => {
  it("se verifica contra la dirección firmante", async () => {
    const cuenta = privateKeyToAccount(generatePrivateKey());
    const destino = privateKeyToAccount(generatePrivateKey()).address;
    const ahora = 1_800_000_000;
    const { autorizacion, firma } = await firmarAutorizacion(cuenta, DOMINIO, destino, BigInt(10_000), 300, ahora);
    expect(autorizacion.nonce).toMatch(/^0x[0-9a-f]{64}$/);
    expect(autorizacion.validBefore).toBe(BigInt(ahora + 300));
    const datos = { domain: DOMINIO, types: TIPOS_AUTORIZACION, primaryType: "TransferWithAuthorization", message: autorizacion, signature: firma } as const;
    expect(await verifyTypedData({ address: cuenta.address, ...datos })).toBe(true);
    expect(await verifyTypedData({ address: destino, ...datos })).toBe(false);
  });

  it("cada firma lleva un nonce distinto", async () => {
    const cuenta = privateKeyToAccount(generatePrivateKey());
    const a = await firmarAutorizacion(cuenta, DOMINIO, cuenta.address, BigInt(1), 300);
    const b = await firmarAutorizacion(cuenta, DOMINIO, cuenta.address, BigInt(1), 300);
    expect(a.autorizacion.nonce).not.toBe(b.autorizacion.nonce);
  });

  it("arma el cuerpo x402 v2 con valores en texto", async () => {
    const cuenta = privateKeyToAccount(generatePrivateKey());
    const { autorizacion, firma } = await firmarAutorizacion(cuenta, DOMINIO, cuenta.address, BigInt(10_000), 300);
    const cuerpo = armarCuerpo(autorizacion, firma, DOMINIO, 300);
    expect(cuerpo.paymentRequirements).toEqual(cuerpo.paymentPayload.accepted);
    expect(cuerpo.paymentRequirements).toMatchObject({ scheme: "exact", network: "eip155:84532", amount: "10000", extra: { name: "USDC", version: "2" } });
    expect(cuerpo.paymentPayload.payload.authorization.value).toBe("10000");
    expect(() => JSON.stringify(cuerpo)).not.toThrow();
  });
});

describe("modo simulado", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("mueve saldos en memoria con hashes falsos y sin enlace", async () => {
    vi.stubEnv("CADENA_MODO", "simulado");
    vi.stubEnv("LLAVE_MAESTRA", LLAVE);
    const cadena = crearCadena();
    expect(cadena.modo).toBe("simulado");
    const maria = cadena.crearBilletera();
    expect(descifrar(maria.llaveCifrada, LLAVE)).toMatch(/^0x[0-9a-f]{64}$/);
    const carmen = cadena.crearBilletera().direccion;

    const carga = await cadena.transferir("tesoreria", maria.direccion, "5.25");
    expect(carga).toMatchObject({ ok: true, modo: "simulado", red: "base-sepolia" });
    expect(carga.txHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(carga.enlace).toBeUndefined();
    expect(await cadena.saldoUsd(maria.direccion)).toBe("5.25");

    const envio = await cadena.transferir(maria, carmen, "0.000001");
    expect(envio.ok).toBe(true);
    expect(envio.txHash).not.toBe(carga.txHash);
    expect(await cadena.saldoUsd(carmen)).toBe("0.000001");

    const sinSaldo = await cadena.transferir(maria, carmen, "6");
    expect(sinSaldo).toMatchObject({ ok: false, error: "No hay saldo suficiente para hacer este movimiento." });
    expect(await cadena.transferir(maria, carmen, "0")).toMatchObject({ ok: false });
    expect(await cadena.transferir(maria, "0x123" as `0x${string}`, "1")).toMatchObject({ ok: false });
    expect(typeof envio.ms).toBe("number");
  });

  it("sin llaves cae en simulado", () => {
    vi.stubEnv("CADENA_MODO", "real");
    vi.stubEnv("TESORERIA_LLAVE", "");
    expect(crearCadena().modo).toBe("simulado");
  });

  it("los enlaces apuntan a BaseScan de Sepolia", () => {
    vi.stubEnv("CADENA_MODO", "simulado");
    const c = crearCadena();
    expect(c.enlaceTx(`0x${"a".repeat(64)}`)).toBe(`https://sepolia.basescan.org/tx/0x${"a".repeat(64)}`);
    expect(c.enlaceDireccion("0x346cEe3472C72bB33cE9C35f750C414fc8124529")).toBe(
      "https://sepolia.basescan.org/address/0x346cEe3472C72bB33cE9C35f750C414fc8124529",
    );
  });
});
