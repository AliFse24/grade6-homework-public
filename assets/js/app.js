import { createClient } from "https://esm.sh/@supabase/supabase-js@2.95.0";

const root = document.getElementById("app");
const config = window.APP_CONFIG || {};
const configured = Boolean(config.SUPABASE_URL && config.SUPABASE_PUBLISHABLE_KEY &&
  config.SUPABASE_PUBLISHABLE_KEY !== "PASTE_SUPABASE_PUBLISHABLE_KEY_HERE");

let supabase = null;
let currentUser = null;
let currentProfile = null;
let currentView = "overview";
let counts = { students: null, subjects: null, topics: null, assignments: null };

if (configured) {
  supabase = createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  boot();
} else {
  renderLogin("کلید عمومی Supabase هنوز در فایل assets/js/config.js تنظیم نشده است.", true);
}

async function boot() {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) return renderLogin("بازیابی نشست انجام نشد. دوباره وارد شوید.");
  if (!session) return renderLogin();
  await validateTeacher(session.user);
}

async function validateTeacher(user) {
  const { data: profile, error } = await supabase
    .from("profiles").select("id,full_name,role").eq("id", user.id).maybeSingle();
  if (error || !profile || profile.role !== "teacher") {
    await supabase.auth.signOut();
    currentUser = null; currentProfile = null;
    return renderLogin("این حساب مجوز ورود به پنل معلم را ندارد.");
  }
  currentUser = user;
  currentProfile = profile;
  await renderDashboard();
}

function renderLogin(message = "", configError = false) {
  root.innerHTML = `
    <div class="login-shell">
      <section class="login-aside">
        <div><div class="eyebrow">سامانه مدیریت یادگیری · پایه ششم</div>
          <h1>یادگیری را<br>هدفمندتر مدیریت کنید.</h1>
          <p>طراحی تکالیف متناسب با توانایی دانش‌آموزان، پیگیری عملکرد و تصمیم‌گیری آموزشی بر پایه شواهد.</p>
        </div>
        <div class="aside-foot">سامانه تکالیف تعاملی و هوشمند پایه ششم</div>
      </section>
      <section class="login-panel">
        <form class="login-card" id="login-form">
          <div class="brand-mark">۶</div>
          <h2 style="margin-top:22px">ورود معلم</h2>
          <p class="sub">برای ورود به پنل مدیریت، اطلاعات حساب معلم را وارد کنید.</p>
          <div class="field"><label for="email">ایمیل حساب معلم</label><input id="email" name="email" type="email" autocomplete="username" required placeholder="teacher@example.com"></div>
          <div class="field"><label for="password">رمز عبور</label><input id="password" name="password" type="password" autocomplete="current-password" required placeholder="رمز عبور حساب"></div>
          <button class="btn btn-primary btn-block" id="login-button" type="submit" ${configError ? "disabled" : ""}>ورود به پنل</button>
          <button type="button" id="forgot-password-button" style="border:0;background:transparent;color:var(--green);padding:12px 0 0;font-size:12px;text-align:right;width:100%" ${configError ? "disabled" : ""}>فراموشی رمز عبور؟</button>
          <div class="message" id="login-message">${escapeHtml(message)}</div>
          ${configError ? '<div class="notice">برای فعال‌سازی ورود، مقدار Publishable key پروژه را در فایل assets/js/config.js قرار دهید. از کلید Secret یا service_role استفاده نکنید.</div>' : ""}
        </form>
      </section>
    </div>`;
  const form = document.getElementById("login-form");
  if (!form || configError) return;
  document.getElementById("forgot-password-button")?.addEventListener("click", async () => {
    const email = String(form.email.value || "").trim();
    const message = document.getElementById("login-message");
    if (!email) { message.textContent = "ابتدا ایمیل حساب معلم را وارد کنید."; return; }
    const button = document.getElementById("forgot-password-button");
    button.disabled = true;
    try {
      const redirectTo = new URL("./reset-password.html", window.location.href).toString();
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) throw error;
      message.className = "message ok";
      message.textContent = "اگر این ایمیل به حساب معلم متصل باشد، پیام بازیابی ارسال می‌شود. صندوق ورودی و هرزنامه را بررسی کنید.";
    } catch (error) {
      message.className = "message";
      message.textContent = "ارسال درخواست بازیابی انجام نشد. تنظیمات ایمیل و نشانی مجاز بازگشت در Supabase باید بررسی شود.";
      console.error("Teacher password recovery request failed", error?.code || "unknown");
    } finally { button.disabled = false; }
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = document.getElementById("login-button");
    const message = document.getElementById("login-message");
    button.disabled = true; button.textContent = "در حال بررسی…"; message.textContent = "";
    const email = form.email.value.trim();
    const password = form.password.value;
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      message.textContent = "ورود انجام نشد. ایمیل و رمز عبور را بررسی کنید.";
      button.disabled = false; button.textContent = "ورود به پنل";
      return;
    }
    await validateTeacher(data.user);
  });
}

