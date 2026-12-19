"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  ArrowLeft,
  Lock,
  Unlock,
  UploadCloud,
  CheckCircle2,
  AlertCircle,
  Download,
  Search,
  Save,
  Trash2,
  RefreshCw,
  KeyRound,
  Link2,
  FileSpreadsheet,
  ClipboardPaste,
  ShieldAlert,
  Clock,
  Filter,
  CheckSquare,
  History,
  X,
} from "lucide-react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import * as XLSX from "xlsx";

interface ParsedCredentialRow {
  rollNo: string;
  enrollmentNo: string;
  studentName?: string;
  stream?: string;
  semester?: string;
  section?: string;
  labBatch?: string;
}

export default function StudentPortalAccessAdminPage() {
  const { data: session, status } = useSession();
  const router = useRouter();

  // Password Lock Gate states
  const [checkingLock, setCheckingLock] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [usingDedicatedPassword, setUsingDedicatedPassword] = useState(false);
  const [lockPasswordInput, setLockPasswordInput] = useState("");
  const [unlockError, setUnlockError] = useState("");
  const [isUnlocking, setIsUnlocking] = useState(false);

  // Credentials Management states
  const [activeTab, setActiveTab] = useState<"upload" | "paste" | "manual">("upload");
  const [stats, setStats] = useState({
    totalCredentials: 0,
    linkedCount: 0,
    unlinkedCount: 0,
    lockedCount: 0,
    unlockedCount: 0,
    loggedInCount: 0,
    neverLoggedInCount: 0,
    totalStudents: 0,
    totalLoginLogsCount: 0,
  });
  const [credentials, setCredentials] = useState<any[]>([]);
  const [sectionView, setSectionView] = useState<"credentials" | "logs">("credentials");
  const [loginLogs, setLoginLogs] = useState<any[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logsMeta, setLogsMeta] = useState({
    totalLogs: 0,
    overallTotalLogs: 0,
    uniqueStudentsLoggedIn: 0,
  });
  const [logFromDate, setLogFromDate] = useState("");
  const [logToDate, setLogToDate] = useState("");
  const [studentLogsModalCred, setStudentLogsModalCred] = useState<any>(null);
  const [studentModalLogs, setStudentModalLogs] = useState<any[]>([]);
  const [loadingStudentModalLogs, setLoadingStudentModalLogs] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterType, setFilterType] = useState<"all" | "logged_in" | "never_logged_in" | "unlocked" | "locked" | "linked" | "unlinked">("all");
  const [filterBranch, setFilterBranch] = useState("all");
  const [filterSemester, setFilterSemester] = useState("all");
  const [filterSection, setFilterSection] = useState("all");
  const [availableStreams, setAvailableStreams] = useState<string[]>([]);
  const [availableSemesters, setAvailableSemesters] = useState<string[]>([]);
  const [availableSections, setAvailableSections] = useState<string[]>([]);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [isBulkTogglingLock, setIsBulkTogglingLock] = useState(false);
  const [lockActionMessage, setLockActionMessage] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isBulkProcessingSelection, setIsBulkProcessingSelection] = useState(false);

  // Upload / Paste states
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [parsedRows, setParsedRows] = useState<ParsedCredentialRow[]>([]);
  const [pasteText, setPasteText] = useState("");
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [uploadSuccess, setUploadSuccess] = useState("");
  const [isRelinking, setIsRelinking] = useState(false);

  // Manual form states
  const [manualRollNo, setManualRollNo] = useState("");
  const [manualEnrollmentNo, setManualEnrollmentNo] = useState("");
  const [manualName, setManualName] = useState("");
  const [manualStream, setManualStream] = useState("");
  const [manualSemester, setManualSemester] = useState("");
  const [manualSection, setManualSection] = useState("");
  const [manualLabBatch, setManualLabBatch] = useState("");
  const [isSubmittingManual, setIsSubmittingManual] = useState(false);
  const [manualError, setManualError] = useState("");
  const [manualSuccess, setManualSuccess] = useState("");

  const userRole = (session?.user as any)?.role as string | undefined;

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/login");
    } else if (status === "authenticated" && userRole !== "admin") {
      router.push(userRole === "student" ? "/student" : "/");
    } else if (status === "authenticated") {
      checkLockStatus();
    }
  }, [status, userRole, router]);

  useEffect(() => {
    if (unlocked) {
      fetchCredentials();
    }
  }, [unlocked, filterType, filterBranch, filterSemester, filterSection]);

  useEffect(() => {
    if (unlocked && sectionView === "logs") {
      fetchLoginLogs();
    }
  }, [unlocked, sectionView, filterBranch, filterSemester, filterSection, logFromDate, logToDate]);

  const checkLockStatus = async () => {
    setCheckingLock(true);
    try {
      const res = await fetch("/api/admin/student-credentials/unlock");
      if (res.ok) {
        const data = await res.json();
        setUnlocked(Boolean(data.unlocked));
        setUsingDedicatedPassword(Boolean(data.usingDedicatedPassword));
      }
    } catch (e) {
      console.error(e);
    } finally {
      setCheckingLock(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lockPasswordInput) return;
    setIsUnlocking(true);
    setUnlockError("");

    try {
      const res = await fetch("/api/admin/student-credentials/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: lockPasswordInput }),
      });
      const data = await res.json();
      if (!res.ok) {
        setUnlockError(data.error || "Incorrect lock password.");
      } else {
        setLockPasswordInput("");
        setUnlocked(true);
      }
    } catch (e: any) {
      setUnlockError(e.message || "Network error verifying password.");
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleLockNow = async () => {
    try {
      await fetch("/api/admin/student-credentials/unlock", { method: "DELETE" });
    } finally {
      setUnlocked(false);
      setCredentials([]);
      setParsedRows([]);
    }
  };

  const fetchCredentials = async (searchOverride?: string) => {
    setLoadingList(true);
    try {
      const q = searchOverride !== undefined ? searchOverride : searchTerm;
      const params = new URLSearchParams({
        filter: filterType,
        search: q,
        branch: filterBranch,
        semester: filterSemester,
        section: filterSection,
      });
      const res = await fetch(
        `/api/admin/student-credentials?${params.toString()}`
      );
      if (res.status === 403) {
        setUnlocked(false);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setStats({
          totalCredentials: data.totalCredentials,
          linkedCount: data.linkedCount,
          unlinkedCount: data.unlinkedCount,
          lockedCount: data.lockedCount ?? 0,
          unlockedCount: data.unlockedCount ?? data.totalCredentials,
          loggedInCount: data.loggedInCount ?? 0,
          neverLoggedInCount: data.neverLoggedInCount ?? 0,
          totalStudents: data.totalStudents,
          totalLoginLogsCount: data.totalLoginLogsCount ?? 0,
        });
        setCredentials(data.credentials || []);
        setSelectedIds([]);
        if (data.uniqueStreams && data.uniqueStreams.length > 0) {
          setAvailableStreams(data.uniqueStreams);
        }
        if (data.uniqueSemesters && data.uniqueSemesters.length > 0) {
          setAvailableSemesters(data.uniqueSemesters);
        }
        if (data.uniqueSections && data.uniqueSections.length > 0) {
          setAvailableSections(data.uniqueSections);
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingList(false);
    }
  };

  const fetchLoginLogs = async (searchOverride?: string) => {
    setLoadingLogs(true);
    try {
      const q = searchOverride !== undefined ? searchOverride : searchTerm;
      const params = new URLSearchParams({
        search: q,
        branch: filterBranch,
        semester: filterSemester,
        section: filterSection,
        ...(logFromDate ? { fromDate: logFromDate } : {}),
        ...(logToDate ? { toDate: logToDate } : {}),
      });
      const res = await fetch(`/api/admin/student-credentials/logs?${params.toString()}`);
      if (res.status === 403) {
        setUnlocked(false);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setLoginLogs(data.logs || []);
        setLogsMeta({
          totalLogs: data.totalLogs ?? 0,
          overallTotalLogs: data.overallTotalLogs ?? 0,
          uniqueStudentsLoggedIn: data.uniqueStudentsLoggedIn ?? 0,
        });
        if (typeof data.overallTotalLogs === "number") {
          setStats((prev) => ({ ...prev, totalLoginLogsCount: data.overallTotalLogs }));
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingLogs(false);
    }
  };

  const openStudentLogsModal = async (cred: any) => {
    setStudentLogsModalCred(cred);
    setStudentModalLogs([]);
    setLoadingStudentModalLogs(true);
    try {
      const res = await fetch(`/api/admin/student-credentials/logs?credentialId=${encodeURIComponent(cred.id)}`);
      if (res.status === 403) {
        setUnlocked(false);
        setStudentLogsModalCred(null);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setStudentModalLogs(data.logs || []);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingStudentModalLogs(false);
    }
  };

  const buildLogsCsvUrl = (credentialIdOverride?: string) => {
    if (credentialIdOverride) {
      return `/api/admin/student-credentials/logs?format=csv&credentialId=${encodeURIComponent(credentialIdOverride)}`;
    }
    const params = new URLSearchParams({
      format: "csv",
      search: searchTerm,
      branch: filterBranch,
      semester: filterSemester,
      section: filterSection,
      ...(logFromDate ? { fromDate: logFromDate } : {}),
      ...(logToDate ? { toDate: logToDate } : {}),
    });
    return `/api/admin/student-credentials/logs?${params.toString()}`;
  };

  const formatIstTime = (iso: string) => {
    try {
      return new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true,
      }).format(new Date(iso));
    } catch {
      return "—";
    }
  };

  const formatDeviceSummary = (ua: string | null) => {
    if (!ua) return "—";
    const browser = ua.includes("Edg")
      ? "Edge"
      : ua.includes("Chrome")
        ? "Chrome"
        : ua.includes("Firefox")
          ? "Firefox"
          : ua.includes("Safari")
            ? "Safari"
            : "Browser";
    const os = ua.includes("Android")
      ? "Android"
      : ua.includes("iPhone") || ua.includes("iPad")
        ? "iOS"
        : ua.includes("Windows")
          ? "Windows"
          : ua.includes("Mac OS")
            ? "macOS"
            : ua.includes("Linux")
              ? "Linux"
              : "Device";
    return `${browser} • ${os}`;
  };

  const handleToggleIndividualLock = async (cred: any) => {
    const nextLocked = !cred.isLocked;
    setTogglingId(cred.id);
    setLockActionMessage("");
    try {
      const res = await fetch("/api/admin/student-credentials", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: cred.id, isLocked: nextLocked }),
      });
      if (res.status === 403) {
        setUnlocked(false);
        return;
      }
      const data = await res.json();
      if (res.ok) {
        setCredentials((prev) => {
          const updated = prev.map((item) =>
            item.id === cred.id ? { ...item, isLocked: nextLocked } : item
          );
          if (filterType === "locked" && !nextLocked) {
            return updated.filter((item) => item.id !== cred.id);
          }
          if (filterType === "unlocked" && nextLocked) {
            return updated.filter((item) => item.id !== cred.id);
          }
          return updated;
        });
        setStats((prev) => ({
          ...prev,
          lockedCount: Math.max(0, prev.lockedCount + (nextLocked ? 1 : -1)),
          unlockedCount: Math.max(0, prev.unlockedCount + (nextLocked ? -1 : 1)),
        }));
        setLockActionMessage(
          data.message || `${nextLocked ? "Locked" : "Unlocked"} ${cred.portalUsername}.`
        );
      } else {
        alert(data.error || "Failed to update lock status.");
      }
    } catch (e) {
      console.error(e);
    } finally {
      setTogglingId(null);
    }
  };

  const handleToggleSelectedLock = async (lock: boolean) => {
    if (selectedIds.length === 0) return;
    const confirmText = lock
      ? `Lock ${selectedIds.length} selected student ID(s)? Students will NOT be able to log in.`
      : `Unlock ${selectedIds.length} selected student ID(s)? Students will be able to log in.`;
    if (!window.confirm(confirmText)) return;

    setIsBulkProcessingSelection(true);
    setLockActionMessage("");
    try {
      const res = await fetch("/api/admin/student-credentials", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedIds, isLocked: lock }),
      });
      if (res.status === 403) {
        setUnlocked(false);
        return;
      }
      const data = await res.json();
      if (res.ok) {
        setLockActionMessage(data.message || (lock ? "Selected student IDs locked." : "Selected student IDs unlocked."));
        setSelectedIds([]);
        await fetchCredentials();
      } else {
        alert(data.error || "Failed to update lock status for selected IDs.");
      }
    } catch (e: any) {
      console.error(e);
    } finally {
      setIsBulkProcessingSelection(false);
    }
  };

  const handleBulkLockToggle = async (lockAll: boolean) => {
    const isFiltered = filterBranch !== "all" || filterSemester !== "all" || filterSection !== "all" || searchTerm || filterType !== "all";
    const targetLabel = isFiltered ? `the ${stats.totalCredentials} filtered` : `all ${stats.totalCredentials}`;
    const confirmText = lockAll
      ? `Lock ${targetLabel} student IDs? Students will NOT be able to log in until unlocked.`
      : `Unlock ${targetLabel} student IDs so students can log in?`;
    if (!window.confirm(confirmText)) return;

    setIsBulkTogglingLock(true);
    setLockActionMessage("");
    try {
      const payload: any = { isLocked: lockAll };
      if (isFiltered) {
        payload.scope = "filtered";
        payload.branch = filterBranch;
        payload.semester = filterSemester;
        payload.section = filterSection;
        payload.search = searchTerm;
      } else {
        payload.scope = "all";
      }

      const res = await fetch("/api/admin/student-credentials", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.status === 403) {
        setUnlocked(false);
        return;
      }
      const data = await res.json();
      if (res.ok) {
        setLockActionMessage(data.message || (lockAll ? "Student IDs locked." : "Student IDs unlocked."));
        setSelectedIds([]);
        await fetchCredentials();
      } else {
        alert(data.error || "Failed to update lock status.");
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsBulkTogglingLock(false);
    }
  };

  /**
   * Smart 2D-array parser that accurately handles:
   * - Blank separator columns (e.g. "Sr,Roll No,,,,Enrollment No,Stream,Semester ,Class,Lab Batch,Student Name")
   * - Trailing whitespace in headers and values
   * - Both CSV and Excel spreadsheets
   */
  const parseMatrixRows = (matrix: any[][]): ParsedCredentialRow[] => {
    if (!Array.isArray(matrix) || matrix.length === 0) return [];

    let headerIdx = -1;
    let rollCol = -1;
    let enrollCol = -1;
    let nameCol = -1;
    let streamCol = -1;
    let semCol = -1;
    let secCol = -1;
    let batchCol = -1;

    const cleanHeader = (val: any) =>
      String(val ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");

    const maxScanRows = Math.min(matrix.length, 10);
    for (let r = 0; r < maxScanRows; r++) {
      const row = matrix[r];
      if (!Array.isArray(row)) continue;

      let rCol = -1;
      let eCol = -1;
      let nCol = -1;
      let stCol = -1;
      let smCol = -1;
      let scCol = -1;
      let bCol = -1;

      row.forEach((cell, idx) => {
        const h = cleanHeader(cell);
        if (!h) return;

        if (rCol === -1 && (h === "rollno" || h === "rollnumber" || h === "roll" || h === "univrollno" || h === "universityrollno" || h === "username")) {
          rCol = idx;
        } else if (
          eCol === -1 &&
          (h === "enrollmentno" ||
            h === "enrollmentnumber" ||
            h === "enrollment" ||
            h === "enrolmentno" ||
            h === "enrolment" ||
            h === "enrollno" ||
            h === "enroll" ||
            h === "password")
        ) {
          eCol = idx;
        } else if (nCol === -1 && (h === "studentname" || h === "name" || h === "fullname")) {
          nCol = idx;
        } else if (stCol === -1 && (h === "stream" || h === "branch" || h === "course" || h === "department" || h === "dept")) {
          stCol = idx;
        } else if (smCol === -1 && (h === "semester" || h === "sem")) {
          smCol = idx;
        } else if (scCol === -1 && (h === "class" || h === "section" || h === "sec")) {
          scCol = idx;
        } else if (bCol === -1 && (h === "labbatch" || h === "batch" || h === "lab")) {
          bCol = idx;
        }
      });

      if (rCol !== -1 && eCol !== -1) {
        headerIdx = r;
        rollCol = rCol;
        enrollCol = eCol;
        nameCol = nCol;
        streamCol = stCol;
        semCol = smCol;
        secCol = scCol;
        batchCol = bCol;
        break;
      }
    }

    if (headerIdx === -1 || rollCol === -1 || enrollCol === -1) {
      return [];
    }

    const extracted: ParsedCredentialRow[] = [];
    for (let r = headerIdx + 1; r < matrix.length; r++) {
      const row = matrix[r];
      if (!Array.isArray(row)) continue;

      const rollNo = String(row[rollCol] ?? "").trim();
      const enrollmentNo = String(row[enrollCol] ?? "").trim();

      if (!rollNo || !enrollmentNo) continue;

      extracted.push({
        rollNo,
        enrollmentNo,
        studentName: nameCol !== -1 ? String(row[nameCol] ?? "").trim() || undefined : undefined,
        stream: streamCol !== -1 ? String(row[streamCol] ?? "").trim() || undefined : undefined,
        semester: semCol !== -1 ? String(row[semCol] ?? "").trim() || undefined : undefined,
        section: secCol !== -1 ? String(row[secCol] ?? "").trim() || undefined : undefined,
        labBatch: batchCol !== -1 ? String(row[batchCol] ?? "").trim() || undefined : undefined,
      });
    }

    return extracted;
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsProcessingFile(true);
    setUploadError("");
    setUploadSuccess("");
    setParsedRows([]);

    try {
      if (file.name.toLowerCase().endsWith(".csv")) {
        Papa.parse(file, {
          header: false,
          skipEmptyLines: true,
          complete: (results) => {
            const rows = parseMatrixRows(results.data as any[][]);
            if (rows.length === 0) {
              setUploadError(
                'No valid rows found. Make sure your file has "Roll No" and "Enrollment No" columns.'
              );
            } else {
              setParsedRows(rows);
            }
            setIsProcessingFile(false);
          },
          error: (err) => {
            setUploadError(err.message || "Failed to parse CSV file.");
            setIsProcessingFile(false);
          },
        });
      } else if (
        file.name.toLowerCase().endsWith(".xlsx") ||
        file.name.toLowerCase().endsWith(".xls")
      ) {
        const reader = new FileReader();
        reader.onload = (evt) => {
          try {
            const workbook = XLSX.read(evt.target?.result, { type: "array" });
            const sheet = workbook.Sheets[workbook.SheetNames[0]];
            const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1 }) as any[][];
            const rows = parseMatrixRows(matrix);
            if (rows.length === 0) {
              setUploadError(
                'No valid rows found. Make sure your Excel sheet has "Roll No" and "Enrollment No" columns.'
              );
            } else {
              setParsedRows(rows);
            }
          } catch (err: any) {
            setUploadError(err.message || "Failed to read Excel file.");
          } finally {
            setIsProcessingFile(false);
          }
        };
        reader.readAsArrayBuffer(file);
      } else {
        setUploadError("Please upload a .csv, .xlsx, or .xls file.");
        setIsProcessingFile(false);
      }
    } catch (err: any) {
      setUploadError(err.message || "Error reading file.");
      setIsProcessingFile(false);
    }

    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleParsePastedCsv = () => {
    setUploadError("");
    setUploadSuccess("");
    if (!pasteText.trim()) {
      setUploadError("Please paste CSV data first.");
      return;
    }

    const results = Papa.parse(pasteText.trim(), {
      header: false,
      skipEmptyLines: true,
    });

    const rows = parseMatrixRows(results.data as any[][]);
    if (rows.length === 0) {
      setUploadError(
        'Could not find "Roll No" and "Enrollment No" columns in the pasted text. Make sure you included the header row.'
      );
    } else {
      setParsedRows(rows);
    }
  };

  const handleImportParsedRows = async () => {
    if (parsedRows.length === 0) return;

    setIsUploading(true);
    setUploadError("");
    setUploadSuccess("");

    const CHUNK_SIZE = 100;
    let totalSaved = 0;
    let totalLinked = 0;
    let totalUnlinked = 0;

    try {
      for (let i = 0; i < parsedRows.length; i += CHUNK_SIZE) {
        const chunk = parsedRows.slice(i, i + CHUNK_SIZE);
        setUploadProgress(
          `Uploading ${Math.min(i + chunk.length, parsedRows.length)} / ${parsedRows.length} students...`
        );

        const res = await fetch("/api/admin/student-credentials", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ records: chunk }),
        });

        const data = await res.json();
        if (res.status === 403) {
          setUnlocked(false);
          return;
        }
        if (!res.ok) {
          throw new Error(data.error || "Failed to save student credentials.");
        }

        totalSaved += data.savedCount || 0;
        totalLinked += data.linkedCount || 0;
        totalUnlinked += data.unlinkedCount || 0;
      }

      setUploadSuccess(
        `Successfully imported ${totalSaved} student logins (${totalLinked} linked to LeetCode roster, ${totalUnlinked} awaiting roster match).`
      );
      setParsedRows([]);
      setPasteText("");
      await fetchCredentials();
    } catch (err: any) {
      setUploadError(err.message || "Error uploading credentials.");
    } finally {
      setIsUploading(false);
      setUploadProgress("");
    }
  };

  const handleRelinkStudents = async () => {
    setIsRelinking(true);
    setUploadError("");
    setUploadSuccess("");
    try {
      const res = await fetch("/api/admin/student-credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "relink" }),
      });
      const data = await res.json();
      if (res.status === 403) {
        setUnlocked(false);
        return;
      }
      if (!res.ok) {
        setUploadError(data.error || "Failed to re-link students.");
      } else {
        setUploadSuccess(data.message || "Re-link completed.");
        await fetchCredentials();
      }
    } catch (e: any) {
      setUploadError(e.message || "Network error.");
    } finally {
      setIsRelinking(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualRollNo.trim() || !manualEnrollmentNo.trim()) return;

    setIsSubmittingManual(true);
    setManualError("");
    setManualSuccess("");

    try {
      const res = await fetch("/api/admin/student-credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rollNo: manualRollNo.trim(),
          enrollmentNo: manualEnrollmentNo.trim(),
          studentName: manualName.trim() || undefined,
          stream: manualStream.trim() || undefined,
          semester: manualSemester.trim() || undefined,
          section: manualSection.trim() || undefined,
          labBatch: manualLabBatch.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (res.status === 403) {
        setUnlocked(false);
        return;
      }
      if (!res.ok) {
        setManualError(data.error || "Failed to save credential.");
      } else {
        setManualSuccess(data.message || "Saved student portal login.");
        setManualRollNo("");
        setManualEnrollmentNo("");
        setManualName("");
        setManualStream("");
        setManualSemester("");
        setManualSection("");
        setManualLabBatch("");
        await fetchCredentials();
      }
    } catch (err: any) {
      setManualError(err.message || "Network error saving credential.");
    } finally {
      setIsSubmittingManual(false);
    }
  };

  const handleDeleteCredential = async (id: string, username: string) => {
    if (!window.confirm(`Remove portal login for ${username}?`)) return;
    try {
      const res = await fetch(`/api/admin/student-credentials?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.status === 403) {
        setUnlocked(false);
        return;
      }
      if (res.ok) {
        await fetchCredentials();
      }
    } catch (e) {
      console.error(e);
    }
  };

  if (status === "loading" || checkingLock) {
    return (
      <div className="enterprise-loader-wrapper">
        <div className="pulse-logo">L</div>
        <div className="loader-text">Checking Access...</div>
      </div>
    );
  }

  return (
    <div className="dashboard-layout">
      <nav className="topnav">
        <div className="topnav-brand">
          <Link
            href="/"
            className="icon-btn"
            style={{ background: "transparent", textDecoration: "none", color: "inherit" }}
            title="Back to Dashboard"
          >
            <ArrowLeft size={20} />
          </Link>
          <div className="topnav-brand-icon">L</div>
          <span>Student Portal Access</span>
        </div>
        <div className="topnav-actions" style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          {unlocked && (
            <button
              type="button"
              onClick={handleLockNow}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "6px 12px",
                borderRadius: "6px",
                fontSize: "0.82rem",
                fontWeight: 600,
                background: "white",
                color: "var(--primary)",
                border: "none",
                cursor: "pointer",
              }}
            >
              <Lock size={14} /> Lock Now
            </button>
          )}
        </div>
      </nav>

      <main className="main-content">
        {!unlocked ? (
          /* Password Lock Screen */
          <div style={{ minHeight: "65vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div className="dashboard-card" style={{ maxWidth: "430px", width: "100%", padding: "32px" }}>
              <div style={{ textAlign: "center", marginBottom: "24px" }}>
                <div
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: "14px",
                    background: "rgba(164, 14, 25, 0.1)",
                    color: "var(--primary)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    margin: "0 auto 14px",
                  }}
                >
                  <Lock size={28} />
                </div>
                <h2 style={{ margin: 0, fontSize: "1.35rem", fontWeight: 700 }}>
                  Password Protected
                </h2>
                <p style={{ margin: "8px 0 0", fontSize: "0.88rem", color: "var(--muted)", lineHeight: 1.5 }}>
                  Enter the lock password to upload and manage student login credentials (Roll No &amp; Enrollment No).
                </p>
              </div>

              <form onSubmit={handleUnlockSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                <div>
                  <label style={{ display: "block", marginBottom: "6px", fontSize: "0.84rem", fontWeight: 600 }}>
                    Lock Password
                  </label>
                  <div style={{ position: "relative" }}>
                    <KeyRound
                      size={16}
                      style={{
                        position: "absolute",
                        left: 12,
                        top: "50%",
                        transform: "translateY(-50%)",
                        color: "var(--muted)",
                      }}
                    />
                    <input
                      type="password"
                      value={lockPasswordInput}
                      onChange={(e) => setLockPasswordInput(e.target.value)}
                      placeholder="Enter lock password"
                      autoFocus
                      required
                      style={{
                        width: "100%",
                        padding: "10px 12px 10px 38px",
                        borderRadius: "8px",
                        border: "1px solid var(--surface-border)",
                        background: "var(--background)",
                      }}
                    />
                  </div>
                </div>

                {unlockError && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      color: "#dc2626",
                      background: "#fef2f2",
                      border: "1px solid #fecaca",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      fontSize: "0.84rem",
                    }}
                  >
                    <ShieldAlert size={16} />
                    <span>{unlockError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isUnlocking}
                  className="btn btn-primary"
                  style={{ width: "100%", padding: "11px", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "8px" }}
                >
                  <Unlock size={16} />
                  <span>{isUnlocking ? "Verifying..." : "Unlock Student Portal Upload"}</span>
                </button>
              </form>

              <div style={{ marginTop: "18px", paddingTop: "14px", borderTop: "1px solid var(--surface-border)", fontSize: "0.78rem", color: "var(--muted)", textAlign: "center", lineHeight: 1.5 }}>
                {usingDedicatedPassword ? (
                  <span>Protected by <code>STUDENT_PORTAL_PASSWORD</code> environment variable.</span>
                ) : (
                  <span>
                    Uses <code>STUDENT_PORTAL_PASSWORD</code> (currently falling back to <code>ADMIN_PASSWORD</code>).
                  </span>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* Unlocked Management View */
          <div style={{ maxWidth: 1200, margin: "0 auto" }}>
            <div className="dashboard-hero" style={{ marginBottom: "24px", flexWrap: "wrap" }}>
              <div className="hero-left">
                <div className="hero-pill-badge">
                  <Unlock size={13} />
                  <span>Unlocked &bull; Protected Upload</span>
                </div>
                <h1 className="hero-heading">Student Portal Login Credentials</h1>
                <p className="hero-subheading">
                  Upload Roll No (Username) and Enrollment No (Password) sheets so students can log in at <code>/login</code> and view their own LeetCode question progress.
                </p>
              </div>
              <div className="hero-right-actions" style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <a
                  href="/api/admin/student-credentials/logs?format=csv"
                  download
                  className="btn btn-outline hero-action-btn"
                  style={{ textDecoration: "none" }}
                  title="Download complete history of all recorded student logins as CSV"
                >
                  <Download size={15} />
                  <span>Download Login Logs CSV ({stats.totalLoginLogsCount})</span>
                </a>
                <button
                  type="button"
                  onClick={handleRelinkStudents}
                  disabled={isRelinking}
                  className="btn btn-outline hero-action-btn"
                  title="Match unlinked student logins to students in the LeetCode roster"
                >
                  <Link2 size={15} />
                  <span>{isRelinking ? "Linking..." : "Re-link Roster"}</span>
                </button>
              </div>
            </div>

            {/* Metrics Cards */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px", marginBottom: "24px" }}>
              <div className="dashboard-card" style={{ margin: 0, padding: "20px" }}>
                <div style={{ fontSize: "0.78rem", color: "var(--muted)", textTransform: "uppercase", fontWeight: 700 }}>
                  Portal Logins Uploaded
                </div>
                <div style={{ fontSize: "1.8rem", fontWeight: 800, marginTop: "6px" }}>
                  {stats.totalCredentials}
                </div>
              </div>
              <div className="dashboard-card" style={{ margin: 0, padding: "20px", borderLeft: "4px solid #10b981" }}>
                <div style={{ fontSize: "0.78rem", color: "#059669", textTransform: "uppercase", fontWeight: 700 }}>
                  Linked to LeetCode Roster
                </div>
                <div style={{ fontSize: "1.8rem", fontWeight: 800, marginTop: "6px", color: "#059669" }}>
                  {stats.linkedCount}
                </div>
              </div>
              <div className="dashboard-card" style={{ margin: 0, padding: "20px", borderLeft: "4px solid #f59e0b" }}>
                <div style={{ fontSize: "0.78rem", color: "#d97706", textTransform: "uppercase", fontWeight: 700 }}>
                  Awaiting Roster Match
                </div>
                <div style={{ fontSize: "1.8rem", fontWeight: 800, marginTop: "6px", color: "#d97706" }}>
                  {stats.unlinkedCount}
                </div>
              </div>
              <div className="dashboard-card" style={{ margin: 0, padding: "20px", borderLeft: "4px solid #dc2626" }}>
                <div style={{ fontSize: "0.78rem", color: "#dc2626", textTransform: "uppercase", fontWeight: 700 }}>
                  Locked Student IDs
                </div>
                <div style={{ fontSize: "1.8rem", fontWeight: 800, marginTop: "6px", color: "#dc2626" }}>
                  {stats.lockedCount}
                  <span style={{ fontSize: "0.82rem", fontWeight: 500, color: "var(--muted)", marginLeft: "8px" }}>
                    ({stats.unlockedCount} active)
                  </span>
                </div>
              </div>
            </div>

            {/* Upload / Paste / Manual Card */}
            <div className="dashboard-card" style={{ marginBottom: "24px" }}>
              <div className="card-header" style={{ borderBottom: "none" }}>
                <div style={{ display: "flex", gap: "20px", borderBottom: "1px solid var(--surface-border)", width: "100%", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => { setActiveTab("upload"); setParsedRows([]); setUploadError(""); setUploadSuccess(""); }}
                    style={{
                      paddingBottom: 12,
                      fontWeight: 600,
                      fontSize: "0.92rem",
                      cursor: "pointer",
                      background: "none",
                      border: "none",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      color: activeTab === "upload" ? "var(--primary)" : "var(--muted)",
                      borderBottom: activeTab === "upload" ? "2px solid var(--primary)" : "none",
                    }}
                  >
                    <FileSpreadsheet size={16} /> Upload CSV / Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActiveTab("paste"); setParsedRows([]); setUploadError(""); setUploadSuccess(""); }}
                    style={{
                      paddingBottom: 12,
                      fontWeight: 600,
                      fontSize: "0.92rem",
                      cursor: "pointer",
                      background: "none",
                      border: "none",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      color: activeTab === "paste" ? "var(--primary)" : "var(--muted)",
                      borderBottom: activeTab === "paste" ? "2px solid var(--primary)" : "none",
                    }}
                  >
                    <ClipboardPaste size={16} /> Paste CSV Data
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActiveTab("manual"); setManualError(""); setManualSuccess(""); }}
                    style={{
                      paddingBottom: 12,
                      fontWeight: 600,
                      fontSize: "0.92rem",
                      cursor: "pointer",
                      background: "none",
                      border: "none",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      color: activeTab === "manual" ? "var(--primary)" : "var(--muted)",
                      borderBottom: activeTab === "manual" ? "2px solid var(--primary)" : "none",
                    }}
                  >
                    <KeyRound size={16} /> Add Single Student
                  </button>
                </div>
              </div>

              <div className="card-body">
                {uploadError && activeTab !== "manual" && (
                  <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#dc2626", padding: "12px 16px", borderRadius: "8px", marginBottom: "16px", fontSize: "0.86rem", display: "flex", alignItems: "center", gap: "8px" }}>
                    <AlertCircle size={17} />
                    <span>{uploadError}</span>
                  </div>
                )}

                {uploadSuccess && activeTab !== "manual" && (
                  <div style={{ background: "#ecfdf5", border: "1px solid #a7f3d0", color: "#059669", padding: "12px 16px", borderRadius: "8px", marginBottom: "16px", fontSize: "0.86rem", display: "flex", alignItems: "center", gap: "8px" }}>
                    <CheckCircle2 size={17} />
                    <span>{uploadSuccess}</span>
                  </div>
                )}

                {activeTab === "upload" && (
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px", flexWrap: "wrap", gap: "12px" }}>
                      <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--muted)" }}>
                        Upload a CSV or Excel sheet with <strong>Roll No</strong> (username) and <strong>Enrollment No</strong> (password) columns. Empty columns and extra spaces are cleaned automatically.
                      </p>
                      <a
                        href="/api/admin/student-credentials/template"
                        download
                        className="btn btn-outline"
                        style={{ fontSize: "0.8rem", display: "inline-flex", alignItems: "center", gap: "6px", textDecoration: "none" }}
                      >
                        <Download size={14} /> Sample CSV
                      </a>
                    </div>

                    {parsedRows.length === 0 ? (
                      <div style={{ border: "2px dashed var(--surface-border)", borderRadius: "8px", padding: "40px 24px", textAlign: "center" }}>
                        <UploadCloud size={38} style={{ color: "var(--muted)", margin: "0 auto 10px" }} />
                        <h4 style={{ margin: "0 0 6px", fontSize: "1rem", fontWeight: 600 }}>Upload Student Login Sheet</h4>
                        <p style={{ margin: "0 auto 18px", maxWidth: 480, fontSize: "0.84rem", color: "var(--muted)" }}>
                          Supports <code>.csv</code>, <code>.xlsx</code>, and <code>.xls</code>. Automatically matches each student to the LeetCode roster via Enrollment No or Roll No.
                        </p>
                        <input
                          type="file"
                          accept=".csv, .xlsx, .xls"
                          ref={fileInputRef}
                          onChange={handleFileUpload}
                          style={{ display: "none" }}
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={isProcessingFile}
                          className="btn btn-primary"
                        >
                          {isProcessingFile ? "Reading File..." : "Browse File"}
                        </button>
                      </div>
                    ) : (
                      <div style={{ background: "#f8fafc", border: "1px solid var(--surface-border)", padding: "16px", borderRadius: "8px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", marginBottom: "12px" }}>
                          <div>
                            <strong style={{ fontSize: "1rem" }}>{parsedRows.length} student logins ready to import</strong>
                            <div style={{ fontSize: "0.8rem", color: "var(--muted)", marginTop: "2px" }}>
                              Preview: {parsedRows.slice(0, 3).map(r => `${r.rollNo} / ${r.enrollmentNo}${r.studentName ? ` (${r.studentName})` : ""}`).join(", ")}
                            </div>
                          </div>
                          <div style={{ display: "flex", gap: "10px" }}>
                            <button type="button" onClick={() => setParsedRows([])} disabled={isUploading} className="btn btn-outline">
                              Cancel
                            </button>
                            <button type="button" onClick={handleImportParsedRows} disabled={isUploading} className="btn btn-primary">
                              {isUploading ? uploadProgress || "Importing..." : `Import ${parsedRows.length} Logins`}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === "paste" && (
                  <div>
                    <p style={{ margin: "0 0 12px", fontSize: "0.88rem", color: "var(--muted)" }}>
                      Paste raw CSV text including the header row (e.g. <code>Sr,Roll No,,,,Enrollment No,Stream,Semester,Class,Lab Batch,Student Name</code>).
                    </p>
                    <textarea
                      rows={7}
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder="Sr,Roll No,,,,Enrollment No,Stream,Semester ,Class,Lab Batch,Student Name&#10;1,2401003013,,,,2420673,BTAIDS,5,A,A2,Armaan"
                      style={{
                        width: "100%",
                        padding: "12px",
                        borderRadius: "8px",
                        border: "1px solid var(--surface-border)",
                        fontFamily: "monospace",
                        fontSize: "0.8rem",
                        marginBottom: "12px",
                      }}
                    />
                    {parsedRows.length === 0 ? (
                      <button type="button" onClick={handleParsePastedCsv} className="btn btn-primary">
                        Preview Pasted Rows
                      </button>
                    ) : (
                      <div style={{ background: "#f8fafc", border: "1px solid var(--surface-border)", padding: "14px 16px", borderRadius: "8px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
                        <div>
                          <strong>{parsedRows.length} valid student rows detected</strong>
                          <div style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                            Sample: {parsedRows.slice(0, 3).map(r => `${r.rollNo} → ${r.studentName || r.enrollmentNo}`).join(", ")}
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: "8px" }}>
                          <button type="button" onClick={() => setParsedRows([])} disabled={isUploading} className="btn btn-outline">
                            Clear
                          </button>
                          <button type="button" onClick={handleImportParsedRows} disabled={isUploading} className="btn btn-primary">
                            {isUploading ? uploadProgress || "Importing..." : `Import ${parsedRows.length} Logins`}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === "manual" && (
                  <div>
                    {manualError && (
                      <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#dc2626", padding: "10px 14px", borderRadius: "8px", marginBottom: "14px", fontSize: "0.85rem" }}>
                        {manualError}
                      </div>
                    )}
                    {manualSuccess && (
                      <div style={{ background: "#ecfdf5", border: "1px solid #a7f3d0", color: "#059669", padding: "10px 14px", borderRadius: "8px", marginBottom: "14px", fontSize: "0.85rem" }}>
                        {manualSuccess}
                      </div>
                    )}
                    <form onSubmit={handleManualSubmit} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px", alignItems: "end" }}>
                      <div>
                        <label style={{ display: "block", marginBottom: "6px", fontSize: "0.82rem", fontWeight: 600 }}>Roll No (Username) *</label>
                        <input
                          type="text"
                          required
                          value={manualRollNo}
                          onChange={(e) => setManualRollNo(e.target.value)}
                          placeholder="e.g. 2401003013"
                          style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid var(--surface-border)" }}
                        />
                      </div>
                      <div>
                        <label style={{ display: "block", marginBottom: "6px", fontSize: "0.82rem", fontWeight: 600 }}>Enrollment No (Password) *</label>
                        <input
                          type="text"
                          required
                          value={manualEnrollmentNo}
                          onChange={(e) => setManualEnrollmentNo(e.target.value)}
                          placeholder="e.g. 2420673"
                          style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid var(--surface-border)" }}
                        />
                      </div>
                      <div>
                        <label style={{ display: "block", marginBottom: "6px", fontSize: "0.82rem", fontWeight: 600 }}>Student Name</label>
                        <input
                          type="text"
                          value={manualName}
                          onChange={(e) => setManualName(e.target.value)}
                          placeholder="Optional"
                          style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid var(--surface-border)" }}
                        />
                      </div>
                      <div>
                        <label style={{ display: "block", marginBottom: "6px", fontSize: "0.82rem", fontWeight: 600 }}>Stream / Branch</label>
                        <input
                          type="text"
                          value={manualStream}
                          onChange={(e) => setManualStream(e.target.value)}
                          placeholder="e.g. BTAIDS"
                          style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid var(--surface-border)" }}
                        />
                      </div>
                      <div>
                        <label style={{ display: "block", marginBottom: "6px", fontSize: "0.82rem", fontWeight: 600 }}>Semester</label>
                        <input
                          type="text"
                          value={manualSemester}
                          onChange={(e) => setManualSemester(e.target.value)}
                          placeholder="e.g. 5"
                          style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid var(--surface-border)" }}
                        />
                      </div>
                      <div>
                        <label style={{ display: "block", marginBottom: "6px", fontSize: "0.82rem", fontWeight: 600 }}>Section / Class</label>
                        <input
                          type="text"
                          value={manualSection}
                          onChange={(e) => setManualSection(e.target.value)}
                          placeholder="e.g. A"
                          style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid var(--surface-border)" }}
                        />
                      </div>
                      <div>
                        <label style={{ display: "block", marginBottom: "6px", fontSize: "0.82rem", fontWeight: 600 }}>Lab Batch</label>
                        <input
                          type="text"
                          value={manualLabBatch}
                          onChange={(e) => setManualLabBatch(e.target.value)}
                          placeholder="e.g. A2"
                          style={{ width: "100%", padding: "9px 10px", borderRadius: "8px", border: "1px solid var(--surface-border)" }}
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={isSubmittingManual}
                        className="btn btn-primary"
                        style={{ padding: "10px 16px", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "6px" }}
                      >
                        <Save size={15} /> {isSubmittingManual ? "Saving..." : "Save Login"}
                      </button>
                    </form>
                  </div>
                )}
              </div>
            </div>

            {/* Credentials & Login Logs Card */}
            <div className="dashboard-card">
              <div style={{ padding: "14px 20px 0 20px", borderBottom: "1px solid var(--surface-border)", display: "flex", gap: "20px", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ display: "flex", gap: "20px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => setSectionView("credentials")}
                    style={{
                      paddingBottom: "12px",
                      fontWeight: 700,
                      fontSize: "0.92rem",
                      cursor: "pointer",
                      background: "none",
                      border: "none",
                      borderBottom: sectionView === "credentials" ? "2.5px solid var(--primary)" : "2.5px solid transparent",
                      color: sectionView === "credentials" ? "var(--primary)" : "var(--muted)",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "7px",
                    }}
                  >
                    <KeyRound size={15} />
                    <span>Student Logins ({stats.totalCredentials})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSectionView("logs")}
                    style={{
                      paddingBottom: "12px",
                      fontWeight: 700,
                      fontSize: "0.92rem",
                      cursor: "pointer",
                      background: "none",
                      border: "none",
                      borderBottom: sectionView === "logs" ? "2.5px solid var(--primary)" : "2.5px solid transparent",
                      color: sectionView === "logs" ? "var(--primary)" : "var(--muted)",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "7px",
                    }}
                  >
                    <History size={15} />
                    <span>All Login Logs ({stats.totalLoginLogsCount})</span>
                  </button>
                </div>

                {sectionView === "logs" && (
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", paddingBottom: "10px" }}>
                    <button
                      type="button"
                      onClick={() => fetchLoginLogs()}
                      disabled={loadingLogs}
                      className="btn btn-outline"
                      style={{ display: "inline-flex", alignItems: "center", gap: "5px", padding: "5px 10px", fontSize: "0.78rem" }}
                    >
                      <RefreshCw size={13} className={loadingLogs ? "animate-spin" : ""} /> Refresh
                    </button>
                    <a
                      href={buildLogsCsvUrl()}
                      download
                      className="btn btn-primary"
                      style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "6px", padding: "6px 12px", fontSize: "0.8rem" }}
                    >
                      <Download size={14} /> Download Logs CSV ({logsMeta.totalLogs})
                    </a>
                  </div>
                )}
              </div>

              <div className="card-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                  <h3 className="card-title" style={{ margin: 0 }}>
                    {sectionView === "credentials" ? "Uploaded Student Logins" : "Student Login Audit Logs"}
                  </h3>
                  {sectionView === "credentials" ? (
                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                    <button
                      type="button"
                      onClick={() => setFilterType("all")}
                      style={{
                        padding: "5px 10px", borderRadius: "6px", fontSize: "0.78rem", border: "none", cursor: "pointer", fontWeight: 600,
                        background: filterType === "all" ? "var(--primary)" : "#f1f5f9",
                        color: filterType === "all" ? "white" : "var(--muted)",
                      }}
                    >
                      All ({stats.totalCredentials})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterType("logged_in")}
                      style={{
                        padding: "5px 10px", borderRadius: "6px", fontSize: "0.78rem", cursor: "pointer", fontWeight: 600,
                        background: filterType === "logged_in" ? "#047857" : "#ecfdf5",
                        color: filterType === "logged_in" ? "white" : "#065f46",
                        border: filterType === "logged_in" ? "none" : "1px solid #a7f3d0",
                      }}
                      title="Show students who have logged into their Student Portal"
                    >
                      ✓ Logged In ({stats.loggedInCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterType("never_logged_in")}
                      style={{
                        padding: "5px 10px", borderRadius: "6px", fontSize: "0.78rem", cursor: "pointer", fontWeight: 600,
                        background: filterType === "never_logged_in" ? "#b45309" : "#fffbeb",
                        color: filterType === "never_logged_in" ? "white" : "#92400e",
                        border: filterType === "never_logged_in" ? "none" : "1px solid #fde68a",
                      }}
                      title="Show students who have NEVER logged in yet"
                    >
                      ⏳ Never Logged In ({stats.neverLoggedInCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterType("unlocked")}
                      style={{
                        padding: "5px 10px", borderRadius: "6px", fontSize: "0.78rem", border: "none", cursor: "pointer", fontWeight: 600,
                        background: filterType === "unlocked" ? "#059669" : "#f1f5f9",
                        color: filterType === "unlocked" ? "white" : "var(--muted)",
                      }}
                    >
                      Unlocked ({stats.unlockedCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterType("locked")}
                      style={{
                        padding: "5px 10px", borderRadius: "6px", fontSize: "0.78rem", border: "none", cursor: "pointer", fontWeight: 600,
                        background: filterType === "locked" ? "#dc2626" : "#f1f5f9",
                        color: filterType === "locked" ? "white" : "var(--muted)",
                      }}
                    >
                      Locked ({stats.lockedCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterType("linked")}
                      style={{
                        padding: "5px 10px", borderRadius: "6px", fontSize: "0.78rem", border: "none", cursor: "pointer", fontWeight: 600,
                        background: filterType === "linked" ? "#10b981" : "#f1f5f9",
                        color: filterType === "linked" ? "white" : "var(--muted)",
                      }}
                    >
                      Linked ({stats.linkedCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterType("unlinked")}
                      style={{
                        padding: "5px 10px", borderRadius: "6px", fontSize: "0.78rem", border: "none", cursor: "pointer", fontWeight: 600,
                        background: filterType === "unlinked" ? "#f59e0b" : "#f1f5f9",
                        color: filterType === "unlinked" ? "white" : "var(--muted)",
                      }}
                    >
                      Unlinked ({stats.unlinkedCount})
                    </button>
                  </div>
                  ) : (
                    <span style={{ fontSize: "0.82rem", color: "var(--muted)" }}>
                      {logsMeta.totalLogs} login event{logsMeta.totalLogs === 1 ? "" : "s"} &bull; {logsMeta.uniqueStudentsLoggedIn} student{logsMeta.uniqueStudentsLoggedIn === 1 ? "" : "s"}
                    </span>
                  )}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  {sectionView === "credentials" && stats.totalCredentials > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedIds.length === credentials.length && credentials.length > 0) {
                            setSelectedIds([]);
                          } else {
                            setSelectedIds(credentials.map((c) => c.id));
                          }
                        }}
                        className="btn btn-outline"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          padding: "6px 11px",
                          fontSize: "0.78rem",
                          fontWeight: 600,
                          color: selectedIds.length === credentials.length && credentials.length > 0 ? "#1e40af" : "var(--foreground)",
                          borderColor: selectedIds.length === credentials.length && credentials.length > 0 ? "#93c5fd" : "var(--surface-border)",
                          background: selectedIds.length === credentials.length && credentials.length > 0 ? "#eff6ff" : "var(--surface)",
                        }}
                        title={selectedIds.length === credentials.length && credentials.length > 0 ? "Deselect all visible IDs" : "Select all visible IDs"}
                      >
                        <CheckSquare size={13} /> {selectedIds.length === credentials.length && credentials.length > 0 ? "Deselect All" : `Select All (${credentials.length})`}
                      </button>
                      <button
                        type="button"
                        disabled={isBulkTogglingLock || stats.unlockedCount === 0}
                        onClick={() => handleBulkLockToggle(true)}
                        className="btn btn-outline"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          padding: "6px 11px",
                          fontSize: "0.78rem",
                          color: "#dc2626",
                          borderColor: "#fecaca",
                          background: "#fef2f2",
                          opacity: isBulkTogglingLock || stats.unlockedCount === 0 ? 0.5 : 1,
                          cursor: isBulkTogglingLock || stats.unlockedCount === 0 ? "not-allowed" : "pointer",
                        }}
                        title={filterBranch !== "all" || filterSemester !== "all" || filterSection !== "all" ? `Lock all ${stats.totalCredentials} filtered student IDs` : "Lock all student IDs"}
                      >
                        <Lock size={13} /> {filterBranch !== "all" || filterSemester !== "all" || filterSection !== "all" ? `Lock Filtered (${stats.totalCredentials})` : "Lock All IDs"}
                      </button>
                      <button
                        type="button"
                        disabled={isBulkTogglingLock || stats.lockedCount === 0}
                        onClick={() => handleBulkLockToggle(false)}
                        className="btn btn-outline"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          padding: "6px 11px",
                          fontSize: "0.78rem",
                          color: "#059669",
                          borderColor: "#a7f3d0",
                          background: "#ecfdf5",
                          opacity: isBulkTogglingLock || stats.lockedCount === 0 ? 0.5 : 1,
                          cursor: isBulkTogglingLock || stats.lockedCount === 0 ? "not-allowed" : "pointer",
                        }}
                        title={filterBranch !== "all" || filterSemester !== "all" || filterSection !== "all" ? `Unlock all ${stats.totalCredentials} filtered student IDs` : "Unlock all student IDs"}
                      >
                        <Unlock size={13} /> {filterBranch !== "all" || filterSemester !== "all" || filterSection !== "all" ? `Unlock Filtered (${stats.totalCredentials})` : "Unlock All IDs"}
                      </button>
                    </>
                  )}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (sectionView === "logs") {
                        fetchLoginLogs(searchTerm);
                      } else {
                        fetchCredentials(searchTerm);
                      }
                    }}
                    style={{ display: "flex", gap: "8px" }}
                  >
                    <input
                      type="text"
                      placeholder="Search roll, enroll, name..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      style={{ padding: "6px 12px", borderRadius: "6px", border: "1px solid var(--surface-border)", fontSize: "0.84rem", width: "200px" }}
                    />
                    <button type="submit" className="btn btn-outline" style={{ padding: "6px 10px" }}>
                      <Search size={14} />
                    </button>
                  </form>
                </div>
              </div>

              {/* Branch / Stream, Semester, and Section Dropdowns Filter Bar */}
              <div style={{
                padding: "10px 16px",
                background: "#f8fafc",
                borderBottom: "1px solid var(--surface-border)",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "12px",
                justifyContent: "space-between"
              }}>
                <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <label style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--muted)" }}>Branch / Stream:</label>
                    <select
                      value={filterBranch}
                      onChange={(e) => setFilterBranch(e.target.value)}
                      style={{ padding: "5px 9px", borderRadius: "6px", border: "1px solid var(--surface-border)", fontSize: "0.82rem", background: "var(--surface)" }}
                    >
                      <option value="all">All Branches</option>
                      {availableStreams.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <label style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--muted)" }}>Semester:</label>
                    <select
                      value={filterSemester}
                      onChange={(e) => setFilterSemester(e.target.value)}
                      style={{ padding: "5px 9px", borderRadius: "6px", border: "1px solid var(--surface-border)", fontSize: "0.82rem", background: "var(--surface)" }}
                    >
                      <option value="all">All Semesters</option>
                      {["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th"].map((s) => (
                        <option key={s} value={s}>{s} Sem</option>
                      ))}
                      {availableSemesters.filter(s => !["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th"].includes(s)).map((s) => (
                        <option key={s} value={s}>Sem {s}</option>
                      ))}
                    </select>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <label style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--muted)" }}>Section:</label>
                    <select
                      value={filterSection}
                      onChange={(e) => setFilterSection(e.target.value)}
                      style={{ padding: "5px 9px", borderRadius: "6px", border: "1px solid var(--surface-border)", fontSize: "0.82rem", background: "var(--surface)" }}
                    >
                      <option value="all">All Sections</option>
                      {availableSections.length > 0 ? (
                        availableSections.map((sec) => (
                          <option key={sec} value={sec}>Sec {sec}</option>
                        ))
                      ) : (
                        Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)).map((sec) => (
                          <option key={sec} value={sec}>Sec {sec}</option>
                        ))
                      )}
                    </select>
                  </div>

                  {(filterBranch !== "all" || filterSemester !== "all" || filterSection !== "all" || searchTerm || filterType !== "all" || logFromDate || logToDate) && (
                    <button
                      type="button"
                      onClick={() => {
                        setFilterBranch("all");
                        setFilterSemester("all");
                        setFilterSection("all");
                        setSearchTerm("");
                        setFilterType("all");
                        setLogFromDate("");
                        setLogToDate("");
                      }}
                      className="btn btn-outline"
                      style={{ padding: "4px 8px", fontSize: "0.75rem", color: "var(--muted)", height: "fit-content" }}
                    >
                      Reset All Filters
                    </button>
                  )}

                  {sectionView === "logs" && (
                    <>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <label style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--muted)" }}>From:</label>
                        <input
                          type="date"
                          value={logFromDate}
                          onChange={(e) => setLogFromDate(e.target.value)}
                          style={{ padding: "4px 8px", borderRadius: "6px", border: "1px solid var(--surface-border)", fontSize: "0.8rem", background: "var(--surface)" }}
                        />
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <label style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--muted)" }}>To:</label>
                        <input
                          type="date"
                          value={logToDate}
                          onChange={(e) => setLogToDate(e.target.value)}
                          style={{ padding: "4px 8px", borderRadius: "6px", border: "1px solid var(--surface-border)", fontSize: "0.8rem", background: "var(--surface)" }}
                        />
                      </div>
                    </>
                  )}
                </div>

                <div style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                  {sectionView === "credentials" ? (
                    <>Showing <strong style={{ color: "var(--foreground)" }}>{credentials.length}</strong> records (Total matched: {stats.totalCredentials})</>
                  ) : (
                    <>Showing <strong style={{ color: "var(--foreground)" }}>{loginLogs.length}</strong> of {logsMeta.totalLogs} log entries</>
                  )}
                </div>
              </div>

              {lockActionMessage && (
                <div style={{
                  padding: "10px 16px",
                  background: "#f8fafc",
                  borderBottom: "1px solid var(--surface-border)",
                  fontSize: "0.84rem",
                  color: "#0f172a",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                    <CheckCircle2 size={15} color="#059669" />
                    {lockActionMessage}
                  </span>
                  <button
                    type="button"
                    onClick={() => setLockActionMessage("")}
                    style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", fontSize: "0.78rem" }}
                  >
                    Dismiss
                  </button>
                </div>
              )}

              <div className="card-body" style={{ padding: 0 }}>
                {sectionView === "logs" ? (
                  loadingLogs ? (
                    <div style={{ padding: "32px", textAlign: "center", color: "var(--muted)" }}>
                      <RefreshCw size={20} className="animate-spin" style={{ margin: "0 auto 8px" }} />
                      <div>Loading login logs...</div>
                    </div>
                  ) : loginLogs.length === 0 ? (
                    <div style={{ padding: "36px 24px", textAlign: "center", color: "var(--muted)" }}>
                      <History size={28} style={{ margin: "0 auto 8px", opacity: 0.45 }} />
                      <div style={{ fontWeight: 600, color: "var(--foreground)", marginBottom: "4px" }}>
                        No detailed login logs recorded yet for this filter
                      </div>
                      <div style={{ fontSize: "0.84rem" }}>
                        Every student sign-in is logged here automatically with timestamp, IP address, and browser/device.
                      </div>
                    </div>
                  ) : (
                    <div className="data-table-wrapper" style={{ maxHeight: "500px", overflowY: "auto" }}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th style={{ padding: "10px 14px", width: "44px" }}>#</th>
                            <th style={{ padding: "10px 14px" }}>Logged In At (IST)</th>
                            <th style={{ padding: "10px 14px" }}>Roll No (Username)</th>
                            <th style={{ padding: "10px 14px" }}>Enrollment No</th>
                            <th style={{ padding: "10px 14px" }}>Student Name</th>
                            <th style={{ padding: "10px 14px" }}>Stream / Sem / Sec</th>
                            <th style={{ padding: "10px 14px" }}>IP Address</th>
                            <th style={{ padding: "10px 14px" }}>Device / Browser</th>
                          </tr>
                        </thead>
                        <tbody>
                          {loginLogs.map((log, idx) => (
                            <tr key={log.id}>
                              <td style={{ padding: "10px 14px", color: "var(--muted)", fontSize: "0.8rem" }}>{idx + 1}</td>
                              <td style={{ padding: "10px 14px", whiteSpace: "nowrap", fontSize: "0.82rem", fontWeight: 600 }}>
                                {formatIstTime(log.loggedInAt)}
                              </td>
                              <td style={{ padding: "10px 14px", fontWeight: 600 }}>{log.portalUsername}</td>
                              <td style={{ padding: "10px 14px", fontFamily: "monospace", color: "var(--muted)" }}>{log.enrollmentNo}</td>
                              <td style={{ padding: "10px 14px" }}>{log.studentName || "—"}</td>
                              <td style={{ padding: "10px 14px", fontSize: "0.82rem", color: "var(--muted)" }}>
                                {[log.stream, log.semester ? `Sem ${log.semester}` : null, log.section ? `Sec ${log.section}` : null, log.labBatch]
                                  .filter(Boolean)
                                  .join(" • ") || "—"}
                              </td>
                              <td style={{ padding: "10px 14px", fontFamily: "monospace", fontSize: "0.8rem", color: "var(--muted)" }}>
                                {log.ipAddress || "—"}
                              </td>
                              <td style={{ padding: "10px 14px", fontSize: "0.8rem", color: "var(--muted)" }} title={log.userAgent || ""}>
                                {formatDeviceSummary(log.userAgent)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                ) : loadingList ? (
                  <div style={{ padding: "32px", textAlign: "center", color: "var(--muted)" }}>
                    <RefreshCw size={20} className="animate-spin" style={{ margin: "0 auto 8px" }} />
                    <div>Loading student logins...</div>
                  </div>
                ) : credentials.length === 0 ? (
                  <div style={{ padding: "32px", textAlign: "center", color: "var(--muted)" }}>
                    No student portal logins found for this filter.
                  </div>
                ) : (
                  <>
                    {selectedIds.length > 0 && (
                      <div style={{
                        padding: "10px 16px",
                        background: "#eff6ff",
                        borderBottom: "1px solid #bfdbfe",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: "10px",
                      }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "0.85rem", fontWeight: 600, color: "#1e40af" }}>
                          <span>Selected <strong>{selectedIds.length}</strong> of {credentials.length} student(s)</span>
                          <button
                            type="button"
                            onClick={() => setSelectedIds(credentials.map((c) => c.id))}
                            style={{ background: "none", border: "none", color: "#2563eb", textDecoration: "underline", cursor: "pointer", fontSize: "0.8rem", padding: 0 }}
                          >
                            Select All ({credentials.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedIds([])}
                            style={{ background: "none", border: "none", color: "#64748b", textDecoration: "underline", cursor: "pointer", fontSize: "0.8rem", padding: 0 }}
                          >
                            Clear Selection
                          </button>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <button
                            type="button"
                            disabled={isBulkProcessingSelection}
                            onClick={() => handleToggleSelectedLock(false)}
                            className="btn btn-outline"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              padding: "6px 14px",
                              fontSize: "0.82rem",
                              fontWeight: 600,
                              color: "#059669",
                              borderColor: "#a7f3d0",
                              background: "#ecfdf5",
                              cursor: isBulkProcessingSelection ? "not-allowed" : "pointer",
                              opacity: isBulkProcessingSelection ? 0.6 : 1,
                            }}
                            title="Unlock selected student IDs so they can log in"
                          >
                            <Unlock size={14} /> Unlock Selected ({selectedIds.length})
                          </button>

                          <button
                            type="button"
                            disabled={isBulkProcessingSelection}
                            onClick={() => handleToggleSelectedLock(true)}
                            className="btn btn-outline"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              padding: "6px 14px",
                              fontSize: "0.82rem",
                              fontWeight: 600,
                              color: "#dc2626",
                              borderColor: "#fecaca",
                              background: "#fef2f2",
                              cursor: isBulkProcessingSelection ? "not-allowed" : "pointer",
                              opacity: isBulkProcessingSelection ? 0.6 : 1,
                            }}
                            title="Lock selected student IDs so they cannot log in"
                          >
                            <Lock size={14} /> Lock Selected ({selectedIds.length})
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="data-table-wrapper" style={{ maxHeight: "480px", overflowY: "auto" }}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th style={{ padding: "10px 14px", width: "40px", textAlign: "center" }}>
                              <input
                                type="checkbox"
                                checked={credentials.length > 0 && selectedIds.length === credentials.length}
                                ref={(el) => {
                                  if (el) el.indeterminate = selectedIds.length > 0 && selectedIds.length < credentials.length;
                                }}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedIds(credentials.map((c) => c.id));
                                  } else {
                                    setSelectedIds([]);
                                  }
                                }}
                                style={{ width: "16px", height: "16px", cursor: "pointer", accentColor: "var(--primary)" }}
                                title={credentials.length > 0 && selectedIds.length === credentials.length ? "Deselect All" : "Select All Visible IDs"}
                              />
                            </th>
                            <th style={{ padding: "10px 14px" }}>Roll No (Username)</th>
                            <th style={{ padding: "10px 14px" }}>Enrollment No (Password)</th>
                            <th style={{ padding: "10px 14px" }}>Student Name</th>
                            <th style={{ padding: "10px 14px" }}>Stream / Sem / Sec</th>
                            <th style={{ padding: "10px 14px" }}>Portal Login Status</th>
                            <th style={{ padding: "10px 14px" }}>Roster Link</th>
                            <th style={{ padding: "10px 14px" }}>Login Access</th>
                            <th style={{ padding: "10px 14px", textAlign: "right" }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {credentials.map((c) => {
                            const isLocked = Boolean(c.isLocked);
                            const isTogglingThis = togglingId === c.id;
                            const isSelected = selectedIds.includes(c.id);
                            return (
                              <tr key={c.id} style={{ background: isSelected ? "#eff6ff" : isLocked ? "#fff5f5" : undefined }}>
                                <td style={{ padding: "10px 14px", width: "40px", textAlign: "center" }}>
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setSelectedIds((prev) => [...prev, c.id]);
                                      } else {
                                        setSelectedIds((prev) => prev.filter((id) => id !== c.id));
                                      }
                                    }}
                                    style={{ width: "16px", height: "16px", cursor: "pointer", accentColor: "var(--primary)" }}
                                  />
                                </td>
                              <td style={{ padding: "10px 14px", fontWeight: 600 }}>{c.portalUsername}</td>
                              <td style={{ padding: "10px 14px", fontFamily: "monospace", color: "var(--muted)" }}>
                                {c.enrollmentNo}
                              </td>
                              <td style={{ padding: "10px 14px" }}>
                                {c.student?.name || c.studentName || "—"}
                              </td>
                              <td style={{ padding: "10px 14px", fontSize: "0.83rem", color: "var(--muted)" }}>
                                {[c.stream || c.student?.branch, c.semester ? `Sem ${c.semester}` : null, c.section ? `Sec ${c.section}` : null, c.labBatch]
                                  .filter(Boolean)
                                  .join(" • ") || "—"}
                              </td>
                              <td style={{ padding: "10px 14px" }}>
                                {c.lastLoginAt ? (
                                  <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                                    <button
                                      type="button"
                                      onClick={() => openStudentLogsModal(c)}
                                      className="status-badge success"
                                      style={{ display: "inline-flex", alignItems: "center", gap: "5px", width: "fit-content", fontSize: "0.76rem", cursor: "pointer", border: "1px solid #a7f3d0" }}
                                      title="Click to view and download all recorded login logs for this student"
                                    >
                                      <CheckCircle2 size={12} />
                                      <span>Logged In {c.loginCount > 1 ? `(${c.loginCount}x)` : ""}</span>
                                      <History size={11} style={{ opacity: 0.75 }} />
                                    </button>
                                    <span style={{ fontSize: "0.71rem", color: "var(--muted)", whiteSpace: "nowrap" }}>
                                      {new Intl.DateTimeFormat('en-IN', {
                                        timeZone: 'Asia/Kolkata',
                                        day: '2-digit', month: 'short', year: 'numeric',
                                        hour: '2-digit', minute: '2-digit', hour12: true
                                      }).format(new Date(c.lastLoginAt))}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="status-badge pending" style={{ background: "#f8fafc", color: "#64748b", borderColor: "#e2e8f0", display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "0.76rem" }}>
                                    <Clock size={12} /> Never Logged In
                                  </span>
                                )}
                              </td>
                              <td style={{ padding: "10px 14px" }}>
                                {c.studentId ? (
                                  <span className="status-badge success">
                                    Linked ({c.student?.totalSolved ?? 0} solved)
                                  </span>
                                ) : (
                                  <span className="status-badge pending">Unlinked</span>
                                )}
                              </td>
                              <td style={{ padding: "10px 14px" }}>
                                {isLocked ? (
                                  <span className="status-badge danger" style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                                    <Lock size={12} /> Locked
                                  </span>
                                ) : (
                                  <span className="status-badge success" style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                                    <Unlock size={12} /> Unlocked
                                  </span>
                                )}
                              </td>
                              <td style={{ padding: "10px 14px", textAlign: "right", whiteSpace: "nowrap" }}>
                                <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                                  <button
                                    type="button"
                                    disabled={isTogglingThis || isBulkTogglingLock}
                                    onClick={() => handleToggleIndividualLock(c)}
                                    className="btn btn-outline"
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "5px",
                                      padding: "4px 10px",
                                      fontSize: "0.76rem",
                                      fontWeight: 600,
                                      color: isLocked ? "#059669" : "#dc2626",
                                      borderColor: isLocked ? "#a7f3d0" : "#fecaca",
                                      background: isLocked ? "#ecfdf5" : "#fef2f2",
                                      cursor: isTogglingThis ? "not-allowed" : "pointer",
                                      opacity: isTogglingThis ? 0.6 : 1,
                                    }}
                                    title={isLocked ? `Unlock ${c.portalUsername} so student can log in` : `Lock ${c.portalUsername} so student cannot log in`}
                                  >
                                    {isLocked ? (
                                      <>
                                        <Unlock size={12} />
                                        <span>{isTogglingThis ? "Unlocking..." : "Unlock"}</span>
                                      </>
                                    ) : (
                                      <>
                                        <Lock size={12} />
                                        <span>{isTogglingThis ? "Locking..." : "Lock"}</span>
                                      </>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteCredential(c.id, c.portalUsername)}
                                    className="icon-btn"
                                    title="Delete Login"
                                    style={{ background: "transparent", border: "none", color: "var(--danger)", cursor: "pointer", padding: 4 }}
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {studentLogsModalCred && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.55)",
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
          onClick={() => setStudentLogsModalCred(null)}
        >
          <div
            style={{
              background: "var(--surface)",
              borderRadius: "12px",
              width: "100%",
              maxWidth: "760px",
              maxHeight: "86vh",
              display: "flex",
              flexDirection: "column",
              boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.25)",
              overflow: "hidden",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: "16px 20px",
                borderBottom: "1px solid var(--surface-border)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "8px" }}>
                  <History size={18} color="var(--primary)" />
                  <span>
                    Login History — {studentLogsModalCred.student?.name || studentLogsModalCred.studentName || studentLogsModalCred.portalUsername}
                  </span>
                </h3>
                <div style={{ fontSize: "0.8rem", color: "var(--muted)", marginTop: "3px" }}>
                  Roll No: <strong>{studentLogsModalCred.portalUsername}</strong> &bull; Enrollment No: <strong>{studentLogsModalCred.enrollmentNo}</strong>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <a
                  href={buildLogsCsvUrl(studentLogsModalCred.id)}
                  download
                  className="btn btn-primary"
                  style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "6px", padding: "6px 12px", fontSize: "0.8rem" }}
                >
                  <Download size={14} /> Download CSV
                </a>
                <button
                  type="button"
                  onClick={() => setStudentLogsModalCred(null)}
                  style={{ background: "none", border: "none", cursor: "pointer", color: "var(--muted)", padding: "4px" }}
                  aria-label="Close modal"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div style={{ overflowY: "auto", padding: 0, flex: 1 }}>
              {loadingStudentModalLogs ? (
                <div style={{ padding: "32px", textAlign: "center", color: "var(--muted)" }}>
                  <RefreshCw size={18} className="animate-spin" style={{ margin: "0 auto 8px" }} />
                  <div>Loading student login history...</div>
                </div>
              ) : studentModalLogs.length === 0 ? (
                <div style={{ padding: "32px 24px", textAlign: "center", color: "var(--muted)", fontSize: "0.88rem" }}>
                  No timestamped login entries recorded yet for this student after detailed logging was enabled.
                </div>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ padding: "10px 14px", width: "44px" }}>#</th>
                      <th style={{ padding: "10px 14px" }}>Logged In At (IST)</th>
                      <th style={{ padding: "10px 14px" }}>Semester / Sec</th>
                      <th style={{ padding: "10px 14px" }}>IP Address</th>
                      <th style={{ padding: "10px 14px" }}>Device / Browser</th>
                    </tr>
                  </thead>
                  <tbody>
                    {studentModalLogs.map((log, idx) => (
                      <tr key={log.id}>
                        <td style={{ padding: "10px 14px", color: "var(--muted)", fontSize: "0.8rem" }}>{idx + 1}</td>
                        <td style={{ padding: "10px 14px", fontWeight: 600, fontSize: "0.84rem", whiteSpace: "nowrap" }}>
                          {formatIstTime(log.loggedInAt)}
                        </td>
                        <td style={{ padding: "10px 14px", fontSize: "0.82rem", color: "var(--muted)" }}>
                          {[log.stream, log.semester ? `Sem ${log.semester}` : null, log.section ? `Sec ${log.section}` : null]
                            .filter(Boolean)
                            .join(" • ") || "—"}
                        </td>
                        <td style={{ padding: "10px 14px", fontFamily: "monospace", fontSize: "0.8rem", color: "var(--muted)" }}>
                          {log.ipAddress || "—"}
                        </td>
                        <td style={{ padding: "10px 14px", fontSize: "0.82rem", color: "var(--muted)" }} title={log.userAgent || ""}>
                          {formatDeviceSummary(log.userAgent)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
