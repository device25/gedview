// @vitest-environment jsdom
// Loops in the tree (relatives who married each other): everyone is drawn in
// full once, and nobody topola would draw is lost.
import {describe, expect, it} from 'vitest';
import type {LoadedTree} from '../gedcom/types';
import {scopePeople, type BreadthLevel} from '../model/scope';
import {SETTINGS} from '../model/test-utils';
import {drawChart} from './test-draw';
import {kin, randomTree, type Family} from './test-tree';

function boxes(
  tree: LoadedTree,
  rootId: string,
  level: BreadthLevel,
  unfolded = false,
) {
  const scope = {rootId, level, up: 12, down: 12};
  const keep = scopePeople(tree, SETTINGS, scope);
  const {svg} = drawChart(tree, 'relatives', rootId, SETTINGS, {
    keep,
    unfolded,
  });
  const all = [...svg.querySelectorAll<SVGGElement>('g.gv-person')];
  const ids = (list: SVGGElement[]) => list.map((g) => g.dataset.id!).sort();
  return {
    full: ids(all.filter((g) => !('repeat' in g.dataset))),
    repeats: ids(all.filter((g) => 'repeat' in g.dataset)),
    all: ids(all),
    svg,
  };
}

const COUSINS: Family[] = [
  {husb: 'GG', wife: 'GGW', kids: ['GA', 'GB']},
  {husb: 'GA', wife: 'GAW', kids: ['FA']},
  {husb: 'GBH', wife: 'GB', kids: ['MO']},
  {husb: 'FA', wife: 'MO', kids: ['R', 'S']},
];

describe('a loop in the tree', () => {
  it('parents who are cousins: the common ancestors in full once', () => {
    const {full, repeats} = boxes(kin(COUSINS), 'R', 'direct');
    expect(full).toEqual(
      ['FA', 'GA', 'GAW', 'GB', 'GBH', 'GG', 'GGW', 'MO', 'R'].sort(),
    );
    // GG and his wife over GB, and GB among their children.
    expect(repeats).toEqual(['GB', 'GG', 'GGW']);
  });

  it('unequal lines: the common ancestors go to the shorter one', () => {
    const tree = kin([
      {husb: 'G', wife: 'GW', kids: ['UN', 'BR']},
      {husb: 'BR', wife: 'BW', kids: ['NI']},
      {husb: 'UN', wife: 'NI', kids: ['R']},
    ]);
    const {full, repeats} = boxes(tree, 'R', 'direct');
    expect(full).toEqual(['BR', 'BW', 'G', 'GW', 'NI', 'R', 'UN']);
    expect(repeats).toEqual(['BR', 'G', 'GW']);
  });

  it('the root married a cousin: their children are drawn once', () => {
    const tree = kin([
      {husb: 'GF', wife: 'GM', kids: ['FA', 'AU']},
      {husb: 'FA', wife: 'MO', kids: ['R']},
      {husb: 'UH', wife: 'AU', kids: ['W']},
      {husb: 'R', wife: 'W', kids: ['K1', 'K2']},
    ]);
    for (const root of ['R', 'GF']) {
      const {full} = boxes(tree, root, 'all');
      expect(full, root).toEqual([...new Set(full)]);
      expect(full, root).toHaveLength(10);
    }
  });

  it('keeps the other marriage of an ancestor, under a repeat', () => {
    // Topola comes down to GA from GG only on its second way round.
    const tree = kin([...COUSINS, {husb: 'GA', wife: 'X', kids: ['H']}]);
    const {full, repeats, svg} = boxes(tree, 'R', 'all');
    expect(full).toContain('X');
    expect(full).toContain('H');
    expect(repeats).toContain('GA');
    const counted = [...svg.querySelectorAll('.gv-count')].map(
      (c) => c.closest<SVGGElement>('g.gv-person')!.dataset.id,
    );
    expect(counted).not.toContain('GA');
  });

  it('marks a repeat for everyone', () => {
    const {svg} = boxes(kin(COUSINS), 'R', 'direct');
    const repeat = svg.querySelector('g.gv-repeat[data-id="GG"]')!;
    expect(repeat.getAttribute('aria-label')).toMatch(/повтор$/);
    expect(repeat.querySelector('.gv-tag')).toBeNull();
    // The number is on every box of a common ancestor, and on nobody else's:
    // GB is repeated only as their child.
    const counts = [...svg.querySelectorAll<SVGGElement>('.gv-count')].map(
      (c) => [
        c.closest<SVGGElement>('g.gv-person')!.dataset.id,
        c.textContent!.trim(),
      ],
    );
    expect(counts.filter(([id]) => id === 'GG')).toEqual([
      ['GG', '2'],
      ['GG', '2'],
    ]);
    expect(new Set(counts.map(([id]) => id))).toEqual(new Set(['GG', 'GGW']));
    expect(repeat.getAttribute('aria-label')).toContain(
      '2 ветви сходятся у общего предка',
    );
  });

  it('never shortens a name or dates for the number', () => {
    // One line, with no room left for the number after it.
    const name = 'Трофим Афанасьевиче';
    const tree = kin(COUSINS);
    tree.indis.get('GG')!.names[0]!.display = name;
    const {svg} = boxes(tree, 'R', 'direct');
    const shown = [
      ...svg.querySelectorAll('g.gv-person[data-id="GG"] .gv-name'),
    ].map((t) => t.textContent!.trim());
    expect(shown).toEqual([name, name]);
  });

  it('grows with the people, not with the ways round', () => {
    // Two families whose children marry each other in every generation.
    const fams: Family[] = [];
    for (let g = 0; g < 12; g++) {
      const n = g + 1;
      fams.push({husb: `A${g}`, wife: `B${g}`, kids: [`A${n}`, `D${n}`]});
      fams.push({husb: `C${g}`, wife: `D${g}`, kids: [`C${n}`, `B${n}`]});
    }
    const {full, repeats} = boxes(kin(fams), 'A12', 'direct');
    expect(full).toEqual([...new Set(full)]);
    expect(repeats.length).toBeLessThan(full.length * 2);
  });

  it('a tree without loops has no repeats', () => {
    const tree = kin(COUSINS.slice(0, 3));
    expect(boxes(tree, 'FA', 'all').repeats).toEqual([]);
  });
});

describe('random trees with loops', () => {
  const levels: BreadthLevel[] = ['direct', 'siblings', 'cousins1', 'all'];

  it('draw everyone topola would, each in full', {timeout: 60000}, () => {
    let saved = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const tree = randomTree(seed * 7919);
      const ids = [...tree.indis.keys()];
      const root = ids[seed % ids.length]!;
      const level = levels[seed % levels.length]!;
      const before = boxes(tree, root, level, true);
      const after = boxes(tree, root, level);
      const label = `seed ${seed}, root ${root}, ${level}`;
      const everyone = [...new Set(before.all)];
      expect([...new Set(after.full)], label).toEqual(everyone);
      saved += before.all.length - after.all.length;
    }
    expect(saved).toBeGreaterThan(1000);
  });
});
