import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { StudentInputSchema } from '@/lib/validation/rowSchema';
import { z } from 'zod';

import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { normalizeSemester } from '@/lib/semester';
import { ensureAssignmentSemesterSchema } from '@/lib/semesterDb';

export const dynamic = 'force-dynamic';

// Input array schema
const UploadSchema = z.array(StudentInputSchema);

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if ((session.user as any).role === 'student') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const isAdmin = (session.user as any).role === 'admin';
    const userId = (session.user as any).id;

    const students = await prisma.student.findMany({
      where: isAdmin ? undefined : { assignedUserId: userId || "missing-id" },
      include: {
        assignedUser: {
          select: {
            id: true,
            username: true,
            role: true
          }
        }
      },
      orderBy: [
        { rollNumber: 'asc' },
        { name: 'asc' }
      ]
    });
    return NextResponse.json(students);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || (session.user as any).role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    
    const body = await req.json();
    const parsed = UploadSchema.safeParse(body);
    
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid data format', details: parsed.error }, { status: 400 });
    }

    const studentsToUpsert = parsed.data;

    // Ensure existing assignments keep their previous semester snapshot before any student semester updates
    await ensureAssignmentSemesterSchema();

    // Process upserts in chunks to avoid connection timeouts or limits
    const CHUNK_SIZE = 50;
    let successCount = 0;

    for (let i = 0; i < studentsToUpsert.length; i += CHUNK_SIZE) {
      const chunk = studentsToUpsert.slice(i, i + CHUNK_SIZE);
      
      await prisma.$transaction(
        chunk.map(student => {
          const normalizedSem = normalizeSemester(student.semester) ?? student.semester ?? null;
          return prisma.student.upsert({
            where: { rollNumber: student.rollNumber },
            update: {
              name: student.name,
              ...(student.email ? { email: student.email } : {}),
              branch: student.branch,
              ...(normalizedSem !== null ? { semester: normalizedSem } : {}),
              section: student.section,
              mentor: student.mentor,
              url: student.url,
              // DO NOT OVERWRITE scrape stats on re-upload
            },
            create: {
              rollNumber: student.rollNumber,
              name: student.name,
              email: student.email || null,
              branch: student.branch,
              semester: normalizedSem,
              section: student.section,
              mentor: student.mentor,
              url: student.url,
              status: 'pending'
            }
          });
        })
      );
      successCount += chunk.length;
    }

    return NextResponse.json({ message: 'Successfully uploaded', count: successCount });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE() {
  try {
    const session = await getServerSession(authOptions);
    if (!session || (session.user as any).role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await prisma.student.deleteMany();
    return NextResponse.json({ message: 'All student data cleared successfully.' });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

