// A one-page PDF that holds a picture. The page is as large as the chart.

import type {Tile} from './raster';

/** The largest side of a page that PDF 1.4 allows, in points. */
const MAX_PAGE = 14400;

/** Text for the document's properties: UTF-16 in hexadecimal. */
const hexText = (text: string) =>
  `<FEFF${Array.from({length: text.length}, (_, i) =>
    text.charCodeAt(i).toString(16).padStart(4, '0'),
  ).join('')}>`;

const n = (value: number) => String(Number(value.toFixed(3)));

/**
 * @param page the chart's size in CSS pixels
 * @param image the size in pixels of the picture the tiles make up
 */
export function picturePdf(
  page: {width: number; height: number},
  image: {width: number; height: number; tiles: readonly Tile[]},
  title: string,
): Uint8Array<ArrayBuffer> {
  // CSS pixels are 1/96 of an inch, points 1/72.
  const unit = Math.min(0.75, MAX_PAGE / Math.max(page.width, page.height));
  const [w, h] = [page.width * unit, page.height * unit];
  const [kx, ky] = [w / image.width, h / image.height];

  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const write = (data: string | Uint8Array) => {
    const bytes = typeof data === 'string' ? encoder.encode(data) : data;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (dict: string, stream?: string | Uint8Array) => {
    offsets.push(length);
    write(`${offsets.length} 0 obj\n${dict}\n`);
    if (stream !== undefined) {
      write('stream\n');
      write(stream);
      write('\nendstream\n');
    }
    write('endobj\n');
  };

  // PDF counts from the bottom left, and an image is a unit square. Tiles
  // overlap: the later one, to the right and below, lies on top.
  const content = image.tiles
    .map(
      (t, i) =>
        `q ${n(t.width * kx)} 0 0 ${n(t.height * ky)} ` +
        `${n(t.x * kx)} ${n(h - (t.y + t.height) * ky)} cm /I${i} Do Q`,
    )
    .join('\n');
  const FIRST_IMAGE = 6;
  const images = image.tiles
    .map((_, i) => `/I${i} ${FIRST_IMAGE + i} 0 R`)
    .join(' ');

  write('%PDF-1.4\n%');
  write(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // "this is binary"
  object('<< /Type /Catalog /Pages 2 0 R >>');
  object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(w)} ${n(h)}] ` +
      `/Resources << /XObject << ${images} >> >> /Contents 4 0 R >>`,
  );
  object(`<< /Length ${content.length} >>`, content);
  object(`<< /Title ${hexText(title)} /Producer (Gedview) >>`);
  for (const t of image.tiles)
    object(
      `<< /Type /XObject /Subtype /Image /Width ${t.width} ` +
        `/Height ${t.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 ` +
        `/Filter /DCTDecode /Length ${t.jpeg.length} >>`,
      t.jpeg,
    );

  const xref = length;
  write(
    `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n` +
      offsets
        .map((at) => `${String(at).padStart(10, '0')} 00000 n \n`)
        .join('') +
      `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R /Info 5 0 R >>\n` +
      `startxref\n${xref}\n%%EOF\n`,
  );

  const file = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    file.set(part, at);
    at += part.length;
  }
  return file;
}
