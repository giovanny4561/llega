import type { SVGProps } from "react";

// Un solo trazo (2 px, puntas redondas) para todos los íconos de Llega.
function Base({ children, ...p }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...p}
    >
      {children}
    </svg>
  );
}

export const IconoFlecha = (p: SVGProps<SVGSVGElement>) => (
  <Base {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Base>
);

export const IconoAtras = (p: SVGProps<SVGSVGElement>) => (
  <Base {...p}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Base>
);

export const IconoCopiar = (p: SVGProps<SVGSVGElement>) => (
  <Base {...p}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V6a2 2 0 0 1 2-2h9" />
  </Base>
);

export const IconoChat = (p: SVGProps<SVGSVGElement>) => (
  <Base {...p}>
    <path d="M4 19.5 5.4 15A7.5 7.5 0 1 1 9 18.6Z" />
  </Base>
);

export const IconoCheck = (p: SVGProps<SVGSVGElement>) => (
  <Base {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Base>
);

export const IconoExterno = (p: SVGProps<SVGSVGElement>) => (
  <Base {...p}>
    <path d="M14 5h5v5M19 5l-8 8M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4" />
  </Base>
);

export const IconoAlerta = (p: SVGProps<SVGSVGElement>) => (
  <Base {...p}>
    <path d="M12 4 2.8 19.5h18.4Z" />
    <path d="M12 10v4M12 17h.01" />
  </Base>
);

/** Marca de ruta: sale de un punto hueco y llega a uno lleno. */
export const IconoRuta = (p: SVGProps<SVGSVGElement>) => (
  <svg width="28" height="16" viewBox="0 0 28 16" aria-hidden="true" focusable="false" {...p}>
    <circle cx="4" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="2" />
    <path d="M8 8h11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="0.5 4" />
    <circle cx="23" cy="8" r="4" fill="currentColor" />
  </svg>
);
