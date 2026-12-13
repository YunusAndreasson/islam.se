import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

import type { NamedLocation } from '@/lib/settings/types';

// The two native screens share a temporary selection. Keep the place out of
// the URL, the saved GPS/manual location and the notification/widget syncs.
type Search = { selected: NamedLocation | null; result: NamedLocation | null };
type SearchState = [Search | null, (next: Search | null) => void];
const SearchContext = createContext<SearchState | null>(null);

export function PlaceSearchProvider({ children }: { children: ReactNode }) {
  const [search, setSearch] = useState<Search | null>(null);
  const value = useMemo<SearchState>(() => [search, setSearch], [search]);
  return <SearchContext value={value}>{children}</SearchContext>;
}

export function usePlaceSearch() {
  const search = useContext(SearchContext);
  if (!search) throw new Error('usePlaceSearch requires PlaceSearchProvider');
  return search;
}