async function getCount(table) {
  const { count, error } = await supabase.from(table).select("*", { count: "exact", head: true });
  if (error) throw error;
  return count ?? 0;
}

async function loadCounts() {
  const [students, subjects, topics, assignments] = await Promise.all([
    getCount("students"), getCount("subjects"), getCount("topics"), getCount("assignments")
  ]);
  counts = { students, subjects, topics, assignments };
}

async function renderDashboard() {
  root.innerHTML = `
    <div class="layout">
      <aside class="sidebar" id="sidebar" aria-label="ناوبری اصلی">
        <div class="brand"><div class="brand-mark">۶</div><div><strong>سامانه تکالیف</strong><small>پنل مدیریت معلم</small></div></div>
        <div><div class="nav-label">مدیریت آموزشی</div><nav class="nav-list">
          <button class="nav-item active" data-view="overview"><span class="nav-icon">▦</span>داشبورد</button>
          <button class="nav-item" data-view="students"><span class="nav-icon">♙</span>دانش‌آموزان</button>
          <button class="nav-item" data-view="subjects"><span class="nav-icon">▤</span>درس‌ها و مباحث</button>
          <button class="nav-item" data-view="assignments"><span class="nav-icon">✎</span>تکالیف</button>
          <button class="nav-item" data-view="reports"><span class="nav-icon">▥</span>گزارش‌های آموزشی</button>
        </nav></div>
        <div><div class="nav-label">سامانه</div><nav class="nav-list">
          <button class="nav-item" data-view="settings"><span class="nav-icon">⚙</span>تنظیمات</button>
        </nav></div>
        <div class="side-bottom"><div class="teacher-mini">${escapeHtml(currentProfile.full_name || "حساب معلم")}<small>حساب معلم · دسترسی تأییدشده</small></div></div>
      </aside>
      <button class="sidebar-backdrop" id="sidebar-backdrop" type="button" aria-label="بستن منو" tabindex="-1"></button>
      <main class="main">
        <header class="topbar">
          <div style="display:flex;align-items:center"><button class="mobile-menu" id="mobile-menu" type="button" aria-label="باز کردن منو" aria-controls="sidebar" aria-expanded="false">☰</button><div><div class="top-title" id="top-title">داشبورد</div><div class="top-sub">سامانه تکالیف تعاملی و هوشمند پایه ششم</div></div></div>
          <div class="top-actions"><span class="status-pill">اتصال به پایگاه داده برقرار</span><button class="logout" id="logout">خروج از حساب</button></div>
        </header>
        <section class="content" id="view-content"><div class="loading-line">در حال دریافت اطلاعات…</div></section>
      </main>
    </div>`;
  root.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", () => navigate(button.dataset.view)));
  document.getElementById("logout").addEventListener("click", async () => {
    await supabase.auth.signOut(); currentUser = null; currentProfile = null; renderLogin("از حساب خارج شدید.");
  });
  const sidebar = document.getElementById("sidebar");
  const menuButton = document.getElementById("mobile-menu");
  const backdrop = document.getElementById("sidebar-backdrop");
  const closeMenu = () => {
    sidebar.classList.remove("open");
    backdrop.classList.remove("open");
    menuButton.setAttribute("aria-expanded", "false");
  };
  const openMenu = () => {
    sidebar.classList.add("open");
    backdrop.classList.add("open");
    menuButton.setAttribute("aria-expanded", "true");
  };
  menuButton.addEventListener("click", () => sidebar.classList.contains("open") ? closeMenu() : openMenu());
  backdrop.addEventListener("click", closeMenu);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && sidebar.classList.contains("open")) {
      closeMenu();
      menuButton.focus();
    }
  });
  try {
    await loadCounts();
    renderView("overview");
  } catch (error) {
    document.getElementById("view-content").innerHTML = '<div class="notice">اتصال برقرار است، اما دریافت آمار با خطا روبه‌رو شد. مجوزهای RLS و دسترسی حساب معلم باید بررسی شوند.</div>';
    console.error("Dashboard data load failed", error);
  }
}

