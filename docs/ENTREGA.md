# Entrega en HackRadar

- **Nombre del proyecto:** Llega
- **Reto:** Plata sin fronteras (Belo)
- **Repositorio:** https://github.com/giovanny4561/llega
- **Demo:** https://llega-nu.vercel.app
- **Pitch:** https://llega-nu.vercel.app/pitch.mp4

## Descripción (para el formulario)

Llega: la plata llega, la estafa no.

EL PROBLEMA. María vive en Colombia y le manda plata cada mes a su mamá en Venezuela, que no tiene banco. Paga entre 6 y 8 % en una remesa, espera días, y un día le escriben «Mamá, cambié de número, mándame 250 dólares ya». En la sesión del reto, Belo dijo que el fraude en tiempo real «está bastante caliente».

LA SOLUCIÓN. Un solo envío hace tres cosas:
1. Escudo antes de que la plata salga. Reglas sobre hechos (¿número nuevo?, ¿misma persona con otro número?, ¿monto raro?) y una IA que lee el mensaje pegado como dato, nunca como orden. Riesgo bajo: pasa sin fricción. Medio: la plata queda retenida hasta que María confirma con su familiar por el número de siempre. Alto: se frena, con la razón en una frase y qué hacer.
2. Costo total a la vista: comisión de US$0,01 más el diferencial real de cambio, frente a una remesa tradicional. Con precios de la API pública de Belo.
3. Garantía con link: la plata va a una dirección propia del envío. Carmen la reclama con un link, confirma su teléfono y elige cobrar por Pago móvil (o Bre-B, Pix, SPEI, CVU, Yape, cuenta RUT) o guardarla en dólares digitales. Si nadie la reclama, o era una estafa, vuelve a María.

QUÉ ES REAL (viabilidad técnica)
- Cada movimiento es USDC de prueba real en Base Sepolia, verificable en BaseScan desde el comprobante. El gas lo paga un facilitador x402: la persona nunca ve cripto ni paga gas.
- Un movimiento por paso, unos 8 s.
- Transferencias fuera de la transacción de base de datos; un movimiento dudoso se resuelve por su nonce en el contrato de USDC, nunca se vuelve a firmar.
- Libro de doble partida, cobro idempotente y bloqueos contra doble cobro.
- 135 pruebas automáticas.
- Escudo evaluado con 33 casos sintéticos en español latinoamericano: 0 de 20 estafas pasaron como riesgo bajo y 0 de 13 envíos legítimos quedaron frenados. Unos 1,8 s y US$0,0007 por revisión.
- Dos revisiones independientes (dinero y seguridad) antes de entregar, con sus arreglos aplicados.

CÓMO ESTÁ HECHA Y POR QUÉ CUESTA US$0,01
- Next.js 16 + TypeScript en Vercel y Postgres. USDC en Base (Base Sepolia en la demo) con firmas EIP-3009 y un facilitador x402 que paga el gas. Escudo: reglas + GPT-4.1 mini por Vercel AI Gateway. Precios: API pública de Belo y tasa BCV.
- Sin bancos en el medio: mover la plata en Base cuesta ≈ US$0,0009 por movimiento y revisar con IA ≈ US$0,0007. Un envío completo cuesta ≈ US$0,003 y cobramos US$0,01 (margen ~71 %, en vivo en /panel).
- Una remesa tradicional cobra más del 6 % (promedio mundial del Banco Mundial). Entre usuarios de Belo enviar es gratis y el costo está en el cambio. Llega usa esos mismos precios y suma lo que falta: el link para quien no tiene Belo, el escudo antes de enviar y la devolución si nadie cobra.
- Hecho desde cero este fin de semana por un equipo de una persona con agentes de IA en paralelo.

INNOVACIÓN
- IA con intención: no decide sola ni mueve plata. Revisa el contexto que la persona pega, detecta instrucciones escondidas, y sus textos nunca pueden mostrar teléfonos ni links (un estafador no puede colar «llama al…»).
- La garantía devuelve la plata si nadie la reclama, para quien envía a alguien sin banco ni app.
- Honestidad de costos: el ahorro se calcula con el diferencial real, no con «sin comisiones».

PARA BELO (viabilidad de implementación)
- Se enchufa en su flujo de envío: el link de reclamo trae usuarios nuevos, y «guardar en dólares» ataca el problema del pasamanos que mencionó Belo.
- Usa la API pública de precios de Belo y sus stablecoins en moneda local (COLt, MEXt, BRAt…).
- Modelo custodial como el de Belo, con identidad del remitente, límites (500 por envío, 2.000 al mes) y teléfono verificado para reclamar.
- Ningún agente mueve plata solo: cada envío lo decide la persona.

CÓMO PROBARLO
Abre la demo en el celular → «Probar como María» o uno de los tres casos («El envío del mes», «Mamá, cambié de número», «Ganaste un premio») → en el comprobante, «Abrir como Carmen». En /como-funciona está qué es real y qué es simulado, y en /panel las métricas en vivo: ahorro para las familias, plata protegida, economía por envío (margen ~71 %), cada movimiento verificable en BaseScan y «Haz la cuenta»: calculadoras para una familia y para Belo a escala, y el escudo para probar con cualquier mensaje.
Escala de la demo: cada US$1 que ves viaja como US$0,01 de prueba, porque el faucet público da 20 USDC cada 2 horas. En la demo, la plata no reclamada vuelve en 2 horas.

Código escrito durante el hackathon.
