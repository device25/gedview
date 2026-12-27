import {describe, expect, it} from 'vitest';
import {siblingsByDegree} from './siblings';
import {doc7, SETTINGS, treeOf} from './test-utils';

type Fam = [id: string, partners: string[], kids: string[]];

/** `links` adds lines under a child's FAMC, by "family|child". */
function treeWith(fams: Fam[], links: Record<string, string[]> = {}) {
  const ids = new Set(fams.flatMap(([, p, k]) => [...p, ...k]));
  const lines: string[] = [];
  for (const id of ids) {
    lines.push(`0 @${id}@ INDI`, `1 NAME ${id}`);
    for (const [f, partners, kids] of fams) {
      if (partners.includes(id)) lines.push(`1 FAMS @${f}@`);
      if (kids.includes(id))
        lines.push(`1 FAMC @${f}@`, ...(links[`${f}|${id}`] ?? []));
    }
  }
  for (const [f, partners, kids] of fams) {
    lines.push(`0 @${f}@ FAM`);
    partners.forEach((p, i) => lines.push(`1 ${i ? 'WIFE' : 'HUSB'} @${p}@`));
    for (const k of kids) lines.push(`1 CHIL @${k}@`);
  }
  return treeOf(doc7(...lines));
}

/** "degree: ancestors > people; …", a disputed person marked with "?". */
const show = (tree: ReturnType<typeof treeWith>, id: string) =>
  siblingsByDegree(tree, SETTINGS, id).degrees.map(
    (d) =>
      `${d.degree}: ` +
      d.groups
        .map(
          (g) =>
            `${g.ancestors.join('+')} > ` +
            g.people.map((p) => p.id + (p.disputed ? '?' : '')).join(','),
        )
        .join('; '),
  );

// GG+GH → G, GU;  G+H → F, U;  F+M → A, B;  F+M2 → HALF;  U+V → C
// GU → D → E (second cousin);  C → CK (a first cousin's child)
const FAMS: Fam[] = [
  ['F1', ['GG', 'GH'], ['G', 'GU']],
  ['F2', ['G', 'H'], ['F', 'U']],
  ['F3', ['F', 'M'], ['A', 'B']],
  ['F4', ['F', 'M2'], ['HALF']],
  ['F5', ['U', 'V'], ['C']],
  ['F6', ['GU'], ['D']],
  ['F7', ['D'], ['E']],
  ['F8', ['C'], ['CK']],
];

