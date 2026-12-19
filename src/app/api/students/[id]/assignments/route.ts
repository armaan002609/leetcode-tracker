import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { reconcileStudentAssignments } from '@/lib/scraping/titleNormalizer';
import { MOCK_DEMO_ASSIGNMENTS } from '@/lib/demoData';
import { isSameSemester, normalizeSemester } from '@/lib/semester';
import { ensureAssignmentSemesterSchema } from '@/lib/semesterDb';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: studentId } = await params;

    if (studentId && studentId.startsWith('demo-')) {
      return NextResponse.json(MOCK_DEMO_ASSIGNMENTS);
    }

    await ensureAssignmentSemesterSchema();

    const { searchParams } = new URL(req.url);
    const requestedSemester = (searchParams.get('semester') || '').trim();

    // Automatically reconcile active pending assignments against stored submissions
    await reconcileStudentAssignments(studentId).catch(() => {});

    const [student, assignments] = await Promise.all([
      prisma.student.findUnique({
        where: { id: studentId },
        select: { semester: true },
      }),
      prisma.studentAssignment.findMany({
        where: { studentId },
        include: {
          assignment: true
        },
        orderBy: { assignment: { createdAt: 'desc' } }
      }),
    ]);

    if (!assignments || assignments.length === 0) {
      return NextResponse.json([]);
    }

    if (requestedSemester.toLowerCase() === 'all') {
      return NextResponse.json(
        assignments.map((sa) => ({
          ...sa,
          semester: normalizeSemester(sa.semester || sa.assignment?.targetSemester),
        }))
      );
    }

    const filterSem = requestedSemester
      ? normalizeSemester(requestedSemester)
      : normalizeSemester(student?.semester);

    if (filterSem) {
      const filtered = assignments.filter((sa) => {
        const assignedSem = normalizeSemester(sa.semester || sa.assignment?.targetSemester);
        if (!assignedSem) return true;
        return isSameSemester(assignedSem, filterSem);
      });
      return NextResponse.json(
        filtered.map((sa) => ({
          ...sa,
          semester: normalizeSemester(sa.semester || sa.assignment?.targetSemester),
        }))
      );
    }

    return NextResponse.json(assignments);
  } catch (error: any) {
    console.error('Error fetching student assignments:', error);
    return NextResponse.json([], { status: 500 });
  }
}
