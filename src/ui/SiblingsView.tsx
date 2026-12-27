import {useMemo, useState} from 'react';
import {useIntl, type IntlShape} from 'react-intl';
import type {IndiView, LoadedTree} from '../gedcom/types';
import {
  siblingsByDegree,
  type SiblingDegree,
  type SiblingGroup,
} from '../model/siblings';
import {useAppState} from '../store';
import {displayName, initials, lifeSpan} from './format';
import {localName} from './lang';
import {mediaEntries, portraitOf} from './media';
import {MediaImage} from './MediaParts';
import {PersonLink} from './PersonLink';
import {statusText} from './relatives';
import {RootPicker, Stepper} from './ScopeControls';
import {isRestricted} from './treeInfo';
import './siblings.css';

/** «Братья и сёстры»: the root at the top and a trunk down from them, one
 *  mark per generation up to the common ancestor. At each mark stand the
 *  people of the root's own generation who share those ancestors, the first
 *  parent's line on the left and the second's on the right. */
export function SiblingsView() {
  const {tree, settings, rootId} = useAppState();
  const intl = useIntl();
  const found = useMemo(
    () =>
      tree && rootId ? siblingsByDegree(tree, settings, rootId) : undefined,
    [tree, settings, rootId],
  );
  /** How deep to look; as far as the file goes until chosen. */
  const [chosen, setChosen] = useState<number>();
  const root = rootId ? tree?.indis.get(rootId) : undefined;
  if (!tree || !root || !found) return null;
  const {parents, degrees} = found;
  const deepest = degrees.at(-1)?.degree ?? 0;
  const depth = Math.min(chosen ?? deepest, deepest);
  const shown = degrees.filter((d) => d.degree <= depth);
  const count = shown.reduce((n, d) => n + d.count, 0);

  return (
    <section className="sibs" aria-labelledby="sibs-title">
      <h2 id="sibs-title" className="sr-only">
        {intl.formatMessage({id: 'nav.siblings'})}
      </h2>
      <div className="sibs__controls">
        <RootPicker />
        {deepest > 1 && (
          <Stepper
            label={intl.formatMessage({id: 'sibs.depth'})}
            min={1}
            max={deepest}
            value={depth}
            onChange={setChosen}
          />
        )}
        <p role="status" className="sibs__count">
          {deepest > 0
            ? intl.formatMessage({id: 'sibs.count'}, {count, depth})
            : intl.formatMessage({id: 'sibs.none'})}
        </p>
      </div>

      <div className="sibs__figure">
        <div className="sibs__root">
          <PersonTile tree={tree} indi={root} />
        </div>
        {shown.length > 0 && (
          <ol className="sibs__trunk">
            {shown.map((d, i) => (
              <DegreeMark
                key={d.degree}
                tree={tree}
                parents={parents}
                degree={d}
                previous={shown[i - 1]?.degree ?? 0}
              />
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

/** «Двоюродные»; past the named degrees, just the generations. */
function degreeName(intl: IntlShape, degree: number): string {
  const id = `kin.${degree}`;
  return id in intl.messages
    ? intl.formatMessage({id})
    : intl.formatMessage({id: 'kin.more'}, {degree});
}

/** One depth of the trunk with its branches, and before it the depths the
 *  file has nobody at. */
function DegreeMark({
  tree,
  parents,
  degree: {degree, count, groups},
  previous,
}: {
  tree: LoadedTree;
  parents: readonly string[];
  degree: SiblingDegree;
  previous: number;
}) {
  const intl = useIntl();
  const {lang} = useAppState();
  const from = previous + 1;
  const to = degree - 1;
  const both = groups.filter((g) => !g.line);
  const sides = parents.map((id) => ({
    id,
    groups: groups.filter((g) => g.line === id),
  }));
  const split = sides.some((s) => s.groups.length > 0);
  return (
    <li className="sibs__degree" data-degree={degree}>
      {from <= to && (
        <p className="sibs__gap">
          <span>
            {intl.formatMessage(
              {id: 'sibs.gap'},
              {range: from === to ? `${from}` : `${from}–${to}`},
            )}
          </span>
        </p>
      )}
      <div className="sibs__mark">
        <span className="sibs__number" aria-hidden="true">
          {degree}
        </span>
        <h3>
          {degreeName(intl, degree)} <span className="muted">{count}</span>
        </h3>
      </div>
      {both.length > 0 && (
        <div className="sibs__both">
          {both.map((g) => (
            <Branch
              key={g.ancestors.join('|')}
              tree={tree}
              group={g}
              parents={degree === 1}
            />
          ))}
        </div>
      )}
      {split && (
        <div className="sibs__sides">
          {sides.map((s) => (
            <div key={s.id} className="sibs__side">
              {s.groups.length > 0 && (
                <p className="sibs__line muted">
                  {intl.formatMessage(
                    {id: 'sibs.line'},
                    {name: nameOf(tree, tree.indis.get(s.id)!, lang)},
                  )}
                </p>
              )}
              {s.groups.map((g) => (
                <Branch
                  key={g.ancestors.join('|')}
                  tree={tree}
                  group={g}
                  parents={degree === 1}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </li>
  );
}

const nameOf = (tree: LoadedTree, p: IndiView, lang: string) =>
  localName(p, lang, tree.parse.language) || displayName(p, p.id);

/** The common ancestors and, hanging from them, those they share with the
 *  root. A disputed relation hangs on a dashed line, as on the chart. */
function Branch({
  tree,
  group,
  parents,
}: {
  tree: LoadedTree;
  group: SiblingGroup;
  /** The common ancestors are the parents. */
  parents: boolean;
}) {
  const intl = useIntl();
  const {lang} = useAppState();
  const ancestors = intl.formatList(
    group.ancestors.map((id) => nameOf(tree, tree.indis.get(id)!, lang)),
    {type: 'conjunction'},
  );
  return (
    <div className="sibs__branch">
      <p className="sibs__ancestors">
        <span className="muted">
          {intl.formatMessage(
            {id: parents ? 'sibs.sharedParents' : 'sibs.shared'},
            {count: group.ancestors.length},
          )}
        </span>
        {ancestors}
      </p>
      <ul className="sibs__people" aria-label={ancestors}>
        {group.people.map((p) => (
          <li key={p.id} data-disputed={p.disputed || undefined}>
            <PersonTile
              tree={tree}
              indi={tree.indis.get(p.id)!}
              note={p.disputed ? statusText(intl, 'CHALLENGED') : undefined}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function PersonTile({
  tree,
  indi,
  note,
}: {
  tree: LoadedTree;
  indi: IndiView;
  note?: string;
}) {
  const intl = useIntl();
  const {settings, lang, selectedId} = useAppState();
  const name = nameOf(tree, indi, lang);
  // As on the chart: a restricted person keeps only the name.
  const closed = settings.hideRestricted && isRestricted(indi);
  const portrait = useMemo(
    () =>
      closed
        ? undefined
        : portraitOf(
            mediaEntries(tree, indi, {
              hide: settings.hideRestricted,
              allowRemote: settings.loadRemoteMedia,
            }),
          )?.entry,
    [tree, indi, closed, settings.hideRestricted, settings.loadRemoteMedia],
  );
  const life = closed
    ? ''
    : lifeSpan(indi, {locale: intl.locale, style: settings.dateStyle});
  return (
    <PersonLink
      id={indi.id}
      className="sibs__person"
      aria-current={indi.id === selectedId || undefined}
    >
      <span
        className="sibs__avatar"
        data-sex={settings.sexColors ? indi.sex : undefined}
        aria-hidden="true"
      >
        {portrait ? (
          <MediaImage entry={portrait} className="sibs__photo" />
        ) : (
          initials(name)
        )}
      </span>
      <span className="sibs__text">
        <span className="sibs__name">{name}</span>
        {life && <span className="muted">{life}</span>}
        {note && <span className="sibs__note">{note}</span>}
      </span>
    </PersonLink>
  );
}
