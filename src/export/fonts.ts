// The page's web font as @font-face rules with the font files inside, so that
// an exported picture looks the same without the page.

/** Whether a CSS `unicode-range` has any of these code points. */
export function inUnicodeRange(
  range: string,
  codes: ReadonlySet<number>,
): boolean {
  if (!range.trim()) return true;
  const spans = range.split(',').map((part) => {
    const [from = '', to] = part.trim().replace(/^u\+/i, '').split('-');
    return [
      parseInt(from.replace(/\?/g, '0'), 16),
      parseInt((to ?? from).replace(/\?/g, 'f'), 16),
    ] as const;
  });
  for (const code of codes)
    if (spans.some(([from, to]) => code >= from && code <= to)) return true;
  return false;
}

export function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

const FAMILY = 'Onest';

/** The rules for the text and the weights used. A font file that cannot be
 *  read is left out: the text then shows in the system font. */
export async function embeddedFonts(
  text: string,
  weights: ReadonlySet<string>,
): Promise<string> {
  const codes = new Set([...text].map((c) => c.codePointAt(0)!));
  const faces: Array<Promise<string>> = [];
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // a style sheet of a browser extension
    }
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const get = (name: string) => rule.style.getPropertyValue(name).trim();
      const weight = get('font-weight');
      const range = get('unicode-range');
      if (get('font-family').replace(/["']/g, '') !== FAMILY) continue;
      if (!weights.has(weight) || !inUnicodeRange(range, codes)) continue;
      const url = /url\((["']?)(.*?)\1\)/.exec(get('src'))?.[2];
      if (!url) continue;
      faces.push(
        fetch(new URL(url, sheet.href ?? document.baseURI))
          .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(url))))
          .then(toDataUrl)
          .then(
            (data) =>
              `@font-face{font-family:${FAMILY};font-weight:${weight};` +
              `src:url(${data}) format("woff2");` +
              `${range ? `unicode-range:${range}` : ''}}`,
          )
          .catch(() => ''),
      );
    }
  }
  return (await Promise.all(faces)).join('');
}
