export interface Scale {
  kind: 'percent' | 'gpa4' | 'custom';
  max: number;
  pass?: number;
}

export interface Part {
  id: string;
  name: string;
  weight: number;
  score?: number;
  date?: string;
  examId?: string;
}

export interface Course {
  id: string;
  name: string;
  credits?: number;
  target?: number;
  term?: string;
  archived?: boolean;
  parts: Part[];
}

export interface GradesDoc {
  scale: Scale;
  terms?: string[];
  courses: Course[];
}

export const emptyGrades = (): GradesDoc => ({ scale: { kind: 'percent', max: 100 }, courses: [] });

export function gradeTotals(parts: Part[]) {
  let scored = 0;
  let remaining = 0;
  let points = 0;
  for (const { score, weight } of parts) {
    if (score == null) remaining += weight;
    else {
      scored += weight;
      points += score * weight;
    }
  }
  return { scored, remaining, points, total: scored + remaining, average: scored > 0 ? points / scored : undefined };
}

type Totals = ReturnType<typeof gradeTotals>;

export function projectedGrade({ points, remaining, total }: Totals, remainingScore: number) {
  return total > 0 ? (points + remainingScore * remaining) / total : undefined;
}

export function requiredGrade(totals: Totals, target: number, max: number) {
  const { points, remaining, total } = totals;
  if (total <= 0) return { status: 'noWeights' } as const;
  const needed = target * total - points;
  const tolerance = Number.EPSILON * Math.max(target, max) * total * 4;
  if (needed <= tolerance) return { status: 'secured', score: 0 } as const;
  if (needed > remaining * max + tolerance || remaining === 0) return { status: 'impossible', score: max } as const;
  return { status: 'needed', score: Math.min(max, needed / remaining) } as const;
}

export function overallGrade(courses: Course[]) {
  let points = 0;
  let credits = 0;
  for (const course of courses) {
    if (course.archived) continue;
    const { average } = gradeTotals(course.parts);
    if (average == null) continue;
    const weight = course.credits != null && course.credits > 0 ? course.credits : 1;
    points += average * weight;
    credits += weight;
  }
  return credits > 0 ? points / credits : undefined;
}

export function parseGradeNumber(text: string, max: number, min = 0) {
  const normalized = text.trim().replace(',', '.');
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return undefined;
  const value = Number(normalized);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : undefined;
}

/** Keep each grade's fraction of the scale when changing its maximum. */
export function changeGradeScale(doc: GradesDoc, kind: Scale['kind'], max: number): GradesDoc {
  if (kind === doc.scale.kind && max === doc.scale.max) return doc;
  const convert = (score?: number) => score == null ? undefined : (score / doc.scale.max) * max;
  return {
    ...doc,
    scale: { kind, max, pass: convert(doc.scale.pass) },
    courses: doc.courses.map(course => ({
      ...course,
      target: convert(course.target),
      parts: course.parts.map(part => ({ ...part, score: convert(part.score) })),
    })),
  };
}
