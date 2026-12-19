import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUnlockedAdmin } from '@/lib/portalLock';
import { buildSectionWhereCondition, buildSemesterWhereCondition } from '@/lib/semester';
import { ensureStudentCredentialTable } from '@/lib/studentCredentials';

export const dynamic = 'force-dynamic';

function formatIstTimestamp(date: Date): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

function escapeCsvCell(val: unknown): string {
  const str = val === null || val === undefined ? '' : String(val);
  return `"${str.replace(/"/g, '""')}"`;
}

function parseIstDateBoundary(dateStr: string, endOfDay: boolean): Date | null {
  const clean = dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const suffix = endOfDay ? 'T23:59:59.999+05:30' : 'T00:00:00.000+05:30';
  const parsed = new Date(`${clean}${suffix}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export async function GET(req: Request) {
  try {
    const guard = await requireUnlockedAdmin();
    if (guard) return guard;

    await ensureStudentCredentialTable();

    const { searchParams } = new URL(req.url);
    const search = (searchParams.get('search') || '').trim();
    const branch = (searchParams.get('branch') || '').trim();
    const semester = (searchParams.get('semester') || '').trim();
    const section = (searchParams.get('section') || '').trim();
    const credentialId = (searchParams.get('credentialId') || '').trim();
    const fromDate = (searchParams.get('fromDate') || '').trim();
    const toDate = (searchParams.get('toDate') || '').trim();
    const format = (searchParams.get('format') || 'json').toLowerCase();

    const conditions: any[] = [];

    if (credentialId) {
      conditions.push({ credentialId });
    }

    if (search) {
      conditions.push({
        OR: [
          { portalUsername: { contains: search, mode: 'insensitive' } },
          { enrollmentNo: { contains: search, mode: 'insensitive' } },
          { studentName: { contains: search, mode: 'insensitive' } },
          { stream: { contains: search, mode: 'insensitive' } },
          { section: { contains: search, mode: 'insensitive' } },
          { ipAddress: { contains: search, mode: 'insensitive' } },
        ],
      });
    }

    if (branch && branch !== 'all' && branch !== 'All Branches') {
      conditions.push({
        OR: [
          { stream: { equals: branch, mode: 'insensitive' } },
          { credential: { stream: { equals: branch, mode: 'insensitive' } } },
          { credential: { student: { branch: { equals: branch, mode: 'insensitive' } } } },
        ],
      });
    }

    if (semester && semester !== 'all' && semester !== 'All Semesters') {
      const semCond = buildSemesterWhereCondition('semester', semester);
      if (semCond) {
        conditions.push({
          OR: [
            semCond,
            { credential: semCond },
            { credential: { student: semCond } },
          ],
        });
      }
    }

    if (section && section !== 'all' && section !== 'All Sections') {
      const secCond = buildSectionWhereCondition('section', section);
      if (secCond) {
        conditions.push({
          OR: [
            secCond,
            { credential: secCond },
            { credential: { student: secCond } },
          ],
        });
      }
    }

    const fromBoundary = fromDate ? parseIstDateBoundary(fromDate, false) : null;
    const toBoundary = toDate ? parseIstDateBoundary(toDate, true) : null;
    if (fromBoundary || toBoundary) {
      conditions.push({
        loggedInAt: {
          ...(fromBoundary ? { gte: fromBoundary } : {}),
          ...(toBoundary ? { lte: toBoundary } : {}),
        },
      });
    }

    const where: any = conditions.length > 0 ? { AND: conditions } : {};

    if (format === 'csv') {
      const logs = await prisma.studentLoginLog.findMany({
        where,
        take: 50000,
        orderBy: { loggedInAt: 'desc' },
        include: {
          credential: {
            select: {
              isLocked: true,
              loginCount: true,
              studentId: true,
            },
          },
        },
      });

      const headers = [
        '#',
        'Logged In At (IST)',
        'Roll No (Username)',
        'Enrollment No',
        'Student Name',
        'Stream / Branch',
        'Semester',
        'Section',
        'Lab Batch',
        'Roster Status',
        'Account Status',
        'Total Logins',
        'IP Address',
        'Device / Browser',
      ];

      const rows = logs.map((log, idx) => [
        idx + 1,
        formatIstTimestamp(log.loggedInAt),
        log.portalUsername,
        log.enrollmentNo,
        log.studentName || '',
        log.stream || '',
        log.semester || '',
        log.section || '',
        log.labBatch || '',
        log.studentId || log.credential?.studentId ? 'Linked' : 'Unlinked',
        log.credential?.isLocked ? 'Locked' : 'Unlocked',
        log.credential?.loginCount ?? '',
        log.ipAddress || '',
        log.userAgent || '',
      ]);

      const csvContent =
        '\ufeff' +
        [
          headers.map(escapeCsvCell).join(','),
          ...rows.map((r) => r.map(escapeCsvCell).join(',')),
        ].join('\n');

      const todayStr = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
      }).format(new Date());
      const rollSuffix =
        credentialId && logs.length > 0
          ? `_${logs[0].portalUsername.replace(/[^a-zA-Z0-9_-]/g, '')}`
          : '';
      const filename = `student_login_logs${rollSuffix}_${todayStr}.csv`;

      return new NextResponse(csvContent, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    const [totalLogs, overallTotalLogs, uniqueStudentRows, logs] = await Promise.all([
      prisma.studentLoginLog.count({ where }),
      prisma.studentLoginLog.count(),
      prisma.studentLoginLog.findMany({
        where,
        select: { credentialId: true },
        distinct: ['credentialId'],
      }),
      prisma.studentLoginLog.findMany({
        where,
        take: 500,
        orderBy: { loggedInAt: 'desc' },
        include: {
          credential: {
            select: {
              isLocked: true,
              loginCount: true,
              studentId: true,
            },
          },
        },
      }),
    ]);

    return NextResponse.json({
      totalLogs,
      overallTotalLogs,
      uniqueStudentsLoggedIn: uniqueStudentRows.length,
      logs,
    });
  } catch (error: any) {
    console.error('Error in /api/admin/student-credentials/logs GET:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
