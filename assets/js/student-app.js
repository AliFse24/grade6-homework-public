import { createClient } from "https://esm.sh/@supabase/supabase-js@2.95.0";

const root = document.getElementById("app");
const config = window.APP_CONFIG || {};
const configured = Boolean(config.SUPABASE_URL && config.SUPABASE_PUBLISHABLE_KEY);

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function formatDate(value) {
  if (!value) return "بدون مهلت ثبت‌شده";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "بدون مهلت ثبت‌شده" : date.toLocaleDateString("fa-IR");
}

function statusLabel(value) {
  return ({
    assigned: "تخصیص‌یافته",
    in_progress: "در حال انجام",
    submitted: "ارسال‌شده",
    expired: "مهلت‌گذشته",
    graded: "ارزیابی‌شده"
  })[value] || "نامشخص";
}

function pathLabel(value) {
  return ({
    foundation: "مسیر ترمیمی",
    mastery: "مسیر تسلط",
    challenge: "مسیر توسعه‌ای"
  })[value] || "مسیر یادگیری";
}

function showMessage(message) {
  root.innerHTML = `<div class="student-error">${escapeHtml(message)}</div>`;
}

async function boot() {
  if (!configured) {
    showMessage("تنظیمات اتصال سامانه کامل نیست. با معلم هماهنگ کنید.");
    return;
  }

  const supabase = createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      storageKey: "grade6-student-portal-auth",
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false
    }
  });

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  const session = sessionData?.session;
  if (sessionError || !session) {
    window.location.replace("./login.html");
    return;
  }

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    await supabase.auth.signOut();
    window.location.replace("./login.html");
    return;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id,full_name,role")
    .eq("id", userData.user.id)
    .maybeSingle();

  if (profileError || !profile || profile.role !== "student") {
    await supabase.auth.signOut();
    showMessage("این بخش فقط برای حساب دانش‌آموز فعال است.");
    return;
  }

  const { data: student, error: studentError } = await supabase
    .from("students")
    .select("id,student_code,class_label,is_active,must_change_password")
    .eq("profile_id", userData.user.id)
    .maybeSingle();

  if (studentError || !student || !student.is_active) {
    await supabase.auth.signOut({ scope: "local" });
    showMessage("حساب دانش‌آموز فعال نیست. با معلم هماهنگ کنید.");
    return;
  }

  if (student.must_change_password) {
    await supabase.auth.signOut({ scope: "local" });
    window.location.replace("./login.html");
    return;
  }

  root.innerHTML = `
    <header class="student-topbar">
      <div class="student-brand">
        <div class="student-brand-mark">۶</div>
        <div><strong>سامانه تکالیف پایه ششم</strong><small>پنل دانش‌آموز</small></div>
      </div>
      <button id="student-logout" class="student-logout" type="button">خروج از حساب</button>
    </header>
    <section class="student-welcome">
      <h1>سلام، ${escapeHtml(profile.full_name || "دانش‌آموز")}.</h1>
      <p>از این بخش می‌توانید تکالیف تخصیص‌یافته و وضعیت انجام آن‌ها را مشاهده کنید.</p>
    </section>
    <section id="student-summary" class="student-summary">
      <div class="student-stat"><span>کد دانش‌آموزی</span><strong>${escapeHtml(student.student_code)}</strong></div>
      <div class="student-stat"><span>پایه</span><strong>${escapeHtml(student.class_label)}</strong></div>
      <div class="student-stat"><span>تکالیف فعال</span><strong id="student-assignment-count">—</strong></div>
    </section>
    <h2 class="student-section-title">تکالیف من</h2>
    <section id="student-assignment-list" class="student-assignment-list">
      <div class="student-loading">در حال دریافت تکالیف…</div>
    </section>`;

  document.getElementById("student-logout").addEventListener("click", async () => {
    const button = document.getElementById("student-logout");
    button.disabled = true;
    button.textContent = "در حال خروج…";
    const { data: current } = await supabase.auth.getSession();
    const accessToken = current?.session?.access_token;

    try {
      if (accessToken) {
        await fetch(`${config.SUPABASE_URL}/functions/v1/student-session`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "apikey": config.SUPABASE_PUBLISHABLE_KEY,
            "Authorization": `Bearer ${accessToken}`
          },
          cache: "no-store",
          body: JSON.stringify({ action: "logout" })
        });
      }
    } catch (error) {
      console.warn("Student server-side logout request failed");
    } finally {
      await supabase.auth.signOut({ scope: "local" });
      window.location.replace("./login.html");
    }
  });

  const revalidateVisibleSession = async () => {
    const { data: current } = await supabase.auth.getSession();
    if (!current?.session) {
      window.location.replace("./login.html");
      return;
    }
    const { data: currentProfile, error: validationError } = await supabase
      .from("profiles")
      .select("id")
      .eq("id", current.session.user.id)
      .maybeSingle();

    if (!validationError && !currentProfile) {
      await supabase.auth.signOut({ scope: "local" });
      window.location.replace("./login.html?reason=session-invalid");
    } else if (validationError) {
      console.warn("Student session revalidation could not reach the database");
    }
  };

  window.addEventListener("focus", () => { void revalidateVisibleSession(); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void revalidateVisibleSession();
  });

  await loadAssignments(supabase, student.id);
}

