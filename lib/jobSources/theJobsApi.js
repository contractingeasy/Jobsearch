const BASE = 'https://api.thejobsapi.com/v1';

function toJob(job, sample) {
  const country = sample ? 'US' : 'GB';
  if (!Number.isSafeInteger(job?.id) || typeof job.title !== 'string' || !job.title.trim()) return;
  if (job.country && job.country !== country) return;
  const places = Array.isArray(job.locations) ? job.locations.filter((p) => p?.country === country) : [];
  if (!places.length || !URL.canParse(job.url) || !['http:', 'https:'].includes(new URL(job.url).protocol)) return;
  return {
    id: `thejobsapi-${job.id}`,
    title: job.title,
    company: typeof job.organization === 'string' ? job.organization : '',
    location: places.map((p) => p.label || p.city).filter(Boolean).join(' / ') || country,
    url: job.url,
    source: sample ? 'The Jobs API (US sample)' : 'The Jobs API',
    publishedAt: job.posted_at || null,
  };
}

async function searchTheJobsApi(
  { source, keywords, location },
  { apiKey = process.env.THEJOBSAPI_KEY, fetchImpl = fetch } = {}
) {
  const sample = source === 'sample';
  if (!sample && source !== 'uk') return [];
  if (!sample && !apiKey?.trim()) throw new Error('UK search requires THEJOBSAPI_KEY on the server.');

  const url = new URL(BASE + (sample ? '/demo/jobs' : '/jobs'));
  if (!sample) url.searchParams.set('country', 'GB');
  if (keywords) url.searchParams.set('title', keywords);
  if (location) url.searchParams.set('city', location);

  const jobs = [];
  const cursors = new Set();
  let remaining = sample ? 500 : 25;
  const signal = AbortSignal.timeout(10000);
  for (let page = 0; page < (sample ? 5 : 3); page++) {
    url.searchParams.set('limit', Math.min(remaining, 100));
    const response = await fetchImpl(url, {
      headers: sample ? {} : { Authorization: `Bearer ${apiKey.trim()}` },
      signal,
      redirect: 'error',
    }).catch(() => null);
    if (!response) throw new Error('Could not reach the service.');
    if (!response.ok) throw new Error(`Search failed with status ${response.status}.`);
    const data = await response.json().catch(() => null);
    if (!Array.isArray(data?.jobs)) throw new Error('Invalid search response.');
    if (sample && !page && Number.isInteger(data.sample?.size)) remaining = Math.min(remaining, data.sample.size);
    const items = data.jobs.slice(0, Math.min(remaining, 100));
    jobs.push(...items.map((item) => toJob(item, sample)).filter(Boolean));
    remaining -= items.length;
    const cursor = data.next_cursor;
    if (remaining <= 0 || typeof cursor !== 'string' || !cursor || cursors.has(cursor)) break;
    cursors.add(cursor);
    url.searchParams.set('cursor', cursor);
  }
  return jobs;
}

module.exports = { searchTheJobsApi };
