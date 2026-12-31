/** 候選產圖流程（`38-map-control.md` § 38.9「候選產圖」） */
import { describe, expect, it } from 'vitest';
import { ENGINES, textWorkflow, zImageWorkflow } from '../../../scripts/comfy/comfyClient.mjs';
import { monsterPrompt } from '../../../scripts/comfy/monsterJobs.mjs';
import {
  PIPELINE_KINDS, UI_REQUEST_PLACEHOLDER, checkCandidate, contactSheetHtml, expansionRequest, judgeRequest, parseExpansion, parseJudgement, parseJsonReply,
  rankCandidates, uiWorkflow,
} from '../../../scripts/comfy/pipeline.mjs';
import type { Candidate } from '../../../scripts/comfy/pipeline.mjs';
import { createImage } from '../../../scripts/comfy/postprocess.mjs';
import type { RgbaImage as Img } from '../../../scripts/comfy/postprocess.mjs';

type Workflow = Record<string, { class_type: string; inputs: Record<string, unknown> }>;

function canvas(width: number, height: number, color: [number, number, number] = [255, 0, 255]): Img {
  const img = createImage(width, height);
  for (let i = 0; i < img.data.length; i += 4) img.data.set([...color, 255], i);
  return img;
}

function rect(img: Img, x: number, y: number, w: number, h: number): void {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) img.data.set([40, 120, 40, 255], (yy * img.width + xx) * 4);
  }
}

describe('zImageWorkflow 引擎與結構控制', () => {
  it('turbo 清空負面 prompt', () => {
    const wf = zImageWorkflow({ prompt: 'p', negative: 'n', width: 64, height: 32, seed: 1 }) as Workflow;
    expect(wf.neg.class_type).toBe('ConditioningZeroOut');
    expect(wf.sample.inputs.steps).toBe(ENGINES.turbo.steps);
    expect(wf.sample.inputs.cfg).toBe(ENGINES.turbo.cfg);
  });

  it('base 編碼負面 prompt、換模型與步數', () => {
    const wf = zImageWorkflow({ prompt: 'p', negative: 'n', width: 64, height: 32, seed: 1, engine: 'base' }) as Workflow;
    expect(wf.neg).toEqual({ class_type: 'CLIPTextEncode', inputs: { clip: ['clip', 0], text: 'n' } });
    expect(wf.unet.inputs.unet_name).toBe(ENGINES.base.unet);
    expect(wf.sample.inputs.steps).toBe(ENGINES.base.steps);
    expect(wf.sample.inputs.cfg).toBe(ENGINES.base.cfg);
  });

  it('control 經 ZImageFunControlnet 接到取樣模型；canny 時先抽邊緣', () => {
    const wf = zImageWorkflow({ prompt: 'p', width: 64, height: 32, seed: 1, control: 'c.png', controlStrength: 0.6, canny: true }) as Workflow;
    expect(wf.controlImage.inputs.image).toBe('c.png');
    expect(wf.canny.inputs.image).toEqual(['controlImage', 0]);
    expect(wf.control.inputs.image).toEqual(['canny', 0]);
    expect(wf.control.inputs.strength).toBe(0.6);
    expect(wf.model.inputs.model).toEqual(['control', 0]);
  });

  it('control 不抽邊緣時直接用控制圖', () => {
    const wf = zImageWorkflow({ prompt: 'p', width: 64, height: 32, seed: 1, control: 'c.png' }) as Workflow;
    expect(wf.canny).toBeUndefined();
    expect(wf.control.inputs.image).toEqual(['controlImage', 0]);
  });

  it('control 配 base 丟錯', () => {
    expect(() => zImageWorkflow({ prompt: 'p', width: 64, height: 32, seed: 1, engine: 'base', control: 'c.png' })).toThrow();
  });
});

describe('textWorkflow', () => {
  it('greedy 解碼、圖依序接到 images', () => {
    const wf = textWorkflow({ prompt: 'q', images: ['a.png', 'b.png'] }) as Workflow;
    expect(wf.generate.inputs.sampling_mode).toBe('off');
    expect(wf.image2.inputs.image).toBe('b.png');
    expect(wf.generate.inputs['images.image1']).toEqual(['image1', 0]);
    expect(wf.generate.inputs['images.image2']).toEqual(['image2', 0]);
  });
});

describe('uiWorkflow', () => {
  it('需求取代指令佔位字，擴寫結果接到正負面 prompt，評分看產出圖', () => {
    const wf = uiWorkflow({ engine: 'base', width: 64, height: 64, request: 'req' }) as Workflow;
    expect(wf.request.inputs.value).toBe('req');
    expect(wf.expandTemplate.inputs.value).toContain(UI_REQUEST_PLACEHOLDER);
    expect(wf.expandPrompt.inputs.replace).toEqual(['request', 0]);
    expect(wf.expand.inputs.prompt).toEqual(['expandPrompt', 0]);
    expect(wf.pos.inputs.text).toEqual(['positiveText', 0]);
    expect(wf.neg.inputs.text).toEqual(['negativeText', 0]);
    expect(wf.judge.inputs['images.image1']).toEqual(['decode', 0]);
  });

  it('turbo 不接負面 prompt', () => {
    const wf = uiWorkflow({ engine: 'turbo', width: 64, height: 64 }) as Workflow;
    expect(wf.neg.class_type).toBe('ConditioningZeroOut');
  });

  it('所有連線都指向存在的節點', () => {
    const wf = uiWorkflow({ engine: 'base', width: 64, height: 64 }) as Workflow;
    const links = Object.values(wf).flatMap(node => Object.values(node.inputs).filter(Array.isArray)) as [string, number][];
    for (const [source] of links) expect(wf[source]).toBeDefined();
  });
});

