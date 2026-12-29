import type {
  ChildFamilyLink,
  ChildLinkStatus,
  Citation,
  EventDetail,
  IndiView,
  LoadedTree,
} from '../gedcom/types';
import {personCitations} from '../model/citations';
import {lifeOrder} from '../model/events';

/** Title of the tree: HEAD.FILE if present, else the file name sans extension. */
export function treeTitle(tree: LoadedTree): string {
  const head = tree.parse.records.find((r) => r.tag === 'HEAD');
  const file = head?.children.find((c) => c.tag === 'FILE')?.value?.trim();
  const base = file || tree.source.name;
  return base.replace(/^.*[\\/]/, '').replace(/\.(ged|gdz|zip)$/i, '');
}

export interface SourceRecord {
  id: string;
  title: string;
}

export function sourceTitle(tree: LoadedTree, sourceId: string): string {
  const rec = tree.parse.byId.get(sourceId);
  const t = rec?.children.find((c) => c.tag === 'TITL')?.value;
  const a = rec?.children.find((c) => c.tag === 'ABBR')?.value;
  return t || a || sourceId;
}

/** Who wrote a source, where it was published and where it is kept. */
export interface SourceFacts {
  author?: string;
  publication?: string;
  /** Archives with their call numbers («шифр»). */
  kept: Array<{name?: string; calls: string[]}>;
}

export function sourceFacts(
  tree: LoadedTree,
  sourceId: string,
): SourceFacts | undefined {
  const view = tree.sources?.get(sourceId);
  if (!view) return undefined;
  return {
    author: view.author,
    publication: view.publication,
    kept: view.repositories
      .map((r) => ({
        name: r.name,
        calls: r.callNumbers.map((c) => c.value).filter(Boolean),
      }))
      .filter((r) => r.name || r.calls.length),
  };
}

export function listSources(tree: LoadedTree): SourceRecord[] {
  return tree.parse.records
    .filter((r) => r.tag === 'SOUR' && r.xref)
    .map((r) => ({
      id: r.xref as string,
      title: sourceTitle(tree, r.xref as string),
    }));
}

// ------------------------------------------------------------- relatives

export interface ParentGroup {
  famId: string;
  pedigree?: string;
  pedigreePhrase?: string;
  status?: ChildLinkStatus;
  statusPhrase?: string;
  people: IndiView[];
  /** Partners written as @VOID@ with a phrase (no record). */
  voids: string[];
}

export interface ChildEntry {
  indi: IndiView;
  /** The child's own FAMC link to this family, if present. */
  link?: ChildFamilyLink;
}

export interface SpouseGroup {
  famId: string;
  spouse?: IndiView;
  /** Phrase of a spouse without a record. */
  phrase?: string;
  children: ChildEntry[];
  voidChildren: string[];
}

export interface Relatives {
  parents: ParentGroup[];
  spouses: SpouseGroup[];
  /** All children over all families, each once (floating card). */
  children: IndiView[];
}

export function relativesOf(tree: LoadedTree, indi: IndiView): Relatives {
  const parents: ParentGroup[] = [];
  for (const link of indi.famc) {
    const fam = tree.fams.get(link.famId);
    if (!fam) continue;
    const people = fam.partners
      .map((p) => (p.indiId ? tree.indis.get(p.indiId) : undefined))
      .filter((p): p is IndiView => !!p);
    parents.push({
      famId: fam.id,
      pedigree: link.pedigree,
      pedigreePhrase: link.pedigreePhrase,
      status: link.status,
      statusPhrase: link.statusPhrase,
      people,
      voids: fam.partners.flatMap((p) =>
        !p.indiId && p.phrase ? [p.phrase] : [],
      ),
    });
  }
  const spouses: SpouseGroup[] = [];
  const children: IndiView[] = [];
  for (const famId of indi.fams) {
    const fam = tree.fams.get(famId);
    if (!fam) continue;
    const other = fam.partners.find((p) => p.indiId !== indi.id && p.indiId);
    const voidSpouse = fam.partners.find((p) => !p.indiId && p.phrase);
    const group: SpouseGroup = {
      famId,
      spouse: other?.indiId ? tree.indis.get(other.indiId) : undefined,
      phrase: voidSpouse?.phrase,
      children: [],
      voidChildren: [],
    };
    for (const c of fam.children) {
      const child = c.indiId ? tree.indis.get(c.indiId) : undefined;
      if (!child) {
        if (c.phrase) group.voidChildren.push(c.phrase);
        continue;
      }
      group.children.push({
        indi: child,
        link: child.famc.find((l) => l.famId === famId),
      });
      if (!children.includes(child)) children.push(child);
    }
    spouses.push(group);
  }
  return {parents, spouses, children};
}

// ---------------------------------------------------------------- events

export interface CardEvent {
  event: EventDetail;
  /** Set for events that belong to a family record (marriage, divorce). */
  famId?: string;
}

