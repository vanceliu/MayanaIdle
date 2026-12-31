export const COMFY_URL: string;

export type Engine = 'turbo' | 'base';

export const ENGINES: Record<Engine, { unet: string; steps: number; cfg: number }>;
export const CONTROLNET_PATCH: string;
export const TEXT_MODEL: string;

export function zImageWorkflow(options: {
  prompt: string;
  width: number;
  height: number;
  seed: number;
  batch?: number;
  prefix?: string;
  /** 已上傳的底圖檔名；有值時為 img2img */
  image?: string;
  denoise?: number;
  engine?: Engine;
  /** 只有 base 引擎生效 */
  negative?: string;
  /** 已上傳的結構控制圖檔名；只能配 turbo */
  control?: string;
  controlStrength?: number;
  /** 控制圖先抽邊緣 */
  canny?: boolean;
}): Record<string, unknown>;

export function textWorkflow(options: { prompt: string; images?: string[]; maxLength?: number }): Record<string, unknown>;

export function uploadImage(buffer: Buffer, name: string): Promise<string>;
export function queueWorkflow(workflow: Record<string, unknown>): Promise<string>;
export function waitForImages(promptId: string): Promise<Buffer[]>;
export function waitForText(promptId: string): Promise<string>;
export function runWorkflow(workflow: Record<string, unknown>): Promise<Buffer[]>;
export function runText(workflow: Record<string, unknown>): Promise<string>;
