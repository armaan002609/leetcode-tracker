import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSameSemester, normalizeSemester } from '@/lib/semester';
import { ensureAssignmentSemesterSchema } from '@/lib/semesterDb';

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || (session.user as any).role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureAssignmentSemesterSchema();

    const { searchParams } = new URL(req.url);
    const semesterFilter = normalizeSemester(searchParams.get('semester'));

    const [rawAssignments, rawStudentAssignments] = await Promise.all([
      prisma.assignment.findMany({ orderBy: { createdAt: 'asc' } }),
      prisma.studentAssignment.findMany({
        include: {
          student: true,
          assignment: true
        }
      })
    ]);

    const filteredStudentAssignments = semesterFilter
      ? rawStudentAssignments.filter((sa) =>
          isSameSemester(sa.semester || sa.assignment?.targetSemester, semesterFilter)
        )
      : rawStudentAssignments;

    const relevantAssignmentIds = new Set(filteredStudentAssignments.map((sa) => sa.assignmentId));

    const allAssignments = semesterFilter
      ? rawAssignments.filter(
          (a) =>
            relevantAssignmentIds.has(a.id) ||
            (a.targetSemester && isSameSemester(a.targetSemester, semesterFilter))
        )
      : rawAssignments;

    // Group by student
    const studentMap = new Map();
    for (const sa of filteredStudentAssignments) {
      if (!studentMap.has(sa.student.id)) {
        studentMap.set(sa.student.id, {
          student: sa.student,
          assignedSem: sa.semester || sa.student.semester || '',
          assignments: {}
        });
      }
      studentMap.get(sa.student.id).assignments[sa.assignmentId] = sa;
    }

    // Sort students by roll number
    const sortedStudents = Array.from(studentMap.values()).sort((a, b) => 
      a.student.rollNumber.localeCompare(b.student.rollNumber)
    );

    const headers = [
      'Roll Number', 'Name', 'Branch', 'Semester', 'Section', 'Mentor', 'URL',
      'Total Solved', 'Easy Solved', 'Medium Solved', 'Hard Solved', 'Global Rank',
      ...allAssignments.map(a => a.title || a.titleSlug)
    ];
    
    const formatDate = (date: Date) => {
      return new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hour12: true
      }).format(date);
    };

    const rows = sortedStudents.map(data => {
      const s = data.student;
      const assignmentsObj = data.assignments;

      const baseRow = [
        s.rollNumber,
        s.name,
        s.branch || '',
        semesterFilter || data.assignedSem || s.semester || '',
        s.section || '',
        s.mentor || '',
        s.url,
        s.totalSolved?.toString() || '0',
        s.easySolved?.toString() || '0',
        s.mediumSolved?.toString() || '0',
        s.hardSolved?.toString() || '0',
        s.globalRank?.toString() || '0'
      ];

      const assignmentCells = allAssignments.map(a => {
        const sa = assignmentsObj[a.id];
        if (!sa) return 'Not Assigned';
        if (sa.status === 'completed') {
          return sa.completedAt ? `Completed (${formatDate(new Date(sa.completedAt))})` : 'Completed';
        }
        return 'Pending';
      });

      return [...baseRow, ...assignmentCells];
    });

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const filename = semesterFilter
      ? `assignments_sem_${semesterFilter}_pivot_report.csv`
      : 'all_assignments_pivot_report.csv';

    return new NextResponse(csvContent, {
      headers: {
        'Content-Type': 'text/csv',
        'Content-Disposition': `attachment; filename="${filename}"`
      }
    });
  } catch (error: any) {
    console.error(error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
