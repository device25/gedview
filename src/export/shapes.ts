// The exported picture as a list of shapes, and their drawing on a canvas.
//
// Not "SVG as an image": browsers report such an image as ready before the
// fonts (Safari: also the photos) inside it are, and names went missing.

interface Style {
  /** From the shape's own coordinates to the picture's. */
  matrix: DOMMatrix2DInit;
  opacity: number;
  fill: string;
}

export type Shape = Style &
  (
    | {
        kind: 'path';
        d: Path2D;
        stroke: string;
        lineWidth: number;
        dash: number[];
        cap: CanvasLineCap;
      }
    | {
        kind: 'text';
        text: string;
        x: number;
        y: number;
        font: string;
        align: CanvasTextAlign;
      }
    | {
        kind: 'image';
        source: HTMLImageElement;
        width: number;
        height: number;
        clip?: Path2D;
      }
  );

const num = (el: Element, name: string) => Number(el.getAttribute(name) ?? 0);

function outline(el: Element): Path2D {
  if (el.tagName === 'path') return new Path2D(el.getAttribute('d') ?? '');
  const path = new Path2D();
  if (el.tagName === 'circle')
    path.arc(num(el, 'cx'), num(el, 'cy'), num(el, 'r'), 0, 2 * Math.PI);
  else
    path.roundRect(
      num(el, 'x'),
      num(el, 'y'),
      num(el, 'width'),
      num(el, 'height'),
      num(el, 'rx'),
    );
  return path;
}

async function photo(el: Element) {
  const source = new Image();
  source.src = el.getAttribute('href')!;
  await source.decode();
  const id = /url\(["']?#(.*?)["']?\)/.exec(
    el.parentElement?.getAttribute('clip-path') ?? '',
  )?.[1];
  const clip = id && el.ownerDocument.getElementById(id)?.firstElementChild;
  return {
    kind: 'image' as const,
    source,
    width: num(el, 'width'),
    height: num(el, 'height'),
    clip: clip ? outline(clip) : undefined,
  };
}

/** The shapes of an SVG whose styles are written as attributes, in the order
 *  they are painted. The SVG must be laid out in a document. */
export function readShapes(svg: SVGSVGElement): Promise<Shape[]> {
  const all = [
    ...svg.querySelectorAll<SVGGraphicsElement>(
      'path, rect, circle, text, image',
    ),
  ].filter((el) => !el.closest('clipPath'));
  return Promise.all(
    all.map(async (el): Promise<Shape> => {
      const {a, b, c, d, e, f} = el.getCTM()!;
      let opacity = 1;
      for (let up: Element | null = el; up && up !== svg; up = up.parentElement)
        opacity *= Number(up.getAttribute('opacity') ?? 1);
      const style = {
        matrix: {a, b, c, d, e, f},
        opacity,
        fill: el.getAttribute('fill') ?? 'none',
      };
      if (el.tagName === 'image') return {...style, ...(await photo(el))};
      if (el.tagName === 'text') {
        const get = (name: string) => el.getAttribute(name) ?? '';
        return {
          ...style,
          kind: 'text',
          // As SVG does; no-break spaces stay.
          text: el.textContent
            .replace(/[ \t\r\n]+/g, ' ')
            .replace(/^ | $/g, ''),
          x: num(el, 'x'),
          y: num(el, 'y'),
          font: `${get('font-weight')} ${get('font-size')} ${get('font-family')}`,
          align: get('text-anchor') === 'middle' ? 'center' : 'left',
        };
      }
      return {
        ...style,
        kind: 'path',
        d: outline(el),
        stroke: el.getAttribute('stroke') ?? 'none',
        lineWidth: parseFloat(el.getAttribute('stroke-width') ?? '1'),
        dash: (el.getAttribute('stroke-dasharray') ?? '')
          .split(/[\s,]+/)
          .filter(Boolean)
          .map(parseFloat),
        cap: (el.getAttribute('stroke-linecap') ?? 'butt') as CanvasLineCap,
      };
    }),
  );
}

/** Loads what the page's web font needs for all of the texts. */
export async function loadFonts(shapes: readonly Shape[]): Promise<void> {
  const texts = new Map<string, string>();
  for (const s of shapes)
    if (s.kind === 'text')
      texts.set(s.font, (texts.get(s.font) ?? '') + s.text);
  await Promise.allSettled(
    [...texts].map(([font, text]) => document.fonts.load(font, text)),
  );
}

/** Draws the shapes at `scale`, with (x, y) of the scaled picture at the
 *  canvas's corner. */
export function paint(
  ctx: CanvasRenderingContext2D,
  shapes: readonly Shape[],
  scale: number,
  x: number,
  y: number,
): void {
  ctx.imageSmoothingQuality = 'high';
  ctx.miterLimit = 4; // the default of SVG
  for (const s of shapes) {
    ctx.setTransform(scale, 0, 0, scale, -x, -y);
    const m = s.matrix;
    ctx.transform(m.a!, m.b!, m.c!, m.d!, m.e!, m.f!);
    ctx.globalAlpha = s.opacity;
    if (s.kind === 'image') {
      ctx.save();
      if (s.clip) ctx.clip(s.clip);
      ctx.drawImage(s.source, 0, 0, s.width, s.height);
      ctx.restore();
      continue;
    }
    ctx.fillStyle = s.fill;
    if (s.kind === 'text') {
      ctx.font = s.font;
      ctx.textAlign = s.align;
      ctx.fillText(s.text, s.x, s.y);
      continue;
    }
    if (s.fill !== 'none') ctx.fill(s.d);
    if (s.stroke !== 'none') {
      ctx.strokeStyle = s.stroke;
      ctx.lineWidth = s.lineWidth;
      ctx.lineCap = s.cap;
      ctx.setLineDash(s.dash);
      ctx.stroke(s.d);
    }
  }
}
