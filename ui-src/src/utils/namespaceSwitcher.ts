import type { NamespaceSummary } from '../types/k8s';
import { compareText } from './tableSort';

export function filterAndSortNamespaces(
  namespaces: NamespaceSummary[],
  starredKeys: Set<string>,
  keyword: string,
  showAll: boolean,
): NamespaceSummary[] {
  const q = keyword.trim().toLowerCase();
  const restrictToStarred = !showAll && starredKeys.size > 0;

  return namespaces
    .filter((ns) => {
      if (restrictToStarred && !starredKeys.has(ns.name)) return false;
      if (q && !ns.name.toLowerCase().includes(q)) return false;
      return true;
    })
    .sort((a, b) => {
      const aStar = starredKeys.has(a.name) ? 0 : 1;
      const bStar = starredKeys.has(b.name) ? 0 : 1;
      if (aStar !== bStar) return aStar - bStar;
      return compareText(a.name, b.name);
    });
}
