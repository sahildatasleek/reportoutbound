import React, { useState, useMemo, useEffect, useCallback } from 'react';
import DatePicker from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';
import { evaluationData } from './data';
import { EvaluationRecord } from './types';
import { fetchEvaluations, fetchForms, EvalRecord, EvalForm } from './api';
import { ChevronUp, ChevronDown, ChevronsUpDown, Search, X, RefreshCw, AlertCircle } from 'lucide-react';

const MONTH_NAMES: Record<number, string> = { 1:'January',2:'February',3:'March',4:'April',5:'May',6:'June',7:'July',8:'August',9:'September',10:'October',11:'November',12:'December' };

const USE_LIVE_API = Boolean(process.env.REACT_APP_API_URL);

const STATIC_COLUMNS: { key: keyof EvaluationRecord; label: string; short: string }[] = [
  { key: 'callDate',  label: 'Call Date',  short: 'Call Date' },
  { key: 'evalDate',  label: 'Eval Date',  short: 'Eval Date' },
  { key: 'month',     label: 'Month',      short: 'Month' },
  { key: 'evaluator', label: 'Evaluator',  short: 'Evaluator' },
  { key: 'agent',     label: 'Agent',      short: 'Agent' },
  { key: 'score',     label: 'Score',      short: 'Score' },
  { key: 'q1_1', label: '1.1 Used standard greeting supported by a warm, friendly tone of voice.', short: '1.1' },
  { key: 'q1_2', label: '1.2 Provided call monitoring/recording disclaimer statement.', short: '1.2' },
  { key: 'q1_3', label: '1.3 Confirmed member name (guardian/caregiver) and member DOB.', short: '1.3' },
  { key: 'q1_4', label: '1.4 Explained purpose of the call.', short: '1.4' },
  { key: 'q1_5', label: '1.5 Confirmed member has not experienced a recent fall requiring additional assessment.', short: '1.5' },
  { key: 'q2_1', label: '2.1 Made empathetic statements when appropriate.', short: '2.1' },
  { key: 'q2_2', label: '2.2 Maintained professional social interaction and composure throughout the call.', short: '2.2' },
  { key: 'q2_3', label: '2.3 Communication skill set(s).', short: '2.3' },
  { key: 'q2_4', label: '2.4 Focus on can-do language and respect for Sagility Care Management and customer.', short: '2.4' },
  { key: 'q2_5', label: '2.5 Maintained control of the call.', short: '2.5' },
  { key: 'q2_6', label: '2.6 Demonstrate effective listening skills.', short: '2.6' },
  { key: 'q3_1', label: '3.1 Accurately identified barrier.', short: '3.1' },
  { key: 'q3_2', label: '3.2 Made an effective and accurate recommendation(s).', short: '3.2' },
];

const STATIC_SECTION_HEADERS = [
  { label: 'Section 1 – Opening', span: 5 },
  { label: 'Section 2 – During Call', span: 6 },
  { label: 'Section 3 – Closing', span: 2 },
];

const QUESTION_KEYS = ['q1_1','q1_2','q1_3','q1_4','q1_5','q2_1','q2_2','q2_3','q2_4','q2_5','q2_6','q3_1','q3_2'] as (keyof EvaluationRecord)[];

type SortDir = 'asc' | 'desc' | null;

function cellClass(val: string | number): string {
  if (val === 'Yes') return 'cell-yes';
  if (val === 'No')  return 'cell-no';
  if (val === '#N/A' || val === 'N/A') return 'cell-na';
  return '';
}

function ScoreBadge({ score }: { score: number | null }) {
  if (score === null) return <span className="cell-na">—</span>;
  const color = score === 100 ? '#15803d' : score >= 90 ? '#ca8a04' : '#b91c1c';
  return (
    <span style={{ background: color, color: '#fff', borderRadius: 9999, padding: '2px 10px', fontWeight: 700, fontSize: 13 }}>
      {score}
    </span>
  );
}

function SortIcon({ dir }: { dir: SortDir }) {
  if (dir === 'asc')  return <ChevronUp size={13} />;
  if (dir === 'desc') return <ChevronDown size={13} />;
  return <ChevronsUpDown size={13} style={{ opacity: 0.35 }} />;
}

function flattenLiveRecord(r: EvalRecord): Record<string, string | number> {
  const row: Record<string, string | number> = {
    callDate:  r.callDate ? new Date(r.callDate).toLocaleDateString() : '—',
    evalDate:  r.evalDate ? new Date(r.evalDate).toLocaleDateString() : '—',
    agent:     r.agentId,
    evaluator: r.evaluatorArn?.split('/').pop() || r.evaluatorArn || '—',
    score:     r.score ?? 0,
    formTitle: r.formTitle,
    status:    r.status,
  };
  // Use questionTitle as the key so columns show human-readable names
  for (const ans of r.answers || []) {
    const key = ans.questionTitle || ans.questionId;
    row[key] = ans.notApplicable ? 'N/A' : String(ans.answer);
  }
  return row;
}

