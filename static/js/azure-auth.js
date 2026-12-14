(function () {
    const statusEl = document.getElementById("azure-auth-status");
    const startupStatusEl = document.getElementById("startup-auth-status");
    const accountInfoEl = document.getElementById("azure-account-info");
    const tokenClaimsEl = document.getElementById("azure-token-claims");
    const meResponseEl = document.getElementById("azure-me-response");
    const loginBtn = document.getElementById("azure-login-btn");
    const refreshBtn = document.getElementById("azure-refresh-token-btn");
    const logoutBtn = document.getElementById("azure-logout-btn");
    const sidebarLogoutLink = document.getElementById("sidebar-logout-link");
    const sidebarManageUsersLink = document.getElementById("sidebar-manage-users-link");
    const logViewerLink = document.getElementById("log-viewer-link");
    const startupLoginBtn = document.getElementById("startup-login-btn");
    const startupForgotPasswordBtn = document.getElementById("startup-forgot-password-btn");
    const authGateOverlay = document.getElementById("auth-gate-overlay");
    const sidebarUserEmailEl = document.getElementById("sidebar-user-email");
    const usersNavLoadingOverlayEl = document.getElementById("users-nav-loading-overlay");

    const TOKEN_KEY = "nutrifaq_admin_bearer_token";
    const USER_PROFILE_KEY = "nutrifaq_user_profile";
    const USER_ASSIGNMENTS_KEY = "nutrifaq_user_assignments";

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function tr(key, fallback, params) {
        let template = fallback;
        try {
            const translator = window.ConfigModule && typeof window.ConfigModule.t === "function"
                ? window.ConfigModule.t
                : null;
            if (translator) {
                const translated = translator(key);
                if (translated && translated !== key) {
                    template = translated;
                }
            }
        } catch (_) {
            template = fallback;
        }

        if (!params || typeof template !== "string") {
            return template;
        }

        return Object.keys(params).reduce((acc, name) => {
            return acc.replaceAll(`{${name}}`, String(params[name]));
        }, template);
    }

    async function ensureMsalLoaded() {
        if (window.msal && window.msal.PublicClientApplication) {
            return;
        }

        const candidates = [
            "https://cdn.jsdelivr.net/npm/@azure/msal-browser@2.38.4/lib/msal-browser.min.js",
            "https://unpkg.com/@azure/msal-browser@2.38.4/lib/msal-browser.min.js"
        ];

        for (const src of candidates) {
            try {
                await loadScript(src);
                if (window.msal && window.msal.PublicClientApplication) {
                    return;
                }
            } catch (_) {
                // Continue with next source.
            }
        }

        throw new Error(tr("azureAuth.msalUnavailable", "MSAL unavailable: unable to load authentication library."));
    }

    // Purpose: Fetches and prepares data needed by the UI flow that calls this function.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function loadScript(src) {
        return new Promise((resolve, reject) => {
            if (window.msal && window.msal.PublicClientApplication) {
                resolve();
                return;
            }

            // Remove stale script tags to avoid hanging on already-settled elements.
            document.querySelectorAll("script[src]").forEach((existing) => {
                if (existing.src === src) {
                    existing.remove();
                }
            });

            const timeoutMs = 8000;
            const script = document.createElement("script");
            script.src = src;
            script.async = true;
            script.crossOrigin = "anonymous";

            const timer = setTimeout(() => {
                reject(new Error(`Timeout loading ${src}`));
            }, timeoutMs);

            script.onload = () => {
                clearTimeout(timer);
                if (window.msal && window.msal.PublicClientApplication) {
                    resolve();
                    return;
                }
                reject(new Error(`Loaded ${src} but MSAL not available`));
            };
            script.onerror = () => {
                clearTimeout(timer);
                reject(new Error(`Failed to load ${src}`));
            };

            document.head.appendChild(script);
        });
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function hasAuthUi() {
        return Boolean(
            document.getElementById("azure-auth-panel") ||
            authGateOverlay ||
            sidebarLogoutLink ||
            sidebarUserEmailEl ||
            logoutBtn
        );
    }

    function showUsersNavLoadingOverlay() {
        if (!usersNavLoadingOverlayEl) {
            return;
        }
        usersNavLoadingOverlayEl.hidden = false;
    }

    // Purpose: Updates UI or local state so downstream interactions stay consistent.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function setStatus(message, isError) {
        if (!statusEl) {
            if (startupStatusEl) {
                startupStatusEl.textContent = message;
                startupStatusEl.classList.toggle("error", Boolean(isError));
            }
            return;
        }
        statusEl.textContent = message;
        statusEl.classList.toggle("error", Boolean(isError));
        if (startupStatusEl) {
            startupStatusEl.textContent = message;
            startupStatusEl.classList.toggle("error", Boolean(isError));
        }
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function showLoginGate() {
        if (authGateOverlay) {
            authGateOverlay.style.display = "flex";
        }
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function hideLoginGate() {
        if (authGateOverlay) {
            authGateOverlay.style.display = "none";
        }
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function prettyPrint(el, obj) {
        if (!el) {
            return;
        }
        el.textContent = typeof obj === "string" ? obj : JSON.stringify(obj, null, 2);
    }

    // Purpose: Updates UI or local state so downstream interactions stay consistent.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function setSidebarUserEmail(email) {
        if (!sidebarUserEmailEl) {
            return;
        }
        const safeEmail = typeof email === "string" ? email.trim() : "";
        const profileEmail = getEmailFromStoredProfile();
        const tokenEmail = getEmailFromStoredToken();
        const displayEmail = safeEmail || profileEmail || tokenEmail || "";
        sidebarUserEmailEl.textContent = displayEmail;
        sidebarUserEmailEl.title = displayEmail;
    }

    function setAdminLinksVisibility(role, token = "") {
        if (token && token !== localStorage.getItem(TOKEN_KEY)) {
            return;
        }
        const isAdmin = String(role || "").trim().toLowerCase() === "admin";
        if (sidebarManageUsersLink) {
            sidebarManageUsersLink.hidden = !isAdmin;
        }
        if (logViewerLink) {
            logViewerLink.hidden = !isAdmin;
        }
        window.dispatchEvent(new CustomEvent("nutrifaq:user-role-updated", {
            detail: { role: String(role || "").trim().toLowerCase(), token }
        }));
    }

    // Purpose: Fetches and prepares data needed by the UI flow that calls this function.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function getEmailFromStoredProfile() {
        try {
            const raw = localStorage.getItem(USER_PROFILE_KEY) || "";
            if (!raw) {
                return "";
            }
            const profile = JSON.parse(raw);
            const candidates = [
                profile && profile.username,
                profile && profile.email,
                profile && profile.display_name,
            ];
            for (const value of candidates) {
                const text = typeof value === "string" ? value.trim() : "";
                if (text) {
                    return text;
                }
            }
        } catch (_) {
            // Ignore profile parsing errors and fallback to other sources.
        }
        return "";
    }

    // Purpose: Fetches and prepares data needed by the UI flow that calls this function.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function getEmailFromStoredToken() {
        try {
            const token = localStorage.getItem(TOKEN_KEY) || "";
            if (!token) {
                return "";
            }

            const claims = decodeJwt(token) || {};
            const candidates = [
                claims.preferred_username,
                claims.upn,
                claims.email,
                claims.unique_name
            ];

            for (const value of candidates) {
                const text = typeof value === "string" ? value.trim() : "";
                if (text) {
                    return text;
                }
            }
        } catch (_) {
            // Ignore token parsing errors and fallback to default label.
        }

        return "";
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function decodeJwt(token) {
        try {
            const parts = token.split(".");
            if (parts.length < 2) {
                return null;
            }
            const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
            const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
            return JSON.parse(atob(padded));
        } catch (error) {
            return null;
        }
    }

    // Purpose: Fetches and prepares data needed by the UI flow that calls this function.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function getAuthority() {
        const tenant = (window.ENTRA_TENANT_ID || "").trim();
        if (!tenant) {
            throw new Error(tr("azureAuth.missingTenantFrontend", "Missing ENTRA_TENANT_ID in frontend configuration."));
        }
        return `https://login.microsoftonline.com/${tenant}`;
    }

    // Purpose: Fetches and prepares data needed by the UI flow that calls this function.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function getClientId() {
        const clientId = (window.ENTRA_CLIENT_ID || "").trim();
        if (!clientId) {
            throw new Error(tr("azureAuth.missingClientIdFrontend", "Missing ENTRA_CLIENT_ID in frontend configuration."));
        }
        return clientId;
    }

    // Purpose: Fetches and prepares data needed by the UI flow that calls this function.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function getAudience() {
        const configured = (window.ENTRA_AUDIENCE || "").trim();
        if (configured) {
            return configured;
        }
        return `api://${getClientId()}`;
    }

    // Purpose: Fetches and prepares data needed by the UI flow that calls this function.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function getRedirectUri() {
        const configured = (window.ENTRA_REDIRECT_URI || "").trim();
        if (configured) {
            return configured;
        }
        return `${window.location.origin}/`;
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function redirectToLogin() {
        const loginPath = "/";
        if (window.location.pathname !== loginPath) {
            window.location.assign(loginPath);
        }
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function buildApiScopeCandidates() {
        const configuredScope = (window.ENTRA_TOKEN_SCOPE || "").trim();
        const audience = getAudience();
        const candidates = [
            configuredScope,
            `${audience}/access_as_user`,
            `${audience}/.default`
        ].filter(Boolean);
        return Array.from(new Set(candidates));
    }

    // Purpose: Fetches and prepares data needed by the UI flow that calls this function.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function getLoginScopes() {
        // For interactive sign-in, never include .default with resource-specific scopes.
        const configuredScope = (window.ENTRA_TOKEN_SCOPE || "").trim();
        const audience = getAudience();
        const delegatedScope = configuredScope && !configuredScope.endsWith("/.default")
            ? configuredScope
            : `${audience}/access_as_user`;
        return ["openid", "profile", "email", delegatedScope];
    }

    // Purpose: Fetches and prepares data needed by the UI flow that calls this function.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function getPasswordResetUrl() {
        const domain = (window.ENTRA_UPN_DOMAIN || "").trim();
        if (domain) {
            return `https://passwordreset.microsoftonline.com/?whr=${encodeURIComponent(domain)}`;
        }
        return "https://passwordreset.microsoftonline.com/";
    }

    // Purpose: Fetches and prepares data needed by the UI flow that calls this function.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function getMsalInstance() {
        if (!window.msal || !window.msal.PublicClientApplication) {
            throw new Error(tr("azureAuth.msalLibraryNotFound", "MSAL library not found."));
        }

        return new window.msal.PublicClientApplication({
            auth: {
                clientId: getClientId(),
                authority: getAuthority(),
                redirectUri: getRedirectUri()
            },
            cache: {
                cacheLocation: "localStorage",
                storeAuthStateInCookie: false
            }
        });
    }

    // Purpose: Detect popup context to avoid nested popup interactions in MSAL.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function isPopupContext() {
        try {
            return window.opener && window.opener !== window;
        } catch (_) {
            return false;
        }
    }

    // Purpose: Centralize MSAL interactive flow selection (popup vs redirect).
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    async function interactiveTokenAcquire(msalApp, req) {
        if (isPopupContext()) {
            await msalApp.acquireTokenRedirect(req);
            return null;
        }

        try {
            return await msalApp.acquireTokenPopup(req);
        } catch (popupErr) {
            const errorCode = (popupErr && (popupErr.errorCode || popupErr.code) || "").toString();
            if (errorCode === "block_nested_popups") {
                await msalApp.acquireTokenRedirect(req);
                return null;
            }
            throw popupErr;
        }
    }

    async function acquireToken(msalApp, account) {
        const scopeCandidates = buildApiScopeCandidates();
        let lastError = null;

        for (const scope of scopeCandidates) {
            const req = { account, scopes: [scope] };
            try {
                return await msalApp.acquireTokenSilent(req);
            } catch (silentErr) {
                try {
                    const interactive = await interactiveTokenAcquire(msalApp, req);
                    if (!interactive) {
                        return null;
                    }
                    return interactive;
                } catch (popupErr) {
                    lastError = popupErr;
                }
            }
        }

        if (lastError) {
            throw lastError;
        }
        throw new Error(tr("azureAuth.tokenScopesFailed", "Unable to acquire a token with configured scopes."));
    }

    async function fetchMe(token) {
        const backendUrl = window.BACKEND_URL || "";
        const response = await fetch(`${backendUrl}/api/users/me`, {
            headers: {
                Authorization: `Bearer ${token}`
            }
        });

        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(payload.detail || payload.message || response.statusText);
        }
        return payload;
    }

    async function fetchUsers(token) {
        const backendUrl = window.BACKEND_URL || "";
        const response = await fetch(`${backendUrl}/api/users`, {
            headers: {
                Authorization: `Bearer ${token}`
            }
        });

        const payload = await response.json().catch(() => ({}));
        if (response.status === 403) {
            return { status: "forbidden", detail: tr("azureAuth.usersAdminOnly", "Users endpoint is restricted to admins.") };
        }
        if (!response.ok) {
            throw new Error(payload.detail || payload.message || response.statusText);
        }
        return payload;
    }

    async function hydrateSidebarUserFromApi() {
        const token = localStorage.getItem(TOKEN_KEY) || "";
        if (!token) {
            return;
        }
        try {
            const me = await fetchMe(token);
            if (token !== localStorage.getItem(TOKEN_KEY)) {
                return;
            }
            localStorage.setItem(USER_PROFILE_KEY, JSON.stringify(me));
            const bestEmail = (me && (me.username || me.email || me.display_name)) || "";
            setSidebarUserEmail(bestEmail);
            setAdminLinksVisibility(me && me.role, token);
        } catch (_) {
            // Ignore hydration failures and keep token/profile fallback.
        }
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function pushAdminToken(token) {
        localStorage.setItem(TOKEN_KEY, token);
        window.dispatchEvent(new CustomEvent("nutrifaq:admin-token-updated", { detail: { token } }));
    }

    async function resetQuestionLog(token) {
        const backendUrl = window.BACKEND_URL || "";
        const response = await fetch(`${backendUrl}/api/reset_question_log`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
            },
        });

        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(payload.detail || payload.message || response.statusText || tr("azureAuth.unableResetLog", "Unable to reset the log."));
        }
        return payload;
    }

    async function loginAndExtract(msalApp) {
        setStatus(tr("azureAuth.statusConnecting", "Signing in with Azure..."), false);

        if (isPopupContext()) {
            await msalApp.loginRedirect({ scopes: getLoginScopes() });
            return;
        }

        let loginResponse;
        try {
            loginResponse = await msalApp.loginPopup({ scopes: getLoginScopes() });
        } catch (popupErr) {
            const errorCode = (popupErr && (popupErr.errorCode || popupErr.code) || "").toString();
            if (errorCode === "block_nested_popups") {
                await msalApp.loginRedirect({ scopes: getLoginScopes() });
                return;
            }
            throw popupErr;
        }

        const account = loginResponse.account;
        if (!account) {
            throw new Error(tr("azureAuth.noAccountAfterLogin", "No account returned after sign-in."));
        }

        msalApp.setActiveAccount(account);
        const tokenResponse = await acquireToken(msalApp, account);
        if (!tokenResponse) {
            setStatus(tr("azureAuth.statusRedirecting", "Authentication redirect in progress..."), false);
            return;
        }
        const accessToken = tokenResponse.accessToken;
        const claims = decodeJwt(accessToken) || tokenResponse.idTokenClaims || {};

        pushAdminToken(accessToken);
        prettyPrint(accountInfoEl, {
            username: account.username,
            name: account.name,
            tenantId: account.tenantId,
            homeAccountId: account.homeAccountId
        });
        setSidebarUserEmail(account.username || account.name || "");
        prettyPrint(tokenClaimsEl, claims);

        try {
            const me = await fetchMe(accessToken);
            setAdminLinksVisibility(me && me.role, accessToken);
            const usersData = (me && String(me.role || "").toLowerCase() === "admin")
                ? await fetchUsers(accessToken).catch((error) => ({ error: error.message }))
                : { status: "skipped", detail: tr("azureAuth.usersAdminOnly", "Users endpoint is restricted to admins.") };
            prettyPrint(meResponseEl, { me, users: usersData });
        } catch (apiError) {
            setAdminLinksVisibility("", accessToken);
            prettyPrint(meResponseEl, { error: apiError.message });
        }

        setStatus(tr("azureAuth.statusConnected", "Connected. Token extracted and injected into the Download section."), false);
        hideLoginGate();
    }

    async function refreshToken(msalApp) {
        const account = msalApp.getActiveAccount() || msalApp.getAllAccounts()[0];
        if (!account) {
            throw new Error(tr("azureAuth.noActiveAccount", "No active account. Please sign in first."));
        }

        msalApp.setActiveAccount(account);
        setStatus(tr("azureAuth.statusRefreshing", "Refreshing token..."), false);

        const tokenResponse = await acquireToken(msalApp, account);
        if (!tokenResponse) {
            setStatus(tr("azureAuth.statusRedirecting", "Authentication redirect in progress..."), false);
            return;
        }
        const accessToken = tokenResponse.accessToken;
        const claims = decodeJwt(accessToken) || tokenResponse.idTokenClaims || {};

        pushAdminToken(accessToken);
        setSidebarUserEmail(account.username || account.name || "");
        prettyPrint(tokenClaimsEl, claims);

        try {
            const me = await fetchMe(accessToken);
            setAdminLinksVisibility(me && me.role, accessToken);
            const usersData = (me && String(me.role || "").toLowerCase() === "admin")
                ? await fetchUsers(accessToken).catch((error) => ({ error: error.message }))
                : { status: "skipped", detail: tr("azureAuth.usersAdminOnly", "Users endpoint is restricted to admins.") };
            prettyPrint(meResponseEl, { me, users: usersData });
        } catch (apiError) {
            setAdminLinksVisibility("", accessToken);
            prettyPrint(meResponseEl, { error: apiError.message });
        }

        setStatus(tr("azureAuth.statusRefreshed", "Token refreshed and information updated."), false);
    }

    async function logout() {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_PROFILE_KEY);
        localStorage.removeItem(USER_ASSIGNMENTS_KEY);
        window.dispatchEvent(new CustomEvent("nutrifaq:admin-token-updated", { detail: { token: "" } }));

        prettyPrint(accountInfoEl, "-");
        prettyPrint(tokenClaimsEl, "-");
        prettyPrint(meResponseEl, "-");
        setSidebarUserEmail("");
        setAdminLinksVisibility("");

        setStatus(tr("azureAuth.statusDisconnected", "Signed out."), false);
        redirectToLogin();
    }

    async function init() {
        if (!hasAuthUi()) {
            return;
        }

        // Always hydrate the sidebar from local token claims when available.
        setSidebarUserEmail("");
        setAdminLinksVisibility("");
        await hydrateSidebarUserFromApi();

        let msalApp;
        try {
            await ensureMsalLoaded();
            msalApp = getMsalInstance();
            if (typeof msalApp.initialize === "function") {
                await msalApp.initialize();
            }

            if (typeof msalApp.handleRedirectPromise === "function") {
                const redirectResult = await msalApp.handleRedirectPromise();
                if (redirectResult && redirectResult.account) {
                    msalApp.setActiveAccount(redirectResult.account);
                }
            }

            const existingAccount = msalApp.getActiveAccount() || msalApp.getAllAccounts()[0];
            if (existingAccount) {
                msalApp.setActiveAccount(existingAccount);
                prettyPrint(accountInfoEl, {
                    username: existingAccount.username,
                    name: existingAccount.name,
                    tenantId: existingAccount.tenantId,
                    homeAccountId: existingAccount.homeAccountId
                });
                setSidebarUserEmail(existingAccount.username || existingAccount.name || "");
                setStatus(tr("azureAuth.statusAccountDetectedRefresh", "Account detected. Click Refresh token."), false);
                hideLoginGate();
            } else {
                setStatus(tr("azureAuth.statusNoActiveAccount", "No active Azure session detected."), false);
            }
        } catch (error) {
            // Keep sidebar token/logout behavior available even when MSAL bootstrap fails.
            setStatus(tr("azureAuth.statusInitError", "Azure auth initialization error: {error}", { error: error.message }), true);
        }

        if (loginBtn) {
            loginBtn.addEventListener("click", async () => {
                try {
                    await loginAndExtract(msalApp);
                } catch (error) {
                    setStatus(tr("azureAuth.statusLoginFailed", "Sign-in failed: {error}", { error: error.message }), true);
                }
            });
        }

        if (refreshBtn) {
            refreshBtn.addEventListener("click", async () => {
                try {
                    await refreshToken(msalApp);
                } catch (error) {
                    setStatus(tr("azureAuth.statusRefreshFailed", "Refresh failed: {error}", { error: error.message }), true);
                }
            });
        }

        if (logoutBtn) {
            logoutBtn.addEventListener("click", async () => {
                try {
                    await logout();
                } catch (error) {
                    setStatus(tr("azureAuth.statusLogoutFailed", "Sign-out failed: {error}", { error: error.message }), true);
                }
            });
        }

        if (sidebarLogoutLink) {
            sidebarLogoutLink.addEventListener("click", async (event) => {
                event.preventDefault();
                try {
                    await logout();
                } catch (error) {
                    setStatus(tr("azureAuth.statusLogoutFailed", "Sign-out failed: {error}", { error: error.message }), true);
                }
            });
        }

        if (sidebarManageUsersLink) {
            sidebarManageUsersLink.addEventListener("click", (event) => {
                event.preventDefault();
                const token = String(localStorage.getItem(TOKEN_KEY) || "").trim();
                if (!token) {
                    window.alert("Not authenticated. Please log in.");
                    return;
                }
                showUsersNavLoadingOverlay();
                window.location.assign(`/users.html?token=${encodeURIComponent(token)}`);
            });
        }

        if (logViewerLink) {
            logViewerLink.addEventListener("click", (event) => {
                event.preventDefault();
                const token = String(localStorage.getItem(TOKEN_KEY) || "").trim();
                if (!token) {
                    window.alert("Not authenticated. Please log in.");
                    return;
                }
                const configuredBackendUrl = String(window.BACKEND_URL || "").trim().replace(/\/$/, "");
                let backendHost = "";
                try {
                    backendHost = new URL(configuredBackendUrl).hostname.toLowerCase();
                } catch (_) {
                    backendHost = "";
                }
                const currentHost = String(window.location.hostname || "").toLowerCase();
                const configuredIsLocalhost = backendHost === "localhost" || backendHost === "127.0.0.1";
                const currentIsLocalhost = currentHost === "localhost" || currentHost === "127.0.0.1";
                const baseUrl = configuredBackendUrl && (!configuredIsLocalhost || currentIsLocalhost)
                    ? configuredBackendUrl
                    : window.location.origin;
                const target = `${baseUrl}/log_report?token=${encodeURIComponent(token)}`;
                window.location.assign(target);
            });
        }

        if (startupLoginBtn) {
            startupLoginBtn.addEventListener("click", async () => {
                try {
                    await loginAndExtract(msalApp);
                } catch (error) {
                    setStatus(tr("azureAuth.statusLoginFailed", "Sign-in failed: {error}", { error: error.message }), true);
                }
            });
        }

        if (startupForgotPasswordBtn) {
            startupForgotPasswordBtn.addEventListener("click", () => {
                window.open(getPasswordResetUrl(), "_blank", "noopener,noreferrer");
            });
        }

        if (msalApp && msalApp.getActiveAccount()) {
            try {
                await refreshToken(msalApp);
            } catch (error) {
                setStatus(tr("azureAuth.statusAutoRefreshFailed", "Automatic refresh failed: {error}", { error: error.message }), true);
                redirectToLogin();
            }
        }
    }

    document.addEventListener("DOMContentLoaded", init);
})();
