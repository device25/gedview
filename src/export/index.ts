import {snapshotChart} from './current';
import {picturePdf} from './pdf';
import {printPicture} from './print';
import {toPng, toTiles} from './raster';
import {chartPicture} from './svg';

export type ExportFormat = 'png' | 'svg' | 'pdf' | 'print';

export interface ExportResult {
  /** The saved file; none for printing. */
  file?: string;
  /** Photos that could not be put into the picture. */
  missingPhotos: number;
  /** A PNG had to be made smaller than the chart on screen at 100%. */
  reduced: boolean;
}

/** A file name every system takes. */
export function fileName(title: string, format: string): string {
  const base = title
    .replace(/[\p{Cc}\p{Cf}\\/:*?"<>|]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+/, '')
    .slice(0, 120)
    .replace(/[\s.]+$/, '');
  return `${base || 'chart'}.${format}`;
}

function save(data: BlobPart, type: string, name: string): void {
  const url = URL.createObjectURL(new Blob([data], {type}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers read the data only after the click was handled.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Saves or prints the whole chart on screen, whatever part is in view. */
export async function exportChart(
  format: ExportFormat,
  title: string,
): Promise<ExportResult> {
  const picture = await chartPicture(await snapshotChart(), title);
  const {missingPhotos} = picture;
  if (format === 'print') {
    await printPicture(picture, title);
    return {missingPhotos, reduced: false};
  }
  const file = fileName(title, format);
  let reduced = false;
  if (format === 'svg') {
    save(picture.svg, 'image/svg+xml', file);
  } else if (format === 'png') {
    const png = await toPng(picture);
    reduced = png.scale < 1;
    save(png.blob, 'image/png', file);
  } else {
    const image = await toTiles(picture);
    save(picturePdf(picture, image, title), 'application/pdf', file);
  }
  return {file, missingPhotos, reduced};
}
