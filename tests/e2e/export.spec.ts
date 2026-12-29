import {readFile} from 'node:fs/promises';
import {expect, test, type Page} from '@playwright/test';
import {expectNoAxeViolations, openDemo, trackExternal} from './helpers';

const panel = (page: Page) => page.getByRole('dialog', {name: 'Экспорт'});

async function openPanel(page: Page) {
  await page.getByRole('button', {name: 'Экспорт', exact: true}).click();
  await expect(panel(page)).toBeVisible();
}

async function save(page: Page, format: string) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    panel(page).getByRole('button', {name: format, exact: true}).click(),
  ]);
  const name = download.suggestedFilename();
  await expect(panel(page).getByRole('status')).toContainText(
    `Сохранено: ${name}`,
  );
  return {name, data: await readFile(await download.path())};
}

/** Opens an SVG by itself and returns what is drawn, per text. */
async function openSvg(page: Page, svg: string) {
  const alone = await page.context().newPage();
  await alone.route('https://alone.example.test/', (route) =>
    route.fulfill({contentType: 'image/svg+xml', body: svg}),
  );
  await alone.goto('https://alone.example.test/');
  return alone;
}

test('SVG: the whole chart, readable without the app', async ({page}) => {
  const external = trackExternal(page);
  await openDemo(page);
  // Zoomed far out the names are hidden on screen, but not in the file.
  const out = page.getByRole('button', {name: 'Отдалить'});
  for (let i = 0; i < 12; i++) await out.click();
  await expect(page.locator('.gv-svg')).toHaveClass(/gv-far/);
  const people = await page.locator('.gv-svg .gv-photo').count();
  await openPanel(page);
  const {name, data} = await save(page, 'SVG');
  expect(name).toMatch(/^Соколовы — .*Соколов\.svg$/);

  const svg = data.toString('utf8');
  expect(svg).not.toMatch(/var\(|class=|href="(?!data:)|url\((?!#|data:)/);
  expect(svg).toContain('@font-face');
  const alone = await openSvg(page, svg);
  const initials = alone.locator('text[font-size="48px"]');
  await expect(initials).toHaveCount(people);
  await expect(
    alone.locator('text').filter({hasText: 'Соколов'}).first(),
  ).toHaveAttribute('font-family', /Onest/);
  // Nothing sticks out of the picture.
  const spill = await alone.evaluate(() => {
    const root = document.documentElement as unknown as SVGSVGElement;
    const {width, height} = root.viewBox.baseVal;
    return [...root.querySelectorAll('rect, text, path')]
      .filter((el) => !el.closest('clipPath'))
      .map((el) => el.getBoundingClientRect())
      .filter(
        (r) =>
          r.left < -1 ||
          r.top < -1 ||
          r.right > width + 1 ||
          r.bottom > height + 1,
      ).length;
  });
  expect(spill).toBe(0);
  expect(external).toEqual([]);
});

test('PNG and PDF: the picture at double size, light in the dark theme', async ({
  page,
}) => {
  await page.emulateMedia({colorScheme: 'dark'});
  await openDemo(page);
  await openPanel(page);
  const {data: png} = await save(page, 'PNG');
  const svg = (await save(page, 'SVG')).data.toString('utf8');
  const width = Number(/<svg[^>]* width="(\d+)"/.exec(svg)![1]);
  const height = Number(/<svg[^>]* height="(\d+)"/.exec(svg)![1]);
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect(png.readUInt32BE(16)).toBe(2 * width);
  expect(png.readUInt32BE(20)).toBe(2 * height);
  const corner = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    return [...ctx.getImageData(2, 2, 1, 1).data];
  }, png.toString('base64'));
  expect(corner).toEqual([242, 241, 238, 255]);

  const {name, data: pdf} = await save(page, 'PDF');
  expect(name).toMatch(/\.pdf$/);
  expect(pdf.subarray(0, 8).toString()).toBe('%PDF-1.4');
  expect(pdf.toString('latin1')).toContain(
    `/MediaBox [0 0 ${width * 0.75} ${height * 0.75}]`,
  );
});

/** The share of dark pixels in a part of a PNG: whether there is text. */
const darkness = (page: Page, png: Buffer, at: number[]) =>
  page.evaluate(
    async ([base64, [x, y, w, h]]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const {data} = ctx.getImageData(x!, y!, w!, h!);
      let dark = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i]! < 90) dark++;
      return dark / (data.length / 4);
    },
    [png.toString('base64'), at] as const,
  );

