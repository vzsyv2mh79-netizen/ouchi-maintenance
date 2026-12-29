// Build-time decision in Japan. A draft build never schedules its own release.
export function effectiveOnBuild({revision, effective}, now = new Date()) {
  function dateOnly(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T00:00:00.000Z');
    return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
  }
  if (!dateOnly(revision) || !dateOnly(effective) || !Number.isFinite(+now)) return false;
  const today = new Date(+now + 9 * 3600000).toISOString().slice(0, 10);
  return revision <= effective && effective <= today;
}

export function availability(policy, env, now = new Date()) {
  const published = effectiveOnBuild(policy, now);
  const preview = !published && !env.VERCEL && env.OUCHI_LOCAL_POLICY_PREVIEW === '1';
  return {published, visible: published || preview};
}
