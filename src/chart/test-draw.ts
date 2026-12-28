// Draws a chart with topola into jsdom, for tests (never shipped).
import {select} from 'd3-selection';
import {
  HourglassChart,
  JsonDataProvider,
  RelativesChart,
  type Chart,
  type ChartInfo,
  type ChartOptions,
} from 'topola';
import type {ChartSettings, ChartView, LoadedTree} from '../gedcom/types';
import {buildChartData, type ChartDataOptions} from '../model/chart';
import {foldRepeats} from '../model/repeats';
import {SETTINGS} from '../model/test-utils';
import {childLinkOf, linkInfo, type ChildLink, type LinkNode} from './links';
import {GedviewRenderer} from './renderer';
import {drawInRows} from './rows';
import {getIntl} from '../i18n';

const CHARTS: Record<ChartView, new (o: ChartOptions) => Chart> = {
  hourglass: HourglassChart,
  relatives: RelativesChart,
};

export interface Drawn {
  renderer: GedviewRenderer;
  info: ChartInfo;
  /** Every link path with the child link it draws. */
  links: Array<{
    el: SVGPathElement;
    link: ChildLink | undefined;
    look: string;
  }>;
  svg: SVGSVGElement;
}

/** Topola looks for the first `g` before each link it inserts. A browser stops
 *  at the match, but jsdom lists every element below first, which took most of
 *  the time of a big chart. For a bare tag name this stops at the match too. */
const querySelector = Element.prototype.querySelector;
Element.prototype.querySelector = function (this: Element, selector: string) {
  if (!/^[a-z]+$/.test(selector)) return querySelector.call(this, selector);
  const first = (parent: Element): Element | null => {
    for (let el = parent.firstElementChild; el; el = el.nextElementSibling) {
      const found = el.localName === selector ? el : first(el);
      if (found) return found;
    }
    return null;
  };
  return first(this);
} as typeof querySelector;

export function drawChart(
  tree: LoadedTree,
  view: ChartView,
  startIndi: string,
  settings: Partial<ChartSettings> = {},
  options: ChartDataOptions & {
    /** Draws the branches of a loop as topola does, over and over. */
    unfolded?: boolean;
  } = {},
): Drawn {
  document.body.innerHTML = '<svg id="chart"></svg>';
  const merged = {...SETTINGS, ...settings};
  const json = buildChartData(tree, merged, options);
  // As the app does it: everyone in one full place.
  const data = new JsonDataProvider(
    view === 'relatives' && !options.unfolded
      ? foldRepeats(json, startIndi)
      : json,
  );
  const renderer = new GedviewRenderer(
    {data, horizontal: false},
    {
      tree,
      settings: merged,
      intl: getIntl('ru'),
      measure: (s) => s.length * 7.5,
      selectedId: () => startIndi,
    },
  );
  const chart = new CHARTS[view]({
    data,
    renderer,
    svgSelector: '#chart',
    startIndi,
    animate: false,
    horizontal: false,
  });
  // As the app draws it: one row per generation.
  if (chart instanceof RelativesChart) drawInRows(chart, () => undefined);
  const info = chart.render();
  const links: Drawn['links'] = [];
  select<SVGSVGElement, unknown>('#chart')
    .selectAll<SVGPathElement, LinkNode>('path.link')
    .each(function (d) {
      const link = childLinkOf(d);
      links.push({
        el: this,
        link,
        look: link
          ? linkInfo(tree, merged, link.famId, link.childId).look
          : 'solid',
      });
    });
  return {
    renderer,
    info,
    links,
    svg: document.querySelector<SVGSVGElement>('#chart')!,
  };
}
