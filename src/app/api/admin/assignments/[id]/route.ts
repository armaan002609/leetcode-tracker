import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getQuestionVariants, isAssignmentMatch } from '@/lib/scraping/titleNormalizer';
import {
  buildSectionWhereCondition,
  buildSemesterWhereCondition,
  normalizeSemester,
} from '@/lib/semester';
import { ensureAssignmentSemesterSchema } from '@/lib/semesterDb';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || (session.user as any).role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureAssignmentSemesterSchema();

    const { id } = await params;

    const assignment = await prisma.assignment.findUnique({
      where: { id },
      include: {
        studentAssignments: {
          include: {
            student: {
              select: {
                id: true,
                rollNumber: true,
                name: true,
                email: true,
                branch: true,
                semester: true,
                section: true
              }
            }
          },
          orderBy: {
            student: {
              rollNumber: 'asc'
            }
          }
        }
      }
    });

    if (!assignment) {
      return NextResponse.json({ error: 'Assignment not found' }, { status: 404 });
    }

    return NextResponse.json(assignment);
  } catch (error: any) {
    console.error(error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || (session.user as any).role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { id } = await params;
    await prisma.assignment.delete({ where: { id } });
    return NextResponse.json({ message: 'Deleted successfully' });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || (session.user as any).role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureAssignmentSemesterSchema();

    const { id } = await params;
    const body = await req.json();
    const { url, title, targetBranch, targetSemester, targetSection } = body;

    let titleSlug = undefined;
    if (url) {
      const match = url.match(/problems\/([a-zA-Z0-9-]+)/);
      if (match) {
        titleSlug = match[1];
      }
    }

    const normTargetSem = normalizeSemester(targetSemester);
    const trimmedBranch = targetBranch && String(targetBranch).trim() !== '' ? String(targetBranch).trim() : null;
    const trimmedSection = targetSection && String(targetSection).trim() !== '' ? String(targetSection).trim() : null;

    const updateData: any = {
      title,
      targetBranch: trimmedBranch,
      targetSemester: normTargetSem,
      targetSection: trimmedSection,
    };
    if (titleSlug) {
      updateData.titleSlug = titleSlug;
    }

    const assignment = await prisma.assignment.update({
      where: { id },
      data: updateData
    });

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
    const studentIds = students.map(s => s.id);

    // Delete ALL existing student assignments so we can freshly re-evaluate 
    // them against the potentially new titleSlug or new target group.
    await prisma.studentAssignment.deleteMany({
      where: {
        assignmentId: id
      }
    });

    if (students.length > 0) {
      const variants = getQuestionVariants(assignment.titleSlug, assignment.title);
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
        return {
          studentId: student.id,
          assignmentId: assignment.id,
          semester: normTargetSem || normalizeSemester(student.semester) || null,
          status: completedAt ? 'completed' : 'pending',
          completedAt: completedAt || null
        };
      });

      await prisma.studentAssignment.createMany({
        data: studentAssignmentsData
      });
    }

    return NextResponse.json({ message: 'Updated successfully', assignment });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
