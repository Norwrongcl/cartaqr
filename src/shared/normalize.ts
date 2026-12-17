/** Normaliza un correo para deduplicar: recorta y pasa a minúsculas. */
export function normalizeEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const e = email.trim().toLowerCase();
  return e === "" ? null : e;
}

/**
 * Normaliza un dominio o URL a su host sin "www.", sin puerto, ruta ni punto final.
 * "https://www.Ejemplo.cl/contacto" → "ejemplo.cl"
 */
export function normalizeDomain(input: string | null | undefined): string | null {
  if (!input) return null;
  let s = input.trim().toLowerCase();
  if (s === "") return null;
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  s = s.replace(/^[^@/]*@/, ""); // usuario@ o correo → dominio
  s = s.split(/[/?#]/)[0];
  s = s.replace(/:\d+$/, "").replace(/\.$/, "").replace(/^www\d?\./, "");
  if (!/^[a-z0-9.-]+\.[a-z0-9-]{2,}$/.test(s)) return null;
  return s;
}

/** Normaliza el nombre de una etiqueta para unicidad. */
export function normalizeTag(name: string): string {
  return name.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");
}

export function emailDomain(email: string | null | undefined): string | null {
  const e = normalizeEmail(email);
  if (!e || !e.includes("@")) return null;
  return normalizeDomain(e.split("@")[1]);
}

const FREE_MAIL = new Set(["gmail.com", "hotmail.com", "outlook.com", "yahoo.com", "live.com", "icloud.com", "proton.me", "protonmail.com", "yahoo.es", "hotmail.es"]);
export function isFreeMailDomain(domain: string | null): boolean {
  return !!domain && FREE_MAIL.has(domain);
}
