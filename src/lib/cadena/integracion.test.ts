import { describe, expect, it } from "vitest";
import { createPublicClient, getAddress, http } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { armarCuerpo, verificar } from "./facilitador";
import { firmarAutorizacion, type DominioToken } from "./firma";
import { ABI_USDC, aUnidades, crearCadena } from "./index";

// Solo con INTEGRACION=1: toca la red de prueba real y mueve USDC de prueba.
const activa = process.env.INTEGRACION === "1";
if (activa) {
  try {
    process.loadEnvFile?.(".env.local");
  } catch {
    // sin .env.local: se usan las variables ya presentes
  }
}

const TESORERIA = "0x346cEe3472C72bB33cE9C35f750C414fc8124529";
const FACILITADORES = ["https://facilitator.ultravioletadao.xyz", "https://x402.org/facilitator"];

describe.skipIf(!activa)("cadena real (Base Sepolia)", () => {
  const publico = createPublicClient({ chain: baseSepolia, transport: http("https://sepolia.base.org") });

  async function dominio(): Promise<DominioToken> {
    const usdc = getAddress(process.env.USDC_DIRECCION!);
    const [name, version] = await Promise.all([
      publico.readContract({ address: usdc, abi: ABI_USDC, functionName: "name" }),
      publico.readContract({ address: usdc, abi: ABI_USDC, functionName: "version" }),
    ]);
    return { name, version, chainId: baseSepolia.id, verifyingContract: usdc };
  }

  it("lee el saldo de la tesorería", async () => {
    const saldo = await crearCadena().saldoUsd(TESORERIA);
    console.log(`saldo tesorería: ${saldo} USDC`);
    expect(Number(saldo)).toBeGreaterThanOrEqual(0);
  });

  it("el facilitador acepta el formato en /verify", async () => {
    const d = await dominio();
    const tesoreria = privateKeyToAccount(process.env.TESORERIA_LLAVE as `0x${string}`);
    const vacia = privateKeyToAccount(generatePrivateKey());
    for (const url of FACILITADORES) {
      for (const [nombre, cuenta] of [["tesorería", tesoreria], ["billetera vacía", vacia]] as const) {
        const { autorizacion, firma } = await firmarAutorizacion(cuenta, d, vacia.address, aUnidades("0.01"), 300);
        const v = await verificar(url, armarCuerpo(autorizacion, firma, d, 300));
        console.log(`${url} /verify desde ${nombre}: HTTP ${v.status} isValid=${v.isValid} motivo=${v.invalidReason ?? "-"} ${v.invalidMessage ?? ""}`);
        expect(v.status).toBeLessThan(500);
        if (nombre === "billetera vacía") expect(v.isValid).toBe(false);
      }
    }
  }, 60_000);

  it("tesorería → billetera nueva 0,01 y de vuelta", async (ctx) => {
    const cadena = crearCadena();
    expect(cadena.modo).toBe("real");
    if (Number(await cadena.saldoUsd(TESORERIA)) < 0.02) {
      console.log("tesorería con menos de 0,02 USDC: se salta la ida y vuelta");
      return ctx.skip();
    }
    const nueva = cadena.crearBilletera();
    const ida = await cadena.transferir("tesoreria", nueva.direccion, "0.01");
    console.log("ida:", ida);
    expect(ida.ok).toBe(true);
    expect(ida.desde).toBe(getAddress(TESORERIA));
    expect(await cadena.estadoAutorizacion(ida.desde!, ida.nonce!)).toBe("usada");
    expect(await cadena.estadoAutorizacion(ida.desde!, `0x${"0".repeat(63)}1`)).toBe("libre");
    expect(await cadena.saldoUsd(nueva.direccion)).toBe("0.01");

    const vuelta = await cadena.transferir(nueva, TESORERIA, "0.01");
    console.log("vuelta:", vuelta);
    expect(vuelta.ok).toBe(true);
    expect(await cadena.saldoUsd(nueva.direccion)).toBe("0");
    console.log(`billetera nueva: ${cadena.enlaceDireccion(nueva.direccion)}`);
  }, 240_000);
});
