import { createClient } from "https://esm.sh/@supabase/supabase-js@2.95.0";

const config = window.APP_CONFIG || {};
const root = document.getElementById("app");
const form = document.getElementById("recovery-form");
const fields = document.getElementById("recovery-fields");
const message = document.getElementById("recovery-message");
const configured = Boolean(config.SUPABASE_URL && config.SUPABASE_PUBLISHABLE_KEY);

function show(text, ok = false) {
  message.textContent = text;
  message.className = ok ? "message ok" : "message";
}

if (!configured) {
  show("تنظیمات اتصال سامانه کامل نیست.");
} else {
  const supabase = createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  let recoverySessionReady = false;
  const enableForm = () => {
    if (recoverySessionReady) return;
    recoverySessionReady = true;
    fields.hidden = false;
    show("پیوند بازیابی معتبر است. رمز جدیدی با حداقل ۱۲ نویسه انتخاب کنید.");
  };

  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY" && session) enableForm();
  });

  supabase.auth.getSession().then(({ data, error }) => {
    if (error) return show("بررسی نشست بازیابی ناموفق بود. پیوند را دوباره از ایمیل باز کنید.");
    const recoveryType = new URLSearchParams(window.location.hash.slice(1)).get("type");
    if (data.session && recoveryType === "recovery") enableForm();
    else if (!recoverySessionReady) show("پیوند بازیابی معتبر در این صفحه پیدا نشد. از صفحه ورود، درخواست بازیابی تازه ارسال کنید.");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!recoverySessionReady) return;
    const password = document.getElementById("new-password").value;
    const confirmation = document.getElementById("confirm-password").value;
    if (password.length < 12) return show("رمز جدید باید حداقل ۱۲ نویسه داشته باشد.");
    if (password !== confirmation) return show("تکرار رمز با رمز جدید یکسان نیست.");
    const button = document.getElementById("save-password");
    button.disabled = true;
    button.textContent = "در حال ثبت…";
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      await supabase.auth.signOut({ scope: "local" });
      show("رمز عبور با موفقیت تغییر کرد. اکنون می‌توانید با رمز جدید وارد پنل معلم شوید.", true);
      fields.hidden = true;
      window.history.replaceState(null, "", window.location.pathname);
    } catch (error) {
      console.error("Teacher password update failed", error?.code || "unknown");
      show("تغییر رمز انجام نشد. پیوند ممکن است منقضی شده باشد؛ درخواست بازیابی تازه ارسال کنید.");
      button.disabled = false;
      button.textContent = "تلاش دوباره";
    }
  });
}