function navigate(view) {
  currentView = view;
  root.querySelectorAll("[data-view]").forEach(button => button.classList.toggle("active", button.dataset.view === view));
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("sidebar-backdrop").classList.remove("open");
  document.getElementById("mobile-menu").setAttribute("aria-expanded", "false");
  const titles = { overview:"داشبورد", students:"مدیریت دانش‌آموزان", subjects:"درس‌ها و مباحث", assignments:"مدیریت تکالیف", reports:"گزارش‌های آموزشی", settings:"تنظیمات" };
  document.getElementById("top-title").textContent = titles[view] || "داشبورد";
  renderView(view);
}

function renderView(view) {
  const content = document.getElementById("view-content");
  if (view === "overview") return renderOverview(content);
  if (view === "students") return renderStudents(content);
  const pages = {
    subjects: ["درس‌ها و مباحث","تعریف درس، مبحث، صفحات کتاب، پیش‌نیازها و اهداف یادگیری.","هنوز درسی در پایگاه داده ثبت نشده است."],
    assignments: ["مدیریت تکالیف","ساخت تکلیف، تولید نسخه‌های آموزشی، بازبینی و انتشار.","هنوز تکلیفی در پایگاه داده ثبت نشده است."],
    reports: ["گزارش‌های آموزشی","تحلیل عملکرد، روند پیشرفت و شناسایی نیازهای یادگیری.","با ثبت فعالیت دانش‌آموزان، گزارش‌ها در این بخش نمایش داده می‌شوند."],
    settings: ["تنظیمات سامانه","اطلاعات نشست و وضعیت اتصال پنل معلم.","اتصال پایگاه داده برقرار است. تنظیمات مدیریتی در مرحله بعد تکمیل می‌شود."]
  };
  const page = pages[view] || pages.overview;
  content.innerHTML = `<h1 class="section-title">${page[0]}</h1><p class="section-intro">${page[1]}</p><div class="panel"><div class="empty"><strong>${page[2]}</strong>این بخش در مراحل بعدی به عملیات واقعی متصل می‌شود؛ در حال حاضر قابلیت نمایشی یا داده ساختگی ارائه نمی‌کند.</div></div>`;
}

async function renderStudents(content) {
  content.innerHTML = `
    <div class="student-page-head">
      <div><h1 class="section-title">مدیریت دانش‌آموزان</h1><p class="section-intro">فهرست زنده دانش‌آموزان و سطح توانایی ثبت‌شده برای هر مبحث؛ اطلاعات مستقیماً از پایگاه داده خوانده می‌شود.</p></div>
      <button class="btn btn-primary" id="refresh-students" type="button">بازخوانی اطلاعات</button>
    </div>
    <div class="student-admin-tools">
      <div><strong>بررسی امن اتصال مدیریت</strong><p>اعتبارسنجی نشست معلم و دسترسی پایگاه داده؛ این آزمون هیچ حساب یا داده‌ای را ایجاد، حذف یا تغییر نمی‌دهد.</p></div>
      <button class="btn btn-primary" id="test-student-admin" type="button">آزمون اتصال</button>
      <div id="student-admin-status" class="student-admin-status" role="status">برای بررسی اتصال، دکمه را اجرا کنید.</div>
    </div>
    <div class="student-toolbar">
      <input id="student-search" type="search" placeholder="جست‌وجو بر اساس نام یا کد دانش‌آموزی" aria-label="جست‌وجوی دانش‌آموز">
      <select id="student-status-filter" aria-label="فیلتر وضعیت">
        <option value="all">همه دانش‌آموزان</option><option value="active">فعال</option><option value="inactive">غیرفعال</option>
      </select>
    </div>
    <div id="students-summary" class="student-summary"><div class="loading-line">در حال دریافت فهرست دانش‌آموزان…</div></div>
    <div id="students-table-host"></div>
    <div class="notice">۱۷ حساب دانش‌آموزی از قبل ثبت شده‌اند. برای هر دانش‌آموز فعال می‌توانید لینک ورود یک‌بارمصرف صادر کنید. لینک جدید، لینک فعال قبلی همان دانش‌آموز را باطل می‌کند؛ اعتبار لینک ۷ روز است و دانش‌آموز برای ورود به رمز عبور فعلی خود نیز نیاز دارد.</div>`;
  document.getElementById("refresh-students").addEventListener("click", () => loadStudentsIntoPage());
  document.getElementById("test-student-admin").addEventListener("click", testStudentAdminConnection);
  await loadStudentsIntoPage();
}

