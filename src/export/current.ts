// The chart on screen, for the export panel: the panel and the chart are far
// apart in the tree of components, and a snapshot is too big for the store.

/** A copy of the whole chart, whatever part of it is on screen. */
export interface ChartSnapshot {
  /** Topola's group with everything in it; not attached to a document. */
  content: SVGGElement;
  width: number;
  height: number;
}

type TakeSnapshot = () => Promise<ChartSnapshot>;

let current: TakeSnapshot | undefined;

/** Registers the chart on screen; returns the function that removes it. */
export function setCurrentChart(take: TakeSnapshot): () => void {
  current = take;
  return () => {
    if (current === take) current = undefined;
  };
}

export function snapshotChart(): Promise<ChartSnapshot> {
  return current
    ? current()
    : Promise.reject(new Error('There is no chart on screen'));
}
