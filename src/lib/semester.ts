export const STANDARD_SEMESTERS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'] as const;

export function formatOrdinalSemester(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/**
 * Normalizes semester values like "5", "Sem 5", "5th Sem", "5th" into canonical "5th".
 * Non-numeric values like "Graduated" are returned trimmed.
 */
export function normalizeSemester(sem?: string | null): string | null {
  if (!sem) return null;
  const trimmed = String(sem).trim();
  if (
    !trimmed ||
    trimmed.toLowerCase() === 'all' ||
    trimmed.toLowerCase() === 'all semesters'
  ) {
    return null;
  }

  const digitsMatch = trimmed.match(/(\d+)/);
  if (digitsMatch) {
    const num = parseInt(digitsMatch[1], 10);
    if (Number.isFinite(num) && num > 0 && num <= 20) {
      return formatOrdinalSemester(num);
    }
  }

  return trimmed;
}

export function extractSemesterNumber(sem?: string | null): number | null {
  if (!sem) return null;
  const match = String(sem).match(/(\d+)/);
  if (!match) return null;
  const num = parseInt(match[1], 10);
  return Number.isFinite(num) ? num : null;
}

export function getNextSemester(sem?: string | null): string | null {
  const num = extractSemesterNumber(sem);
  if (num === null) return null;
  if (num >= 8) return 'Graduated';
  return formatOrdinalSemester(num + 1);
}

export function isSameSemester(a?: string | null, b?: string | null): boolean {
  const normA = normalizeSemester(a);
  const normB = normalizeSemester(b);
  if (!normA || !normB) return false;
  return normA.toLowerCase() === normB.toLowerCase();
}

export function getSemesterVariants(sem?: string | null): string[] {
  const norm = normalizeSemester(sem);
  if (!norm) return [];
  const variants = new Set<string>([norm]);
  if (sem && sem.trim()) variants.add(sem.trim());

  const num = extractSemesterNumber(norm);
  if (num !== null) {
    variants.add(String(num));
    variants.add(`Sem ${num}`);
    variants.add(`Sem ${norm}`);
    variants.add(`${norm} Sem`);
    variants.add(`Semester ${num}`);
  }
  return Array.from(variants);
}

/**
 * Returns a Prisma condition matching any variant of the given semester on `field`.
 */
export function buildSemesterWhereCondition(field: string, semester?: string | null): any | null {
  const variants = getSemesterVariants(semester);
  if (variants.length === 0) return null;
  return {
    OR: variants.map((v) => ({
      [field]: { equals: v, mode: 'insensitive' as const },
    })),
  };
}

/**
 * Returns a Prisma condition matching section variants like "A", "Sec A", "Section A" on `field`.
 */
export function buildSectionWhereCondition(field: string, section?: string | null): any | null {
  if (!section) return null;
  const trimmed = String(section).trim();
  if (!trimmed || trimmed.toLowerCase() === 'all' || trimmed.toLowerCase() === 'all sections') {
    return null;
  }
  const clean = trimmed.replace(/^(sec|section)\s*/i, '').trim();
  const variants = Array.from(new Set([trimmed, clean, `Sec ${clean}`, `Section ${clean}`].filter(Boolean)));
  return {
    OR: variants.map((v) => ({
      [field]: { equals: v, mode: 'insensitive' as const },
    })),
  };
}

export function compareSemestersDesc(a: string, b: string): number {
  const numA = extractSemesterNumber(a);
  const numB = extractSemesterNumber(b);
  if (numA !== null && numB !== null && numA !== numB) {
    return numB - numA;
  }
  if (numA !== null && numB === null) return -1;
  if (numA === null && numB !== null) return 1;
  return b.localeCompare(a, undefined, { numeric: true, sensitivity: 'base' });
}

export function compareSemestersAsc(a: string, b: string): number {
  return -compareSemestersDesc(a, b);
}

/**
 * Collects unique, normalized semesters that actually exist across the given inputs,
 * sorted in ascending order without adding empty intermediate semesters.
 */
export function collectUniqueSemesters(
  ...sources: Array<string | null | undefined | ReadonlyArray<string | null | undefined>>
): string[] {
  const set = new Set<string>();
  for (const src of sources) {
    const items = Array.isArray(src) ? src : [src];
    for (const item of items) {
      const norm = normalizeSemester(item);
      if (norm && norm.toLowerCase() !== 'unassigned') {
        set.add(norm);
      }
    }
  }
  return Array.from(set).sort(compareSemestersAsc);
}

/**
 * Places `currentSem` first, followed by archived semesters in descending order.
 */
export function sortSemestersCurrentFirst(
  semesters: ReadonlyArray<string>,
  currentSem?: string | null
): string[] {
  const normCurrent = normalizeSemester(currentSem);
  return [...semesters].sort((a, b) => {
    const aIsCurr = Boolean(normCurrent && isSameSemester(a, normCurrent));
    const bIsCurr = Boolean(normCurrent && isSameSemester(b, normCurrent));
    if (aIsCurr && !bIsCurr) return -1;
    if (!aIsCurr && bIsCurr) return 1;
    return compareSemestersDesc(a, b);
  });
}

/**
 * Formats a semester identifier for compact ERP-style tabs, e.g. "5th" -> "SEM 5".
 */
export function formatSemesterTabLabel(sem: string): string {
  if (!sem || sem.toLowerCase() === 'all') return 'ALL';
  const num = extractSemesterNumber(sem);
  if (num !== null) return `SEM ${num}`;
  return sem.trim().toUpperCase();
}

/**
 * Builds an ascending semester list from 1st up to the highest active/known semester
 * (e.g. a 6th-sem student gets ["1st", "2nd", "3rd", "4th", "5th", "6th"]).
 */
export function buildSemesterRangeTabs(
  currentSem?: string | null,
  existingSems: Array<string | null | undefined> = [],
  minMaxSem = 1
): string[] {
  const normCurrent = normalizeSemester(currentSem);
  const currentNum = extractSemesterNumber(normCurrent);
  const extraNonNumeric = new Set<string>();

  let maxNum = Math.max(1, minMaxSem);
  if (currentNum !== null) {
    maxNum = Math.max(maxNum, currentNum);
  } else if (normCurrent && normCurrent.toLowerCase() === 'graduated') {
    maxNum = Math.max(maxNum, 8);
    extraNonNumeric.add('Graduated');
  } else if (normCurrent) {
    extraNonNumeric.add(normCurrent);
  }

  for (const s of existingSems) {
    const norm = normalizeSemester(s);
    if (!norm) continue;
    const n = extractSemesterNumber(norm);
    if (n !== null) {
      maxNum = Math.max(maxNum, Math.min(n, 20));
    } else {
      extraNonNumeric.add(norm);
    }
  }

  const tabs: string[] = [];
  for (let i = 1; i <= maxNum; i++) {
    tabs.push(formatOrdinalSemester(i));
  }
  for (const extra of extraNonNumeric) {
    if (!tabs.some((t) => t.toLowerCase() === extra.toLowerCase())) {
      tabs.push(extra);
    }
  }
  return tabs;
}
