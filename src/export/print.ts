import {hiddenFrame} from './frame';
import type {ChartPicture} from './svg';

let last: HTMLIFrameElement | undefined;

/** Opens the browser's print dialog with the whole chart on one sheet. */
export async function printPicture(
  picture: ChartPicture,
  title: string,
): Promise<void> {
  last?.remove();
  const turn = picture.width > picture.height ? 'landscape' : 'portrait';
  const {frame, doc} = await hiddenFrame(
    `@page{size:${turn};margin:10mm}` +
      'html,body{margin:0;height:100%;overflow:hidden}' +
      'svg{display:block;width:100%;height:100%}',
  );
  last = frame;
  doc.title = title;
  const parsed = new DOMParser().parseFromString(picture.svg, 'image/svg+xml');
  doc.body.append(doc.importNode(parsed.documentElement, true));
  await Promise.allSettled([...doc.fonts].map((font) => font.load()));
  const view = frame.contentWindow!;
  // Some browsers return from print() before the dialog is closed, so the
  // frame goes away only after it.
  view.addEventListener('afterprint', () => setTimeout(() => frame.remove()));
  view.focus();
  view.print();
}
