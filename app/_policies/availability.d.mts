type PolicyDates = { revision: string; effective: string | null };
export function effectiveOnBuild(policy: PolicyDates, now?: Date): boolean;
export function availability(
  policy: PolicyDates,
  env: Record<string, string | undefined>,
  now?: Date,
): { published: boolean; visible: boolean };
