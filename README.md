# Llega

**La plata llega, la estafa no.**

Llega es una forma de mandar plata entre países de Latinoamérica pensada para quien vive entre fronteras:
la persona que envía la revisa con un escudo antiestafa antes de soltarla, ve el costo total frente a una remesa
tradicional, y quien recibe —aunque no tenga banco— la reclama con un link y elige cobrarla en su moneda o guardarla en dólares.

Proyecto para el **Hackathon 30X (noviembre 2026), reto Belo «Plata sin fronteras»**.

- Demo: https://llega-nu.vercel.app
- Video: https://llega-nu.vercel.app/pitch.mp4

## La historia

María vive en Colombia y le manda plata a su mamá Carmen, en Venezuela, que no tiene banco.

1. María escribe a quién y cuánto. Si se lo pidieron por mensaje, lo pega.
2. **El escudo** revisa los hechos (¿número nuevo?, ¿monto raro?) y la IA lee el mensaje como dato, nunca como orden.
   Riesgo bajo: pasa sin fricción. Medio: la plata queda retenida hasta que María confirma con su familiar por el número de siempre.
   Alto: «Frenamos este envío», con la razón en una frase y qué hacer.
3. **La ruta**: costo total de Llega (comisión de US$0,01 + diferencial de cambio real de Belo) frente a una remesa tradicional (6–8 %).
4. **La garantía**: la plata viaja a una dirección propia del envío. Carmen recibe un link.
5. **El reclamo**: Carmen verifica su teléfono y elige cobrar por Pago móvil (o el riel de su país) o **guardar en dólares digitales**.
6. Si nadie reclama en 7 días, o era una estafa, la plata vuelve a María.

Ningún agente mueve plata solo: cada envío lo decide la persona; la IA revisa y explica.

## Qué es real y qué es simulado

| Real | Simulado |
|---|---|
| Movimientos en USDC de prueba en Base Sepolia, verificables en el explorador | Identidad del remitente (KYC) |
| Gas pagado por un facilitador x402 público: la persona no necesita cripto | Pago en moneda local (Pago móvil, Bre-B, Pix, SPEI, CVU, Yape) |
| Precios públicos de Belo y su diferencial real | Envío del link por WhatsApp y el código de verificación |
| Gas real por red (Base, Celo, Arbitrum, Optimism, Ethereum) | Personas y conversaciones (todo sintético) |
| Escudo con IA (Vercel AI Gateway) | |

**Escala de la demo:** cada US$1 que ve la persona viaja como US$0,01 de prueba, porque el faucet público entrega 20 USDC cada 2 horas.
El comprobante verificable muestra ese monto.

## Cómo está hecho

Next.js 16 (TypeScript) en Vercel · Postgres (Neon) · viem · zod · vitest.

- `src/lib/cadena` — billeteras custodiales cifradas (AES-256-GCM), autorizaciones EIP-3009 y liquidación por facilitador x402 (v2, esquema `exact`).
- `src/lib/riesgo` — reglas sobre hechos + IA para el texto; 33 casos sintéticos de evaluación.
- `src/lib/rutas` — comparativa de costo total con precios públicos y gas por red.
- `src/lib/rieles` — validadores de cuentas de cobro por país.
- `src/lib/envios`, `src/lib/db` — máquina de estados, libro de doble partida, límites, garantía y devolución.

## Correr en local

```bash
cp .env.example .env.local   # completar llaves
npm install
npm test
npm run dev
```

## Créditos y referencias

Todo el código de este repositorio se escribió durante el hackathon. Estas son las ideas, servicios y librerías en los que se apoya:

- **Belo** — API pública de precios (`api.belo.app/public/price`) y la sesión de preparación del reto.
- **Twin** — stablecoins en moneda local (COLt, MEXt, BRAt, PERt…) que aparecen en los pares de Belo.
- **Ultravioleta DAO** — facilitador x402 público que paga el gas en redes de prueba; la idea de retener el pago hasta que quien paga lo libere viene de su proyecto Execution Market.
- **x402** (x402 Foundation / Coinbase) — especificación de pagos y facilitador de respaldo.
- **Circle** — USDC, EIP-3009 y el faucet de prueba.
- **DolarApi** — tasa oficial del BCV para bolívares (Belo no cotiza VES).
- **Coinbase** — precio público de CELO para estimar gas.
- Inspiración de producto: envíos por link que vuelven si nadie los reclama (Daimo, Peanut), ruteo por costo y rechazo (Hyperswitch), motores de decisión antifraude en tiempo real (Marble).
- **Mandato** — proyecto anterior del mismo autor (reto Blinka, Hackathon 30X octubre 2026), del que viene la experiencia en reglas de pago y explicación de decisiones; no se copió código.
- Librerías: Next.js, React, viem, zod, postgres, PGlite, @vercel/oidc, vitest, Tailwind CSS.
