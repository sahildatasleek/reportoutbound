const BASE_URL = process.env.REACT_APP_API_URL || '';

export interface EvalRecord {
  contactId: string;
  agentId: string;
  callDate: string;
  evalDate: string;
  evaluatorArn: string;
  formTitle: string;
  status: string;
  score: number | null;
  answers: {
    questionId: string;
    questionTitle: string;
    sectionId: string;
    sectionTitle: string;
    answer: string;
    notApplicable: boolean;
  }[];
  sectionScores: Record<string, number | null>;
}

export interface EvaluationsResponse {
  records: EvalRecord[];
  total: number;
}

export interface EvalForm {
  EvaluationFormId: string;
  Title: string;
  EvaluationFormVersion: number;
  LastModifiedTime: string;
}

export interface FormsResponse {
  forms: EvalForm[];
}

async function get<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const qs = new URLSearchParams(params).toString();
  const url = `${BASE_URL}${path}${qs ? `?${qs}` : ''}`;
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export function fetchEvaluations(startTime: string, endTime: string, agentIds?: string[]): Promise<EvaluationsResponse> {
  const params: Record<string, string> = { startTime, endTime };
  if (agentIds?.length) params.agentIds = agentIds.join(',');
  return get<EvaluationsResponse>('/evaluations', params);
}

export function fetchForms(): Promise<FormsResponse> {
  return get<FormsResponse>('/forms');
}

export function fetchMetrics(startTime: string, endTime: string, formId?: string) {
  const params: Record<string, string> = { startTime, endTime };
  if (formId) params.formId = formId;
  return get('/metrics', params);
}
