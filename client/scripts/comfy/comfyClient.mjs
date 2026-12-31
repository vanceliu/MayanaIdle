/**
 * ComfyUI API client（`38-map-control.md` § 38.9「素材來源」）。
 *
 * 只走 HTTP API：POST /upload/image 上傳底圖、POST /prompt 送 workflow → 輪詢 /history/{id} → GET /view 下載。
 * 位址由環境變數 `COMFY_URL` 覆寫，預設 `http://192.168.1.106:8188`。
 */
import { randomUUID } from 'node:crypto';

export const COMFY_URL = process.env.COMFY_URL ?? 'http://192.168.1.106:8188';

const POLL_MS = 1000;
const TIMEOUT_MS = 10 * 60 * 1000;

/** 產圖引擎：turbo 不吃負面 prompt；base 有負面 prompt */
export const ENGINES = {
  turbo: { unet: 'z_image_turbo_bf16.safetensors', steps: 8, cfg: 1 },
  base: { unet: 'z_image_bf16.safetensors', steps: 30, cfg: 4 },
};

/** 結構控制模型（只配 turbo） */
export const CONTROLNET_PATCH = 'Z-Image-Turbo-Fun-Controlnet-Union.safetensors';

/** 擴寫 prompt 與評分用的文字模型（可看圖） */
export const TEXT_MODEL = 'qwen3.5_9b_w4a8_gptq.safetensors';

/**
 * Z-Image 產圖 workflow（API 格式）。
 * image（已上傳的檔名）：img2img，以該圖為起始 latent、強度 denoise。
 * control（已上傳的檔名）：結構控制圖，canny 時先抽邊緣；只能配 turbo。
 * negative：只有 base 引擎生效（turbo 一律清空）。
 */
export function zImageWorkflow({
  prompt, width, height, seed, batch = 1, prefix = 'mayana', image, denoise = 1,
  engine = 'turbo', negative = '', control, controlStrength = 1, canny = false,
}) {
  const spec = ENGINES[engine];
  if (!spec) throw new Error(`未知引擎：${engine}`);
  if (control && engine !== 'turbo') throw new Error('結構控制只能配 turbo 引擎');
  const workflow = {
    unet: { class_type: 'UNETLoader', inputs: { unet_name: spec.unet, weight_dtype: 'default' } },
    clip: { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen_3_4b.safetensors', type: 'lumina2' } },
    vae: { class_type: 'VAELoader', inputs: { vae_name: 'ae.safetensors' } },
    model: { class_type: 'ModelSamplingAuraFlow', inputs: { model: ['unet', 0], shift: 3 } },
    pos: { class_type: 'CLIPTextEncode', inputs: { clip: ['clip', 0], text: prompt } },
    neg: spec.cfg > 1
      ? { class_type: 'CLIPTextEncode', inputs: { clip: ['clip', 0], text: negative } }
      : { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['pos', 0] } },
    latent: { class_type: 'EmptySD3LatentImage', inputs: { width, height, batch_size: batch } },
    sample: {
      class_type: 'KSampler',
      inputs: {
        model: ['model', 0], positive: ['pos', 0], negative: ['neg', 0], latent_image: ['latent', 0],
        seed, steps: spec.steps, cfg: spec.cfg, sampler_name: 'res_multistep', scheduler: 'simple', denoise,
      },
    },
    decode: { class_type: 'VAEDecode', inputs: { samples: ['sample', 0], vae: ['vae', 0] } },
    save: { class_type: 'SaveImage', inputs: { images: ['decode', 0], filename_prefix: prefix } },
  };
  if (image) {
    delete workflow.latent;
    workflow.load = { class_type: 'LoadImage', inputs: { image } };
    workflow.encode = { class_type: 'VAEEncode', inputs: { pixels: ['load', 0], vae: ['vae', 0] } };
    workflow.sample.inputs.latent_image = ['encode', 0];
  }
  if (control) {
    workflow.patch = { class_type: 'ModelPatchLoader', inputs: { name: CONTROLNET_PATCH } };
    workflow.controlImage = { class_type: 'LoadImage', inputs: { image: control } };
    if (canny) workflow.canny = { class_type: 'Canny', inputs: { image: ['controlImage', 0], low_threshold: 0.4, high_threshold: 0.8 } };
    workflow.control = {
      class_type: 'ZImageFunControlnet',
      inputs: { model: ['unet', 0], model_patch: ['patch', 0], vae: ['vae', 0], strength: controlStrength, image: [canny ? 'canny' : 'controlImage', 0] },
    };
    workflow.model.inputs.model = ['control', 0];
  }
  return workflow;
}

