import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { scrapeProfile, fetchRecentAcSubmissions } from '@/lib/scraping/scrapeProfile';
import { extractUsername } from '@/lib/scraping/urlAllowlist';
import { isAssignmentMatch } from '@/lib/scraping/titleNormalizer';
import { isSameSemester, normalizeSemester } from '@/lib/semester';
import { ensureAssignmentSemesterSchema } from '@/lib/semesterDb';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization');
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  try {
    await ensureAssignmentSemesterSchema();
    // To handle 20,000+ students, we scrape a chunk of 500 students at a time.
    // Ordered by `lastScrapedAt` ascending (nulls first) so everyone is updated eventually.
    const students = await prisma.student.findMany({
      take: 500,
      orderBy: [
        { lastScrapedAt: 'asc' }
      ]
    });
    
    let successCount = 0;
    
    for (const student of students) {
      if (!student.url) continue;
      
      const username = extractUsername(student.url);
      if (!username) continue;

      // Small delay to prevent rate limits within the chunk
      await new Promise(resolve => setTimeout(resolve, 500));
      
      // Scrape Profile Stats
      const result = await scrapeProfile(student.url);
      const isHealthyStat = result.status === 'success' || result.status === 'partial_success';

      // Preserve existing valid solved counts during transient failures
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
      }

      await prisma.student.update({
        where: { id: student.id },
        data: updateData,
      });

      const rawPendingAssignments = await prisma.studentAssignment.findMany({
        where: {
          studentId: student.id,
          status: 'pending'
        },
        include: {
          assignment: true
        }
      });

      const studentCurrentSem = normalizeSemester(student.semester);
      const pendingAssignments = rawPendingAssignments.filter((pa) => {
        const assignedSem = normalizeSemester(pa.semester || pa.assignment?.targetSemester);
        if (studentCurrentSem && assignedSem) {
          return isSameSemester(assignedSem, studentCurrentSem);
        }
        return true;
      });

      if (username && isHealthyStat) {
        // Always fetch and save recent submissions for the dashboard UI
        const recentSubmissions = await fetchRecentAcSubmissions(username, 50);
        
        if (recentSubmissions && recentSubmissions.length > 0) {
          // Save to DB (ignoring duplicates)
          await prisma.submission.createMany({
            data: recentSubmissions.map((sub: any) => ({
              studentId: student.id,
              title: sub.title,
              titleSlug: sub.titleSlug,
              timestamp: new Date(parseInt(sub.timestamp) * 1000),
              difficulty: sub.difficulty
            })),
            skipDuplicates: true
          });

          // Evaluate assignments
          if (pendingAssignments.length > 0) {
            for (const pa of pendingAssignments) {
              const match = recentSubmissions.find((sub: any) => isAssignmentMatch(pa.assignment, sub));
              if (match) {
                await prisma.studentAssignment.update({
                  where: { id: pa.id },
                  data: {
                    status: 'completed',
                    completedAt: new Date(parseInt(match.timestamp) * 1000)
                  }
                });
              }
            }
          }
        }
      }

      if (isHealthyStat) {
        successCount++;
      }
    }

    return NextResponse.json({ message: `Cron job completed. Refreshed ${successCount} profiles.` });
  } catch (error: any) {
    console.error("Cron Error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
