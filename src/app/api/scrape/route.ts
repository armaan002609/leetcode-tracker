import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  scrapeProfile,
  fetchRecentAcSubmissionsRaw,
  resolveQuestionDifficulties,
  ScrapeResult,
  ScrapeStatus,
} from '@/lib/scraping/scrapeProfile';
import { isAssignmentMatch } from '@/lib/scraping/titleNormalizer';
import { extractUsername } from '@/lib/scraping/urlAllowlist';
import { isSameSemester, normalizeSemester } from '@/lib/semester';
import { ensureAssignmentSemesterSchema } from '@/lib/semesterDb';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const LEETCODE_CONCURRENCY = 4;
const DB_CONCURRENCY = 4;
const REQUEST_TIMEOUT_MS = 10000;

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (true) {
      const currentIndex = nextIndex++;
      if (currentIndex >= items.length) break;
      results[currentIndex] = await worker(items[currentIndex]);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => runWorker()
  );
  await Promise.all(workers);
  return results;
}

async function scrapeWithTimeout(url: string): Promise<ScrapeResult> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await scrapeProfile(url, controller);
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchSubmissionsWithTimeout(username: string) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetchRecentAcSubmissionsRaw(username, 50, controller);
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function POST(req: Request) {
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

    const { rollNumbers, forceSubmissions } = await req.json();

    if (!Array.isArray(rollNumbers) || rollNumbers.length === 0) {
      return NextResponse.json({ error: 'Provide an array of rollNumbers to scrape' }, { status: 400 });
    }

    await ensureAssignmentSemesterSchema();

    // Fetch students with assignedUser and pending assignments in a single query
    const students = await prisma.student.findMany({
      where: {
        rollNumber: { in: rollNumbers },
        ...(isAdmin ? {} : { assignedUserId: userId || 'missing-id' }),
      },
      include: {
        assignedUser: {
          select: { id: true, username: true, role: true },
        },
        assignments: {
          where: { status: 'pending' },
          include: { assignment: true },
        },
      },
    });

    if (students.length === 0) {
      return NextResponse.json({ message: 'No matching students found', updatedStudents: [], successCount: 0 });
    }

    const isSmallRefresh = students.length <= 5 || Boolean(forceSubmissions);

    // Phase 1: Concurrently fetch profile stats & submissions (only when needed)
    const fetchedList = await mapWithConcurrency(students, LEETCODE_CONCURRENCY, async (student) => {
      try {
        const username = student.url ? extractUsername(student.url) : null;
        if (!username) {
          return {
            student,
            result: {
              status: 'invalid_url' as ScrapeStatus,
              solved_today: null,
              total_solved: null,
              easy_solved: null,
              medium_solved: null,
              hard_solved: null,
              global_rank: null,
              badges: null,
            },
            rawSubmissions: [] as Array<{ id: string; title: string; titleSlug: string; timestamp: string }>,
          };
        }

        const studentCurrentSem = normalizeSemester(student.semester);
        const activePendingAssignments = student.assignments.filter((pa) => {
          const assignedSem = normalizeSemester(pa.semester || pa.assignment?.targetSemester);
          if (studentCurrentSem && assignedSem) {
            return isSameSemester(assignedSem, studentCurrentSem);
          }
          return true;
        });

        const hasUncheckedNewAssignment = activePendingAssignments.some(
          (pa) => !student.lastScrapedAt || new Date(pa.assignment.createdAt) > new Date(student.lastScrapedAt)
        );
        const likelyNeedsSubmissions =
          isSmallRefresh ||
          !student.lastScrapedAt ||
          student.status !== 'success' ||
          hasUncheckedNewAssignment;

        let result: ScrapeResult;
        let rawSubmissions: Array<{ id: string; title: string; titleSlug: string; timestamp: string }> = [];

        if (likelyNeedsSubmissions) {
          // Run profile & submissions concurrently to save a full network roundtrip
          [result, rawSubmissions] = await Promise.all([
            scrapeWithTimeout(student.url),
            fetchSubmissionsWithTimeout(username),
          ]);

          if (result.status === 'rate_limited_retrying') {
            await new Promise((r) => setTimeout(r, 600 + Math.floor(Math.random() * 400)));
            [result, rawSubmissions] = await Promise.all([
              scrapeWithTimeout(student.url),
              fetchSubmissionsWithTimeout(username),
            ]);
          }
        } else {
          result = await scrapeWithTimeout(student.url);

          if (result.status === 'rate_limited_retrying') {
            await new Promise((r) => setTimeout(r, 600 + Math.floor(Math.random() * 400)));
            result = await scrapeWithTimeout(student.url);
          }

          const hasActivityChange =
            result.total_solved !== student.totalSolved ||
            (result.solved_today ?? 0) > 0 ||
            result.easy_solved !== student.easySolved ||
            result.medium_solved !== student.mediumSolved ||
            result.hard_solved !== student.hardSolved;

          if (
            (result.status === 'success' || result.status === 'partial_success') &&
            hasActivityChange
          ) {
            rawSubmissions = await fetchSubmissionsWithTimeout(username);
          }
        }

        if (result.status !== 'success' && result.status !== 'partial_success') {
          rawSubmissions = [];
        }

        return { student, result, rawSubmissions };
      } catch (err) {
        console.error('Error scraping student', student.rollNumber, err);
        return {
          student,
          result: {
            status: 'unknown_error' as ScrapeStatus,
            solved_today: null,
            total_solved: null,
            easy_solved: null,
            medium_solved: null,
            hard_solved: null,
            global_rank: null,
            badges: null,
          },
          rawSubmissions: [] as Array<{ id: string; title: string; titleSlug: string; timestamp: string }>,
        };
      }
    });

    // Phase 2: Resolve all question difficulties ONCE across the entire chunk
    const allSlugs = new Set<string>();
    for (const item of fetchedList) {
      for (const sub of item.rawSubmissions) {
        if (sub.titleSlug) allSlugs.add(sub.titleSlug);
      }
    }
    const diffMap: Record<string, string> = allSlugs.size > 0
      ? await resolveQuestionDifficulties(Array.from(allSlugs))
      : {};

    // Phase 3: Persist DB updates and assignment completions concurrently
    let successCount = 0;

    const updatedStudents = await mapWithConcurrency(
      fetchedList,
      DB_CONCURRENCY,
      async ({ student, result, rawSubmissions }) => {
        const isHealthyStat = result.status === 'success' || result.status === 'partial_success';

        // Never overwrite valid existing solved counts with null during transient timeouts/rate limits
        const updateData: any = {
          status: result.status,
          lastScrapedAt: new Date(),
        };
        if (isHealthyStat) {
          if (result.solved_today !== null) updateData.solvedToday = result.solved_today;
          if (result.total_solved !== null) updateData.totalSolved = result.total_solved;
          if (result.easy_solved !== null) updateData.easySolved = result.easy_solved;
          if (result.medium_solved !== null) updateData.mediumSolved = result.medium_solved;
          if (result.hard_solved !== null) updateData.hardSolved = result.hard_solved;
          if (result.global_rank !== null) updateData.globalRank = result.global_rank;
          if (result.badges !== null) updateData.badges = result.badges;
          successCount++;
        }

        const updatedStudentPromise = prisma.student.update({
          where: { id: student.id },
          data: updateData,
          include: {
            assignedUser: {
              select: { id: true, username: true, role: true },
            },
          },
        });

        let submissionsTask: Promise<any> = Promise.resolve();
        const validRawSubmissions = rawSubmissions.filter(
          (sub) => sub && sub.titleSlug && Number.isFinite(parseInt(sub.timestamp, 10))
        );
        if (validRawSubmissions.length > 0) {
          const enrichedSubmissions = validRawSubmissions.map((sub) => ({
            ...sub,
            difficulty: diffMap[sub.titleSlug] || 'Unknown',
          }));

          const studentCurrentSem = normalizeSemester(student.semester);
          const pendingAssignments = (student.assignments || []).filter((pa) => {
            const assignedSem = normalizeSemester(pa.semester || pa.assignment?.targetSemester);
            if (studentCurrentSem && assignedSem) {
              return isSameSemester(assignedSem, studentCurrentSem);
            }
            return true;
          });
          const assignmentUpdates: Promise<any>[] = [];

          if (pendingAssignments.length > 0) {
            for (const pa of pendingAssignments) {
              const match = enrichedSubmissions.find((sub) => isAssignmentMatch(pa.assignment, sub));
              if (match) {
                assignmentUpdates.push(
                  prisma.studentAssignment.update({
                    where: { id: pa.id },
                    data: {
                      status: 'completed',
                      completedAt: new Date(parseInt(match.timestamp, 10) * 1000),
                    },
                  })
                );
              }
            }
          }

          submissionsTask = Promise.all([
            prisma.submission.createMany({
              data: enrichedSubmissions.map((sub) => ({
                studentId: student.id,
                title: sub.title,
                titleSlug: sub.titleSlug,
                timestamp: new Date(parseInt(sub.timestamp, 10) * 1000),
                difficulty: sub.difficulty,
              })),
              skipDuplicates: true,
            }),
            ...assignmentUpdates,
          ]);
        }

        const [updatedStudent] = await Promise.all([updatedStudentPromise, submissionsTask]);
        return updatedStudent;
      }
    );

    return NextResponse.json({
      message: `Successfully scraped ${successCount} of ${updatedStudents.length} profiles`,
      successCount,
      updatedStudents,
    });
  } catch (error: any) {
    console.error('Error in /api/scrape:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