describe('PIPELINE_KINDS', () => {
  it('monster 沿用體型模板 prompt', () => {
    expect(PIPELINE_KINDS.monster.prompt({ subject: 'a slime', body: 'creature' })).toBe(monsterPrompt('a slime', 'creature'));
  });

  it('free 原樣使用', () => {
    expect(PIPELINE_KINDS.free.prompt({ subject: 'anything' })).toBe('anything');
  });
});

describe('擴寫與評分指令', () => {
  it('包含原始 prompt', () => {
    expect(expansionRequest('RAW PROMPT')).toContain('RAW PROMPT');
    expect(judgeRequest('RAW PROMPT')).toContain('RAW PROMPT');
  });
});

describe('parseJsonReply', () => {
  it('容許 ``` 區塊與前後文字', () => {
    expect(parseJsonReply('ok\n```json\n{"a": 1}\n```')).toEqual({ a: 1 });
  });

  it('沒有 JSON 時丟錯', () => {
    expect(() => parseJsonReply('nothing')).toThrow();
  });
});

describe('parseExpansion', () => {
  it('取出正負面並去頭尾空白', () => {
    expect(parseExpansion('{"positive": " a ", "negative": " b "}')).toEqual({ positive: 'a', negative: 'b' });
  });

  it('缺 positive 時丟錯', () => {
    expect(() => parseExpansion('{"negative": "b"}')).toThrow();
  });
});

describe('parseJudgement', () => {
  it('subject 為達成比例 × 10、missing 列出未達成項目', () => {
    const reply = '{"checks": [{"requirement": "ears", "met": true}, {"requirement": "tunic", "met": false}, {"requirement": "no shadow", "met": true}], "style": 8}';
    expect(parseJudgement(reply)).toEqual({ subject: 6.7, style: 8, missing: 'tunic' });
  });

  it('style 夾在 0～10、非數字為 0', () => {
    expect(parseJudgement('{"checks": [{"requirement": "a", "met": true}], "style": 12}').style).toBe(10);
    expect(parseJudgement('{"checks": [{"requirement": "a", "met": true}], "style": "x"}').style).toBe(0);
  });

  it('沒有 checks 時丟錯', () => {
    expect(() => parseJudgement('{"style": 8}')).toThrow();
  });
});

describe('checkCandidate', () => {
  it('monster 切得出三視圖才通過', () => {
    const ok = canvas(300, 80);
    rect(ok, 20, 10, 40, 50);
    rect(ok, 120, 10, 40, 50);
    rect(ok, 220, 10, 40, 50);
    expect(checkCandidate('monster', ok).ok).toBe(true);
    const two = canvas(300, 80);
    rect(two, 20, 10, 40, 50);
    rect(two, 220, 10, 40, 50);
    expect(checkCandidate('monster', two)).toEqual({ ok: false, reason: '只切出 2 個視圖' });
  });

  it('object 背景沒有鍵出時不通過', () => {
    const ok = canvas(100, 100);
    rect(ok, 30, 30, 40, 40);
    expect(checkCandidate('object', ok).ok).toBe(true);
    expect(checkCandidate('object', canvas(100, 100, [40, 120, 40])).ok).toBe(false);
  });

  it('texture 不檢查', () => {
    expect(checkCandidate('texture', canvas(10, 10)).ok).toBe(true);
  });
});

describe('rankCandidates', () => {
  it('通過檢查優先，再依總分，同分 seed 小者在前', () => {
    const judged = (seed: number, ok: boolean, subject: number, style: number): Candidate =>
      ({ seed, check: { ok }, judgement: { subject, style, missing: '' } });
    const ranked = rankCandidates([
      judged(1, false, 10, 10),
      judged(2, true, 6, 6),
      judged(3, true, 9, 8),
      judged(4, true, 8, 9),
      { seed: 5, check: { ok: true } },
    ]);
    expect(ranked.map(c => c.seed)).toEqual([3, 4, 2, 5, 1]);
  });
});

describe('contactSheetHtml', () => {
  it('依排名列出、前幾名加框、跳脫文字', () => {
    const html = contactSheetHtml({
      name: 'n', rawPrompt: '<raw>', positive: 'p', negative: 'q', engine: 'turbo', top: 1,
      ranked: [{ seed: 7, check: { ok: true } }, { seed: 3, check: { ok: false, reason: 'bad' } }],
    });
    expect(html.indexOf('7.png')).toBeLessThan(html.indexOf('3.png'));
    expect(html).toContain('class="top"');
    expect(html).toContain('&lt;raw&gt;');
    expect(html).toContain('檢查失敗：bad');
  });
});