test('the very first PNG has the names', async ({page}) => {
  await openDemo(page);
  await openPanel(page);
  // Nothing was exported before: fonts and images are not in any cache.
  const {data: png} = await save(page, 'PNG');
  const svg = (await save(page, 'SVG')).data.toString('utf8');
  const alone = await openSvg(page, svg);
  const names = await alone
    .locator('text[font-size="15px"]')
    .evaluateAll((all) =>
      all.map((el) => {
        const r = el.getBoundingClientRect();
        return [r.x, r.y, r.width, r.height].map((v) => Math.round(2 * v));
      }),
    );
  expect(names.length).toBeGreaterThan(5);
  for (const at of names)
    expect(await darkness(page, png, at), String(at)).toBeGreaterThan(0.05);
});

test('printing opens the dialog for the chart alone', async ({page}) => {
  await page.addInitScript(() => {
    window.print = () => {
      const top = window.top as unknown as {printed: string};
      top.printed = `${document.title}|${document.body.children.length}|${document.body.firstElementChild?.tagName}`;
    };
  });
  await openDemo(page);
  await openPanel(page);
  await panel(page).getByRole('button', {name: 'Печать'}).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as {printed: string}).printed),
    )
    .toMatch(/^Соколовы — .*\|1\|svg$/);
});

test('photos are inside the file; one that cannot be read is reported', async ({
  page,
}) => {
  // 4×4, blue.
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGNgYPiPhIjiAACOsw/xs6MvMwAAAABJRU5ErkJggg==',
    'base64',
  );
  await page.route('https://images.example.test/open.png', (route) =>
    route.fulfill({contentType: 'image/png', body: PNG}),
  );
  // Shown on the page, but not to be read by it. (Playwright adds the CORS
  // header to its answers, so the browser's refusal is acted out.)
  await page.route('https://images.example.test/closed.png', (route) =>
    route.request().resourceType() === 'fetch'
      ? route.abort()
      : route.fulfill({contentType: 'image/png', body: PNG}),
  );
  await page.addInitScript(() =>
    localStorage.setItem(
      'gedview.settings',
      JSON.stringify({loadRemoteMedia: true}),
    ),
  );
  const person = (n: number, name: string, file: string) => [
    `0 @I${n}@ INDI`,
    `1 NAME ${name} /Тестов/`,
    '1 FAMS @F1@',
    `1 OBJE @O${n}@`,
    `0 @O${n}@ OBJE`,
    `1 FILE https://images.example.test/${file}.png`,
    '2 FORM image/png',
  ];
  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: 'photos.ged',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        [
          '0 HEAD',
          '1 GEDC',
          '2 VERS 7.0',
          ...person(1, 'Анна', 'open'),
          ...person(2, 'Пётр', 'closed'),
          '0 @F1@ FAM',
          '1 HUSB @I2@',
          '1 WIFE @I1@',
          '0 TRLR',
          '',
        ].join('\n'),
      ),
    });
  await expect(page.locator('.gv-photo-frame')).toHaveCount(2);
  await openPanel(page);
  // The very first picture has the photo already: blue all over.
  const {data: png} = await save(page, 'PNG');
  const blue = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const {data} = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let n = 0;
    for (let i = 0; i < data.length; i += 4)
      if (data[i]! < 60 && data[i + 1]! < 60 && data[i + 2]! > 200) n++;
    return n;
  }, png.toString('base64'));
  expect(blue).toBeGreaterThan(30_000);
  const {data} = await save(page, 'SVG');
  const svg = data.toString('utf8');
  expect(svg.match(/href="data:image\/jpeg/g)).toHaveLength(1);
  expect(svg).not.toContain('images.example.test');
  await expect(panel(page).getByRole('status')).toContainText(
    '1 фото не вошло',
  );
});

test('outside «Схема» the panel says where to go', async ({page}) => {
  await openDemo(page);
  await page.getByRole('button', {name: 'Сводка', exact: true}).click();
  await openPanel(page);
  await expect(
    panel(page).getByRole('button', {name: 'PNG', exact: true}),
  ).toBeDisabled();
  await expect(panel(page)).toContainText('Откройте раздел «Схема»');
  await expectNoAxeViolations(page, {popover: true});
});
