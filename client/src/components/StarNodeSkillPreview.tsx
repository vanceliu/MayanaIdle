/**
 * 星盤技能節點的技能預覽（`56-star-chart.md` § 56.5）：點下這個節點後技能的樣子；比點之前變動、或隨這條技能線變動的數字標黃。
 * 預覽＝目前草稿換掉這條線的節點，再加上走到這個節點的路徑（分支上的等級節點含分支效果）；其餘配點（命星等）照目前草稿。
 * 強化／分支效果尚未生效、或與同一招已走的線衝突時不顯示。
 */
import type { ClassName } from '../models/character';
import type { StarNode } from '../models/starChart';
import { instantiateFromTemplate } from '../models/skillTemplate';
import { resolveSkill } from '../models/skillStar';
import { starPathTo } from '../models/starChart';
import { isStarEffectPending, starLineConflicts, starSkillLineOf } from '../models/starExtension';
import { SkillTooltipBody, SkillTooltipHeader, type PhysicalDamageOf } from './SkillTooltipBody';
import { SkillTooltipTags } from './SkillTagList';

/** 技能線最後一個等級節點的後綴 */
const LAST_LEVEL = { o: 'o2', branch: 'branch2', rage: 'rage2' } as const;

export function StarNodeSkillPreview({ node, classId, allocated, healOf = p => p, physicalOf }: {
  node: StarNode;
  classId: ClassName;
  allocated: ReadonlySet<string>;
  healOf?: (power: number) => number;
  physicalOf?: PhysicalDamageOf;
}) {
  const key = node.effects[0]?.key.match(/^skill:(.+):(learn|level|boost|branch|rage)$/);
  if (!key || node.classId !== classId || starLineConflicts(node.id, allocated) || isStarEffectPending(node.effects[0])) return null;
  const template = instantiateFromTemplate(key[1]);
  const prefix = /^(.+-m\d+)-/.exec(node.id)?.[1];
  if (!template || !prefix) return null;
  const line = starSkillLineOf(node.id)?.line ?? 'o';
  const base = [...allocated].filter(id => id !== node.id && !(starSkillLineOf(id)?.skill === prefix && starSkillLineOf(id)?.line === line));
  const baseSet = new Set(base);
  const reach = (target: string) => [...base, ...(starPathTo(target, baseSet) ?? [target])];
  const resolved = (starChart: string[]) => {
    const owner = { className: classId, starChart };
    return { owner, skill: resolveSkill({ ...template, lastUsedAt: 0 }, [], owner) };
  };
  const after = resolved(reach(node.id));
  const before = resolved(reach(node.id).filter(id => id !== node.id));
  const references = [resolved(reach(`${prefix}-learn`)).skill, resolved(reach(`${prefix}-${LAST_LEVEL[line]}`)).skill];
  return (
    <div className="star-skill-preview">
      <div className="star-skill-preview-title">點下後</div>
      <SkillTooltipHeader
        name={template.name} skill={after.skill} level={template.level} character={after.owner}
        tags={<SkillTooltipTags base={before.skill} shown={after.skill} />}
      />
      <SkillTooltipBody
        base={before.skill} shown={after.skill} references={references}
        healOf={healOf} physicalOf={physicalOf}
      />
    </div>
  );
}
