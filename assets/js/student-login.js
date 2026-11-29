import { createClient } from "https://esm.sh/@supabase/supabase-js@2.95.0";

const config = window.APP_CONFIG || {};
const configured = Boolean(config.SUPABASE_URL && config.SUPABASE_PUBLISHABLE_KEY);
const form = document.getElementById("student-login-form");
const passwordInput = document.getElementById("student-password");
const button = document.getElementById("student-login-button");
const status = document.getElementById("student-login-status");
let passwordSetupMode = false;
const resetMode = new URLSearchParams(window.location.search).get("mode") === "reset";

if (resetMode) {
  document.title = "فراموشی رمز عبور | سامانه تکالیف پایه ششم";
  const heading = document.querySelector(".student-auth-card h1");
  const intro = document.querySelector(".student-auth-card > .student-muted");
  const label = document.querySelector('label[for="student-password"]');
  const help = document.querySelector(".student-auth-card .student-help");
  if (heading) heading.textContent = "فراموشی رمز عبور";
  if (intro) intro.textContent = "کد موقتی که از معلم دریافت کردی را وارد کن.";
  if (label) label.textContent = "کد موقت";
  if (passwordInput) passwordInput.placeholder = "کد موقت دریافتی از معلم";
  if (help) help.textContent = "اگر کد موقت یا لینک اختصاصی را نداری، با معلم خود هماهنگ کن.";
}

function setStatus(message, kind = "") {
  status.textContent = message;
  status.className = `student-status ${kind}`.trim();
}

