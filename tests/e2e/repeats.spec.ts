import {expect, test} from '@playwright/test';
import {expectNoAxeViolations} from './helpers';

// The root's parents are cousins: Пётр and Анна are the grandparents of both.
const people: Array<[string, string, string, string[]]> = [
  ['I1', 'Пётр /Орлов/', 'M', ['FAMS @F1@']],
  ['I2', 'Анна /Орлова/', 'F', ['FAMS @F1@']],
  ['I3', 'Иван /Орлов/', 'M', ['FAMC @F1@', 'FAMS @F2@']],
  ['I4', 'Мария /Зимина/', 'F', ['FAMC @F1@', 'FAMS @F3@']],
  ['I5', 'Фёдор /Орлов/', 'M', ['FAMC @F2@', 'FAMS @F4@']],
  ['I6', 'Ольга /Орлова/', 'F', ['FAMC @F3@', 'FAMS @F4@']],
  ['I7', 'Павел /Орлов/', 'M', ['FAMC @F4@']],
];
const families = [
  ['F1', 'HUSB @I1@', 'WIFE @I2@', 'CHIL @I3@', 'CHIL @I4@'],
  ['F2', 'HUSB @I3@', 'CHIL @I5@'],
  ['F3', 'WIFE @I4@', 'CHIL @I6@'],
  ['F4', 'HUSB @I5@', 'WIFE @I6@', 'CHIL @I7@'],
];
const gedcom = [
  '0 HEAD',
  '1 GEDC',
  '2 VERS 7.0',
  ...people.flatMap(([id, name, sex, links]) => [
    `0 @${id}@ INDI`,
    `1 NAME ${name}`,
    `1 SEX ${sex}`,
    ...links.map((l) => `1 ${l}`),
  ]),
  ...families.flatMap(([id, ...lines]) => [
    `0 @${id}@ FAM`,
    ...lines.map((l) => `1 ${l}`),
  ]),
  '0 TRLR',
].join('\n');

test('a common ancestor is drawn once; a repeat leads there', async ({
  page,
}) => {
  await page.goto('/#id=I7&root=I7');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'cousins.ged',
      mimeType: 'text/plain',
      buffer: Buffer.from(gedcom),
    });
  await expect(page.locator('.gv-svg[data-drawn]')).toBeVisible();
  await page.evaluate(() => {
    location.hash = 'id=I7&root=I7&up=4';
  });
  const boxes = (id: string) => page.locator(`g.gv-person[data-id="${id}"]`);
  // The root and his parents are not drawn again below the grandparents.
  for (const id of ['I5', 'I6', 'I7']) await expect(boxes(id)).toHaveCount(1);
  await expect(boxes('I1')).toHaveCount(2);
  const repeat = page.getByRole('button', {
    name: 'Пётр Орлов, 2 ветви сходятся у общего предка, повтор',
  });
  await expect(repeat).toHaveCount(1);
  await expect(boxes('I1').locator('.gv-count')).toHaveText([/2/, /2/]);
  await expect(page.locator('.legend__branches')).toBeVisible();

  await repeat.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', {level: 2, name: 'Пётр Орлов'}),
  ).toBeVisible();
  const full = page.locator('g.gv-person[data-id="I1"]:not([data-repeat])');
  await expect(full).toHaveAttribute('aria-current', 'true');
  await expect(full).toBeInViewport();
  await expect(page.locator('.gv-tie')).toHaveCount(1);

  // The person is selected already: the repeat still leads to the full box.
  await repeat.focus();
  await page.keyboard.press('Enter');
  await expect(full).toBeFocused();
  await expectNoAxeViolations(page);
});
