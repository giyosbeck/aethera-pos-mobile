/**
 * Text folding for voice orders: whatever the STT or the keyboard gives (Uzbek Latin with oʻ/gʻ in any apostrophe,
 * tinyasr's Turkish-style ö/ğ/ş/ç, Uzbek or Russian Cyrillic) becomes plain lowercase ASCII words, so the menu and
 * the spoken text meet in one alphabet. Separate from `fold()` in ../menu.ts on purpose: the menu search keeps its
 * own, simpler rule.
 */

const CYRILLIC: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h',
};

const LATIN_EXTRA: Record<string, string> = { ö: 'o', ğ: 'g', ş: 'sh', ç: 'ch', ı: 'i', ü: 'u', â: 'a', ñ: 'n' };

export function normalize(text: string): string {
  const lower = text.toLowerCase();
  const letters = Array.from(lower, (ch) => CYRILLIC[ch] ?? LATIN_EXTRA[ch] ?? ch).join('');
  return letters
    .replace(/[ʻʼ'‘’`´]/g, '')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[^a-z0-9.]+/g, ' ')
    .replace(/(^|\s)\.+|\.+(\s|$)/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export const words = (text: string): string[] => {
  const folded = normalize(text);
  return folded === '' ? [] : folded.split(' ');
};
