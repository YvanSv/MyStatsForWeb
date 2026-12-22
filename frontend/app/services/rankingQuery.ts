import type { QueryFilters } from "../hooks/apiTypes";
import { DEFAULT_DIRECTION, DEFAULT_PAGE_OFFSET, DEFAULT_PAGE_SIZE, DEFAULT_SORT } from "../constants/ui";

/** Query string d'un classement : pagination et tri par défaut, filtres vides ignorés. */
export function rankingQuery(filters?: QueryFilters): string {
  const params = new URLSearchParams();
  params.set('offset', String(DEFAULT_PAGE_OFFSET));
  params.set('limit', String(DEFAULT_PAGE_SIZE));

  if (filters) {
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        params.set(key, String(value));
      }
    });
  }

  if (!params.has('sort')) params.set('sort', DEFAULT_SORT);
  if (!params.has('direction')) params.set('direction', DEFAULT_DIRECTION);

  return params.toString();
}
