document.addEventListener("DOMContentLoaded", () => {
    const cookieName = "electromart_cookie_consent";
    const hasConsent = document.cookie.split("; ").some(row => row.startsWith(`${cookieName}=`));

    if (hasConsent) return;

    const isDashboard = window.location.pathname.includes("/dashboard");
    const banner = document.createElement("div");
    banner.id = "cookieBanner";
    banner.style.cssText = `
        position: fixed;
        bottom: ${isDashboard ? "72px" : "16px"};
        left: 16px;
        right: 16px;
        max-width: 520px;
        margin: 0 auto;
        background: #1f2937;
        color: #ffffff;
        padding: 14px 16px;
        border-radius: 10px;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
        z-index: 9999;
        font-size: 13px;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
    `;

    banner.innerHTML = `
        <span>🍪 ElectroMart uses cookies to keep you signed in and save your cart preferences.</span>
        <div style="display:flex; gap:8px; flex-shrink:0;">
            <button type="button" id="declineCookiesBtn" style="background:transparent; color:#d1d5db; border:1px solid #4b5563; padding:7px 11px; border-radius:6px; font-weight:600; cursor:pointer;">
                Essential Only
            </button>
            <button type="button" id="acceptCookiesBtn" style="background:#f68b1e; color:#ffffff; border:none; padding:7px 14px; border-radius:6px; font-weight:700; cursor:pointer;">
                Accept
            </button>
        </div>
    `;

    document.body.appendChild(banner);

    function setConsentCookie(value) {
        const maxAge = 30 * 24 * 60 * 60; // 30 days
        document.cookie = `${cookieName}=${value}; path=/; max-age=${maxAge}; SameSite=Lax`;
        banner.remove();
    }

    document.getElementById("acceptCookiesBtn").addEventListener("click", () => setConsentCookie("accepted"));
    document.getElementById("declineCookiesBtn").addEventListener("click", () => setConsentCookie("essential"));
});
