import { describe, expect, it } from "vitest";
import { agruparIp, igualesSeguros, ipDe } from "./peticion";

describe("IP para los cupos", () => {
  it("prefiere lo que pone Vercel sobre lo que manda el cliente", () => {
    const h = new Headers({ "x-forwarded-for": "6.6.6.6, 1.1.1.1", "x-real-ip": "2.2.2.2", "x-vercel-forwarded-for": "3.3.3.3" });
    expect(ipDe(h)).toBe("3.3.3.3");
    expect(ipDe(new Headers({ "x-forwarded-for": "6.6.6.6", "x-real-ip": "2.2.2.2" }))).toBe("2.2.2.2");
    expect(ipDe(new Headers({ "x-forwarded-for": "6.6.6.6, 1.1.1.1" }))).toBe("6.6.6.6");
    expect(ipDe(new Headers())).toBe("local");
  });

  it("agrupa IPv6 por /64 y deja IPv4 igual", () => {
    expect(agruparIp("2001:db8:abcd:12:1:2:3:4")).toBe("2001:db8:abcd:12::/64");
    expect(agruparIp("2001:db8:abcd:12::99")).toBe("2001:db8:abcd:12::/64");
    expect(agruparIp("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(agruparIp("::ffff:10.0.0.1")).toBe("10.0.0.1");
    expect(agruparIp("10.0.0.1")).toBe("10.0.0.1");
  });

  it("compara secretos sin importar el largo", () => {
    expect(igualesSeguros("Bearer abc", "Bearer abc")).toBe(true);
    expect(igualesSeguros("Bearer ab", "Bearer abc")).toBe(false);
    expect(igualesSeguros("", "x")).toBe(false);
  });
});
