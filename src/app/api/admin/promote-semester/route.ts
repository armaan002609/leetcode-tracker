import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import {
  buildSectionWhereCondition,
  buildSemesterWhereCondition,
  compareSemestersAsc,
  normalizeSemester,
} from '@/lib/semester';
import { ensureAssignmentSemesterSchema } from '@/lib/semesterDb';

export const dynamic = 'force-dynamic';

function buildStudentPromotionWhere(params: {
  branch?: string | null;
  fromSemester?: string | null;
  section?: string | null;
}) {
  const andConditions: any[] = [];

  if (params.branch && params.branch !== 'All Branches' && params.branch.toLowerCase() !== 'all') {
    andConditions.push({
      branch: { equals: params.branch.trim(), mode: 'insensitive' as const },
    });
  }

  const semCond = buildSemesterWhereCondition('semester', params.fromSemester);
  if (semCond) {
    andConditions.push(semCond);
  }

  const secCond = buildSectionWhereCondition('section', params.section);
  if (secCond) {
    andConditions.push(secCond);
  }

  return andConditions.length > 0 ? { AND: andConditions } : {};
}

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || (session.user as any).role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureAssignmentSemesterSchema();

    const { searchParams } = new URL(req.url);
    const branch = searchParams.get('branch') || '';
    const fromSemester = searchParams.get('fromSemester') || '';
    const section = searchParams.get('section') || '';

    const allStudents = await prisma.student.findMany({
      select: { branch: true, semester: true },
    });

    const semesterSet = new Set<string>();
    const cohortMap = new Map<string, { branch: string; semester: string; count: number }>();

    for (const s of allStudents) {
      const normSem = normalizeSemester(s.semester) || 'Unassigned';
      if (normSem !== 'Unassigned') semesterSet.add(normSem);
      const branchLabel = s.branch?.trim() || 'No Branch';
      const key = `${branchLabel}::${normSem}`;
      const entry = cohortMap.get(key);
      if (entry) {
        entry.count++;
      } else {
        cohortMap.set(key, { branch: branchLabel, semester: normSem, count: 1 });
      }
    }

    let matchingStudents = 0;
    if (fromSemester && normalizeSemester(fromSemester)) {
      const where = buildStudentPromotionWhere({ branch, fromSemester, section });
      matchingStudents = await prisma.student.count({ where });
    }

    const availableSemesters = Array.from(semesterSet).sort(compareSemestersAsc);

    return NextResponse.json({
      availableSemesters,
      cohorts: Array.from(cohortMap.values()).sort((a, b) =>
        a.branch.localeCompare(b.branch) || compareSemestersAsc(a.semester, b.semester)
      ),
      matchingStudents,
    });
  } catch (error: any) {
    console.error('Error in GET /api/admin/promote-semester:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || (session.user as any).role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Critical: backfill any legacy StudentAssignment rows with the students' OLD semester BEFORE moving them
    await ensureAssignmentSemesterSchema();

    const body = await req.json().catch(() => ({}));
    const {
      branch = '',
      fromSemester = '',
      toSemester = '',
      section = '',
      syncPortalCredentials = true,
    } = body;

    const normFrom = normalizeSemester(fromSemester);
    const normTo = normalizeSemester(toSemester);

    if (!normFrom) {
      return NextResponse.json({ error: 'Current (From) semester is required.' }, { status: 400 });
    }
    if (!normTo) {
      return NextResponse.json({ error: 'Target (To) semester is required.' }, { status: 400 });
    }
    if (normFrom.toLowerCase() === normTo.toLowerCase()) {
      return NextResponse.json(
        { error: 'Target semester must be different from Current semester.' },
        { status: 400 }
      );
    }

    const where = buildStudentPromotionWhere({
      branch,
      fromSemester: normFrom,
      section,
    });

    const targetStudents = await prisma.student.findMany({
      where,
      select: { id: true },
    });

    if (targetStudents.length === 0) {
      return NextResponse.json(
        { error: `No students found matching Semester ${normFrom}${branch && branch !== 'All Branches' ? ` in ${branch}` : ''}${section ? ` (Section ${section})` : ''}.` },
        { status: 404 }
      );
    }

    const studentIds = targetStudents.map((s) => s.id);

    // Extra safeguard: ensure none of these students' existing assignments still have semester IS NULL
    await prisma.studentAssignment.updateMany({
      where: {
        studentId: { in: studentIds },
        semester: null,
      },
      data: {
        semester: normFrom,
      },
    });

    // Promote students to the next semester
    const updateResult = await prisma.student.updateMany({
      where: { id: { in: studentIds } },
      data: { semester: normTo },
    });

    // Also keep StudentCredential.semester synced if enabled
    let credentialsUpdatedCount = 0;
    if (syncPortalCredentials) {
      try {
        const linkedUpdate = await prisma.studentCredential.updateMany({
          where: { studentId: { in: studentIds } },
          data: { semester: normTo },
        });
        credentialsUpdatedCount += linkedUpdate.count;

        // Update matching unlinked credentials too if no section ambiguity or matching filters
        const unlinkedConditions: any[] = [{ studentId: null }];
        const credSemCond = buildSemesterWhereCondition('semester', normFrom);
        if (credSemCond) unlinkedConditions.push(credSemCond);
        if (branch && branch !== 'All Branches' && branch.toLowerCase() !== 'all') {
          unlinkedConditions.push({
            stream: { equals: branch.trim(), mode: 'insensitive' as const },
          });
        }
        const credSecCond = buildSectionWhereCondition('section', section);
        if (credSecCond) unlinkedConditions.push(credSecCond);

        const unlinkedUpdate = await prisma.studentCredential.updateMany({
          where: { AND: unlinkedConditions },
          data: { semester: normTo },
        });
        credentialsUpdatedCount += unlinkedUpdate.count;
      } catch (credErr) {
        console.warn('Non-fatal error syncing StudentCredential semester:', credErr);
      }
    }

    const scopeDesc = [
      branch && branch !== 'All Branches' ? branch : 'all branches',
      section ? `Section ${section}` : null,
    ]
      .filter(Boolean)
      .join(', ');

    return NextResponse.json({
      success: true,
      fromSemester: normFrom,
      toSemester: normTo,
      promotedCount: updateResult.count,
      credentialsUpdatedCount,
      message: `Promoted ${updateResult.count} student(s) (${scopeDesc}) from Sem ${normFrom} to Sem ${normTo}. All Sem ${normFrom} assigned questions remain archived in Sem ${normFrom}.`,
    });
  } catch (error: any) {
    console.error('Error in POST /api/admin/promote-semester:', error);
    return NextResponse.json({ error: error.message || 'Failed to promote semester' }, { status: 500 });
  }
}
