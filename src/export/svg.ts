// The chart as an SVG file that needs nothing else: no style sheet of ours,
// no theme, no web font, no photo from another place.
//
// Always in the light theme: the file is for paper and for other people.

import chartCss from '../chart/chart.css?inline';
import tokensCss from '../styles/tokens.css?inline';
import type {ChartSnapshot} from './current';
import {embeddedFonts} from './fonts';
import {hiddenFrame} from './frame';
import {embedPhotos} from './photos';
import {readShapes, type Shape} from './shapes';

export interface ChartPicture {
  svg: string;
  /** The same for drawing on a canvas. */
  shapes: Shape[];
  width: number;
  height: number;
  /** Photos that could not be put into the picture. */
  missingPhotos: number;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const MARGIN = 32;

/** What only makes sense on screen: the selection and the focus. */
const SCREEN_ONLY = '.gv-ring, .gv-focus, .gv-tie, desc';

const SHAPE = ['fill', 'stroke'];
const STROKE = ['stroke-width', 'stroke-dasharray', 'stroke-linecap'];
const TEXT = ['fill', 'font-family', 'font-size', 'font-weight'];
/** Values that need not be written down. */
const DEFAULTS: Record<string, string> = {
  stroke: 'none',
  'stroke-dasharray': 'none',
  'stroke-linecap': 'butt',
  opacity: '1',
};

/** Characters XML has no way to write; one of them spoils the whole file. */
const NOT_XML = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

/** Turns what the style sheet says about every element into attributes, which
 *  every program that opens SVG understands (unlike var() and classes). */
function writeStyles(content: Element, weights: Set<string>): void {
  const view = content.ownerDocument.defaultView!;
  const all = [content, ...content.querySelectorAll('*')];
  const hidden: Element[] = [];
  // All reads before all writes: a change in between restyles the document.
  const styles = all.map((el) => {
    const css = view.getComputedStyle(el);
    if (css.display === 'none') hidden.push(el);
    const names =
      el.tagName === 'text'
        ? TEXT
        : el.tagName === 'g' || el.tagName === 'image'
          ? []
          : css.stroke === 'none'
            ? SHAPE
            : [...SHAPE, ...STROKE];
    return [...names, 'opacity'].map(
      (name) => [name, css.getPropertyValue(name)] as const,
    );
  });
  all.forEach((el, i) => {
    for (const {name} of [...el.attributes])
      if (/^(class|style|role|tabindex|data-.*|aria-.*)$/.test(name))
        el.removeAttribute(name);
    if (el.closest('clipPath')) return; // only its shape counts
    for (const [name, value] of styles[i]!) {
      if (value && value !== DEFAULTS[name]) el.setAttribute(name, value);
      if (name === 'font-weight') weights.add(value);
    }
  });
  for (const el of hidden) el.remove();
}

export async function chartPicture(
  snapshot: ChartSnapshot,
  title: string,
): Promise<ChartPicture> {
  const width = Math.ceil(snapshot.width + 2 * MARGIN);
  const height = Math.ceil(snapshot.height + 2 * MARGIN);
  const {frame, doc} = await hiddenFrame(tokensCss + chartCss);
  try {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'gv-svg');
    const content = doc.importNode(snapshot.content, true);
    svg.append(content);
    // Out of the frame's document until the photos are in: it would load
    // the originals once more.
    content.querySelectorAll(SCREEN_ONLY).forEach((el) => el.remove());
    const missingPhotos = await embedPhotos(content);
    doc.body.append(svg);
    const page = doc.defaultView!.getComputedStyle(doc.body).backgroundColor;
    const weights = new Set<string>();
    writeStyles(content, weights);

    svg.removeAttribute('class');
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.setAttribute('viewBox', `${-MARGIN} ${-MARGIN} ${width} ${height}`);
    const fonts = await embeddedFonts(content.textContent, weights);
    const add = (name: string, attrs: Record<string, string>, text = '') => {
      const el = doc.createElementNS(SVG_NS, name);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      el.textContent = text;
      svg.insertBefore(el, content);
    };
    add('title', {}, title);
    if (fonts) add('style', {}, fonts);
    add('rect', {
      x: String(-MARGIN),
      y: String(-MARGIN),
      width: String(width),
      height: String(height),
      fill: page,
    });
    return {
      shapes: await readShapes(svg),
      svg: new XMLSerializer().serializeToString(svg).replace(NOT_XML, ''),
      width,
      height,
      missingPhotos,
    };
  } finally {
    frame.remove();
  }
}
