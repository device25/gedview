import {describe, expect, it} from 'vitest';
import {fileName} from '.';
import {inUnicodeRange} from './fonts';
import {picturePdf} from './pdf';
import {pdfScale, pngScale} from './raster';

describe('fileName', () => {
  it('keeps a title with a person in Russian', () => {
    expect(fileName('sokolovy — Иван Соколов', 'png')).toBe(
      'sokolovy — Иван Соколов.png',
    );
  });

  it('drops what file systems do not take', () => {
    expect(fileName('../a\\b: "c"? <d>|\n*', 'svg')).toBe('a b c d.svg');
    expect(fileName(' .. ', 'pdf')).toBe('chart.pdf');
  });
});

describe('inUnicodeRange', () => {
  const codes = (s: string) => new Set([...s].map((c) => c.codePointAt(0)!));
  it('knows single points, spans and wildcards', () => {
    expect(inUnicodeRange('U+0301, U+0400-045F', codes('Ж'))).toBe(true);
    expect(inUnicodeRange('U+0301, U+0400-045F', codes('Z'))).toBe(false);
    expect(inUnicodeRange('U+4??', codes('Ж'))).toBe(true);
    expect(inUnicodeRange('U+26AD', codes('⚭'))).toBe(true);
    expect(inUnicodeRange('', codes('Z'))).toBe(true);
  });
});

describe('scales', () => {
  it('draw at double size until the canvas is too large', () => {
    expect(pngScale(1000, 800)).toBe(2);
    expect(pngScale(40000, 1000) * 40000).toBeCloseTo(16384);
    const k = pngScale(12000, 12000);
    expect(12000 * k * 12000 * k).toBeCloseTo(2 ** 27);
    expect(pdfScale(40000, 1000)).toBe(2);
  });
});

describe('picturePdf', () => {
  const tile = (x: number, bytes: number[]) => ({
    x,
    y: 0,
    width: 100,
    height: 50,
    jpeg: new Uint8Array(bytes),
  });
  const pdf = (width: number, height: number) =>
    new TextDecoder('latin1').decode(
      picturePdf(
        {width, height},
        {
          width: 200,
          height: 50,
          tiles: [tile(0, [0xff, 0xd8, 1]), tile(100, [0xff, 0xd8, 2])],
        },
        'Ива',
      ),
    );

  it('points at every object from the cross-reference table', () => {
    const text = pdf(400, 100);
    const start = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(start, start + 4)).toBe('xref');
    const offsets = [...text.slice(start).matchAll(/(\d{10}) 00000 n/g)];
    expect(offsets).toHaveLength(7);
    offsets.forEach((m, i) => {
      expect(text.slice(Number(m[1]))).toMatch(new RegExp(`^${i + 1} 0 obj`));
    });
  });

  it('has a page of the size of the chart, tiles side by side', () => {
    const text = pdf(400, 100);
    expect(text).toContain('/MediaBox [0 0 300 75]');
    expect(text).toContain('q 150 0 0 75 0 0 cm /I0 Do Q');
    expect(text).toContain('q 150 0 0 75 150 0 cm /I1 Do Q');
    expect(text).toContain('/Title <FEFF041804320430>');
  });

  it('keeps the page within what PDF allows', () => {
    expect(pdf(40000, 10000)).toContain('/MediaBox [0 0 14400 3600]');
  });
});
