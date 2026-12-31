import type { MonsterBody } from './monsterJobs.mjs';
import type { RgbaImage } from './postprocess.mjs';

export type PipelineKind = 'monster' | 'object' | 'texture' | 'free';

export interface PipelineRequest {
  subject: string;
  /** monster 的體型模板 */
  body?: MonsterBody;
  /** object 的底色描述 */
  background?: string;
}

export const PIPELINE_KINDS: Record<PipelineKind, { width: number; height: number; prompt: (request: PipelineRequest) => string }>;

export interface Judgement {
  subject: number;
  style: number;
  missing: string;
}

export interface Candidate {
  seed: number;
  check: { ok: boolean; reason?: string };
  judgement?: Judgement;
}

export const UI_REQUEST_PLACEHOLDER: string;
export function uiWorkflow(options: { engine: import('./comfyClient.mjs').Engine; width: number; height: number; request?: string }): Record<string, unknown>;
export function expansionRequest(rawPrompt: string): string;
export function judgeRequest(rawPrompt: string): string;
export function parseJsonReply(text: string): Record<string, unknown>;
export function parseExpansion(text: string): { positive: string; negative: string };
export function parseJudgement(text: string): Judgement;
export function checkCandidate(kind: PipelineKind, raw: RgbaImage): { ok: boolean; reason?: string };
export function rankCandidates<T extends Candidate>(candidates: T[]): T[];
export function contactSheetHtml(options: {
  name: string;
  rawPrompt: string;
  positive: string;
  negative: string;
  engine: string;
  ranked: Candidate[];
  top: number;
}): string;
