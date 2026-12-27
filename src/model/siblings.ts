// Brothers and sisters of a person by degree: people of the same generation,
// as many generations below a common ancestor as the person is. Degree 1 are
// children of the same parent, 2 first cousins, 3 second cousins and so on.
//
// Where relatives married, somebody can be related in several ways: a mother
// may also be her child's distant cousin. Only the nearest relation counts, so
// ancestors, descendants, aunts and nephews are never listed.
//
// Parents are those of the chart (one family per person, see parentGraph),
// so the relation is the same from either side. DISPROVEN links never count,
// whatever the chart draws.

import type {ChartSettings, LoadedTree} from '../gedcom/types';
import {parentGraph} from './chart';

export interface Sibling {
  id: string;
  /** Every way to the common ancestors has a CHALLENGED link in it. */
  disputed: boolean;
}

/** People of one degree who share exactly these ancestors. */
export interface SiblingGroup {
  /** One for half-siblings and half-cousins, usually two otherwise. */
  ancestors: string[];
  /** The person's parent they are related through; none when it is through
   *  every parent the file has. */
  line?: string;
  people: Sibling[];
}

export interface SiblingDegree {
  /** Generations up to the nearest common ancestor. */
  degree: number;
  count: number;
  groups: SiblingGroup[];
}

export interface Siblings {
  /** The person's parents, in the order of the file. */
  parents: string[];
  /** Degrees that have somebody, the nearest first. */
  degrees: SiblingDegree[];
}

/** How a common ancestor is reached. */
interface Way {
  disputed: boolean;
  /** Through which of the person's parents. */
  lines: ReadonlySet<string>;
}
/** By common ancestor. */
type Ways = Map<string, Way>;

/** The last result for each tree: the store and the view ask for the same. */
const last = new WeakMap<
  LoadedTree,
  {settings: ChartSettings; id: string; found: Siblings}
>();

/** Each person is listed once, and only if no other relation is nearer. */
export function siblingsByDegree(
  tree: LoadedTree,
  settings: ChartSettings,
  id: string,
): Siblings {
  const known = last.get(tree);
  if (known?.id === id && known.settings === settings) return known.found;
  const found = findSiblings(tree, settings, id);
  last.set(tree, {settings, id, found});
  return found;
}

function findSiblings(
  tree: LoadedTree,
  settings: ChartSettings,
  id: string,
): Siblings {
  if (!tree.indis.has(id)) return {parents: [], degrees: []};
  const {children, famc} = parentGraph(tree, {...settings, disproven: 'hide'});
  const disputed = (famId: string, child: string) =>
    tree.childLinkStatus.get(`${famId}|${child}`)?.status === 'CHALLENGED';
  const parentsOf = (child: string) => {
    const famId = famc.get(child);
    const fam = famId ? tree.fams.get(famId) : undefined;
    if (!fam) return [];
    const doubt = disputed(fam.id, child);
    return fam.partners.flatMap((p) =>
      p.indiId && tree.indis.has(p.indiId) ? [{id: p.indiId, doubt}] : [],
    );
  };
  const kidsOf = (parent: string) =>
    (tree.indis.get(parent)?.fams ?? []).flatMap((famId) =>
      (children.get(famId) ?? [])
        .filter((kid) => famc.get(kid) === famId)
        .map((kid) => ({id: kid, doubt: disputed(famId, kid)})),
    );

  const parents = [...new Set(parentsOf(id).map((p) => p.id))];
  const degrees: SiblingDegree[] = [];
  const near = nearest(id, parentsOf, kidsOf);
  // The ancestors `degree` generations up; the links have no cycles, so the
  // walk ends.
  let ancestors: Ways = new Map([[id, {disputed: false, lines: new Set()}]]);
  for (let degree = 1; ; degree++) {
    const up: Ways = new Map();
    for (const [child, way] of ancestors)
      for (const p of parentsOf(child))
        addWay(up, p.id, {
          disputed: way.disputed || p.doubt,
          lines: degree === 1 ? new Set([p.id]) : way.lines,
        });
    if (up.size === 0) return {parents, degrees};
    ancestors = up;

    // Down again by as many generations. Somebody with a nearer relation is
    // left out with all below them: those are related nearer, too.
    let row = new Map<string, Ways>(
      [...up].map(([a, way]) => [a, new Map([[a, way]])]),
    );
    for (let i = 0; i < degree; i++) {
      const next = new Map<string, Ways>();
      for (const [parent, ways] of row) {
        for (const kid of kidsOf(parent)) {
          if (near.get(kid.id)! < degree + i + 1) continue;
          const kidWays: Ways = next.get(kid.id) ?? new Map();
          for (const [a, way] of ways)
            addWay(kidWays, a, {
              ...way,
              disputed: way.disputed || kid.doubt,
            });
          next.set(kid.id, kidWays);
        }
      }
      row = next;
    }

    const groups = new Map<string, SiblingGroup>();
    let count = 0;
    for (const [person, ways] of row) {
      count++;
      // In the order of `up`, so the same ancestors make the same key.
      const shared = [...up.keys()].filter((a) => ways.has(a));
      const key = shared.join('|');
      let group = groups.get(key);
      if (!group) {
        const lines = new Set(shared.flatMap((a) => [...up.get(a)!.lines]));
        group = {ancestors: shared, people: []};
        if (lines.size < parents.length) group.line = [...lines][0];
        groups.set(key, group);
      }
      group.people.push({
        id: person,
        disputed: [...ways.values()].every((w) => w.disputed),
      });
    }
    if (count > 0) degrees.push({degree, count, groups: [...groups.values()]});
  }
}

type Links = (id: string) => ReadonlyArray<{id: string}>;

/** Links between the person and each blood relative by the shortest way: up
 *  to a common ancestor and down from there. */
function nearest(id: string, parentsOf: Links, kidsOf: Links) {
  const near = new Map([[id, 0]]);
  const climb = [id];
  for (const cur of climb)
    for (const p of parentsOf(cur))
      if (!near.has(p.id)) {
        near.set(p.id, near.get(cur)! + 1);
        climb.push(p.id);
      }
  // Ancestors by distance; those reached going down join in their turn.
  const rows: string[][] = [];
  for (const [a, n] of near) (rows[n] ??= []).push(a);
  for (let n = 0; n < rows.length; n++)
    for (const cur of rows[n] ?? []) {
      if (near.get(cur) !== n) continue; // found nearer since
      for (const kid of kidsOf(cur))
        if ((near.get(kid.id) ?? Infinity) > n + 1) {
          near.set(kid.id, n + 1);
          (rows[n + 1] ??= []).push(kid.id);
        }
    }
  return near;
}

/** A way without a disputed link wins over one with it. */
function addWay(ways: Ways, id: string, way: Way) {
  const known = ways.get(id);
  ways.set(
    id,
    known
      ? {
          disputed: known.disputed && way.disputed,
          lines: new Set([...known.lines, ...way.lines]),
        }
      : way,
  );
}
