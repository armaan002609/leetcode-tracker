import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getQuestionVariants, isAssignmentMatch } from '@/lib/scraping/titleNormalizer';
import {
  buildSectionWhereCondition,
  buildSemesterWhereCondition,
  compareSemestersAsc,
  isSameSemester,
  normalizeSemester,
} from '@/lib/semester';
import { ensureAssignmentSemesterSchema } from '@/lib/semesterDb';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    await ensureAssignmentSemesterSchema();

    const body = await req.json();
    const { url, title, targetBranch, targetSemester, targetSection } = body;

    if (!url) {
      return NextResponse.json({ error: 'LeetCode URL is required' }, { status: 400 });
    }

    // Extract titleSlug from URL
    // e.g. https://leetcode.com/problems/two-sum/
    const match = url.match(/problems\/([a-zA-Z0-9-]+)/);
    const titleSlug = match ? match[1] : null;

    if (!titleSlug) {
      return NextResponse.json({ error: 'Invalid LeetCode URL' }, { status: 400 });
    }

    // Find assignedBy user (admin)
    const adminUser = await prisma.user.findFirst({ where: { role: 'admin' } }) || await prisma.user.findFirst();

    if (!adminUser) {
      return NextResponse.json({ error: 'No admin user found to assign this question' }, { status: 500 });
    }

    const normTargetSem = normalizeSemester(targetSemester);
    const trimmedBranch = targetBranch && String(targetBranch).trim() !== '' ? String(targetBranch).trim() : null;
    const trimmedSection = targetSection && String(targetSection).trim() !== '' ? String(targetSection).trim() : null;

    // Create Assignment
    const assignment = await prisma.assignment.create({
      data: {
        titleSlug,
        title: title || titleSlug,
        targetBranch: trimmedBranch,
        targetSemester: normTargetSem,
        targetSection: trimmedSection,
        assignedById: adminUser.id,
      }
    });

    // Find Target Students matching branch, semester, and section
    const andConditions: any[] = [];
    if (trimmedBranch) {
      andConditions.push({ branch: { equals: trimmedBranch, mode: 'insensitive' as const } });
    }
    const semCond = buildSemesterWhereCondition('semester', normTargetSem);
    if (semCond) {
      andConditions.push(semCond);
    }
    const secCond = buildSectionWhereCondition('section', trimmedSection);
    if (secCond) {
      andConditions.push(secCond);
    }

    const students = await prisma.student.findMany({
      where: andConditions.length > 0 ? { AND: andConditions } : {},
    });

    // Create StudentAssignments stamped with the assignment semester
    if (students.length > 0) {
      // Pre-check if any of these students have ALREADY completed the question
      const variants = getQuestionVariants(titleSlug, title || titleSlug);
      const studentIds = students.map(s => s.id);

      const existingSubmissions = await prisma.submission.findMany({
        where: {
          studentId: { in: studentIds },
          OR: [
            { titleSlug: { in: variants.slugs } },
            { title: { in: variants.titles, mode: 'insensitive' } }
          ]
        }
      });

      const submissionMap = new Map<string, Date>();
      existingSubmissions.forEach(sub => {
        if (isAssignmentMatch(assignment, sub)) {
          if (!submissionMap.has(sub.studentId)) {
            submissionMap.set(sub.studentId, sub.timestamp);
          }
        }
      });

      const studentAssignmentsData = students.map(student => {
        const completedAt = submissionMap.get(student.id);
        const assignedSemester = normTargetSem || normalizeSemester(student.semester) || null;
        return {
          studentId: student.id,
          assignmentId: assignment.id,
          semester: assignedSemester,
          status: completedAt ? 'completed' : 'pending',
          completedAt: completedAt || null
        };
      });

      await prisma.studentAssignment.createMany({
        data: studentAssignmentsData,
        skipDuplicates: true,
      });
    }

    return NextResponse.json({
      message: 'Assignment created successfully',
      assignment,
      studentsAssigned: students.length
    });

  } catch (error: any) {
    console.error('Error creating assignment:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    await ensureAssignmentSemesterSchema();

    const { searchParams } = new URL(req.url);
    const semesterFilter = normalizeSemester(searchParams.get('semester'));

    const [assignments, completedCounts, semesterGroups] = await Promise.all([
      prisma.assignment.findMany({
        include: {
          assignedBy: {
            select: { username: true }
          },
          _count: {
            select: { studentAssignments: true }
          }
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.studentAssignment.groupBy({
        by: ['assignmentId'],
        where: { status: 'completed' },
        _count: { _all: true }
      }),
      prisma.studentAssignment.groupBy({
        by: ['assignmentId', 'semester'],
        where: { semester: { not: null } },
      })
    ]);

    const countMap = new Map<string, number>();
    for (const c of completedCounts) {
      countMap.set(c.assignmentId, c._count._all);
    }

    const semMap = new Map<string, Set<string>>();
    for (const sg of semesterGroups) {
      const norm = normalizeSemester(sg.semester);
      if (!norm) continue;
      if (!semMap.has(sg.assignmentId)) semMap.set(sg.assignmentId, new Set<string>());
      semMap.get(sg.assignmentId)!.add(norm);
    }

    let enrichedAssignments = assignments.map((assignment) => {
      const rowSemesters = new Set<string>();
      const targetSemNorm = normalizeSemester(assignment.targetSemester);
      if (targetSemNorm) rowSemesters.add(targetSemNorm);
      const saSems = semMap.get(assignment.id);
      if (saSems) {
        saSems.forEach(s => rowSemesters.add(s));
      }
      const semestersList = Array.from(rowSemesters).sort(compareSemestersAsc);

      return {
        ...assignment,
        targetSemester: targetSemNorm || (semestersList.length === 1 ? semestersList[0] : null),
        semesters: semestersList,
        completedCount: countMap.get(assignment.id) || 0,
        totalAssigned: assignment._count.studentAssignments
      };
    });

    if (semesterFilter) {
      enrichedAssignments = enrichedAssignments.filter((a) =>
        a.semesters.some((s) => isSameSemester(s, semesterFilter)) ||
        (a.targetSemester && isSameSemester(a.targetSemester, semesterFilter))
      );
    }

    return NextResponse.json(enrichedAssignments);
  } catch (error: any) {
    console.error('Error fetching assignments:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
