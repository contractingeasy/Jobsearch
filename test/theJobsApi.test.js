const test = require('node:test');
const assert = require('node:assert/strict');
const { aggregateJobs } = require('../lib/jobAggregator');
const { searchTheJobsApi } = require('../lib/jobSources/theJobsApi');

const job = {
  id: 12, title: 'Developer', organization: 'Example', url: 'https://example.org/job',
  locations: [{ country: 'US', label: 'Austin, TX' }], posted_at: '2026-12-01',
};
const page = (jobs, next_cursor) => Response.json({ jobs, next_cursor });

test('default search ignores The Jobs API even when configured', async () => {
  const jobs = await searchTheJobsApi({}, { apiKey: 'test', fetchImpl: assert.fail });
  assert.deepEqual(jobs, []);
});

test('sample excludes other sources, credentials, unsafe links and duplicates', async () => {
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push([url.href, options.headers]);
    return requests.length === 1 ? page([], 'next') : page([
      job, job, null, { ...job, id: 13, url: 'javascript:void(0)' }, { ...job, id: 14, country: 'GB' },
    ], 'next');
  };
  const result = await aggregateJobs({ source: 'sample', keywords: 'Developer', location: 'Austin, TX' }, [], {
    searchReedFn: assert.fail, searchRssFeedsFn: assert.fail, theJobsApiOptions: { apiKey: 'test', fetchImpl },
  });
  assert.equal(requests.length, 2);
  for (const [href, headers] of requests) {
    const url = new URL(href);
    assert.equal(url.pathname, '/v1/demo/jobs');
    assert.equal(url.searchParams.get('city'), 'Austin, TX');
    assert.equal(url.searchParams.get('title'), 'Developer');
    assert.deepEqual(headers, {});
  }
  assert.equal(new URL(requests[1][0]).searchParams.get('cursor'), 'next');
  assert.deepEqual(result.jobs.map((j) => j.id), ['thejobsapi-12']);
});

test('account mode requests only UK jobs and caps records across pages', async () => {
  const calls = [];
  const uk = { ...job, locations: [{ country: 'GB', label: 'London' }] };
  const fetchImpl = async (url, options) => {
    assert.equal(url.pathname, '/v1/jobs');
    assert.equal(url.searchParams.get('country'), 'GB');
    assert.equal(options.headers.Authorization, 'Bearer test');
    calls.push(url.searchParams.get('limit'));
    return calls.length === 1 ? page([uk, job], 'more') : page([], null);
  };
  const jobs = await searchTheJobsApi({ source: 'uk' }, { apiKey: 'test', fetchImpl });
  assert.deepEqual(calls, ['25', '23']);
  assert.deepEqual(jobs, [{ id: 'thejobsapi-12', title: job.title, company: 'Example', location: 'London',
    url: job.url, source: 'The Jobs API', publishedAt: job.posted_at }]);
});

test('account errors leave Reed results intact and never expose response or network details', async () => {
  for (const status of [401, 402, 403, 429, 503, null]) {
    const fetchImpl = async () => {
      if (!status) throw new Error('private');
      return new Response('private', { status });
    };
    const result = await aggregateJobs({ source: 'uk' }, [], {
      searchReedFn: async () => [job], theJobsApiOptions: { apiKey: 'private', fetchImpl },
    });
    assert.deepEqual(result.jobs, [job]);
    assert.match(result.errors[0], /The Jobs API/);
    assert.doesNotMatch(result.errors[0], /private/);
  }
});
