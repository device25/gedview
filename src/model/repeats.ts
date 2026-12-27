// Everyone once: relatives who married each other make loops in a family
// tree, and topola, which lays out trees, unrolls every loop by drawing the
// whole branch again on each way round. Here the chart's data is cut into a
// tree first. Each person keeps one full place; wherever else the chart would
// draw them stands a repeat: the same person under an id of its own, with no
// parents and only the marriages that aren't drawn yet.
//
// The full place goes, in this order, to: the root; the root's ancestors, the
// nearest generation first; the ancestors of an only spouse; the root's
// descendants; the other descendants of all those ancestors.
//
// The walk below has to go where topola's relatives chart goes.

import type {JsonFam, JsonGedcomData, JsonIndi} from 'topola';

/** Can't be in a GEDCOM pointer, which it encloses. */
const MARK = '@';
/** After the mark: the repeat stands where branches meet again. */
const MEETING = 'a';

/** Whether an id of the chart's data is a repeat's. */
export const isRepeat = (id: string) => id.includes(MARK);

/** Whether it's a common ancestor's repeat, over another of the branches that
 *  lead to them, and not one for a child, a spouse or another marriage. */
export const isCommonAncestor = (id: string) => id.includes(MARK + MEETING);

/** The tree's id behind an id of the chart's data. */
export const realId = (id: string) => id.split(MARK, 1)[0]!;

/** The chart's data with every person and family in one full place. */
export function foldRepeats(
  data: JsonGedcomData,
  rootId: string,
): JsonGedcomData {
  const indis = new Map(data.indis.map((i) => [i.id, {...i}]));
  const fams = new Map(data.fams.map((f) => [f.id, {...f}]));
  const root = indis.get(rootId);
  if (!root) return data;
  const marriages = new Map(
    data.indis.map((i) => [i.id, (i.fams ?? []).filter((f) => fams.has(f))]),
  );
  const kids = new Map(data.fams.map((f) => [f.id, f.children ?? []]));

  const placed = new Set<string>();
  const drawn = new Set<string>();
  /** The root's spouse, while their ancestors are placed before them. */
  let mate: string | undefined;
  let repeats = 0;
  const repeat = (id: string, kind = ''): string => {
    const copy: JsonIndi = {
      ...indis.get(id)!,
      id: `${id}${MARK}${kind}${++repeats}`,
      fams: [],
    };
    delete copy.famc;
    indis.set(copy.id, copy);
    return copy.id;
  };
  /** The id to draw a person under: their own, the first time. */
  const place = (id: string, kind?: string): string => {
    if (id === mate) mate = undefined;
    else if (placed.has(id)) return repeat(id, kind);
    placed.add(id);
    return id;
  };
  const undrawn = (id: string) =>
    marriages.get(id)!.filter((f) => !drawn.has(f));

  /** Ways topola would go on through what is drawn already: a family, and the
   *  child it leaves out below. */
  const rounds: Array<{famId: string; without?: string}> = [];

  /** Draws a person's marriages and descendants under `box`; topola leaves
   *  `without` out of all of it. */
  const down = (box: string, without?: string): void => {
    const id = realId(box);
    const own = undrawn(id);
    indis.get(box)!.fams = own;
    for (const famId of own) {
      drawn.add(famId);
      const fam = fams.get(famId)!;
      const spouse = fam.husb === id ? 'wife' : 'husb';
      if (fam.husb === id) fam.husb = box;
      else if (fam.wife === id) fam.wife = box;
      if (fam[spouse]) fam[spouse] = place(fam[spouse]);
    }
    for (const famId of own) children(fams.get(famId)!, without);
  };
  const children = (fam: JsonFam, without?: string): void => {
    fam.children = (fam.children ?? []).map((kid) => {
      if (kid === without) return kid;
      const box = place(kid);
      if (isRepeat(box))
        for (const famId of marriages.get(kid)!)
          if (drawn.has(famId)) rounds.push({famId, without});
      down(box, without);
      return box;
    });
  };

  /** Families climbed to, with the child each was reached from. */
  const climbed = new Map<string, string>();
  const ancestors = new Set<string>();
  const climb = (start: string): void => {
    const queue = [start];
    for (const child of queue) {
      const indi = indis.get(child)!;
      const fam = indi.famc === undefined ? undefined : fams.get(indi.famc);
      if (!fam) continue;
      if (drawn.has(fam.id)) {
        const copy: JsonFam = {
          ...fam,
          id: `${fam.id}${MARK}${++repeats}`,
          children: [child],
        };
        if (fam.husb) copy.husb = repeat(realId(fam.husb), MEETING);
        if (fam.wife) copy.wife = repeat(realId(fam.wife), MEETING);
        fams.set(copy.id, copy);
        indi.famc = copy.id;
        rounds.push({famId: fam.id, without: child});
        continue;
      }
      drawn.add(fam.id);
      climbed.set(fam.id, child);
      for (const role of ['husb', 'wife'] as const) {
        const parent = fam[role];
        if (!parent) continue;
        fam[role] = place(parent, ancestors.has(parent) ? MEETING : '');
        ancestors.add(parent);
        if (fam[role] === parent) queue.push(parent);
      }
    }
  };

  placed.add(rootId);
  climb(rootId);
  // Topola climbs to the parents of the first spouse too, unless the root has
  // both parents and other marriages.
  const first = fams.get(marriages.get(rootId)![0] ?? '');
  const spouse = first && (first.husb === rootId ? first.wife : first.husb);
  const only = marriages.get(rootId)!.length === 1;
  if (spouse && !placed.has(spouse) && (only || !root.famc)) {
    placed.add(spouse);
    climb(spouse);
    mate = spouse;
  }
  down(rootId);

  for (const [famId, child] of climbed) children(fams.get(famId)!, child);

  // An ancestor is drawn without their other marriages. Going round a loop
  // topola comes down to them as to anybody's child, and draws those too: they
  // go beside the ancestor, under a repeat.
  const gone = new Set<string>();
  for (const {famId, without} of rounds) {
    const key = `${famId} ${without}`;
    if (gone.has(key)) continue;
    gone.add(key);
    for (const kid of kids.get(famId)!) {
      if (kid === without) continue;
      if (undrawn(kid).length > 0) {
        const box = repeat(kid);
        fams.get(famId)!.children!.push(box);
        down(box, without);
      }
      for (const next of marriages.get(kid)!)
        rounds.push({famId: next, without});
    }
  }
  return {indis: [...indis.values()], fams: [...fams.values()]};
}
