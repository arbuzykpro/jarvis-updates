/** The years the map can go back to. Earlier than this, almost no borders are known. */
export const FIRST_YEAR = -500
export const thisYear = (): number => new Date().getFullYear()
export const clampYear = (year: number): number => Math.max(FIRST_YEAR, Math.min(thisYear(), Math.round(year)))
export const yearText = (year: number): string => year < 0 ? `${-year} BC` : year < 1000 ? `AD ${Math.max(1, year)}` : String(year)
/** Reads "1914", "500 BC" or "AD 800". */
export function readYear(text: string): number | null {
  const m = /^(?:the year )?(?:ad )?(\d{1,4})(?: ?(bce?|ad|ce))?$/i.exec(text.trim())
  if (!m || !Number(m[1])) return null
  const year = /^b/i.test(m[2] ?? '') ? -Number(m[1]) : Number(m[1])
  return year >= FIRST_YEAR && year <= thisYear() ? year : null
}
/** More room for the last five centuries, because most borders changed then. */
const BEND = 0.35, MIDDLE = 1500
export const yearAt = (part: number): number => clampYear(part < BEND ? FIRST_YEAR + part / BEND * (MIDDLE - FIRST_YEAR) : MIDDLE + (part - BEND) / (1 - BEND) * (thisYear() - MIDDLE))
export const partOf = (year: number): number => year < MIDDLE ? (year - FIRST_YEAR) / (MIDDLE - FIRST_YEAR) * BEND : BEND + (year - MIDDLE) / (thisYear() - MIDDLE) * (1 - BEND)
