import type { Drive, EventKind } from './sim';

const rules = [
  { label: '車線変更', max: 30, kind: 'denied', deduction: 10 },
  { label: '車間距離', max: 25, kind: 'headway', deduction: 5 },
  { label: '速度管理', max: 20, kind: 'speed', deduction: 5 },
  { label: '経路選択', max: 15, kind: 'wrong-branch', deduction: 5 },
  { label: '滑らかな操作', max: 10, kind: 'rough', deduction: 2 },
] satisfies { label: string; max: number; kind: EventKind; deduction: number }[];

export function evaluate(drive: Drive) {
  const routeReached = drive.status === 'arrived';
  const categories = rules.map(rule => {
    const count = drive.logs.filter(event => event.kind === rule.kind).length;
    const extra = rule.kind === 'wrong-branch' && !routeReached ? 5 : 0;
    return { ...rule, count, score: Math.max(0, rule.max - rule.deduction * count - extra) };
  });
  const safety = categories.slice(0, 3).reduce((sum, category) => sum + category.score, 0);
  return {
    categories, safety, routeReached, safetyPass: safety >= 60 && drive.status !== 'collision',
    total: categories.reduce((sum, category) => sum + category.score, 0),
  };
}