// Build column + section-header definitions from the first record's answers
function buildLiveColumns(records: EvalRecord[]): {
  metaCols: { key: string; label: string }[];
  sections: { label: string; span: number }[];
  questionCols: { key: string; label: string; short: string }[];
} {
  const metaCols = [
    { key: 'callDate',  label: 'Call Date' },
    { key: 'evalDate',  label: 'Eval Date' },
    { key: 'agent',     label: 'Agent' },
    { key: 'evaluator', label: 'Evaluator' },
    { key: 'score',     label: 'Score' },
    { key: 'formTitle', label: 'Form' },
    { key: 'status',    label: 'Status' },
  ];

  if (!records.length) return { metaCols, sections: [], questionCols: [] };

  // Collect ordered unique questions with their section from the first submitted record
  const submitted = records.find(r => r.answers?.length > 0);
  if (!submitted) return { metaCols, sections: [], questionCols: [] };

  // Group questions by section, preserving order
  const sectionOrder: string[] = [];
  const sectionQuestions: Record<string, { key: string; label: string; short: string }[]> = {};

  for (const ans of submitted.answers) {
    const section = ans.sectionTitle || 'Other';
    const key = ans.questionTitle || ans.questionId;
    if (!sectionQuestions[section]) {
      sectionQuestions[section] = [];
      sectionOrder.push(section);
    }
    if (!sectionQuestions[section].some(q => q.key === key)) {
      sectionQuestions[section].push({ key, label: key, short: '' }); // short filled below
    }
  }

  // Assign short labels as "S.Q" numbers (section index . question index)
  sectionOrder.forEach((section, si) => {
    sectionQuestions[section].forEach((q, qi) => {
      q.short = `${si + 1}.${qi + 1}`;
    });
  });

  const sections = sectionOrder.map(s => ({ label: s, span: sectionQuestions[s].length }));
  const questionCols = sectionOrder.flatMap(s => sectionQuestions[s]);

  return { metaCols, sections, questionCols };
}

const DATE_PRESETS = [
  { label: 'Last 7 days',  getDates: () => ({ s: new Date(Date.now() - 7  * 86400000), e: new Date() }) },
  { label: 'Last 30 days', getDates: () => ({ s: new Date(Date.now() - 30 * 86400000), e: new Date() }) },
  {
    label: 'This month',
    getDates: () => {
      const now = new Date();
      return { s: new Date(now.getFullYear(), now.getMonth(), 1), e: now };
    },
  },
  {
    label: 'Last month',
    getDates: () => {
      const now = new Date();
      return {
        s: new Date(now.getFullYear(), now.getMonth() - 1, 1),
        e: new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59),
      };
    },
  },
];

