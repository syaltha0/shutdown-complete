export const ORDER_STEP: number;
export function assignSortOrder(
  ordered: readonly { id: string; pinned?: boolean; sortOrder?: number }[],
  movedId: string,
  step?: number,
): Record<string, number>;