/** 文字模型 workflow：greedy 解碼（同輸入必得同輸出）；images 為已上傳的檔名 */
export function textWorkflow({ prompt, images = [], maxLength = 1024 }) {
  const workflow = {
    clip: { class_type: 'CLIPLoader', inputs: { clip_name: TEXT_MODEL, type: 'minimax' } },
    generate: { class_type: 'TextGenerateV2', inputs: { clip: ['clip', 0], prompt, max_length: maxLength, sampling_mode: 'off', thinking: false } },
    output: { class_type: 'PreviewAny', inputs: { source: ['generate', 0] } },
  };
  images.forEach((image, i) => {
    workflow[`image${i + 1}`] = { class_type: 'LoadImage', inputs: { image } };
    workflow.generate.inputs[`images.image${i + 1}`] = [`image${i + 1}`, 0];
  });
  return workflow;
}

async function request(path, init) {
  const res = await fetch(`${COMFY_URL}${path}`, init);
  if (!res.ok) throw new Error(`ComfyUI ${path} → ${res.status} ${await res.text()}`);
  return res;
}

/** 上傳 PNG 到 ComfyUI 的 input 資料夾（同名覆寫），回傳 LoadImage 用的檔名 */
export async function uploadImage(buffer, name) {
  const form = new FormData();
  form.append('image', new Blob([buffer], { type: 'image/png' }), name);
  form.append('overwrite', 'true');
  const res = await request('/upload/image', { method: 'POST', body: form });
  return (await res.json()).name;
}

/** 把 workflow 排進佇列，回傳 prompt id */
export async function queueWorkflow(workflow) {
  const res = await request('/prompt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow, client_id: randomUUID() }),
  });
  const { prompt_id: promptId, node_errors: nodeErrors } = await res.json();
  if (nodeErrors && Object.keys(nodeErrors).length > 0) {
    throw new Error(`ComfyUI node errors: ${JSON.stringify(nodeErrors)}`);
  }
  return promptId;
}

/** 等 prompt 完成，回傳各輸出節點的結果 */
async function waitForOutputs(promptId) {
  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    const history = await (await request(`/history/${promptId}`)).json();
    const entry = history[promptId];
    if (entry?.status?.status_str === 'error') {
      throw new Error(`ComfyUI 執行失敗：${JSON.stringify(entry.status.messages)}`);
    }
    if (entry?.status?.completed) return Object.values(entry.outputs);
    await new Promise(resolve => setTimeout(resolve, POLL_MS));
  }
  throw new Error(`ComfyUI 逾時：${promptId}`);
}

/** 等 prompt 完成，回傳所有輸出圖的 PNG Buffer */
export async function waitForImages(promptId) {
  const images = (await waitForOutputs(promptId)).flatMap(out => out.images ?? []);
  return await Promise.all(images.map(async img => {
    const query = new URLSearchParams({ filename: img.filename, subfolder: img.subfolder, type: img.type });
    return Buffer.from(await (await request(`/view?${query}`)).arrayBuffer());
  }));
}

/** 等 prompt 完成，回傳第一個文字輸出 */
export async function waitForText(promptId) {
  const text = (await waitForOutputs(promptId)).flatMap(out => out.text ?? [])[0];
  if (text === undefined) throw new Error(`ComfyUI 沒有文字輸出：${promptId}`);
  return text;
}

/** 送出 workflow，等完成後回傳所有輸出圖的 PNG Buffer */
export async function runWorkflow(workflow) {
  return waitForImages(await queueWorkflow(workflow));
}

/** 送出文字模型 workflow，回傳產出的文字 */
export async function runText(workflow) {
  return waitForText(await queueWorkflow(workflow));
}