async function testStudentAdminConnection() {
  const button = document.getElementById("test-student-admin");
  const status = document.getElementById("student-admin-status");
  if (!button || !status) return;
  button.disabled = true;
  button.textContent = "در حال بررسی…";
  status.className = "student-admin-status";
  status.textContent = "در حال اعتبارسنجی نشست معلم و دسترسی پایگاه داده…";
  try {
    const { data, error } = await supabase.functions.invoke("student-admin-check", {
      body: { action: "healthcheck" }
    });
    if (error || !data?.success) {
      let diagnostic = data || {};
      if (error?.context && typeof error.context.clone === "function") {
        try { diagnostic = await error.context.clone().json(); } catch { /* retain safe fallback */ }
      }
      const code = diagnostic?.error || data?.error || error?.message || "unknown_error";
      const stage = diagnostic?.stage || "نامشخص";
      const messages = {
        unauthorized: "نشست معتبر نیست؛ از پنل خارج شوید و دوباره وارد شوید.",
        forbidden: "این حساب نقش معلم ندارد و مجاز به مدیریت دانش‌آموزان نیست.",
        service_unavailable: "تنظیمات محیطی تابع سمت سرور کامل نیست.",
        profile_read_failed: "احراز هویت انجام شد، اما خواندن نقش حساب از جدول profiles شکست خورد.",
        student_read_failed: "نقش معلم تأیید شد، اما دسترسی خواندن جدول students شکست خورد.",
        internal_error: "خطای داخلی در اجرای تابع رخ داد."
      };
      throw new Error(`${messages[code] || "آزمون اتصال ناموفق بود."} [مرحله: ${stage}؛ کد: ${code}]`);
    }
    status.classList.add("ok");
    status.textContent = `اتصال تأیید شد؛ نشست با نقش معلم معتبر است و پایگاه داده پاسخ می‌دهد. دانش‌آموزان: ${Number(data.students.total).toLocaleString("fa-IR")} نفر، فعال: ${Number(data.students.active).toLocaleString("fa-IR")}، غیرفعال: ${Number(data.students.inactive).toLocaleString("fa-IR")}. هیچ داده‌ای تغییر نکرد.`;
  } catch (error) {
    status.classList.add("warn");
    status.textContent = error.message || "آزمون اتصال ناموفق بود.";
    console.error("Student admin healthcheck failed", error);
  } finally {
    button.disabled = false;
    button.textContent = "آزمون دوباره";
  }
}

