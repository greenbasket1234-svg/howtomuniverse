export type PlanInline = { text: string; bold?: boolean; href?: string };
export type PlanListItem = { text: PlanInline[]; checked?: boolean; depth: number };
export type PlanBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: PlanInline[] }
  | { type: 'paragraph'; lines: PlanInline[][] }
  | { type: 'quote'; lines: PlanInline[][] }
  | { type: 'list'; ordered: boolean; items: PlanListItem[] }
  | { type: 'table'; head: PlanInline[][]; rows: PlanInline[][][]; numeric: boolean[] }
  | { type: 'rule' };

export function parseInline(source: string): PlanInline[];
export function parsePlan(source: string): PlanBlock[];
