const {
  ConnectClient,
  SearchContactsCommand,
  ListContactEvaluationsCommand,
  DescribeContactEvaluationCommand,
  ListEvaluationFormsCommand,
  DescribeEvaluationFormCommand,
  GetMetricDataV2Command,
} = require('@aws-sdk/client-connect');

const client = new ConnectClient({ region: process.env.AWS_REGION || 'us-east-1' });
const INSTANCE_ID = process.env.CONNECT_INSTANCE_ID;

// ── CORS headers returned on every response ──────────────────────────────────
const CORS = {
  'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
};

function ok(body) {
  return { statusCode: 200, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

function err(statusCode, message) {
  return { statusCode, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify({ error: message }) };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// Paginate SearchContacts and return all ContactIds in the window
async function searchContacts(startTime, endTime, agentIds) {
  const contacts = [];
  let nextToken;
  do {
    const cmd = new SearchContactsCommand({
      InstanceId: INSTANCE_ID,
      TimeRange: { Type: 'INITIATION_TIMESTAMP', StartTime: new Date(startTime), EndTime: new Date(endTime) },
      SearchCriteria: agentIds?.length ? { AgentIds: agentIds } : undefined,
      MaxResults: 100,
      ...(nextToken && { NextToken: nextToken }),
    });
    const res = await withRetry(() => client.send(cmd));
    contacts.push(...(res.Contacts || []));
    nextToken = res.NextToken;
  } while (nextToken);
  return contacts;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Retry with exponential backoff on 429
async function withRetry(fn, maxAttempts = 6) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (e) {
      const is429 = e.$metadata?.httpStatusCode === 429 || e.name === 'TooManyRequestsException';
      if (!is429 || attempt === maxAttempts) throw e;
      await sleep(Math.min(300 * Math.pow(2, attempt - 1), 8000));
    }
  }
}

// Run async tasks in batches of `size` concurrently
async function batchRun(items, size, fn) {
  const results = [];
  for (let i = 0; i < items.length; i += size) {
    const batch = items.slice(i, i + size);
    const batchResults = await Promise.all(batch.map(fn));
    results.push(...batchResults);
    if (i + size < items.length) await sleep(200); // brief pause between batches
  }
  return results;
}

// For one contact: list evaluations then describe each — returns [] if none
async function getEvaluationsForContact(contactId) {
  const listRes = await withRetry(() =>
    client.send(new ListContactEvaluationsCommand({ InstanceId: INSTANCE_ID, ContactId: contactId }))
  );
  const summaries = (listRes.EvaluationSummaryList || []).filter(s => s.Status === 'SUBMITTED');
  if (!summaries.length) return [];

  const evaluations = await batchRun(summaries, 3, async (summary) => {
    const detail = await withRetry(() =>
      client.send(new DescribeContactEvaluationCommand({
        InstanceId: INSTANCE_ID,
        EvaluationId: summary.EvaluationId,
      }))
    );
    return { summary, detail };
  });
  return evaluations;
}

// Build a sectionId→title and questionId→{title, sectionTitle} map from form items
function buildFormMap(items = []) {
  const sectionMap = {};   // sectionId → title
  const questionMap = {};  // questionId → { title, sectionTitle }

  for (const item of items) {
    if (item.Section) {
      sectionMap[item.Section.RefId] = item.Section.Title;
      for (const q of item.Section.Items || []) {
        if (q.Question) {
          questionMap[q.Question.RefId] = {
            title: q.Question.Title,
            sectionTitle: item.Section.Title,
            sectionId: item.Section.RefId,
          };
        }
      }
    }
  }
  return { sectionMap, questionMap };
}

// ── Route handlers ────────────────────────────────────────────────────────────

// GET /evaluations?startTime=...&endTime=...&agentIds=id1,id2
async function handleEvaluations(params) {
  const { startTime, endTime, agentIds } = params;
  if (!startTime || !endTime) return err(400, 'startTime and endTime are required (ISO 8601)');

  const agentIdList = agentIds ? agentIds.split(',').filter(Boolean) : [];
  const contacts = await searchContacts(startTime, endTime, agentIdList);

  // Cache form definitions so we only fetch each form once
  const formCache = {};

  // Process contacts in batches of 5 concurrently to stay under rate limits
  const allEvals = await batchRun(contacts, 5, async (contact) => {
    const evals = await getEvaluationsForContact(contact.Id);
    return evals.map(e => ({ ...e, contact }));
  });

  const rows = [];
  for (const { summary, detail, contact } of allEvals.flat()) {
      const eval_ = detail.Evaluation;
      const form = detail.EvaluationForm;

      // Fetch full form definition if not cached
      const formId = form?.EvaluationFormId;
      if (formId && !formCache[formId]) {
        try {
          const formCmd = new DescribeEvaluationFormCommand({ InstanceId: INSTANCE_ID, EvaluationFormId: formId });
          const formRes = await client.send(formCmd);
          formCache[formId] = buildFormMap(formRes.EvaluationForm?.Items);
        } catch {
          formCache[formId] = { sectionMap: {}, questionMap: {} };
        }
      }
      const { sectionMap = {}, questionMap = {} } = formCache[formId] || {};

      // Build answers array: [{ questionId, questionTitle, sectionTitle, answer, score }]
      const answers = Object.entries(eval_?.Answers || {}).map(([qId, ans]) => ({
        questionId: qId,
        questionTitle: questionMap[qId]?.title || qId,
        sectionId: questionMap[qId]?.sectionId || '',
        sectionTitle: questionMap[qId]?.sectionTitle || '',
        answer: ans.Value?.StringValue ?? ans.Value?.NumericValue ?? 'N/A',
        notApplicable: ans.Value?.NotApplicable || false,
      }));

      // Section scores
      const sectionScores = Object.entries(eval_?.Scores || {}).reduce((acc, [id, sc]) => {
        const label = sectionMap[id] || id;
        acc[label] = sc.Percentage ?? null;
        return acc;
      }, {});

      rows.push({
        contactId: contact.Id,
        agentId: eval_?.Metadata?.ContactAgentId || contact.AgentInfo?.Id || '',
        callDate: contact.InitiationTimestamp,
        evalDate: eval_?.Metadata?.CreatedTime,
        evaluatorArn: summary.EvaluatorArn,
        formTitle: form?.Title || '',
        status: summary.Status,
        score: eval_?.Metadata?.Score?.Percentage ?? null,
        answers,
        sectionScores,
      });
  }

  return ok({ records: rows, total: rows.length });
}

// GET /metrics?startTime=...&endTime=...
// Returns AVG_EVALUATION_SCORE grouped by AGENT + EVALUATION_SECTION
async function handleMetrics(params) {
  const { startTime, endTime, formId } = params;
  if (!startTime || !endTime) return err(400, 'startTime and endTime are required');

  const filters = [{ FilterKey: 'QUEUE', FilterValues: [] }]; // replace with your queue filter if needed
  if (formId) filters.push({ FilterKey: 'EVALUATION_FORM', FilterValues: [formId] });

  const cmd = new GetMetricDataV2Command({
    ResourceArn: `arn:aws:connect:${process.env.AWS_REGION}:${process.env.AWS_ACCOUNT_ID}:instance/${INSTANCE_ID}`,
    StartTime: new Date(startTime),
    EndTime: new Date(endTime),
    Interval: { IntervalPeriod: 'TOTAL' },
    Filters: filters,
    Groupings: ['AGENT', 'EVALUATION_SECTION'],
    Metrics: [{ Name: 'AVG_EVALUATION_SCORE' }],
  });

  const res = await client.send(cmd);
  return ok({ metricResults: res.MetricResults || [] });
}

// GET /forms  — list all evaluation forms
async function handleForms() {
  const forms = [];
  let nextToken;
  do {
    const cmd = new ListEvaluationFormsCommand({ InstanceId: INSTANCE_ID, MaxResults: 25, ...(nextToken && { NextToken: nextToken }) });
    const res = await client.send(cmd);
    forms.push(...(res.EvaluationFormSummaryList || []));
    nextToken = res.NextToken;
  } while (nextToken);
  return ok({ forms });
}

// ── Lambda entry point ────────────────────────────────────────────────────────
exports.handler = async (event) => {
  // Handle CORS preflight
  if (event.requestContext?.http?.method === 'OPTIONS' || event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS, body: '' };
  }

  const rawPath = event.rawPath || event.path || '/';
  // Strip stage prefix (e.g. /prod/forms → /forms)
  const path = rawPath.replace(/^\/[^/]+(?=\/)/, '') || rawPath;
  const method = event.requestContext?.http?.method || event.httpMethod || 'GET';
  const params = event.queryStringParameters || {};

  try {
    if (method === 'GET' && path === '/evaluations') return await handleEvaluations(params);
    if (method === 'GET' && path === '/metrics')     return await handleMetrics(params);
    if (method === 'GET' && path === '/forms')       return await handleForms();
    return err(404, `Route not found: ${method} ${path}`);
  } catch (e) {
    console.error(e);
    return err(500, e.message || 'Internal server error');
  }
};
