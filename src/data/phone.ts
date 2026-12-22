/**
 * A staff phone number as the kassa stores it (contract «Phone + PIN sign-in»): digits only, the last 9 (the Uzbek
 * number without +998). Digits may be split by spaces, `+`, `-`, `(`, `)`, `.`; any other character, fewer than 9
 * digits or more than 15 → null (the kassa would answer 400).
 */
export function normalizePhone(raw: string): string | null {
  const text = raw.trim();
  if (!/^[\d\s+\-().]*$/.test(text)) return null;
  const digits = text.replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) return null;
  return digits.slice(-9);
}
