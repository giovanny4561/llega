import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeFunctionData, encodeFunctionResult, verifyTypedData, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { cifrar, descifrar } from "./cifrado";
import { armarCuerpo } from "./facilitador";
import { firmarAutorizacion, TIPOS_AUTORIZACION, type DominioToken } from "./firma";
import { ABI_USDC, crearCadena } from "./index";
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

  it("rechaza una etiqueta de autenticación truncada", () => {
    const [iv, tag, datos] = cifrar("secreto", LLAVE).split(".");
    const corta = Buffer.from(tag, "base64").subarray(0, 12).toString("base64");
    expect(() => descifrar([iv, corta, datos].join("."), LLAVE)).toThrow();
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

  it("sin llaves cae en simulado fuera de producción", () => {
    vi.stubEnv("CADENA_MODO", "real");
    vi.stubEnv("TESORERIA_LLAVE", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(crearCadena().modo).toBe("simulado");
  });

  it("en producción, sin llaves lanza salvo CADENA_MODO=simulado explícito", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CADENA_MODO", "");
    vi.stubEnv("TESORERIA_LLAVE", "");
    vi.stubEnv("LLAVE_MAESTRA", "");
    expect(() => crearCadena()).toThrow(/TESORERIA_LLAVE o LLAVE_MAESTRA/);
    vi.stubEnv("CADENA_MODO", "simulado");
    expect(crearCadena().modo).toBe("simulado");
  });

  it("estadoAutorizacion responde según su memoria", async () => {
    vi.stubEnv("CADENA_MODO", "simulado");
    const cadena = crearCadena();
    const destino = cadena.crearBilletera().direccion;
    const r = await cadena.transferir("tesoreria", destino, "1");
    expect(r.desde).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(r.nonce).toMatch(/^0x[0-9a-f]{64}$/);
    expect(await cadena.estadoAutorizacion(r.desde!, r.nonce!)).toBe("usada");
    expect(await cadena.estadoAutorizacion(r.desde!, `0x${"1".repeat(64)}`)).toBe("libre");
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

// ---------- modo real contra una red y un facilitador falsos ----------

type Escenario = {
  settle: () => Response | Promise<Response>;
  authorizationState: () => boolean | Error;
};

function falsearRed(esc: Escenario) {
  const json = (cuerpo: unknown, status = 200) =>
    new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/settle")) return esc.settle();
    if (!u.includes("sepolia.base.org")) throw new TypeError("fetch failed");
    const { id, method, params } = JSON.parse(String(init?.body));
    const ok = (result: unknown) => json({ jsonrpc: "2.0", id, result });
    if (method === "eth_blockNumber") return ok("0x10");
    if (method === "eth_getLogs") {
      return ok([{ address: DOMINIO.verifyingContract, topics: params[0].topics, data: "0x", blockNumber: "0x11", blockHash: `0x${"b".repeat(64)}`, transactionHash: TX_FALSO, transactionIndex: "0x0", logIndex: "0x0", removed: false }]);
    }
    if (method === "eth_call") {
      const { functionName } = decodeFunctionData({ abi: ABI_USDC, data: params[0].data as Hex });
      if (functionName === "authorizationState") {
        const r = esc.authorizationState();
        if (r instanceof Error) return json({ jsonrpc: "2.0", id, error: { code: -32000, message: r.message } });
        return ok(encodeFunctionResult({ abi: ABI_USDC, functionName, result: r }));
      }
      if (functionName === "name") return ok(encodeFunctionResult({ abi: ABI_USDC, functionName, result: "USDC" }));
      if (functionName === "version") return ok(encodeFunctionResult({ abi: ABI_USDC, functionName, result: "2" }));
    }
    return json({ jsonrpc: "2.0", id, error: { code: -32601, message: `no simulado: ${method}` } });
  });
}

const TX_FALSO = `0x${"c".repeat(64)}` as const;
const SIN_SALDO = () =>
  new Response(JSON.stringify({ success: false, errorReason: "insufficient_funds", transaction: "", network: "eip155:84532" }), { status: 200 });
const CAIDO = () => {
  throw new TypeError("fetch failed");
};

describe("modo real con red falsa", () => {
  let cuentaTesoreria: ReturnType<typeof privateKeyToAccount>;

  beforeEach(() => {
    const llave = generatePrivateKey();
    cuentaTesoreria = privateKeyToAccount(llave);
    vi.stubEnv("CADENA_MODO", "real");
    vi.stubEnv("TESORERIA_LLAVE", llave);
    vi.stubEnv("TESORERIA_DIRECCION", "");
    vi.stubEnv("LLAVE_MAESTRA", LLAVE);
    vi.stubEnv("FACILITADOR_URL", "https://facilitador.prueba");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const destino = () => privateKeyToAccount(generatePrivateKey()).address;

  it("un rechazo claro trae desde y nonce, sin incierto", async () => {
    falsearRed({ settle: SIN_SALDO, authorizationState: () => false });
    const r = await crearCadena().transferir("tesoreria", destino(), "0.01");
    expect(r).toMatchObject({ ok: false, modo: "real", desde: cuentaTesoreria.address, error: "No hay saldo suficiente para hacer este movimiento." });
    expect(r.nonce).toMatch(/^0x[0-9a-f]{64}$/);
    expect(r.incierto).toBeUndefined();
  });

  it("si la red falla después de firmar, el resultado es incierto con desde y nonce", async () => {
    falsearRed({ settle: CAIDO, authorizationState: () => new Error("rpc caído") });
    const r = await crearCadena().transferir("tesoreria", destino(), "0.01");
    expect(r).toMatchObject({ ok: false, incierto: true, desde: cuentaTesoreria.address });
    expect(r.nonce).toMatch(/^0x[0-9a-f]{64}$/);
    expect(r.error).not.toMatch(/saldo|balance/i);
  });

  it("si los facilitadores no responden y el nonce sigue libre, también es incierto", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    falsearRed({ settle: CAIDO, authorizationState: () => false });
    const promesa = crearCadena().transferir("tesoreria", destino(), "0.01");
    for (let i = 0; i < 15; i++) await vi.advanceTimersByTimeAsync(2_000);
    const r = await promesa;
    expect(r).toMatchObject({ ok: false, incierto: true, desde: cuentaTesoreria.address });
    expect(r.nonce).toBeDefined();
  });

  it("si el nonce ya se usó, reconcilia y devuelve ok con el hash", async () => {
    falsearRed({ settle: SIN_SALDO, authorizationState: () => true });
    const r = await crearCadena().transferir("tesoreria", destino(), "0.01");
    expect(r).toMatchObject({ ok: true, txHash: TX_FALSO, desde: cuentaTesoreria.address });
    expect(r.nonce).toBeDefined();
  });

  it("estadoAutorizacion lee authorizationState y dice desconocido si la red falla", async () => {
    const nonce = `0x${"2".repeat(64)}` as const;
    falsearRed({ settle: SIN_SALDO, authorizationState: () => true });
    expect(await crearCadena().estadoAutorizacion(cuentaTesoreria.address, nonce)).toBe("usada");
    falsearRed({ settle: SIN_SALDO, authorizationState: () => false });
    expect(await crearCadena().estadoAutorizacion(cuentaTesoreria.address, nonce)).toBe("libre");
    falsearRed({ settle: SIN_SALDO, authorizationState: () => new Error("rpc caído") });
    expect(await crearCadena().estadoAutorizacion(cuentaTesoreria.address, nonce)).toBe("desconocido");
  });
});