/** Person events plus the events of the person's own families, in the
 *  order of a life (see lifeOrder). */
export function cardEvents(tree: LoadedTree, indi: IndiView): CardEvent[] {
  return lifeOrder(
    [
      ...indi.events.map((event): CardEvent => ({event})),
      ...indi.fams.flatMap((famId) =>
        (tree.fams.get(famId)?.events ?? []).map((event) => ({event, famId})),
      ),
    ],
    (item) => item.event,
  );
}

/** RESN values that hide details when "hide restricted" is on. */
export const HIDING_RESN = ['CONFIDENTIAL', 'PRIVACY'] as const;

export function isRestricted(e: {restrictions?: readonly string[]}): boolean {
  return !!e.restrictions?.some((r) =>
    (HIDING_RESN as readonly string[]).includes(r),
  );
}

/** Splits items by RESN; nothing is hidden unless `hide` is set. */
export function splitByResn<T>(
  items: readonly T[],
  resn: (item: T) => {restrictions?: readonly string[]},
  hide: boolean,
): {visible: T[]; hidden: T[]} {
  if (!hide) return {visible: [...items], hidden: []};
  const visible: T[] = [];
  const hidden: T[] = [];
  for (const item of items)
    (isRestricted(resn(item)) ? hidden : visible).push(item);
  return {visible, hidden};
}

/** Distinct hiding RESN values found on the given records, in a fixed order. */
export function hidingMarks(
  records: ReadonlyArray<{restrictions?: readonly string[]}>,
): string[] {
  return HIDING_RESN.filter((m) =>
    records.some((r) => r.restrictions?.includes(m)),
  );
}

// -------------------------------------------------------------- citations

export interface NumberedCitation {
  n: number;
  citation: Citation;
}

/** The page cited and how reliable it is for the fact it is cited for. */
const pageKey = (c: Citation) =>
  JSON.stringify([c.sourceId, c.page, c.inlineText, c.quality]);

/** What a citation adds to that: its date, quoted text and notes. */
function detailKey(c: Citation): string {
  const date = [c.data?.date?.raw, c.data?.date?.phrase].filter(Boolean);
  const texts = c.data?.texts.map((t) => t.text) ?? [];
  const notes = c.notes.map((n) => n.text);
  return date.length + texts.length + notes.length
    ? JSON.stringify([date, texts, notes])
    : '';
}

/**
 * Citation list with stable numbers. Citations of one page are one entry,
 * unless they differ in reliability, notes or quoted text (a census is
 * direct evidence of a household and weak evidence of a birth year): those
 * are entries of their own, or one would be shown with the other's details.
 * A citation without details joins the entry that has them.
 */
export class CitationIndex {
  private readonly list: NumberedCitation[] = [];
  private readonly pages = new Map<string, NumberedCitation[]>();
  private readonly numbers = new Map<Citation, number>();

  /** Idempotent: the same citation always gets the same number. */
  add(c: Citation): number {
    const known = this.numbers.get(c);
    if (known !== undefined) return known;
    const page = this.pages.get(pageKey(c)) ?? [];
    const detail = detailKey(c);
    let entry = page.find((e) => {
      const has = detailKey(e.citation);
      return has === detail || !has || !detail;
    });
    if (!entry) {
      entry = {n: this.list.length + 1, citation: c};
      this.list.push(entry);
      this.pages.set(pageKey(c), [...page, entry]);
    } else if (detail) {
      entry.citation = c;
    }
    this.numbers.set(c, entry.n);
    return entry.n;
  }

  get items(): readonly NumberedCitation[] {
    return this.list;
  }
}

export function countCitations(
  indi: IndiView,
  events: Array<Pick<EventDetail, 'citations' | 'notes' | 'associations'>>,
): number {
  const idx = new CitationIndex();
  personCitations(indi, events).forEach((c) => idx.add(c));
  return idx.items.length;
}

/** What the file says about itself: HEAD.NOTE, who sent it (SUBM.NAME),
 *  the program (HEAD.SOUR.NAME) and when it was written (HEAD.DATE). */
export function fileInfo(tree: LoadedTree): {
  note?: string;
  submitter?: string;
  program?: string;
  date?: string;
} {
  const head = tree.parse.records.find((r) => r.tag === 'HEAD');
  const child = (n: typeof head, tag: string) =>
    n?.children.find((c) => c.tag === tag);
  const subm = child(head, 'SUBM')?.value?.replace(/@/g, '');
  const source = child(head, 'SOUR');
  return {
    note: child(head, 'NOTE')?.value || undefined,
    submitter: subm
      ? child(tree.parse.byId.get(subm), 'NAME')?.value || undefined
      : undefined,
    program: child(source, 'NAME')?.value || source?.value || undefined,
    date: child(head, 'DATE')?.value || undefined,
  };
}
