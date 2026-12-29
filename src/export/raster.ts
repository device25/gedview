// The exported picture as pixels.

import {loadFonts, paint} from './shapes';
import type {ChartPicture} from './svg';

/** Pixels per chart unit: sharp on dense screens and on paper. */
const SCALE = 2;
/** What browsers can hold in one canvas; phones hold less (see `draw`). */
const MAX_SIDE = 16384;
const MAX_AREA = 2 ** 27;
/** All pixels of a PDF, over all of its tiles. */
const MAX_PDF_AREA = 400e6;
const TILE = 4096;

export interface Tile {
  /** Place in the whole picture, in its pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  jpeg: Uint8Array<ArrayBuffer>;
}

/** The scale at which a picture is drawn whole into one canvas. */
export function pngScale(width: number, height: number): number {
  return Math.min(
    SCALE,
    MAX_SIDE / Math.max(width, height),
    Math.sqrt(MAX_AREA / (width * height)),
  );
}

export function pdfScale(width: number, height: number): number {
  return Math.min(SCALE, Math.sqrt(MAX_PDF_AREA / (width * height)));
}

const encode = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/** Draws the part of the picture that starts at (x, y). Returns undefined
 *  when the browser cannot hold such a canvas: it then stays empty. */
function draw(
  picture: ChartPicture,
  scale: number,
  {x, y, width, height}: Omit<Tile, 'jpeg'>,
): HTMLCanvasElement | undefined {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  paint(ctx, picture.shapes, scale, x, y);
  // The picture has a background, so every pixel of it is opaque.
  const [, , , alpha] = ctx.getImageData(width >> 1, height >> 1, 1, 1).data;
  return alpha ? canvas : undefined;
}

/** A PNG of the whole picture, and the scale it came out at. */
export async function toPng(
  picture: ChartPicture,
): Promise<{blob: Blob; scale: number}> {
  await loadFonts(picture.shapes);
  const start = pngScale(picture.width, picture.height);
  for (let scale = start; scale > start / 20; scale /= 1.5) {
    const width = Math.max(1, Math.floor(picture.width * scale));
    const height = Math.max(1, Math.floor(picture.height * scale));
    const canvas = draw(picture, scale, {x: 0, y: 0, width, height});
    const blob = canvas && (await encode(canvas, 'image/png'));
    if (blob) return {blob, scale};
  }
  throw new Error('The picture does not fit into a canvas');
}

/** The picture as JPEG tiles: together they can be larger than a canvas. */
export async function toTiles(
  picture: ChartPicture,
): Promise<{width: number; height: number; tiles: Tile[]}> {
  await loadFonts(picture.shapes);
  const scale = pdfScale(picture.width, picture.height);
  const width = Math.max(1, Math.floor(picture.width * scale));
  const height = Math.max(1, Math.floor(picture.height * scale));
  const tiles: Tile[] = [];
  for (let y = 0; y < height; y += TILE)
    for (let x = 0; x < width; x += TILE) {
      // A pixel over the next tile, or viewers show a hairline between.
      const at = {
        x,
        y,
        width: Math.min(TILE + 1, width - x),
        height: Math.min(TILE + 1, height - y),
      };
      const canvas = draw(picture, scale, at);
      const blob = canvas && (await encode(canvas, 'image/jpeg', 0.92));
      if (!blob) throw new Error('Cannot draw a part of the picture');
      tiles.push({...at, jpeg: new Uint8Array(await blob.arrayBuffer())});
    }
  return {width, height, tiles};
}