async function loadAssignments(supabase, studentId) {
  const host = document.getElementById("student-assignment-list");
  const count = document.getElementById("student-assignment-count");

  try {
    const { data: assigned, error: assignedError } = await supabase
      .from("student_assignments")
      .select("id,assignment_id,learning_path,status,due_at")
      .eq("student_id", studentId)
      .order("due_at", { ascending: true });

    if (assignedError) throw assignedError;

    const rows = assigned || [];
    count.textContent = rows.length.toLocaleString("fa-IR");

    if (!rows.length) {
      host.innerHTML = '<div class="student-empty"><strong>هنوز تکلیفی برای شما ثبت نشده است.</strong>پس از تخصیص تکلیف توسط معلم، آن را در همین بخش مشاهده می‌کنید.</div>';
      return;
    }

    const assignmentIds = [...new Set(rows.map((row) => row.assignment_id))];
    const { data: assignments, error: assignmentsError } = await supabase
      .from("assignments")
      .select("id,title,description,assignment_type")
      .in("id", assignmentIds);

    if (assignmentsError) throw assignmentsError;

    const assignmentMap = new Map((assignments || []).map((item) => [item.id, item]));
    host.innerHTML = rows.map((row) => {
      const assignment = assignmentMap.get(row.assignment_id);
      if (!assignment) return "";
      const type = assignment.assignment_type === "exam" ? "آزمون" : "تمرین";
      return `
        <article class="student-assignment">
          <h3>${escapeHtml(assignment.title)}</h3>
          <p>${escapeHtml(assignment.description || "برای این تکلیف توضیحی ثبت نشده است.")}</p>
          <div class="student-assignment-meta">
            <span class="student-chip">${type}</span>
            <span class="student-chip">${pathLabel(row.learning_path)}</span>
            <span class="student-chip muted">${statusLabel(row.status)}</span>
            <span class="student-chip muted">مهلت: ${formatDate(row.due_at)}</span>
          </div>
        </article>`;
    }).join("");

    if (!host.innerHTML.trim()) {
      host.innerHTML = '<div class="student-empty"><strong>تکلیف قابل نمایش وجود ندارد.</strong>وضعیت تخصیص را با معلم بررسی کنید.</div>';
    }
  } catch (error) {
    count.textContent = "—";
    host.innerHTML = '<div class="student-error">دریافت تکالیف انجام نشد. ارتباط پایگاه داده یا دسترسی حساب را بررسی کنید.</div>';
    console.error("Student assignments load failed", error);
  }
}

boot().catch((error) => {
  console.error("Student portal boot failed", error);
  showMessage("راه‌اندازی پنل دانش‌آموز انجام نشد. دوباره وارد شوید.");
});