// Derivación de la "prueba de contraseña" en el navegador (PBKDF2-SHA256, WebCrypto).
// Corre igual en navegador, Workers y Node. El servidor nunca recibe la contraseña.

export const KDF_ITERATIONS = 600_000; // recomendación OWASP 2023 para PBKDF2-HMAC-SHA256
export const MIN_PASSWORD_LENGTH = 12;

export function b64uEncode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64uDecode(s: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomSalt(bytes = 16): string {
  return b64uEncode(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function deriveProof(password: string, saltB64u: string, iterations = KDF_ITERATIONS): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: b64uDecode(saltB64u), iterations }, key, 256);
  return b64uEncode(new Uint8Array(bits));
}

export const PROOF_RE = /^[A-Za-z0-9_-]{43}$/;
export const SALT_RE = /^[A-Za-z0-9_-]{22,64}$/;

const COMMON = new Set([
  "password", "contrasena", "123456789012", "qwertyuiopas", "abcdefghijkl", "administrador", "trusttech2026", "trusttechsolutions",
  "cartaqr2026", "cartaqrcartaqr", "restaurant123", "restaurante123", "chile2026chile", "santiago12345", "passwordpassword", "letmein123456",
]);

/** Política: largo mínimo y lista corta de claves obvias. Devuelve el mensaje de error o null. */
export function validatePassword(pw: string, email?: string): string | null {
  if (pw.length < MIN_PASSWORD_LENGTH) return `Usa al menos ${MIN_PASSWORD_LENGTH} caracteres (una frase larga es lo mejor).`;
  if (pw.length > 200) return "La contraseña es demasiado larga (máx. 200 caracteres).";
  const lower = pw.toLowerCase();
  if (COMMON.has(lower.replace(/[^a-z0-9]/g, ""))) return "Esa contraseña es demasiado común.";
  if (new Set(lower).size < 5) return "Usa una contraseña con más variedad de caracteres.";
  const parts = (email?.split("@")[0]?.toLowerCase() ?? "").split(/[^a-z0-9]+/).filter((x) => x.length >= 4);
  if (parts.some((x) => lower.includes(x))) return "No incluyas tu correo en la contraseña.";
  return null;
}
