/** A hidden document of our own, to style or print something apart from the
 *  page. (`srcdoc` and its load event: Firefox replaces the document of an
 *  empty frame after it was created.) */
export async function hiddenFrame(css: string): Promise<{
  frame: HTMLIFrameElement;
  doc: Document;
}> {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  // Not display: none, which leaves a frame without styles and unprintable.
  frame.style.cssText =
    'position:fixed;left:-10000px;top:0;width:1000px;height:700px;border:0';
  const loaded = new Promise((resolve) =>
    frame.addEventListener('load', resolve, {once: true}),
  );
  frame.srcdoc =
    '<!doctype html><html data-theme="light"><head></head><body></body></html>';
  document.body.append(frame);
  await loaded;
  const doc = frame.contentDocument!;
  const style = doc.createElement('style');
  style.textContent = css;
  doc.head.append(style);
  return {frame, doc};
}
