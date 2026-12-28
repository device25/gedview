// Family trees for tests (never shipped).
import {doc7, treeOf} from '../model/test-utils';
import type {LoadedTree} from '../gedcom/types';

const GIVEN_M = ['Иван', 'Пётр', 'Николай', 'Семён', 'Фёдор', 'Андрей'];
const GIVEN_F = ['Мария', 'Анна', 'Евдокия', 'Пелагея', 'Ольга', 'Татьяна'];

/** GEDCOM 7.0 text of a tree of about `people` persons: couples in
 *  generations, each couple has two to four children, each child marries a
 *  newcomer. */
export function generateGedcom(people: number): string {
  const lines: string[] = ['0 HEAD', '1 GEDC', '2 VERS 7.0'];
  const indi: string[][] = [];
  const fams: string[][] = [];
  let n = 0;
  const person = (sex: 'M' | 'F', gen: number, famc?: string) => {
    const id = `I${++n}`;
    const given = (sex === 'M' ? GIVEN_M : GIVEN_F)[n % 6]!;
    indi.push([
      `0 @${id}@ INDI`,
      `1 NAME ${given} /Род${gen}/`,
      `1 SEX ${sex}`,
      '1 BIRT',
      `2 DATE ${1700 + 25 * gen + (n % 9)}`,
      ...(famc ? [`1 FAMC @${famc}@`] : []),
    ]);
    return indi.length - 1;
  };
  const queue: Array<{fam: number; gen: number}> = [];
  const family = (husb: number, wife: number, gen: number) => {
    const id = `F${fams.length + 1}`;
    fams.push([
      `0 @${id}@ FAM`,
      `1 HUSB @I${husb + 1}@`,
      `1 WIFE @I${wife + 1}@`,
    ]);
    indi[husb]!.push(`1 FAMS @${id}@`);
    indi[wife]!.push(`1 FAMS @${id}@`);
    queue.push({fam: fams.length - 1, gen});
    return id;
  };
  family(person('M', 0), person('F', 0), 0);
  let qi = 0;
  while (n < people && qi < queue.length) {
    const {fam, gen} = queue[qi++]!;
    const famId = `F${fam + 1}`;
    const kids = 2 + (fam % 3);
    for (let k = 0; k < kids && n < people; k++) {
      const sex = k % 2 === 0 ? 'M' : 'F';
      const child = person(sex, gen + 1, famId);
      fams[fam]!.push(`1 CHIL @I${child + 1}@`);
      // Every third link is disputed, to exercise link styling.
      if (child % 3 === 0) {
        const famc = indi[child]!.findIndex((l) => l.startsWith('1 FAMC'));
        indi[child]!.splice(famc + 1, 0, '2 STAT CHALLENGED');
      }
      const spouse = person(sex === 'M' ? 'F' : 'M', gen + 1);
      if (sex === 'M') family(child, spouse, gen + 1);
      else family(spouse, child, gen + 1);
    }
  }
  for (const block of [...indi, ...fams]) lines.push(...block);
  lines.push('0 TRLR');
  return lines.join('\n');
}

export function generateTree(people: number): LoadedTree {
  return treeOf(generateGedcom(people));
}

export interface Family {
  husb?: string;
  wife?: string;
  kids?: string[];
  /** Kids who are in this family by adoption. */
  adopted?: string[];
}

/** A tree from its families. */
export function kin(families: Family[]): LoadedTree {
  const ids = new Set<string>();
  families.forEach((f) => {
    for (const id of [f.husb, f.wife, ...(f.kids ?? []), ...(f.adopted ?? [])])
      if (id) ids.add(id);
  });
  const indis = [...ids].flatMap((id) => [
    `0 @${id}@ INDI`,
    `1 NAME ${id}`,
    ...families.flatMap((f, i) => [
      ...(f.kids?.includes(id) ? [`1 FAMC @F${i}@`] : []),
      ...(f.adopted?.includes(id) ? [`1 FAMC @F${i}@`, '2 PEDI ADOPTED'] : []),
      ...(f.husb === id || f.wife === id ? [`1 FAMS @F${i}@`] : []),
    ]),
  ]);
  const fams = families.flatMap((f, i) => [
    `0 @F${i}@ FAM`,
    ...(f.husb ? [`1 HUSB @${f.husb}@`] : []),
    ...(f.wife ? [`1 WIFE @${f.wife}@`] : []),
    ...[...(f.kids ?? []), ...(f.adopted ?? [])].map((k) => `1 CHIL @${k}@`),
  ]);
  return treeOf(doc7(...indis, ...fams));
}

/** Small trees with what makes the chart's walk differ from the links:
 *  second marriages, marriages among relatives and adoptions. */
export function randomTree(seed: number): LoadedTree {
  let s = seed;
  const next = (n: number) => {
    s = (s * 48271) % 2147483647;
    return s % n;
  };
  const families: Family[] = [];
  const people: string[] = [];
  const person = () => {
    const id = `P${people.length}`;
    people.push(id);
    return id;
  };
  const parentsOf = new Map<string, string[]>();
  const taken = new Set<string>();
  families.push({husb: person(), wife: person(), kids: []});
  for (let i = 0; i < families.length && people.length < 28; i++) {
    const fam = families[i]!;
    const kids = 1 + next(3);
    for (let k = 0; k < kids; k++) {
      const kid = person();
      fam.kids!.push(kid);
      parentsOf.set(kid, [fam.husb!, fam.wife!]);
      if (next(4) === 0) continue;
      // Half of them marry a relative who is free, the others a newcomer.
      const free = people.filter(
        (p) => p !== kid && !taken.has(p) && !parentsOf.get(p)?.includes(kid),
      );
      const relative = next(2) === 0 ? free[next(free.length || 1)] : null;
      const spouse = relative ?? person();
      taken.add(spouse);
      families.push({husb: kid, wife: spouse, kids: []});
      if (next(4) === 0) families.push({husb: kid, wife: person(), kids: []});
    }
    if (next(8) === 0 && fam.kids!.length > 0) {
      const other = families[next(families.length)]!;
      const kid = fam.kids![0]!;
      if (other !== fam && !other.kids!.includes(kid))
        (other.adopted ??= []).push(kid);
    }
  }
  return kin(families);
}
