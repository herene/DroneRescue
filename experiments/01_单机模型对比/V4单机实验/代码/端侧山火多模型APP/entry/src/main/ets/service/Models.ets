export interface CaseDef {
  id: string;
  file: string;
  label: string;
  person: boolean;
  group: string;
  source: string;
}

export interface TrialDef {
  trial_id: string;
  case_id: string;
  repeat: number;
  condition: string;
  warmup: boolean;
}

export interface TrialResult {
  trialId: string;
  caseId: string;
  condition: string;
  repeat: number;
  warmup: boolean;
  latencyMs: number;
  networkOk: boolean;
  predictionKnown: boolean;
  prediction: boolean;
  label: boolean;
  correct: boolean;
  error: string;
  response: string;
  timestamp: number;
}

export interface LocalYoloResponse {
  ok: boolean;
  person: boolean;
  persons: number;
  elapsed_ms: number;
  run_cost_us: number;
}

export interface BridgeResponse {
  ok: boolean;
  text: string;
  returncode: number;
  elapsed_ms: number;
  timed_out: boolean;
  request_id: string;
  image_path: string;
}

export interface PersonFlag {
  person?: boolean;
}