describe('siblingsByDegree', () => {
  it('lists each degree with the common ancestors', () => {
    expect(show(treeWith(FAMS), 'A')).toEqual([
      '1: F+M > B; F > HALF',
      '2: G+H > C',
      '3: GG+GH > E',
    ]);
  });

  it('keeps to one generation: no uncles, nephews or cousins’ children', () => {
    expect(show(treeWith(FAMS), 'F')).toEqual(['1: G+H > U', '2: GG+GH > D']);
    expect(show(treeWith(FAMS), 'CK')).toEqual([]);
  });

  it('is the same from either side', () => {
    const tree = treeWith(FAMS);
    const degree = (a: string, b: string) =>
      siblingsByDegree(tree, SETTINGS, a).degrees.find((d) =>
        d.groups.some((g) => g.people.some((p) => p.id === b)),
      )?.degree;
    for (const a of tree.indis.keys())
      for (const b of tree.indis.keys())
        expect(degree(a, b)).toBe(degree(b, a));
  });

  it('counts people, also over several groups', () => {
    const [first] = siblingsByDegree(treeWith(FAMS), SETTINGS, 'A').degrees;
    expect(first?.count).toBe(2);
  });

  it('lists a person related twice once, at the nearest degree', () => {
    // A and B are siblings; their parents are first cousins.
    const tree = treeWith([
      ['F1', ['G', 'H'], ['X', 'Y']],
      ['F2', ['X'], ['F']],
      ['F3', ['Y'], ['M']],
      ['F4', ['F', 'M'], ['A', 'B']],
    ]);
    expect(show(tree, 'A')).toEqual(['1: F+M > B']);
  });

  it('leaves out a mother who is also a distant cousin, and her kin', () => {
    // M descends from G one generation further than F, so she is as many
    // generations below G as her own child A; so is A's aunt T.
    const tree = treeWith([
      ['F1', ['G'], ['X', 'Y']],
      ['F2', ['X'], ['F']],
      ['F3', ['Y'], ['Z']],
      ['F4', ['Z'], ['M', 'T']],
      ['F5', ['F', 'M'], ['A']],
      ['F6', ['T'], ['C']],
    ]);
    expect(show(tree, 'A')).toEqual(['2: Z > C']);
    expect(show(tree, 'M')).toEqual(['1: Z > T']);
  });

  it('groups double cousins under all four grandparents', () => {
    const tree = treeWith([
      ['F1', ['G', 'H'], ['F', 'U']],
      ['F2', ['K', 'L'], ['M', 'V']],
      ['F3', ['F', 'M'], ['A']],
      ['F4', ['U', 'V'], ['C']],
    ]);
    expect(show(tree, 'A')).toEqual(['2: G+H+K+L > C']);
  });

  it('never follows a disproven link, even when the chart draws it', () => {
    const tree = treeWith([['F1', ['F', 'M'], ['A', 'B']]], {
      'F1|B': ['2 STAT DISPROVEN'],
    });
    for (const disproven of ['hide', 'dotted'] as const)
      expect(
        siblingsByDegree(tree, {...SETTINGS, disproven}, 'A').degrees,
      ).toEqual([]);
  });

  it('marks those related only through a disputed link', () => {
    const tree = treeWith(FAMS, {'F2|U': ['2 STAT CHALLENGED']});
    expect(show(tree, 'A')).toEqual([
      '1: F+M > B; F > HALF',
      '2: G+H > C?',
      '3: GG+GH > E',
    ]);
  });

  it('takes the birth family of an adopted person', () => {
    const tree = treeWith(
      [
        ['F1', ['P', 'Q'], ['A', 'X']],
        ['F2', ['F', 'M'], ['A', 'B']],
      ],
      {'F1|A': ['2 PEDI ADOPTED'], 'F2|A': ['2 PEDI BIRTH']},
    );
    expect(show(tree, 'A')).toEqual(['1: F+M > B']);
    expect(show(tree, 'X')).toEqual([]);
  });

  it('ends on a file where somebody is their own ancestor', () => {
    const tree = treeWith([
      ['F1', ['A'], ['B', 'C']],
      ['F2', ['B'], ['A']],
    ]);
    expect(() => siblingsByDegree(tree, SETTINGS, 'C')).not.toThrow();
  });

  it('has nobody for an unknown person', () => {
    expect(siblingsByDegree(treeWith(FAMS), SETTINGS, 'NONE')).toEqual({
      parents: [],
      degrees: [],
    });
  });

  it('says which parent a group is related through', () => {
    const lines = (tree: ReturnType<typeof treeWith>) =>
      siblingsByDegree(tree, SETTINGS, 'A').degrees.map((d) =>
        d.groups.map((g) => g.line),
      );
    const tree = treeWith([
      ...FAMS,
      ['F9', ['K', 'L'], ['M', 'V2']],
      ['F10', ['V2'], ['C2']],
    ]);
    expect(siblingsByDegree(tree, SETTINGS, 'A').parents).toEqual(['F', 'M']);
    // Full siblings are through both; HALF and C through F; C2 through M.
    expect(lines(tree)).toEqual([[undefined, 'F'], ['F', 'M'], ['F']]);
    // With one known parent there are no two lines to tell apart.
    expect(lines(treeWith([['F1', ['F'], ['A', 'B']]]))).toEqual([[undefined]]);
  });
});
