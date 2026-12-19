import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { normalizeSemester } from '@/lib/semester';
import { ensureAssignmentSemesterSchema } from '@/lib/semesterDb';

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || (session.user as any).role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Lock existing assignments to their current semester snapshot before changing student.semester
    await ensureAssignmentSemesterSchema();

    const { id } = await params;
    const body = await req.json();

    const { name, rollNumber, branch, semester, section, mentor, url, assignedUserId } = body;

    // Optional: check if new rollNumber already exists
    if (rollNumber) {
      const existing = await prisma.student.findUnique({ where: { rollNumber } });
      if (existing && existing.id !== id) {
        return NextResponse.json({ error: 'Roll number already exists.' }, { status: 400 });
      }
    }

    const updateData: any = {};
    if (name !== undefined) updateData.name = name;
    if (rollNumber !== undefined) updateData.rollNumber = rollNumber;
    if (branch !== undefined) updateData.branch = branch;
    if (semester !== undefined) {
      updateData.semester = normalizeSemester(semester) ?? (semester || null);
    }
    if (section !== undefined) updateData.section = section;
    if (mentor !== undefined) updateData.mentor = mentor;
    if (url !== undefined) updateData.url = url;
    if (assignedUserId !== undefined) {
      updateData.assignedUserId = assignedUserId === "unassign" ? null : assignedUserId;
    }

    const updated = await prisma.student.update({
      where: { id },
      data: updateData,
      include: {
        assignedUser: {
          select: { id: true, username: true, role: true }
        }
      }
    });

    // Keep linked StudentCredential semester in sync if changed
    if (semester !== undefined) {
      prisma.studentCredential.updateMany({
        where: { studentId: id },
        data: { semester: updateData.semester },
      }).catch(() => {});
    }

    return NextResponse.json(updated);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