async function loadStudentsIntoPage() {
  const summary = document.getElementById("students-summary");
  const host = document.getElementById("students-table-host");
  if (!summary || !host) return;
  summary.innerHTML = '<div class="loading-line">در حال دریافت اطلاعات واقعی…</div>';
  host.innerHTML = "";
  try {
    const { data: students, error: studentsError } = await supabase
      .from("students")
      .select("id,profile_id,student_code,class_label,is_active,created_at")
      .order("student_code", { ascending: true });
    if (studentsError) throw studentsError;
    if (!students?.length) {
      summary.innerHTML = studentMetricCards(0,0,0);
      host.innerHTML = '<div class="panel"><div class="empty"><strong>هنوز دانش‌آموزی ثبت نشده است.</strong>در حال حاضر جدول دانش‌آموزان خالی است. ایجاد حساب‌های کلاس پس از آزمون endpoint مدیریتی و تأیید نهایی انجام می‌شود.</div></div>';
      return;
    }
    const profileIds = students.map(row => row.profile_id);
    const studentIds = students.map(row => row.id);
    const [profilesResult, levelsResult, topicsResult, subjectsResult] = await Promise.all([
      supabase.from("profiles").select("id,full_name,role").in("id", profileIds),
      supabase.from("student_topic_levels").select("student_id,topic_id,ability_level,is_teacher_confirmed").in("student_id", studentIds),
      supabase.from("topics").select("id,title,subject_id"),
      supabase.from("subjects").select("id,name")
    ]);
    if (profilesResult.error) throw profilesResult.error;
    if (levelsResult.error) throw levelsResult.error;
    if (topicsResult.error) throw topicsResult.error;
    if (subjectsResult.error) throw subjectsResult.error;

    const profileMap = new Map((profilesResult.data || []).map(row => [row.id,row]));
    const topicMap = new Map((topicsResult.data || []).map(row => [row.id,row]));
    const subjectMap = new Map((subjectsResult.data || []).map(row => [row.id,row]));
    const levelsByStudent = new Map();
    for (const level of (levelsResult.data || [])) {
      const topic = topicMap.get(level.topic_id);
      const subject = topic ? subjectMap.get(topic.subject_id) : null;
      const label = ({weak:"ضعیف",medium:"متوسط",strong:"قوی"})[level.ability_level] || "نامشخص";
      const item = topic ? `${subject?.name ? subject.name+" · " : ""}${topic.title}: ${label}${level.is_teacher_confirmed ? " (تأیید معلم)" : " (در انتظار تأیید)"}` : `مبحث حذف‌شده: ${label}`;
      if (!levelsByStudent.has(level.student_id)) levelsByStudent.set(level.student_id,[]);
      levelsByStudent.get(level.student_id).push(item);
    }
    const rows = students.map(student => {
      const profile = profileMap.get(student.profile_id);
      return {...student,full_name:profile?.full_name || "نام ثبت نشده",role:profile?.role || "نامشخص",levels:levelsByStudent.get(student.id) || []};
    });
    const activeCount = rows.filter(row => row.is_active).length;
    const assessedCount = rows.filter(row => row.levels.length > 0).length;
    summary.innerHTML = studentMetricCards(rows.length,activeCount,assessedCount);
    // Keep only the latest issued URL in this tab session so a dashboard refresh does not lose it.
    const storedLoginLinkKey = "grade6-current-login-link";
    let currentLoginLink = null;
    let currentTempPassword = null;
    try {
      const stored = JSON.parse(sessionStorage.getItem(storedLoginLinkKey) || "null");
      const storedUrl = stored && typeof stored.url === "string" ? new URL(stored.url) : null;
      const validMode = storedUrl && (
        (storedUrl.searchParams.size === 0) ||
        (storedUrl.searchParams.size === 1 && storedUrl.searchParams.get("mode") === "reset")
      );
      if (stored && storedUrl &&
          storedUrl.origin === "https://alifse24.github.io" &&
          storedUrl.pathname === "/grade6-homework-public/login.html" &&
          /^#\/[A-Za-z0-9_-]{43}$/.test(storedUrl.hash) &&
          validMode &&
          typeof stored.studentCode === "string" &&
          typeof stored.expiresAt === "number" && stored.expiresAt > Date.now()) {
        currentLoginLink = { studentCode: stored.studentCode, url: stored.url, purpose: stored.purpose === "reset" ? "reset" : "login" };
      } else {
        sessionStorage.removeItem(storedLoginLinkKey);
      }
    } catch {
      currentLoginLink = null;
    }
    const draw = () => {
      const query = (document.getElementById("student-search")?.value || "").trim().toLocaleLowerCase("fa");
      const status = document.getElementById("student-status-filter")?.value || "all";
      const filtered = rows.filter(row => {
        const matchesText = !query || row.full_name.toLocaleLowerCase("fa").includes(query) || row.student_code.toLowerCase().includes(query);
        const matchesStatus = status === "all" || (status === "active" ? row.is_active : !row.is_active);
        return matchesText && matchesStatus;
      });
      if (!filtered.length) {
        host.innerHTML = '<div class="panel"><div class="empty"><strong>نتیجه‌ای پیدا نشد.</strong>عبارت جست‌وجو یا فیلتر وضعیت را تغییر دهید.</div></div>';
        return;
      }
      const loginLinkPanel = currentLoginLink ? `
        <section class="login-link-result" aria-live="polite">
          <div class="login-link-result-head"><strong>${currentLoginLink.purpose === "reset" ? "لینک فراموشی رمز عبور" : "لینک ورود دانش‌آموز"} ${escapeHtml(currentLoginLink.studentCode)}</strong><span class="tag">اعتبار: ۷ روز</span></div>
          <p>${currentLoginLink.purpose === "reset" ? "این لینک مخصوص ورود با کد موقت و تعیین رمز شخصی جدید است؛ لینک و رمز موقت را هر دو به دانش‌آموز تحویل دهید." : "این لینک برای ورود دانش‌آموز است و با رمز عبور فعلی او استفاده می‌شود."}</p>
          ${currentTempPassword ? `<div class="login-link-field"><input type="text" readonly dir="ltr" value="${escapeHtml(currentTempPassword)}" aria-label="رمز موقت دانش‌آموز"><button class="btn btn-primary" id="copy-temp-password" type="button">کپی رمز موقت</button></div><p class="login-link-copy-status">این رمز فقط برای ورود بعدی است؛ دانش‌آموز پس از ورود باید رمز شخصی خود را تعیین کند. رمز موقت پس از خروج از این صفحه دوباره نمایش داده نمی‌شود.</p>` : ""}
          <div class="login-link-field">
            <input id="issued-login-url" type="text" readonly dir="ltr" value="${escapeHtml(currentLoginLink.url)}" aria-label="لینک ورود صادرشده">
            <button class="btn btn-primary" id="copy-login-link" type="button">کپی لینک</button>
          </div>
          <p class="login-link-copy-status" id="login-link-copy-status" role="status"></p>
        </section>` : "";
      host.innerHTML = loginLinkPanel + `
        <div class="table-wrap"><table class="data-table student-table"><thead><tr><th>کد</th><th>نام دانش‌آموز</th><th>پایه</th><th>وضعیت</th><th>سطح‌های ثبت‌شده در مباحث</th><th>مدیریت دسترسی</th></tr></thead><tbody>${filtered.map(row => `
          <tr><td><span class="student-code">${escapeHtml(row.student_code)}</span></td><td><strong>${escapeHtml(row.full_name)}</strong></td><td>${escapeHtml(row.class_label)}</td><td><span class="tag ${row.is_active ? "" : "tag-muted"}">${row.is_active ? "فعال" : "غیرفعال"}</span></td><td class="student-levels">${row.levels.length ? row.levels.map(escapeHtml).join("<br>") : '<span class="muted-text">هنوز سطحی ثبت نشده</span>'}</td><td><div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn btn-primary issue-login-link" type="button" data-issue-login-link="${escapeHtml(row.id)}" ${row.is_active ? "" : "disabled"}>صدور لینک</button><button class="btn" style="background:#f5efe4;color:#795d2f" type="button" data-reset-student-password="${escapeHtml(row.id)}" ${row.is_active ? "" : "disabled"}>بازنشانی رمز</button></div></td></tr>`).join("")}</tbody></table></div>
        <div class="student-result-count">${filtered.length.toLocaleString("fa-IR")} دانش‌آموز از ${rows.length.toLocaleString("fa-IR")} نفر</div>`;
    };
    host.onclick = async (event) => {
      const copyTempButton = event.target.closest("#copy-temp-password");
      if (copyTempButton && currentTempPassword) {
        try { await navigator.clipboard.writeText(currentTempPassword); copyTempButton.textContent = "کپی شد"; }
        catch { window.alert("کپی خودکار ممکن نیست؛ رمز موقت را از فیلد نمایش‌داده‌شده انتخاب و کپی کنید."); }
        return;
      }
      const copyButton = event.target.closest("#copy-login-link");
      if (copyButton && currentLoginLink) {
        const input = host.querySelector("#issued-login-url");
        const copyStatus = host.querySelector("#login-link-copy-status");
        try {
          if (!navigator.clipboard?.writeText) throw new Error("clipboard_unavailable");
          await navigator.clipboard.writeText(currentLoginLink.url);
          copyStatus.textContent = "لینک کپی شد. آن را فقط در اختیار دانش‌آموز موردنظر قرار دهید.";
        } catch {
          input?.focus();
          input?.select();
          copyStatus.textContent = "کپی خودکار انجام نشد؛ لینک انتخاب شده است. با Ctrl+C آن را کپی کنید.";
        }
        return;
      }

      const resetButton = event.target.closest("[data-reset-student-password]");
      if (resetButton && !resetButton.disabled) {
        const studentId = resetButton.dataset.resetStudentPassword;
        if (!window.confirm("رمز فعلی دانش‌آموز بازنشانی می‌شود، نشست‌های فعال او باطل می‌شوند و یک لینک ورود تازه همراه رمز موقت صادر خواهد شد. سوابق آموزشی و تکالیف تغییر نمی‌کنند. ادامه می‌دهید؟")) return;
        resetButton.disabled = true;
        const oldText = resetButton.textContent;
        resetButton.textContent = "در حال بازنشانی…";
        try {
          const { data, error } = await supabase.functions.invoke("student-admin", {
            body: { action: "reset_student_password", studentId }
          });
          if (error || !data?.success || !data?.temporaryPassword || !data?.loginUrl) {
            const detail = data?.error || error?.message || "unknown";
            throw new Error("بازنشانی رمز انجام نشد: " + detail);
          }
          const expectedPrefix = "https://alifse24.github.io/grade6-homework-public/login.html#/";
          const token = data.loginUrl.startsWith(expectedPrefix) ? data.loginUrl.slice(expectedPrefix.length) : "";
          if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error("لینک برگشتی سرور معتبر نیست.");
          const resetLoginUrl = new URL(data.loginUrl);
          if (resetLoginUrl.origin !== "https://alifse24.github.io" ||
              resetLoginUrl.pathname !== "/grade6-homework-public/login.html" ||
              !/^#\/[A-Za-z0-9_-]{43}$/.test(resetLoginUrl.hash)) {
            throw new Error("لینک برگشتی سرور معتبر نیست.");
          }
          resetLoginUrl.searchParams.set("mode", "reset");
          const resetUrl = resetLoginUrl.toString();
          currentLoginLink = { studentCode: data.studentCode, url: resetUrl, purpose: "reset" };
          currentTempPassword = data.temporaryPassword;
          try {
            sessionStorage.setItem(storedLoginLinkKey, JSON.stringify({
              studentCode: data.studentCode, url: resetUrl, purpose: "reset",
              expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000
            }));
          } catch {}
          draw();
        } catch (error) {
          window.alert(error.message || "بازنشانی رمز ناموفق بود.");
          if (resetButton.isConnected) { resetButton.disabled = false; resetButton.textContent = oldText; }
        }
        return;
      }

      const issueButton = event.target.closest("[data-issue-login-link]");
      if (!issueButton || issueButton.disabled) return;
      const studentId = issueButton.dataset.issueLoginLink;
      if (!window.confirm("با صدور لینک جدید، لینک فعال قبلی این دانش‌آموز باطل می‌شود. لینک جدید ۷ روز اعتبار دارد. ادامه می‌دهید؟")) return;

      issueButton.disabled = true;
      const originalText = issueButton.textContent;
      issueButton.textContent = "در حال صدور…";
      try {
        const { data, error } = await supabase.functions.invoke("student-admin", {
          body: { action: "issue_login_link", studentId }
        });
        let serverFailure = data?.error || "";
        if (error) {
          try {
            const response = error.context;
            if (response && typeof response.clone === "function") {
              const payload = await response.clone().json();
              serverFailure = payload?.error || serverFailure;
              if (payload?.stage) serverFailure += " / " + payload.stage;
            }
          } catch {}
          console.error("Student login link issuance failed", {
            status: error.context?.status,
            code: serverFailure || "unavailable"
          });
        }
        if (error || !data?.success) {
          const detail = serverFailure || error?.message || "unknown";
          throw new Error("صدور لینک ناموفق بود. کد خطا: " + detail);
        }
        const issuedUrl = data.loginUrl;
        const parsedLoginUrl = new URL(issuedUrl);
        if (parsedLoginUrl.origin !== "https://alifse24.github.io" ||
            parsedLoginUrl.pathname !== "/grade6-homework-public/login.html" ||
            !/^#\/[A-Za-z0-9_-]{43}$/.test(parsedLoginUrl.hash)) {
          throw new Error("نشانی برگشتی سرور معتبر نیست؛ لینک نمایش داده نشد.");
        }
        currentLoginLink = { studentCode: data.studentCode, url: issuedUrl, purpose: "login" };
        currentTempPassword = null;
        try {
          sessionStorage.setItem(storedLoginLinkKey, JSON.stringify({
            studentCode: data.studentCode,
            url: issuedUrl,
            purpose: "login",
            expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000
          }));
        } catch {
          // Link remains available in the current page even if tab storage is unavailable.
        }
        draw();
      } catch (error) {
        window.alert(error.message || "صدور لینک ورود ناموفق بود.");
        if (issueButton.isConnected) {
          issueButton.disabled = false;
          issueButton.textContent = originalText;
        }
      }
    };
    document.getElementById("student-search").addEventListener("input",draw);
    document.getElementById("student-status-filter").addEventListener("change",draw);
    draw();
  } catch (error) {
    summary.innerHTML = "";
    host.innerHTML = '<div class="notice">دریافت اطلاعات دانش‌آموزان انجام نشد. دسترسی RLS، ارتباط جدول‌ها یا وضعیت اتصال را بررسی کنید؛ جزئیات فنی در Console مرورگر ثبت شده است.</div>';
    console.error("Student list load failed",error);
  }
}

function studentMetricCards(total,active,assessed) {
  return `<div class="student-summary-grid">${studentMetric("کل دانش‌آموزان",total)}${studentMetric("فعال",active)}${studentMetric("دارای ارزیابی مبحث",assessed)}</div>`;
}
function studentMetric(label,value) {
  return `<div class="stat-card student-metric"><div class="stat-head">${label}</div><div class="stat-value">${Number(value).toLocaleString("fa-IR")}</div></div>`;
}

function renderOverview(content) {
  content.innerHTML = `
    <div class="welcome"><div><h1>سلام، ${escapeHtml(currentProfile.full_name || "معلم")}.</h1><p>نمای کلی وضعیت سامانه و فعالیت‌های آموزشی کلاس شما.</p></div><div class="date-label">پایه ششم · سال تحصیلی ۱۴۰۵–۱۴۰۶</div></div>
    <div class="stats">
      ${statCard("دانش‌آموزان",counts.students,"♙","حساب‌های ثبت‌شده")}
      ${statCard("درس‌ها",counts.subjects,"▤","درس‌های تعریف‌شده")}
      ${statCard("مباحث",counts.topics,"◫","مباحث آموزشی")}
      ${statCard("تکالیف",counts.assignments,"✎","تکالیف ثبت‌شده")}
    </div>
    <div class="dashboard-grid">
      <section class="panel"><div class="panel-head"><div><h3>وضعیت فعالیت‌های آموزشی</h3><div class="panel-desc">نمای کلی اطلاعات ثبت‌شده در پایگاه داده</div></div><span class="tag">داده زنده</span></div>
        <div class="empty"><strong>هنوز فعالیت آموزشی ثبت نشده است.</strong>پس از تعریف درس، مبحث و تکلیف، وضعیت آن‌ها در این قسمت نمایش داده می‌شود.</div>
      </section>
      <section class="panel"><div class="panel-head"><div><h3>دسترسی سریع</h3><div class="panel-desc">بخش‌های اصلی پنل معلم</div></div></div>
        <div class="quick-list">
          <button class="quick-item nav-item" data-view="students"><span class="quick-symbol">♙</span><span><strong>مدیریت دانش‌آموزان</strong><small>حساب‌ها و اطلاعات آموزشی</small></span></button>
          <button class="quick-item nav-item" data-view="subjects"><span class="quick-symbol">▤</span><span><strong>تعریف درس و مبحث</strong><small>ساختار محتوای آموزشی</small></span></button>
          <button class="quick-item nav-item" data-view="assignments"><span class="quick-symbol">✎</span><span><strong>طراحی تکلیف</strong><small>تولید و مدیریت تکالیف</small></span></button>
        </div>
      </section>
    </div>
    <div class="notice">اطلاعات این داشبورد مستقیماً از Supabase دریافت می‌شود. در حال حاضر ${Number(counts.students).toLocaleString("fa-IR")} دانش‌آموز ثبت شده‌اند؛ درس، مبحث و تکلیف هنوز تعریف نشده‌اند. اعداد داشبورد وضعیت واقعی پایگاه داده را نشان می‌دهند.</div>`;
  content.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", () => navigate(button.dataset.view)));
}

function statCard(title,value,icon,note) {
  return `<article class="stat-card"><div class="stat-head"><span>${title}</span><span class="stat-icon">${icon}</span></div><div class="stat-value">${Number(value).toLocaleString("fa-IR")}</div><div class="stat-note">${note}</div></article>`;
}
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[char]));
}
