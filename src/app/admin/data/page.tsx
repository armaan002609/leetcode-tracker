"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronRight, Search, Database, ChevronLeft, Download, CheckCircle2, Clock, Lock, HelpCircle, AlertTriangle, RotateCw, Edit2, Users, X, AlertCircle, Target, GraduationCap, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { STANDARD_SEMESTERS, getNextSemester } from '@/lib/semester';

const StatusIcon = ({ status }: { status: string }) => {
  switch (status) {
    case 'success': return <span className="status-badge success"><CheckCircle2 size={16} /> Success</span>;
    case 'partial_success': return <span className="status-badge warning"><CheckCircle2 size={16} /> Partial</span>;
    case 'private_profile': return <span className="status-badge pending"><Lock size={16} /> Private</span>;
    case 'not_found': return <span className="status-badge pending"><HelpCircle size={16} /> Not Found</span>;
    case 'rate_limited_retrying': return <span className="status-badge warning"><Clock className="animate-pulse" size={16} /> Retrying</span>;
    case 'pending': return <span className="status-badge pending"><RotateCw size={16} /> Pending</span>;
    default: return <span className="status-badge danger"><AlertTriangle size={16} /> Error</span>;
  }
};

export default function DataExplorer() {
  const { data: session, status } = useSession();
  const router = useRouter();

  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  const [search, setSearch] = useState("");
  const [branch, setBranch] = useState("All Branches");
  const [semester, setSemester] = useState("");
  const [section, setSection] = useState("");

  const [availableBranches, setAvailableBranches] = useState<string[]>([]);
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});

  const [editingStudent, setEditingStudent] = useState<any | null>(null);
  const [editForm, setEditForm] = useState({ name: '', rollNumber: '', branch: '', semester: '', section: '', mentor: '', url: '' });
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);

  // Batch section mentor edit states
  const [showSectionMentorModal, setShowSectionMentorModal] = useState(false);
  const [batchBranch, setBatchBranch] = useState("");
  const [batchSection, setBatchSection] = useState("");
  const [batchMentor, setBatchMentor] = useState("");
  const [isSubmittingBatchMentor, setIsSubmittingBatchMentor] = useState(false);
  const [batchMentorSuccess, setBatchMentorSuccess] = useState("");
  const [batchMentorError, setBatchMentorError] = useState("");

  // Promote semester modal states
  const [showPromoteModal, setShowPromoteModal] = useState(false);
  const [promoteBranch, setPromoteBranch] = useState("");
  const [promoteFromSem, setPromoteFromSem] = useState("");
  const [promoteToSem, setPromoteToSem] = useState("");
  const [promoteSection, setPromoteSection] = useState("");
  const [syncPortalCredentials, setSyncPortalCredentials] = useState(true);
  const [promotePreviewCount, setPromotePreviewCount] = useState<number | null>(null);
  const [availablePromoteSemesters, setAvailablePromoteSemesters] = useState<string[]>([]);
  const [isPromoting, setIsPromoting] = useState(false);
  const [promoteSuccess, setPromoteSuccess] = useState("");
  const [promoteError, setPromoteError] = useState("");

  const fetchPromoteInfo = useCallback(async (b: string, fromS: string, sec: string) => {
    try {
      const params = new URLSearchParams({
        branch: b,
        fromSemester: fromS,
        section: sec,
      });
      const res = await fetch(`/api/admin/promote-semester?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        const sems: string[] = Array.isArray(json.availableSemesters) ? json.availableSemesters : [];
        setAvailablePromoteSemesters(sems);
        if (!fromS && sems.length > 0) {
          const defaultFrom = sems[sems.length - 1];
          setPromoteFromSem(defaultFrom);
          setPromoteToSem(getNextSemester(defaultFrom) || '6th');
        }
        setPromotePreviewCount(typeof json.matchingStudents === 'number' ? json.matchingStudents : null);
      }
    } catch (e) {
      console.error('Failed to fetch promote preview:', e);
    }
  }, []);

  useEffect(() => {
    if (showPromoteModal && status === 'authenticated') {
      fetchPromoteInfo(promoteBranch, promoteFromSem, promoteSection);
    }
  }, [showPromoteModal, promoteBranch, promoteFromSem, promoteSection, status, fetchPromoteInfo]);

  useEffect(() => {
    if (typeof window !== 'undefined' && status === 'authenticated') {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('promote') === '1') {
        setShowPromoteModal(true);
      }
    }
  }, [status]);

  const handlePromoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoteFromSem || !promoteToSem) {
      setPromoteError('Please select both Current Semester and Target Semester.');
      return;
    }
    if (promotePreviewCount === 0) {
      setPromoteError(`No students match Sem ${promoteFromSem}. Adjust your filters and try again.`);
      return;
    }
    const confirmText = `Promote ${promotePreviewCount ?? 'matching'} student(s) from Sem ${promoteFromSem} to Sem ${promoteToSem}?\n\nExisting questions assigned in Sem ${promoteFromSem} will remain strictly in Sem ${promoteFromSem} and will NOT carry into Sem ${promoteToSem}.`;
    if (!window.confirm(confirmText)) return;

    setIsPromoting(true);
    setPromoteError('');
    setPromoteSuccess('');
    try {
      const res = await fetch('/api/admin/promote-semester', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branch: promoteBranch,
          fromSemester: promoteFromSem,
          toSemester: promoteToSem,
          section: promoteSection,
          syncPortalCredentials,
        }),
      });
      const resData = await res.json();
      if (res.ok) {
        setPromoteSuccess(resData.message || 'Students promoted successfully!');
        await fetchData();
        setTimeout(() => {
          setShowPromoteModal(false);
        }, 1600);
      } else {
        setPromoteError(resData.error || 'Failed to promote students');
      }
    } catch (err: any) {
      setPromoteError(err.message || 'Network error promoting students');
    } finally {
      setIsPromoting(false);
    }
  };

  const handleBatchMentorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchSection.trim() || !batchMentor.trim()) {
      setBatchMentorError('Please provide both section and mentor name.');
      return;
    }
    setIsSubmittingBatchMentor(true);
    setBatchMentorError('');
    setBatchMentorSuccess('');
    try {
      const res = await fetch('/api/admin/data', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branch: batchBranch,
          section: batchSection,
          newMentor: batchMentor
        })
      });
      const resData = await res.json();
      if (res.ok) {
        setBatchMentorSuccess(resData.message || 'Mentors updated successfully!');
        setTimeout(() => {
          setShowSectionMentorModal(false);
          fetchData();
        }, 1200);
      } else {
        setBatchMentorError(resData.error || 'Failed to update section mentors');
      }
    } catch (err: any) {
      setBatchMentorError(err.message || 'Network error updating mentors');
    } finally {
      setIsSubmittingBatchMentor(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmittingEdit(true);
    try {
      const res = await fetch(`/api/students/${editingStudent.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm)
      });
      if (res.ok) {
        setEditingStudent(null);
        fetchData();
      } else {
        const errorData = await res.json();
        alert(errorData.error || 'Failed to update student');
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  const userRole = (session?.user as any)?.role as string | undefined;

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/login");
    } else if (status === "authenticated" && userRole !== "admin") {
      router.push(userRole === "student" ? "/student" : "/");
    }
  }, [status, userRole, router]);

  const fetchBranches = async () => {
    try {
      const res = await fetch('/api/admin/branches');
      if (res.ok) {
        setAvailableBranches(await res.json());
      }
    } catch (e) {
      console.error("Failed to fetch branches");
    }
  };

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const query = new URLSearchParams({
        page: page.toString(),
        limit: "50",
        search,
        branch,
        semester,
        section
      });
      const res = await fetch(`/api/admin/data?${query.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setData(json.students);
        setTotalPages(json.pagination.totalPages);
        setTotalRecords(json.pagination.total);
      } else {
        setError("Failed to fetch data.");
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [page, search, branch, semester, section]);

  useEffect(() => {
    if (status === "authenticated") {
      fetchBranches();
      fetchData();
    }
  }, [status, fetchData]);

  const toggleRow = (id: string) => {
    setExpandedRows(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  if (status === "loading" || (loading && data.length === 0)) {
    return (
      <div className="enterprise-loader-wrapper">
        <div className="pulse-logo">L</div>
        <div className="loader-text">Loading Data Explorer...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--background)]">
      <nav className="topnav">
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'white', textDecoration: 'none', fontWeight: 500 }}>
            <ChevronLeft size={20} /> Back to Dashboard
          </Link>
        </div>
        <div className="topnav-actions" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <Link
            href="/admin/users"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '0.85rem',
              fontWeight: 600,
              padding: '6px 14px',
              borderRadius: '6px',
              color: 'var(--primary)',
              background: '#ffffff',
              border: 'none',
              textDecoration: 'none',
              boxShadow: '0 1px 2px rgba(0,0,0,0.1)',
            }}
          >
            <Users size={15} /> User Management
          </Link>
          <Link
            href="/admin/assignments"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '0.85rem',
              fontWeight: 600,
              padding: '6px 14px',
              borderRadius: '6px',
              color: 'var(--primary)',
              background: '#ffffff',
              border: 'none',
              textDecoration: 'none',
              boxShadow: '0 1px 2px rgba(0,0,0,0.1)',
            }}
          >
            <Target size={15} /> Assignments
          </Link>
        </div>
      </nav>

      <main className="main-content">
        <div className="curved-banner-container">
          <div className="curved-banner"></div>
        </div>
        <div className="profile-banner flex-wrap justify-between" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div className="profile-avatar">
              <Database size={32} />
            </div>
            <div className="profile-info">
              <h2>Full Data Explorer</h2>
              <div style={{opacity: 0.9, fontSize: '0.9rem', marginTop: 4, maxWidth: '280px', lineHeight: 1.4}}>
                Browse {totalRecords} total student records and their complete submission history.
              </div>
            </div>
          </div>
          <div style={{ paddingRight: '16px', margin: '0 auto' }}>
            <a href="/api/admin/submissions/export" download className="btn btn-primary hide-text-on-mobile" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Download size={18} /> <span>Download CSV</span>
            </a>
          </div>
        </div>

        <div style={{ padding: '24px' }}>
          <div className="dashboard-card" style={{ margin: 0, width: '100%' }}>
            
            <div style={{ padding: '24px', borderBottom: '1px solid var(--surface-border)', display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div style={{ flex: '1 1 100%', minWidth: '250px' }}>
                <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.85rem', fontWeight: 600 }}>Search Name or Roll Number</label>
                <div style={{ position: 'relative' }}>
                  <Search size={18} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }} />
                  <input 
                    type="text" 
                    value={search}
                    onChange={e => { setSearch(e.target.value); setPage(1); }}
                    placeholder="Search..."
                    style={{ width: '100%', padding: '10px 10px 10px 40px', borderRadius: '8px', border: '1px solid var(--surface-border)' }}
                  />
                </div>
              </div>
              
              <div style={{ flex: '0 1 200px' }}>
                <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.85rem', fontWeight: 600 }}>Branch</label>
                <select 
                  value={branch}
                  onChange={e => { setBranch(e.target.value); setPage(1); }}
                  style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)', background: 'var(--surface)' }}
                >
                  <option value="All Branches">All Branches</option>
                  {availableBranches.map(b => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </div>

              <div style={{ flex: '0 1 160px' }}>
                <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.85rem', fontWeight: 600 }}>Semester</label>
                <select 
                  value={semester}
                  onChange={e => { setSemester(e.target.value); setPage(1); }}
                  style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)', background: 'var(--surface)' }}
                >
                  <option value="">All Semesters</option>
                  {STANDARD_SEMESTERS.map(sem => (
                    <option key={sem} value={sem}>Sem {sem}</option>
                  ))}
                  <option value="Graduated">Graduated</option>
                </select>
              </div>

              <div style={{ flex: '0 1 150px' }}>
                <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.85rem', fontWeight: 600 }}>Section</label>
                <select 
                  value={section}
                  onChange={e => { setSection(e.target.value); setPage(1); }}
                  style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)', background: 'var(--surface)' }}
                >
                  <option value="">All Sections</option>
                  {Array.from({length: 26}, (_, i) => String.fromCharCode(65 + i)).map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>

              <div style={{ flex: '0 0 auto', display: 'flex', alignItems: 'flex-end', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => {
                    setPromoteBranch(branch !== 'All Branches' ? branch : '');
                    setPromoteFromSem(semester || '');
                    setPromoteToSem(semester ? (getNextSemester(semester) || '') : '');
                    setPromoteSection(section || '');
                    setPromoteSuccess('');
                    setPromoteError('');
                    setShowPromoteModal(true);
                  }}
                  className="btn btn-primary"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    fontWeight: 600,
                    fontSize: '0.85rem',
                  }}
                  title="Move students to the next semester while keeping old assigned questions in their original semester"
                >
                  <GraduationCap size={16} /> Promote Semester
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBatchBranch(branch !== 'All Branches' ? branch : '');
                    setBatchSection(section || '');
                    setBatchMentor('');
                    setBatchMentorSuccess('');
                    setBatchMentorError('');
                    setShowSectionMentorModal(true);
                  }}
                  className="btn btn-outline"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    fontWeight: 600,
                    fontSize: '0.85rem',
                    color: 'var(--primary)',
                    borderColor: 'var(--primary)',
                    background: 'rgba(159, 18, 57, 0.05)',
                  }}
                  title="Batch change the assigned mentor for an entire section"
                >
                  <Users size={16} /> Edit Section Mentor
                </button>
              </div>
            </div>

            {error && <div style={{ padding: '24px', color: 'var(--destructive)' }}>{error}</div>}

            <div className="table-responsive" style={{ maxHeight: 'calc(100vh - 400px)', overflowY: 'auto' }}>
              <table className="table" style={{ borderBottom: 'none', width: '100%', tableLayout: 'auto' }}>
                <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--surface)' }}>
                  <tr>
                    <th style={{ width: '40px', padding: '16px 8px' }}></th>
                    <th style={{ padding: '16px', minWidth: '100px' }}>Status</th>
                    <th style={{ padding: '16px', minWidth: '100px' }}>Roll No</th>
                    <th style={{ padding: '16px', minWidth: '200px' }}>Name</th>
                    <th style={{ padding: '16px', minWidth: '170px' }}>Branch / Sem / Sec</th>
                    <th style={{ padding: '16px', minWidth: '150px' }}>LeetCode ID</th>
                    <th style={{ padding: '16px', minWidth: '120px' }}>Total Solved</th>
                    <th style={{ padding: '16px', minWidth: '150px' }}>Difficulty</th>
                    <th style={{ padding: '16px', minWidth: '80px', textAlign: 'center' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((student) => (
                    <React.Fragment key={student.id}>
                      <tr 
                        style={{ cursor: 'pointer', background: expandedRows[student.id] ? 'var(--background)' : 'transparent' }}
                        onClick={() => toggleRow(student.id)}
                      >
                        <td style={{ textAlign: 'center', color: 'var(--muted)', padding: '16px 8px' }}>
                          {expandedRows[student.id] ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                        </td>
                        <td style={{ padding: '16px' }}><StatusIcon status={student.status} /></td>
                        <td style={{ fontWeight: 600, padding: '16px' }}>{student.rollNumber}</td>
                        <td style={{ fontWeight: 600, color: 'var(--primary)', padding: '16px' }}>{student.name}</td>
                        <td style={{ padding: '16px' }}>
                          {[student.branch || '-', student.semester ? `Sem ${student.semester}` : null, student.section ? `Sec ${student.section}` : null]
                            .filter(Boolean)
                            .join(' • ')}
                        </td>
                        <td style={{ padding: '16px' }}>
                          <a href={student.url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} style={{ color: 'var(--primary)', textDecoration: 'none' }}>
                            {student.url.split('/').filter(Boolean).pop()}
                          </a>
                        </td>
                        <td style={{ fontWeight: 700, padding: '16px' }}>{student.totalSolved || 0}</td>
                        <td style={{ padding: '16px' }}>
                          <div style={{ display: 'flex', gap: '12px', fontSize: '0.85rem' }}>
                            <span style={{ color: 'var(--success)' }}>E: {student.easySolved || 0}</span>
                            <span style={{ color: 'var(--warning)' }}>M: {student.mediumSolved || 0}</span>
                            <span style={{ color: 'var(--destructive)' }}>H: {student.hardSolved || 0}</span>
                          </div>
                        </td>
                        <td style={{ padding: '16px', textAlign: 'center' }}>
                          <button 
                            onClick={(e) => { 
                              e.stopPropagation();
                              setEditingStudent(student); 
                              setEditForm({ name: student.name, rollNumber: student.rollNumber, branch: student.branch || '', semester: student.semester || '', section: student.section || '', mentor: student.mentor || '', url: student.url }); 
                            }}
                            className="btn btn-outline"
                            style={{ padding: '6px 10px', fontSize: '0.85rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                          >
                            <Edit2 size={14} /> Edit
                          </button>
                        </td>
                      </tr>
                      {expandedRows[student.id] && (
                        <tr>
                          <td colSpan={9} style={{ padding: 0, borderBottom: '1px solid var(--surface-border)' }}>
                            <div style={{ padding: '24px', background: 'var(--background)', borderLeft: '4px solid var(--primary)' }}>
                              <h4 style={{ margin: '0 0 16px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span>Complete Submission History (DB Records: {student.submissions?.length || 0})</span>
                              </h4>
                              
                              {student.submissions && student.submissions.length > 0 ? (
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(400px, 1fr))', gap: '12px' }}>
                                  {student.submissions.map((sub: any) => (
                                    <div key={sub.id} style={{ padding: '12px', background: 'var(--surface)', border: '1px solid var(--surface-border)', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                      <a href={`https://leetcode.com/problems/${sub.titleSlug}/`} target="_blank" rel="noreferrer" style={{ fontWeight: 600, color: 'var(--primary)', textDecoration: 'none' }}>
                                        {sub.title}
                                      </a>
                                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                                        <span style={{ 
                                          fontWeight: 600,
                                          color: sub.difficulty === 'Easy' ? 'var(--success)' : sub.difficulty === 'Medium' ? 'var(--warning)' : sub.difficulty === 'Hard' ? 'var(--destructive)' : 'var(--muted)'
                                        }}>
                                          {sub.difficulty || 'Unknown'}
                                        </span>
                                        <span style={{ color: 'var(--muted)' }}>
                                          {new Intl.DateTimeFormat('en-IN', {
                                            timeZone: 'Asia/Kolkata',
                                            day: '2-digit', month: '2-digit', year: 'numeric',
                                            hour: '2-digit', minute: '2-digit', second: '2-digit',
                                            hour12: true
                                          }).format(new Date(sub.timestamp))}
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div style={{ color: 'var(--muted)' }}>No submissions recorded in the database yet.</div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                  {data.length === 0 && !loading && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: '48px', color: 'var(--muted)' }}>
                        No records found
                      </td>
                    </tr>
                  )}
                  {loading && data.length > 0 && (
                    <tr>
                      <td colSpan={7} style={{ padding: '24px' }}>
                        <div className="skeleton-row" style={{ width: '100%', marginBottom: '12px' }}></div>
                        <div className="skeleton-row" style={{ width: '90%', marginBottom: '12px' }}></div>
                        <div className="skeleton-row" style={{ width: '95%' }}></div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div style={{ padding: '16px 24px', borderTop: '1px solid var(--surface-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: '0.9rem', color: 'var(--muted)' }}>
                Showing {((page - 1) * 50) + 1} to {Math.min(page * 50, totalRecords)} of {totalRecords} records
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button 
                  className="btn btn-outline"
                  disabled={page === 1}
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  style={{ padding: '8px 16px' }}
                >
                  Previous
                </button>
                <button 
                  className="btn btn-outline"
                  disabled={page >= totalPages}
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  style={{ padding: '8px 16px' }}
                >
                  Next
                </button>
              </div>
            </div>

          </div>
        </div>

        {editingStudent && (
          <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ background: 'var(--surface)', padding: '24px', borderRadius: '12px', width: '100%', maxWidth: '600px', maxHeight: '90vh', overflowY: 'auto' }}>
              <h3 style={{ marginTop: 0, marginBottom: '20px', fontSize: '1.2rem', fontWeight: 600 }}>Edit Student</h3>
              <form onSubmit={handleEditSubmit} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <label style={{ fontSize: '0.85rem', fontWeight: 600 }}>Name *</label>
                  <input required type="text" value={editForm.name} onChange={e => setEditForm({...editForm, name: e.target.value})} style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)' }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <label style={{ fontSize: '0.85rem', fontWeight: 600 }}>Roll Number *</label>
                  <input required type="text" value={editForm.rollNumber} onChange={e => setEditForm({...editForm, rollNumber: e.target.value})} style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)' }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <label style={{ fontSize: '0.85rem', fontWeight: 600 }}>Branch</label>
                  <input type="text" value={editForm.branch} onChange={e => setEditForm({...editForm, branch: e.target.value})} style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)' }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <label style={{ fontSize: '0.85rem', fontWeight: 600 }}>Semester</label>
                  <select value={editForm.semester} onChange={e => setEditForm({...editForm, semester: e.target.value})} style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)', background: 'var(--surface)' }}>
                    <option value="">Select Semester</option>
                    {["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th"].map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <label style={{ fontSize: '0.85rem', fontWeight: 600 }}>Section</label>
                  <select value={editForm.section} onChange={e => setEditForm({...editForm, section: e.target.value})} style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)', background: 'var(--surface)' }}>
                    <option value="">Select Section</option>
                    {Array.from({length: 26}, (_, i) => String.fromCharCode(65 + i)).map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <label style={{ fontSize: '0.85rem', fontWeight: 600 }}>Mentor Name</label>
                  <input type="text" value={editForm.mentor} onChange={e => setEditForm({...editForm, mentor: e.target.value})} style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)' }} />
                </div>
                <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <label style={{ fontSize: '0.85rem', fontWeight: 600 }}>LeetCode URL *</label>
                  <input required type="url" value={editForm.url} onChange={e => setEditForm({...editForm, url: e.target.value})} style={{ padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)' }} />
                </div>
                
                <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '16px', paddingTop: '16px', borderTop: '1px solid var(--surface-border)' }}>
                  <button type="button" onClick={() => setEditingStudent(null)} className="btn">Cancel</button>
                  <button type="submit" disabled={isSubmittingEdit} className="btn btn-primary">{isSubmittingEdit ? 'Saving...' : 'Save Changes'}</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {showSectionMentorModal && (
          <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
            <div style={{ background: 'var(--surface)', padding: '24px', borderRadius: '12px', width: '100%', maxWidth: '520px', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--surface-border)', paddingBottom: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Users size={20} color="var(--primary)" />
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 600 }}>Batch Edit Section Mentor</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSectionMentorModal(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--muted)', cursor: 'pointer', padding: 4 }}
                >
                  <X size={20} />
                </button>
              </div>

              <p style={{ fontSize: '0.85rem', color: 'var(--muted)', marginTop: 0, marginBottom: '16px' }}>
                Update the assigned mentor for every student in a specific section at once.
              </p>

              {batchMentorError && (
                <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '0.85rem', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <AlertCircle size={16} /> {batchMentorError}
                </div>
              )}

              {batchMentorSuccess && (
                <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', fontSize: '0.85rem', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <CheckCircle2 size={16} /> {batchMentorSuccess}
                </div>
              )}

              <form onSubmit={handleBatchMentorSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px' }}>
                    Branch / Stream
                  </label>
                  <select
                    value={batchBranch}
                    onChange={(e) => setBatchBranch(e.target.value)}
                    style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)', background: 'var(--surface)' }}
                  >
                    <option value="">All Branches</option>
                    {availableBranches.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px' }}>
                    Section *
                  </label>
                  <select
                    required
                    value={batchSection}
                    onChange={(e) => setBatchSection(e.target.value)}
                    style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)', background: 'var(--surface)' }}
                  >
                    <option value="">Select Section</option>
                    {Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)).map((s) => (
                      <option key={s} value={s}>Section {s}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px' }}>
                    New Mentor Name *
                  </label>
                  <input
                    required
                    type="text"
                    value={batchMentor}
                    onChange={(e) => setBatchMentor(e.target.value)}
                    placeholder="e.g. Mr. Rahul Dev Singh"
                    style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px', paddingTop: '14px', borderTop: '1px solid var(--surface-border)' }}>
                  <button
                    type="button"
                    onClick={() => setShowSectionMentorModal(false)}
                    className="btn"
                    style={{ padding: '8px 16px' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingBatchMentor}
                    className="btn btn-primary"
                    style={{ padding: '8px 18px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    {isSubmittingBatchMentor ? 'Updating...' : 'Update Section Mentor'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
        {showPromoteModal && (
          <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
            <div style={{ background: 'var(--surface)', padding: '24px', borderRadius: '12px', width: '100%', maxWidth: '540px', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--surface-border)', paddingBottom: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <GraduationCap size={20} color="var(--primary)" />
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 600 }}>Promote Students to Next Semester</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPromoteModal(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--muted)', cursor: 'pointer', padding: 4 }}
                >
                  <X size={20} />
                </button>
              </div>

              <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e40af', fontSize: '0.82rem', marginBottom: '16px', lineHeight: 1.5 }}>
                <strong>Safe Semester Transition:</strong> Moving students to the next semester preserves all LeetCode stats, submissions, and mentors. Any questions assigned in the ending semester stay strictly locked in that semester and will <strong>not</strong> appear in the new semester.
              </div>

              {promoteError && (
                <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '0.85rem', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <AlertCircle size={16} /> {promoteError}
                </div>
              )}

              {promoteSuccess && (
                <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', fontSize: '0.85rem', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <CheckCircle2 size={16} /> {promoteSuccess}
                </div>
              )}

              <form onSubmit={handlePromoteSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px' }}>
                    Branch / Stream
                  </label>
                  <select
                    value={promoteBranch}
                    onChange={(e) => setPromoteBranch(e.target.value)}
                    style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)', background: 'var(--surface)' }}
                  >
                    <option value="">All Branches</option>
                    {availableBranches.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px' }}>
                    Section (Optional)
                  </label>
                  <select
                    value={promoteSection}
                    onChange={(e) => setPromoteSection(e.target.value)}
                    style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)', background: 'var(--surface)' }}
                  >
                    <option value="">All Sections</option>
                    {Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)).map((s) => (
                      <option key={s} value={s}>Section {s}</option>
                    ))}
                  </select>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: '10px', alignItems: 'end' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px' }}>
                      From Semester *
                    </label>
                    <select
                      required
                      value={promoteFromSem}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPromoteFromSem(val);
                        const suggested = getNextSemester(val);
                        if (suggested) setPromoteToSem(suggested);
                      }}
                      style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)', background: 'var(--surface)' }}
                    >
                      <option value="">Select Current Sem</option>
                      {Array.from(new Set([...availablePromoteSemesters, ...STANDARD_SEMESTERS])).map((s) => (
                        <option key={s} value={s}>Sem {s}</option>
                      ))}
                    </select>
                  </div>

                  <div style={{ paddingBottom: '10px', color: 'var(--muted)' }}>
                    <ArrowRight size={18} />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px' }}>
                      Move To Semester *
                    </label>
                    <select
                      required
                      value={promoteToSem}
                      onChange={(e) => setPromoteToSem(e.target.value)}
                      style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--surface-border)', background: 'var(--surface)' }}
                    >
                      <option value="">Select Target Sem</option>
                      {STANDARD_SEMESTERS.map((s) => (
                        <option key={s} value={s}>Sem {s}</option>
                      ))}
                      <option value="Graduated">Graduated</option>
                    </select>
                  </div>
                </div>

                {promoteFromSem && promotePreviewCount !== null && (
                  <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#f8fafc', border: '1px solid var(--surface-border)', fontSize: '0.84rem', color: '#0f172a' }}>
                    Matching students ready to promote: <strong>{promotePreviewCount}</strong>
                  </div>
                )}

                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', color: 'var(--foreground)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={syncPortalCredentials}
                    onChange={(e) => setSyncPortalCredentials(e.target.checked)}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--primary)' }}
                  />
                  <span>Also update Student Portal Login semester records (recommended)</span>
                </label>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px', paddingTop: '14px', borderTop: '1px solid var(--surface-border)' }}>
                  <button
                    type="button"
                    onClick={() => setShowPromoteModal(false)}
                    className="btn"
                    style={{ padding: '8px 16px' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isPromoting || promotePreviewCount === 0}
                    className="btn btn-primary"
                    style={{ padding: '8px 18px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <GraduationCap size={16} />
                    <span>{isPromoting ? 'Promoting...' : 'Promote Students'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
