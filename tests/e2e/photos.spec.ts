import {expect, test, type Page} from '@playwright/test';

// A 4×4 PNG: red top-left pixel, the rest blue.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAGUlEQVR4nGP4z8DAwMDAwMDAwMDAwMBAAQAAP5wC/mEJ1y0AAAAASUVORK5CYII=',
  'base64',
);

/** Remote images are off by default; these tests turn them on first. */
async function allowRemoteImages(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem(
      'gedview.settings',
      JSON.stringify({loadRemoteMedia: true}),
    ),
  );
}

const GED = [
  '0 HEAD',
  '1 GEDC',
  '2 VERS 7.0',
  '0 @I1@ INDI',
  '1 NAME Анна /Тестова/',
  '1 SEX F',
  '1 OBJE @O1@',
  '2 CROP',
  '3 LEFT 1',
  '3 TOP 1',
  '3 WIDTH 2',
  '3 HEIGHT 2',
  '1 FAMS @F1@',
  '0 @I2@ INDI',
  '1 NAME Пётр /Тестов/',
  '1 SEX M',
  '1 OBJE @O2@',
  '1 FAMS @F1@',
  '0 @F1@ FAM',
  '1 HUSB @I2@',
  '1 WIFE @I1@',
  '0 @O1@ OBJE',
  '1 FILE https://images.example.test/anna.png',
  '2 FORM image/png',
  '0 @O2@ OBJE',
  '1 FILE https://images.example.test/missing.png',
  '2 FORM image/png',
  '0 TRLR',
  '',
].join('\n');

test('people with a photo show it on the chart, cropped, or their initials', async ({
  page,
}) => {
  await page.route('https://images.example.test/anna.png', (route) =>
    route.fulfill({contentType: 'image/png', body: PNG}),
  );
  await page.route('https://images.example.test/missing.png', (route) =>
    route.fulfill({status: 404, body: ''}),
  );
  await allowRemoteImages(page);
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({
    name: 'photos.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from(GED),
  });
  const anna = page.locator('.gv-person', {hasText: 'Анна Тестова'});
  const annaPhoto = page.locator('.gv-photo[data-for="I1"]');
  const petrPhoto = page.locator('.gv-photo[data-for="I2"]');
  await expect(annaPhoto.locator('image')).toHaveAttribute(
    'href',
    'https://images.example.test/anna.png',
  );
  // CROP in image pixels becomes the view box of the portrait.
  await expect(annaPhoto.locator('.gv-photo-frame')).toHaveAttribute(
    'viewBox',
    '1 1 2 2',
  );
  // The rounded corners are a clip path on a group around the frame: a CSS clip-path
  // on the frame itself hides a cropped photo in Firefox.
  await expect(annaPhoto.locator('g[clip-path] > .gv-photo-frame')).toHaveCount(
    1,
  );
  await expect(annaPhoto.locator('.gv-photo-frame')).toHaveCSS(
    'clip-path',
    'none',
  );
  await expect(annaPhoto.locator('.gv-photo-line')).toHaveClass(/gv-F/);
  // The image failed: the initials stay.
  await expect(petrPhoto.locator('.gv-photo-frame')).toHaveCount(0);
  await expect(petrPhoto.locator('.gv-initials')).toHaveText('ПТ');
  // The portrait is decorative; the name is the label.
  await expect(anna).toHaveAccessibleName(/^Анна Тестова/);
});

test('a click on a photo selects the person; on the selected one it opens the viewer', async ({
  page,
}) => {
  await page.route('https://images.example.test/**', (route) =>
    route.fulfill({contentType: 'image/png', body: PNG}),
  );
  await allowRemoteImages(page);
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles({
    name: 'photos.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from(GED),
  });
  const petrPhoto = page.locator('.gv-photo[data-for="I2"]');
  await expect(petrPhoto.locator('image')).toHaveCount(1);
  const click = async () => {
    const b = (await petrPhoto.boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  };
  await click();
  await expect(
    page.getByRole('heading', {level: 2, name: 'Пётр Тестов'}),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(petrPhoto).toHaveAttribute('data-photo', '');
  // Selecting centres the box: wait until it stands still.
  let x = NaN;
  await expect
    .poll(async () => {
      const now = (await petrPhoto.boundingBox())!.x;
      const still = now === x;
      x = now;
      return still;
    })
    .toBe(true);
  await click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('remote photos are not loaded when linked images are switched off', async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route('https://images.example.test/**', (route) => {
    requests.push(route.request().url());
    return route.fulfill({contentType: 'image/png', body: PNG});
  });
  await allowRemoteImages(page);
  await page.goto('/');
  await page.getByRole('button', {name: 'Настройки'}).click();
  await page.getByText('Загружать изображения по ссылкам из файла').click();
  await page.keyboard.press('Escape');
  await page.getByTestId('file-input').setInputFiles({
    name: 'photos.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from(GED),
  });
  await expect(page.locator('.gv-person').first()).toBeVisible();
  await expect(page.locator('.gv-photo image')).toHaveCount(0);
  expect(requests).toEqual([]);
});
