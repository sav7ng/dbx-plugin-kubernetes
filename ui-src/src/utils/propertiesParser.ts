/**
 * Parses .properties / .ini text into a flat key-value map.
 * Ignores blank lines, `#` / `;` comments, and `[section]` headers.
 */
export function parsePropertiesText(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!raw) return result;
  for (const line of raw.replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';') || trimmed.startsWith('[')) {
      continue;
    }
    const eqIdx = trimmed.indexOf('=');
    const colonIdx = trimmed.indexOf(':');
    let sepIdx = -1;
    if (eqIdx > 0 && colonIdx > 0) sepIdx = Math.min(eqIdx, colonIdx);
    else if (eqIdx > 0) sepIdx = eqIdx;
    else if (colonIdx > 0) sepIdx = colonIdx;
    if (sepIdx <= 0) continue;

    const key = trimmed.slice(0, sepIdx).trim();
    let val = trimmed.slice(sepIdx + 1).trim();
    if (
      val.length >= 2 &&
      ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))
    ) {
      val = val.slice(1, -1);
    }
    if (key) {
      result[key] = val;
    }
  }
  return result;
}
