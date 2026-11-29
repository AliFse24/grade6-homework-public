import { createClient } from "https://esm.sh/@supabase/supabase-js@2.95.0";

const config = window.APP_CONFIG || {};
const configured = Boolean(config.SUPABASE_URL && config.SUPABASE_PUBLISHABLE_KEY);
const form = document.getElementById("student-login-form");
const passwordInput = document.getElementById("student-password");
const button = document.getElementById("student-login-button");
const status = document.getElementById("student-login-status");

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
} else if (!linkToken) {
  button.disabled = true;
  setStatus("لینک اختصاصی معتبر نیست یا کد ورود آن وجود ندارد. لینک اصلی را دوباره باز کنید.", "error");
} else {
  const supabase = createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      storageKey: "grade6-student-portal-auth",
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false
    }
  });

  setStatus("لینک ورود شناسایی شد. رمز عبور خود را وارد کنید.");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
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
          throw new Error("رمز عبور این حساب در Supabase Auth تأیید نشد. رمز فعلی حساب را بررسی کنید.");
        }
        if (response.status === 401 && stage === "consume_login_link") {
          throw new Error("رمز عبور تأیید شد، اما ثبت نهایی لینک انجام نشد. لینک تازه لازم است.");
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
        .select("id,is_active")
        .eq("profile_id", userData.user.id)
        .maybeSingle();

      if (studentError || !student || !student.is_active) {
        await supabase.auth.signOut();
        throw new Error("حساب دانش‌آموز فعال نیست. با معلم هماهنگ کنید.");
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