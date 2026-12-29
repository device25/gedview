// Photos of an exported chart: cropped as on screen, scaled down to what the
// card shows and put inside the picture.

/** Pixels of an exported photo per pixel of the card. */
const PHOTO_SCALE = 3;
/** Photos read at the same time. */
const PARALLEL = 6;

const num = (el: Element, name: string) => Number(el.getAttribute(name));

async function readImage(src: string): Promise<HTMLImageElement> {
  // Read as data first: an image taken straight from another site would lock
  // the canvas. Sites that do not allow it fail here.
  const response = await fetch(src, {credentials: 'omit'});
  if (!response.ok) throw new Error(`${response.status}`);
  const url = URL.createObjectURL(await response.blob());
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The part of the photo its frame shows, as a data: URL. */
async function shownPart(frame: Element, src: string): Promise<string> {
  const image = await readImage(src);
  const [w, h] = [num(frame, 'width'), num(frame, 'height')];
  const crop = frame.getAttribute('viewBox')?.split(' ').map(Number);
  const [x, y, cw, ch] = (crop ?? [
    0,
    0,
    image.naturalWidth,
    image.naturalHeight,
  ]) as [number, number, number, number];
  // "slice": the frame is filled, the rest is cut. A crop is cut around its
  // middle, a whole photo at the bottom only (see photoFrame in renderer.ts).
  const k = Math.max(w / cw, h / ch);
  const [sw, sh] = [w / k, h / k];
  const sx = x + (cw - sw) / 2;
  const sy = crop ? y + (ch - sh) / 2 : y;
  // Not magnified beyond the photo's own pixels.
  const scale = Math.max(1, Math.min(PHOTO_SCALE, 1 / k));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  const f = canvas.width / sw;
  ctx.drawImage(
    image,
    -sx * f,
    -sy * f,
    image.naturalWidth * f,
    image.naturalHeight * f,
  );
  return canvas.toDataURL('image/jpeg', 0.9);
}

/**
 * Replaces every photo with a copy inside the picture. One that cannot be
 * read gives way to the initials under it. Returns how many could not.
 */
export async function embedPhotos(content: Element): Promise<number> {
  const frames = [...content.querySelectorAll('.gv-photo-frame')];
  // A person drawn more than once has the same photo in each place.
  const done = new Map<string, Promise<string>>();
  let missing = 0;
  let next = 0;
  const work = async () => {
    for (let frame = frames[next++]; frame; frame = frames[next++]) {
      const src = frame.querySelector('image')?.getAttribute('href') ?? '';
      const key = `${frame.getAttribute('viewBox') ?? ''} ${src}`;
      let part = done.get(key);
      if (!part) {
        part = shownPart(frame, src);
        done.set(key, part);
      }
      try {
        const data = await part;
        const image = frame.ownerDocument.createElementNS(
          'http://www.w3.org/2000/svg',
          'image',
        );
        image.setAttribute('width', frame.getAttribute('width')!);
        image.setAttribute('height', frame.getAttribute('height')!);
        image.setAttribute('href', data);
        frame.replaceWith(image);
        // It covers the initials, which stood in for it.
        image.closest('.gv-photo')?.querySelector('.gv-initials')?.remove();
      } catch {
        missing++;
        // The frame's parent is the group cut to the card's corners.
        frame.parentElement!.remove();
      }
    }
  };
  await Promise.all(Array.from({length: PARALLEL}, work));
  return missing;
}