export default function EvaluationReport() {
  const [sortKey, setSortKey]   = useState<string | null>(null);
  const [sortDir, setSortDir]   = useState<SortDir>(null);
  const [search, setSearch]     = useState('');
  const [monthFilter, setMonthFilter] = useState<number | 'all'>('all');
  const [agentFilter, setAgentFilter] = useState<string>('all');

  // Date range — stored as Date objects for react-datepicker
  const [startDate, setStartDate] = useState<Date>(new Date(Date.now() - 30 * 86400000));
  const [endDate,   setEndDate]   = useState<Date>(new Date());

  const [forms,           setForms]           = useState<EvalForm[]>([]);
  const [liveRows,        setLiveRows]        = useState<Record<string, string | number>[]>([]);
  const [loading,         setLoading]         = useState(false);
  const [apiError,        setApiError]        = useState<string | null>(null);
  const [liveMetaCols,    setLiveMetaCols]    = useState<{ key: string; label: string }[]>([]);
  const [liveSections,    setLiveSections]    = useState<{ label: string; span: number }[]>([]);
  const [liveQuestionCols,setLiveQuestionCols]= useState<{ key: string; label: string; short: string }[]>([]);

  useEffect(() => {
    if (!USE_LIVE_API) return;
    fetchForms().then(res => setForms(res.forms)).catch(() => {});
  }, []);

  const loadLiveData = useCallback(async () => {
    setLoading(true);
    setApiError(null);
    try {
      const res = await fetchEvaluations(startDate.toISOString(), endDate.toISOString());
      const rows = res.records.map(flattenLiveRecord);
      setLiveRows(rows);
      const { metaCols, sections, questionCols } = buildLiveColumns(res.records);
      setLiveMetaCols(metaCols);
      setLiveSections(sections);
      setLiveQuestionCols(questionCols);
    } catch (e: any) {
      setApiError(e.message || 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  const staticAgents = useMemo(() => Array.from(new Set(evaluationData.map(d => d.agent))).sort((a, b) => a.localeCompare(b)), []);
  const staticMonths = useMemo(() => Array.from(new Set(evaluationData.map(d => d.month))).sort((a, b) => a - b), []);

  const staticFiltered = useMemo(() => {
    let rows = evaluationData.filter(r => {
      const d = new Date(r.callDate);
      return d >= startDate && d <= endDate;
    });
    if (monthFilter !== 'all') rows = rows.filter(r => r.month === monthFilter);
    if (agentFilter !== 'all') rows = rows.filter(r => r.agent === agentFilter);
    if (search.trim()) {
      const s = search.toLowerCase();
      rows = rows.filter(r => r.agent.toLowerCase().includes(s) || r.evaluator.toLowerCase().includes(s) || r.callDate.includes(s));
    }
    if (sortKey && sortDir) {
      rows = [...rows].sort((a, b) => {
        const av = (a as any)[sortKey], bv = (b as any)[sortKey];
        let cmp = 0;
        if (av < bv) cmp = -1;
        else if (av > bv) cmp = 1;
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }
    return rows;
  }, [startDate, endDate, monthFilter, agentFilter, search, sortKey, sortDir]);

  const liveFiltered = useMemo(() => {
    let rows = liveRows;
    if (search.trim()) {
      const s = search.toLowerCase();
      rows = rows.filter(r => String(r.agent).toLowerCase().includes(s) || String(r.callDate).includes(s));
    }
    if (sortKey && sortDir) {
      rows = [...rows].sort((a, b) => {
        const av = a[sortKey], bv = b[sortKey];
        let cmp = 0;
        if (av < bv) cmp = -1;
        else if (av > bv) cmp = 1;
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }
    return rows;
  }, [liveRows, search, sortKey, sortDir]);

  function handleSort(key: string) {
    if (sortKey === key) {
      if (sortDir === 'asc')        setSortDir('desc');
      else if (sortDir === 'desc') { setSortDir(null); setSortKey(null); }
      else                          setSortDir('asc');
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  const displayRows  = USE_LIVE_API ? liveFiltered : staticFiltered;
  const scores       = displayRows.map(r => Number(r.score)).filter(s => !Number.isNaN(s));
  const avgScore     = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : '—';
  const perfectCount = scores.filter(s => s === 100).length;

  const fmt = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  return (
    <div className="report-root">
      {/* Header */}
      <div className="report-header">
        <div>
          <h1 className="report-title">Call Evaluation Report</h1>
          <p className="report-subtitle">
            {USE_LIVE_API ? 'Live — Amazon Connect' : 'Demo data — set REACT_APP_API_URL to connect to Amazon Connect'}
          </p>
        </div>
        <div className="summary-cards">
          <div className="summary-card">
            <span className="summary-label">Total Evaluations</span>
            <span className="summary-value">{displayRows.length}</span>
          </div>
          <div className="summary-card">
            <span className="summary-label">Avg Score</span>
            <span className="summary-value" style={{ color: '#2563eb' }}>{avgScore}</span>
          </div>
          <div className="summary-card">
            <span className="summary-label">Perfect (100)</span>
            <span className="summary-value" style={{ color: '#15803d' }}>{perfectCount}</span>
          </div>
        </div>
      </div>

      {/* Date range controls — always visible */}
      <div className="api-controls">
        <div className="preset-btns">
          {DATE_PRESETS.map(p => (
            <button
              key={p.label}
              className="btn-preset"
              onClick={() => { const { s, e } = p.getDates(); setStartDate(s); setEndDate(e); }}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="date-range-picker">
          <span className="date-range-label">Date Range</span>
          <div className="date-range-inputs">
            <DatePicker
              selected={startDate}
              onChange={(date: Date | null) => { if (date) setStartDate(date); }}
              selectsStart
              startDate={startDate}
              endDate={endDate}
              maxDate={endDate}
              dateFormat="MMM d, yyyy"
              className="date-input"
              placeholderText="Start date"
            />
            <span className="date-sep">→</span>
            <DatePicker
              selected={endDate}
              onChange={(date: Date | null) => { if (date) setEndDate(date); }}
              selectsEnd
              startDate={startDate}
              endDate={endDate}
              minDate={startDate}
              maxDate={new Date()}
              dateFormat="MMM d, yyyy"
              className="date-input"
              placeholderText="End date"
            />
          </div>
          <span className="date-range-display">{fmt(startDate)} – {fmt(endDate)}</span>
        </div>

        {forms.length > 0 && (
          <select className="filter-select">
            <option value="">All Forms</option>
            {forms.map(f => <option key={f.EvaluationFormId} value={f.EvaluationFormId}>{f.Title}</option>)}
          </select>
        )}

        {USE_LIVE_API && (
          <button className="btn-load" onClick={loadLiveData} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            {loading ? 'Loading…' : 'Load Data'}
          </button>
        )}
      </div>

      {/* Error banner */}
      {apiError && (
        <div className="error-banner">
          <AlertCircle size={15} />
          {apiError}
        </div>
      )}

      {/* Filters */}
      <div className="filters-bar">
        <div className="search-wrap">
          <Search size={15} className="search-icon" />
          <input className="search-input" placeholder="Search agent, date…" value={search} onChange={e => setSearch(e.target.value)} />
          {search && <button className="search-clear" onClick={() => setSearch('')}><X size={13} /></button>}
        </div>
        {!USE_LIVE_API && (
          <>
            <select className="filter-select" value={monthFilter} onChange={e => setMonthFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
              <option value="all">All Months</option>
              {staticMonths.map(m => <option key={m} value={m}>{MONTH_NAMES[m]}</option>)}
            </select>
            <select className="filter-select" value={agentFilter} onChange={e => setAgentFilter(e.target.value)}>
              <option value="all">All Agents</option>
              {staticAgents.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </>
        )}
      </div>

      {/* Static table */}
      {!USE_LIVE_API && (
        <div className="table-scroll">
          <table className="eval-table">
            <thead>
              <tr>
                <th colSpan={6} className="th-meta" />
                {STATIC_SECTION_HEADERS.map(s => (
                  <th key={s.label} colSpan={s.span} className="th-section">{s.label}</th>
                ))}
              </tr>
              <tr>
                {STATIC_COLUMNS.map(col => (
                  <th key={col.key} className={`th-col ${col.key.startsWith('q') ? 'th-q' : ''}`} onClick={() => handleSort(col.key)} title={col.label}>
                    <span className="th-inner">
                      {col.key.startsWith('q') ? col.short : col.label}
                      <SortIcon dir={sortKey === col.key ? sortDir : null} />
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {staticFiltered.length === 0
                ? <tr><td colSpan={STATIC_COLUMNS.length} className="empty-row">No records match the current filters.</td></tr>
                : staticFiltered.map((row, i) => (
                  <tr key={i} className={i % 2 === 0 ? 'tr-even' : 'tr-odd'}>
                    <td className="td-base">{row.callDate}</td>
                    <td className="td-base">{row.evalDate}</td>
                    <td className="td-base">{MONTH_NAMES[row.month]}</td>
                    <td className="td-base td-small">{row.evaluator}</td>
                    <td className="td-base td-agent">{row.agent}</td>
                    <td className="td-base td-center"><ScoreBadge score={row.score} /></td>
                    {QUESTION_KEYS.map(k => (
                      <td key={k} className={`td-base td-center ${cellClass(row[k] as string)}`}>{row[k] as string}</td>
                    ))}
                  </tr>
                ))
              }
            </tbody>
          </table>
        </div>
      )}

      {/* Live table */}
      {USE_LIVE_API && liveFiltered.length > 0 && (
        <div className="table-scroll">
          <table className="eval-table">
            <thead>
              {/* Section header row */}
              <tr>
                <th colSpan={liveMetaCols.length} className="th-meta" />
                {liveSections.map(s => (
                  <th key={s.label} colSpan={s.span} className="th-section">{s.label}</th>
                ))}
              </tr>
              {/* Column header row */}
              <tr>
                {liveMetaCols.map(col => (
                  <th key={col.key} className="th-col" onClick={() => handleSort(col.key)} title={col.label}>
                    <span className="th-inner">
                      {col.label}
                      <SortIcon dir={sortKey === col.key ? sortDir : null} />
                    </span>
                  </th>
                ))}
                {liveQuestionCols.map(col => (
                  <th key={col.key} className="th-col th-q" onClick={() => handleSort(col.key)} title={col.label}>
                    <span className="th-inner">
                      {col.short}
                      <SortIcon dir={sortKey === col.key ? sortDir : null} />
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {liveFiltered.map((row, i) => (
                <tr key={i} className={i % 2 === 0 ? 'tr-even' : 'tr-odd'}>
                  {liveMetaCols.map(col => (
                    <td key={col.key} className={`td-base ${col.key === 'score' ? 'td-center' : ''}`}>
                      {col.key === 'score'
                        ? <ScoreBadge score={row[col.key] as number} />
                        : String(row[col.key] ?? '—')}
                    </td>
                  ))}
                  {liveQuestionCols.map(col => (
                    <td key={col.key} className={`td-base td-center ${cellClass(String(row[col.key] ?? ''))}`}>
                      {String(row[col.key] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {USE_LIVE_API && !loading && liveFiltered.length === 0 && !apiError && (
        <div className="empty-state">Click <strong>Load Data</strong> to fetch evaluations from Amazon Connect.</div>
      )}

      <p className="row-count">{displayRows.length} record{displayRows.length !== 1 ? 's' : ''} shown</p>
    </div>
  );
}
