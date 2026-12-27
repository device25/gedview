import {expect, test, type Page} from '@playwright/test';
import {expectNoAxeViolations, openDemo} from './helpers';

const NAMES: Record<string, [name: string, sex: 'M' | 'F']> = {
  GGG: ['Илья /Орлов/', 'M'],
  GG: ['Лука /Орлов/', 'M'],
  GGU: ['Фёдор /Орлов/', 'M'],
  GGC: ['Степан /Орлов/', 'M'],
  D: ['Тимофей /Орлов/', 'M'],
  E: ['Нина /Орлова/', 'F'],
  G: ['Пётр /Орлов/', 'M'],
  H: ['Анна /Орлова/', 'F'],
  K: ['Семён /Гусев/', 'M'],
  F: ['Сергей /Орлов/', 'M'],
  M: ['Мария /Орлова/', 'F'],
  M2: ['Клавдия /Орлова/', 'F'],
  U: ['Михаил /Орлов/', 'M'],
  V: ['Егор /Гусев/', 'M'],
  A: ['Ольга /Орлова/', 'F'],
  B: ['Павел /Орлов/', 'M'],
  HALF: ['Вера /Орлова/', 'F'],
  C: ['Кирилл /Орлов/', 'M'],
  C2: ['Глеб /Гусев/', 'M'],
};
// Around Ольга: a brother, a half-sister, a cousin on each side, nobody at
// depth 3 and a third cousin at depth 4.
const FAMS: Array<[id: string, partners: string[], kids: string[]]> = [
  ['F1', ['GGG'], ['GG', 'GGU']],
  ['F2', ['GG'], ['G']],
  ['F3', ['G', 'H'], ['F', 'U']],
  ['F4', ['F', 'M'], ['A', 'B']],
  ['F5', ['F', 'M2'], ['HALF']],
  ['F6', ['U'], ['C']],
  ['F7', ['K'], ['M', 'V']],
  ['F8', ['V'], ['C2']],
  ['F9', ['GGU'], ['GGC']],
  ['F10', ['GGC'], ['D']],
  ['F11', ['D'], ['E']],
];
const GED = [
  '0 HEAD',
  '1 GEDC',
  '2 VERS 7.0',
  ...Object.entries(NAMES).flatMap(([id, [name, sex]]) => [
    `0 @${id}@ INDI`,
    `1 NAME ${name}`,
    `1 SEX ${sex}`,
    ...FAMS.flatMap(([f, partners, kids]) => [
      ...(partners.includes(id) ? [`1 FAMS @${f}@`] : []),
      ...(kids.includes(id)
        ? [`1 FAMC @${f}@`, ...(id === 'U' ? ['2 STAT CHALLENGED'] : [])]
        : []),
    ]),
  ]),
  ...FAMS.flatMap(([f, partners, kids]) => [
    `0 @${f}@ FAM`,
    ...partners.map(
      (p) => `1 ${NAMES[p]![1] === 'M' ? 'HUSB' : 'WIFE'} @${p}@`,
    ),
    ...kids.map((k) => `1 CHIL @${k}@`),
  ]),
  '0 TRLR',
  '',
].join('\n');

/** Opens «Братья и сёстры» counted from Ольга. */
async function open(page: Page) {
  await page.goto('/#mode=siblings&id=A');
  await page.getByTestId('file-input').setInputFiles({
    name: 'siblings.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from(GED),
  });
  const view = page.getByRole('region', {name: 'Братья и сёстры'});
  await expect(view).toBeVisible();
  return view;
}

const person = (page: Page, name: string) =>
  page
    .getByRole('region', {name: 'Братья и сёстры'})
    .getByRole('link', {name: new RegExp(`^${name}`)});

test('each depth with its ancestors, the two lines on two sides', async ({
  page,
}) => {
  const view = await open(page);
  await expect(view.getByRole('heading', {level: 3})).toHaveText([
    'Родные 2',
    'Двоюродные 2',
    'Четвероюродные 1',
  ]);
  await expect(view).toContainText('Глубина 3: в файле никого');
  await expect(view.getByRole('status')).toHaveText(
    '5 человек, общие предки до 4 поколений вверх',
  );
  await expect(
    view.getByRole('list', {name: 'Пётр Орлов и Анна Орлова'}),
  ).toContainText('Кирилл Орлов');
  await expect(person(page, 'Кирилл Орлов')).toContainText('Связь спорная.');
  await expect(person(page, 'Глеб Гусев')).not.toContainText('спорная');

  const x = async (name: string) => (await person(page, name).boundingBox())!.x;
  const root = (await person(page, 'Ольга Орлова').boundingBox())!;
  const trunk = root.x + root.width / 2;
  expect(await x('Кирилл Орлов')).toBeLessThan(trunk);
  expect(await x('Вера Орлова')).toBeLessThan(trunk);
  expect(await x('Глеб Гусев')).toBeGreaterThan(trunk);
  await expectNoAxeViolations(page);
  await page.emulateMedia({colorScheme: 'dark'});
  await expectNoAxeViolations(page);
});

test('the depth limits how far the trunk goes', async ({page}) => {
  const view = await open(page);
  const depth = view.getByRole('textbox', {name: 'Глубина'});
  await expect(depth).toHaveValue('4');
  await depth.fill('1');
  await depth.press('Enter');
  await expect(person(page, 'Павел Орлов')).toBeVisible();
  await expect(person(page, 'Кирилл Орлов')).toHaveCount(0);
  await expect(view.getByRole('status')).toHaveText(
    '2 человека, общие предки до 1 поколения вверх',
  );
});

test('a chosen person opens their card; counting moves only when asked', async ({
  page,
}) => {
  const view = await open(page);
  await person(page, 'Глеб Гусев').click();
  const card = page.getByRole('complementary');
  await expect(
    card.getByRole('heading', {level: 2, name: 'Глеб Гусев'}),
  ).toBeVisible();
  await expect(page).toHaveURL(/mode=siblings&id=C2&root=A/);
  await expect(person(page, 'Кирилл Орлов')).toBeVisible();

  await card.getByRole('button', {name: 'Считать от этого человека'}).click();
  await expect(view.getByRole('heading', {level: 3})).toHaveText([
    'Двоюродные 2',
  ]);
  await expect(person(page, 'Кирилл Орлов')).toHaveCount(0);
});

test('the rail opens it; a person without siblings is told so', async ({
  page,
}) => {
  await openDemo(page);
  const button = page.getByRole('button', {name: 'Братья и сёстры'});
  await button.click();
  await expect(button).toHaveAttribute('aria-current', 'page');
  await expect(
    page.getByRole('region', {name: 'Братья и сёстры'}).getByRole('status'),
  ).toHaveText('В файле нет ни братьев и сестёр, ни двоюродных');
});

test.describe('phone', () => {
  test.use({
    viewport: {width: 390, height: 844},
    hasTouch: true,
    isMobile: true,
  });

  test('one column, nothing wider than the screen', async ({page}) => {
    const view = await open(page);
    await expect(person(page, 'Глеб Гусев')).toBeAttached();
    expect(
      await view.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
    await expect(
      page.getByRole('navigation').getByRole('button', {name: 'Родня'}),
    ).toHaveAttribute('aria-current', 'page');
    await expectNoAxeViolations(page);
  });
});
