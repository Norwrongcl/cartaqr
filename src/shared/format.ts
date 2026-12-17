import { TIMEZONE } from "./constants";

const clp = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
const int = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 0 });

export function formatCLP(amount: number | null | undefined): string {
  if (amount == null) return "—";
  return clp.format(amount);
}

export function formatInt(n: number | null | undefined): string {
  return n == null ? "—" : int.format(n);
}

/** Convierte texto como "$1.500.000" o "1500000" a entero CLP. Devuelve null si es inválido. */
export function parseCLP(input: string | number | null | undefined): number | null {
  if (input == null) return null;
  if (typeof input === "number") return Number.isSafeInteger(input) && input >= 0 ? input : null;
  const cleaned = input.replace(/\s|\$|CLP/gi, "").replace(/\./g, "");
  if (cleaned === "") return null;
  // Se rechazan decimales: los montos son enteros en CLP.
  if (!/^\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isSafeInteger(n) ? n : null;
}

const dateFmt = new Intl.DateTimeFormat("es-CL", { timeZone: TIMEZONE, day: "2-digit", month: "short", year: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("es-CL", {
  timeZone: TIMEZONE, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});
const partsFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  // Fechas "YYYY-MM-DD" son fechas locales (sin hora): mostrarlas tal cual.
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" }).format(
      new Date(Date.UTC(y, m - 1, d)),
    );
  }
  return dateFmt.format(new Date(iso));
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return dateTimeFmt.format(new Date(iso));
}

function zonedParts(date: Date) {
  const p = Object.fromEntries(partsFmt.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second };
}

/** Fecha local (America/Santiago) "YYYY-MM-DD" para un instante. */
export function localDateString(date: Date = new Date()): string {
  const { y, m, d } = zonedParts(date);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Offset (minutos) de America/Santiago respecto a UTC en un instante dado. */
function tzOffsetMinutes(date: Date): number {
  const { y, m, d, h, min, s } = zonedParts(date);
  const asUTC = Date.UTC(y, m - 1, d, h, min, s);
  return Math.round((asUTC - date.getTime()) / 60000);
}

/** Convierte fecha+hora local de Santiago a ISO UTC. hhmm por defecto 09:00. */
export function santiagoToUTC(dateStr: string, time = "09:00"): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let off = tzOffsetMinutes(new Date(guess));
  let ts = guess - off * 60000;
  const off2 = tzOffsetMinutes(new Date(ts));
  if (off2 !== off) ts = guess - off2 * 60000;
  return new Date(ts).toISOString();
}

/** Inicio del día local (Santiago) en UTC ISO. */
export function startOfLocalDayUTC(dateStr: string): string {
  return santiagoToUTC(dateStr, "00:00");
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Suma meses a AAAA-MM-DD; si el día no existe en el mes destino, usa el último día (31 ene + 1 → 28/29 feb). */
export function addMonthsToDateString(dateStr: string, months: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

/** Hora local "HH:MM" de un ISO UTC. */
export function localTimeString(iso: string): string {
  const { h, min } = zonedParts(new Date(iso));
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

export function relativeDays(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return "";
  const target = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : localDateString(new Date(iso));
  const today = localDateString(now);
  const diff = Math.round((Date.UTC(+target.slice(0, 4), +target.slice(5, 7) - 1, +target.slice(8, 10)) -
    Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10))) / 86400000);
  if (diff === 0) return "hoy";
  if (diff === 1) return "mañana";
  if (diff === -1) return "ayer";
  return diff > 0 ? `en ${diff} días` : `hace ${-diff} días`;
}

export function fullName(c: { first_name?: string | null; last_name?: string | null; email?: string | null }): string {
  const n = `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim();
  return n || c.email || "(sin nombre)";
}

export function initials(name: string): string {
  const parts = name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}