function readLoginToken() {
  const match = window.location.hash.match(/^#\/([A-Za-z0-9_-]{43})$/);
  if (!match) return null;
  const token = match[1];
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  return token;
}

const linkToken = readLoginToken();

if (!configured) {
  button.disabled = true;
  setStatus("تنظیمات اتصال سامانه کامل نیست. با معلم هماهنگ کنید.", "error");
} else {
  const supabase = createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      storageKey: "grade6-student-portal-auth",
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false
    }
  });

  button.disabled = true;
  setStatus("در حال بررسی نشست ذخیره‌شده…");

  async function restoreSavedStudentSession() {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !sessionData?.session) return false;

    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData?.user) {
      await supabase.auth.signOut({ scope: "local" });
      return false;
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("id,role")
      .eq("id", userData.user.id)
      .maybeSingle();

    const { data: student, error: studentError } = await supabase
      .from("students")
      .select("id,is_active,must_change_password")
      .eq("profile_id", userData.user.id)
      .maybeSingle();

    if (profileError || studentError || !profile || profile.role !== "student" ||
        !student || !student.is_active || student.must_change_password) {
      await supabase.auth.signOut({ scope: "local" });
      return false;
    }

    setStatus("نشست ذخیره‌شده معتبر است. در حال ورود به پنل…", "success");
    window.location.replace("./student.html");
    return true;
  }

  const restored = await restoreSavedStudentSession();
  if (!restored) {
    if (linkToken) {
      button.disabled = false;
      setStatus(resetMode ? "کد موقت را که از معلم دریافت کردی وارد کن." : "لینک ورود شناسایی شد. رمز عبور خود را وارد کن.");
    } else {
      button.disabled = true;
      setStatus("برای ورود نخستین بار یا پس از بازنشانی رمز، لینک اختصاصی را از معلم دریافت کن.", "error");
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (passwordSetupMode) return;
    if (!linkToken) {
      setStatus(resetMode ? "لینک بازنشانی معتبر نیست؛ از معلم لینک تازه دریافت کن." : "برای ورود اولیه، لینک اختصاصی را از معلم دریافت کن.", "error");
      return;
    }
    const password = passwordInput.value;
    if (!password) return;

    button.disabled = true;
    button.textContent = "در حال بررسی…";
    setStatus("در حال اعتبارسنجی اطلاعات ورود…");

    try {
      const response = await fetch(`${config.SUPABASE_URL}/functions/v1/student-login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": config.SUPABASE_PUBLISHABLE_KEY
        },
        cache: "no-store",
        body: JSON.stringify({ linkToken, password })
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const stage = typeof data?.stage === "string" ? data.stage : "نامشخص";
        if (response.status === 401 && stage === "resolve_login_link") {
          throw new Error("لینک ورود معتبر یا فعال نیست. از معلم لینک تازه بگیرید.");
        }
        if (response.status === 401 && stage === "password_authentication") {
          throw new Error("رمز واردشده صحیح نیست. دوباره بررسی کن.");
        }
        if (response.status === 401 && stage === "session_registration") {
          throw new Error("اعتبار لینک یا نشست ورود تأیید نشد. از معلم لینک تازه بگیرید.");
        }
        if (response.status === 400 || response.status === 401) {
          throw new Error(`ورود رد شد (مرحله: ${stage}). با معلم هماهنگ کنید.`);
        }
        throw new Error(`خطای موقت در سرویس ورود رخ داد (کد ${response.status}، مرحله ${stage}). بعداً دوباره تلاش کنید یا به معلم اطلاع دهید.`);
      }
      if (!data?.session?.access_token || !data?.session?.refresh_token) {
        throw new Error("پاسخ سرویس ورود کامل نیست. با معلم هماهنگ کنید.");
      }

      const { error: sessionError } = await supabase.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token
      });
      if (sessionError) throw new Error("نشست کاربری ایجاد نشد. دوباره تلاش کنید.");

      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error("اعتبارسنجی حساب انجام نشد.");

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("id,full_name,role")
        .eq("id", userData.user.id)
        .maybeSingle();

      if (profileError || !profile || profile.role !== "student") {
        await supabase.auth.signOut();
        throw new Error("این حساب مجوز ورود به پنل دانش‌آموز را ندارد.");
      }

      const { data: student, error: studentError } = await supabase
        .from("students")
        .select("id,is_active,must_change_password")
        .eq("profile_id", userData.user.id)
        .maybeSingle();

      if (studentError || !student || !student.is_active) {
        await supabase.auth.signOut();
        throw new Error("حساب دانش‌آموز فعال نیست. با معلم هماهنگ کنید.");
      }

      if (student.must_change_password) {
        showPasswordSetup(supabase);
        return;
      }
      setStatus("ورود موفق بود. در حال انتقال به پنل…", "success");
      window.location.replace("./student.html");
    } catch (error) {
      await supabase.auth.signOut();
      passwordInput.value = "";
      setStatus(error.message || "ورود انجام نشد. دوباره تلاش کنید.", "error");
      button.disabled = false;
      button.textContent = "تلاش دوباره";
    }
  });
}

function showPasswordSetup(supabase) {
  passwordSetupMode = true;
  form.innerHTML = `
    <h2 class="student-form-title">تعیین رمز عبور جدید</h2>
    <p class="student-help">کد موقتی که از معلم دریافت کردی تأیید شد. حالا رمز شخصی خودت را تعیین کن.</p>
    <label for="new-student-password">رمز اختصاصی جدید</label>
    <input id="new-student-password" type="password" autocomplete="new-password" inputmode="latin" minlength="8" maxlength="64" required placeholder="حداقل ۸ نویسه؛ فقط حروف انگلیسی و عدد">
    <label for="confirm-student-password">تکرار رمز اختصاصی</label>
    <input id="confirm-student-password" type="password" autocomplete="new-password" inputmode="latin" minlength="8" maxlength="64" required placeholder="رمز را دوباره وارد کنید">
    <p class="student-help">رمز باید حداقل ۸ نویسه داشته باشد و فقط از حروف انگلیسی و اعداد تشکیل شود؛ دست‌کم یک حرف و یک عدد لازم است.</p>
    <button id="save-student-password" class="student-primary-button" type="submit">ثبت رمز و ورود</button>
  `;
  setStatus("ورود اولیه انجام شد. اکنون رمز اختصاصی خود را تعیین کنید.");
  const next = document.getElementById("new-student-password");
  const confirm = document.getElementById("confirm-student-password");
  for (const input of [next, confirm]) input.addEventListener("input", () => { input.value = input.value.replace(/[^A-Za-z0-9]/g, ""); });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = next.value;
    if (!/^(?=.*[A-Za-z])(?=.*[0-9])[A-Za-z0-9]{8,64}$/.test(password)) {
      setStatus("رمز باید حداقل ۸ نویسه و شامل حروف انگلیسی و عدد باشد؛ نماد و حروف فارسی پذیرفته نیست.", "error");
      return;
    }
    if (password !== confirm.value) { setStatus("تکرار رمز با رمز جدید یکسان نیست.", "error"); return; }
    const button = document.getElementById("save-student-password");
    button.disabled = true; button.textContent = "در حال ثبت رمز…";
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      const { data: completion, error: completeError } = await supabase.functions.invoke("student-password-setup", {
        body: { action: "complete_setup" }
      });
      if (completeError || !completion?.success) throw completeError || new Error("password_setup_not_completed");
      setStatus("رمز اختصاصی ثبت شد. در حال ورود به پنل…", "success");
      window.location.replace("./student.html");
    } catch (error) {
      console.error("Student password setup failed", error?.code || "unknown");
      setStatus("ثبت رمز کامل نشد. اتصال را بررسی کنید و دوباره تلاش کنید؛ در صورت تداوم خطا با معلم هماهنگ کنید.", "error");
      button.disabled = false; button.textContent = "تلاش دوباره";
    }
  });
}
