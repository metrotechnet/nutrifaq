const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "static", "js", "download-manager.js"), "utf8");
const authSource = fs.readFileSync(path.join(__dirname, "..", "static", "js", "azure-auth.js"), "utf8");

function createApp({ storedRole = "", status = 200, closeStream = false, serverRole = "" } = {}) {
    const listeners = new Map();
    const documentListeners = new Map();
    const storage = new Map([
        ["nutrifaq_admin_bearer_token", "token-1"],
        ["nutrifaq_user_profile", JSON.stringify({ role: storedRole })],
    ]);
    const calls = [];
    const timers = new Map();
    const errors = [];
    let timerId = 0;
    const localStorage = {
        getItem: (key) => storage.get(key) || null,
        setItem: (key, value) => storage.set(key, value),
        removeItem: (key) => storage.delete(key),
    };
    const window = {
        location: { hash: "" },
        addEventListener: (name, callback) => listeners.set(name, callback),
        dispatchEvent: (event) => {
            const callback = listeners.get(event.type);
            if (callback) callback(event);
        },
        msal: { PublicClientApplication: class {
            constructor() { throw new Error("MSAL unavailable in test"); }
        } },
        setTimeout: (callback) => {
            const id = ++timerId;
            timers.set(id, () => {
                timers.delete(id);
                callback();
            });
            return id;
        },
        clearTimeout: (id) => timers.delete(id),
    };
    const document = {
        getElementById: (id) => id === "sidebar-user-email" ? {} : null,
        querySelector: () => null,
        addEventListener: (name, callback) => documentListeners.set(name, callback),
    };
    const fetch = async (url, options) => {
        calls.push({ url, options });
        if (url.endsWith("/api/users/me")) {
            return { ok: true, json: async () => ({ role: serverRole }) };
        }
        if (url.endsWith("/api/workflow/events")) {
            return {
                status,
                ok: status === 200,
                body: {
                    getReader: () => ({
                        read: () => closeStream
                            ? Promise.resolve({ done: true })
                            : new Promise((resolve) => {
                                options.signal.addEventListener("abort", () => resolve({ done: true }));
                            }),
                    }),
                },
            };
        }
        return { ok: true, json: async () => ({}) };
    };
    const context = {
        window, document, localStorage, fetch, AbortController, TextDecoder, URLSearchParams,
        console: { error: (...args) => errors.push(args) },
        CustomEvent: class {
            constructor(type, options) { this.type = type; this.detail = options.detail; }
        },
    };
    vm.runInNewContext(source, context);
    documentListeners.get("DOMContentLoaded")();
    vm.runInNewContext(authSource, context);
    return {
        calls, errors, timers, storage,
        emit: (name, detail) => listeners.get(name)({ detail }),
        role: (role, token = "token-1") => listeners.get("nutrifaq:user-role-updated")({ detail: { role, token } }),
        hydrate: () => documentListeners.get("DOMContentLoaded")(),
    };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));
const workflowCalls = (app) => app.calls.filter((call) => call.url.endsWith("/api/workflow/events"));

function createLogsTabApp() {
    const requests = [];
    const makeTab = () => {
        const tab = {
            dataset: {}, disabled: false, classList: { toggle() {} },
            setAttribute: (name, value) => { tab[name] = value; },
            addEventListener: (name, callback) => { tab.click = callback; },
        };
        return tab;
    };
    const questions = makeTab();
    const publications = makeTab();
    const refreshButton = makeTab();
    const overlay = { hidden: true };
    const list = { innerHTML: "" };
    const section = {
        querySelector: (selector) => ({
            "#publish-logs-tab-questions": questions,
            "#publish-logs-tab-publish": publications,
        })[selector] || null,
    };
    const window = {};
    vm.runInNewContext(source.replace(
        'document.addEventListener("DOMContentLoaded", init);',
        "bindPublishLogsTabButtons(); bindPublishRefreshButton(); window.loadFiles = loadFiles;"
    ), {
        window,
        document: {
            getElementById: (id) => ({
                "publish-section": section,
                "publish-logs-list": list,
                "publish-refresh-logs": refreshButton,
                "indexing-action-loading-overlay": overlay,
            })[id] || null,
        },
        localStorage: { getItem: () => "token-1" },
        URLSearchParams,
        fetch: (url) => new Promise((resolve) => {
            requests.push({
                url,
                finish: (ok) => resolve({
                    ok,
                    json: async () => ok ? [] : { detail: "Loading failed" },
                }),
            });
        }),
    });
    return {
        questions, publications, refreshButton, overlay, list, requests,
        refresh: () => refreshButton.click(), loadFiles: window.loadFiles,
    };
}

for (const success of [true, false]) {
    test(`both log tabs are locked during loading and recover after ${success ? "success" : "failure"}`, async () => {
        const app = createLogsTabApp();
        const initialLoad = app.refresh();
        assert.equal(app.overlay.hidden, false);
        assert.equal(app.requests[0].url, "/api/publish/log");
        assert.equal(app.questions.disabled, true);
        assert.equal(app.publications.disabled, true);
        assert.equal(app.refreshButton.disabled, true);
        assert.equal(app.refreshButton["aria-disabled"], "true");
        await app.questions.click();
        await app.refresh();
        assert.equal(app.requests.length, 1);
        assert.equal(app.publications["aria-selected"], "true");
        app.requests[0].finish(success);
        await initialLoad;
        assert.equal(app.overlay.hidden, true);
        assert.equal(app.questions.disabled, false);
        assert.equal(app.publications.disabled, false);
        assert.equal(app.refreshButton.disabled, false);

        const questionsLoad = app.questions.click();
        assert.equal(app.overlay.hidden, false);
        assert.equal(app.requests[1].url, "/api/download_log");
        assert.equal(app.questions["aria-disabled"], "true");
        assert.equal(app.publications["aria-disabled"], "true");
        assert.equal(app.refreshButton.disabled, true);
        await app.publications.click();
        assert.equal(app.requests.length, 2);
        assert.equal(app.questions["aria-selected"], "true");
        app.requests[1].finish(success);
        await questionsLoad;
        assert.equal(app.overlay.hidden, true);
        assert.equal(app.questions.disabled, false);
        assert.equal(app.publications.disabled, false);
        assert.equal(app.refreshButton.disabled, false);
        if (!success) assert.match(app.list.innerHTML, /Loading failed/);
    });

    test(`full-page spinner waits for overlapping file and history loads after ${success ? "success" : "failure"}`, async () => {
        const app = createLogsTabApp();
        const filesLoad = app.loadFiles();
        assert.match(app.requests[0].url, /\/api\/blob\/files\?/);
        assert.equal(app.overlay.hidden, false);
        const historyLoad = app.refresh();
        app.requests[0].finish(success);
        await filesLoad;
        assert.equal(app.overlay.hidden, false);
        app.requests[1].finish(success);
        await historyLoad;
        assert.equal(app.overlay.hidden, true);
    });
}

function createJsonExportApp(payload, responseStatus = 200) {
    let onClick;
    let generatedBlob;
    const calls = [];
    const downloads = [];
    const revoked = [];
    const button = {
        dataset: {},
        disabled: false,
        setAttribute: (name, value) => { button[name] = value; },
        addEventListener: (name, callback) => { onClick = callback; },
    };
    const status = {
        textContent: "",
        classList: { toggle: (name, value) => { status.isError = value; } },
    };
    const document = {
        getElementById: (id) => ({
            "publish-export-json-logs": button,
            "publish-status": status,
        })[id] || null,
        body: { appendChild: () => {} },
        createElement: () => ({
            click() { downloads.push({ filename: this.download, blob: generatedBlob }); },
            remove() {},
        }),
    };
    const window = {};
    vm.runInNewContext(source.replace(
        'document.addEventListener("DOMContentLoaded", init);',
        `activePublishLogsTab = LOGS_TAB_QUESTIONS;
        updateLogsActionsVisibility();
        bindPublishExportButton();
        window.setLogTab = (tab) => { activePublishLogsTab = tab; updateLogsActionsVisibility(); };`
    ), {
        window, document, Blob,
        localStorage: { getItem: () => "token-1" },
        fetch: async (url, options) => {
            calls.push({ url, options });
            return { ok: responseStatus === 200, json: async () => payload };
        },
        URL: {
            createObjectURL: (blob) => { generatedBlob = blob; return "blob:export"; },
            revokeObjectURL: (url) => revoked.push(url),
        },
    });
    return { run: () => onClick(), setTab: window.setLogTab, button, status, calls, downloads, revoked };
}

test("JSON export stays disabled on publications even when a pending export finishes", async () => {
    let resolve;
    const app = createJsonExportApp(new Promise((done) => { resolve = done; }));
    app.setTab("publish");
    assert.equal(app.button.disabled, true);
    assert.equal(app.button["aria-disabled"], "true");
    await app.run();
    assert.equal(app.calls.length, 0);
    app.setTab("questions");
    assert.equal(app.button.disabled, false);
    const exporting = app.run();
    assert.equal(app.button.disabled, true);
    app.setTab("publish");
    app.setTab("questions");
    assert.equal(app.button.disabled, true);
    app.setTab("publish");
    resolve([]);
    await exporting;
    assert.equal(app.button.disabled, true);
    app.setTab("questions");
    assert.equal(app.button.disabled, false);
    assert.equal(app.button["aria-disabled"], "false");
});

test("JSON export downloads all fetched conversation records, including an empty history", async () => {
    const records = [
        { question_id: "q1", session_id: "session-a", question: "Question", response: "Answer",
            username: "user", comments: [{ comment: "Note" }], likes: { like: true } },
        { question_id: "q2", session_id: "session-b", question: "Other", response: "Other answer" },
    ];
    for (const entries of [records, []]) {
        const app = createJsonExportApp(entries);
        await app.run();
        assert.equal(app.calls[0].url, "/api/download_log");
        assert.equal(app.calls[0].options.headers.Authorization, "Bearer token-1");
        assert.equal(app.downloads.length, 1);
        assert.equal(app.downloads[0].filename, "question_logs.json");
        assert.deepEqual(JSON.parse(await app.downloads[0].blob.text()), entries);
        assert.deepEqual(app.revoked, ["blob:export"]);
        assert.equal(app.button.disabled, false);
        assert.equal(app.status.isError, false);
    }
});

test("JSON export reports server errors and invalid payloads without downloading", async () => {
    for (const [payload, responseStatus] of [[{ detail: "Forbidden" }, 403], [{ status: "error" }, 200]]) {
        const app = createJsonExportApp(payload, responseStatus);
        await app.run();
        assert.equal(app.downloads.length, 0);
        assert.equal(app.status.isError, true);
        assert.match(app.status.textContent, /JSON export failed:/);
        assert.equal(app.button.disabled, false);
    }
});

test("activity history displays escaped user and session fields and supports legacy entries", () => {
    const window = { logList: { innerHTML: "" } };
    const document = { getElementById: () => null };
    const renderSource = source.replace(
        'document.addEventListener("DOMContentLoaded", init);',
        "els.publishLogsList = window.logList; window.renderQuestionLogs = renderQuestionLogs;"
    );
    vm.runInNewContext(renderSource, { window, document });
    window.renderQuestionLogs([{
        username: "<reviewer>",
        session_id: 'session-"123"',
        question: "Question",
        response: "Answer",
        comments: [{ comment: "Review note", username: "comment-reviewer" }],
    }]);
    assert.match(window.logList.innerHTML, /Utilisateur:<\/strong> &lt;reviewer&gt;/);
    assert.match(window.logList.innerHTML, /ID de session:<\/strong> session-&quot;123&quot;/);
    assert.doesNotMatch(window.logList.innerHTML, /<reviewer>/);
    assert.match(window.logList.innerHTML, /Review note/);
    assert.doesNotMatch(window.logList.innerHTML, /Auteur|comment-reviewer/);
    window.renderQuestionLogs([{ question: "Legacy question" }]);
    assert.match(window.logList.innerHTML, /Utilisateur:<\/strong> Non enregistré/);
    assert.match(window.logList.innerHTML, /ID de session:<\/strong> -/);
});

test("API role hydration starts the admin stream but not the collaborator stream", async () => {
    const admin = createApp({ serverRole: "admin" });
    await admin.hydrate();
    await flush();
    assert.equal(workflowCalls(admin).length, 1);
    assert.equal(admin.calls.length, 5);

    const collaborator = createApp({ storedRole: "admin", serverRole: "collaborator" });
    await collaborator.hydrate();
    await flush();
    assert.equal(workflowCalls(collaborator).length, 0);
    assert.equal(collaborator.calls.length, 1);
});

test("unknown and collaborator roles do not request admin resources", async () => {
    const app = createApp({ storedRole: "admin" });
    assert.equal(app.calls.length, 0);
    app.role("", "");
    app.role("collaborator");
    app.emit("nutrifaq:admin-token-updated", { token: "token-1" });
    await flush();
    assert.equal(app.calls.length, 0);
    assert.equal(app.timers.size, 0);
});

test("confirmed admin starts resources once and a downgrade aborts the stream", async () => {
    const app = createApp();
    app.role("admin");
    await flush();
    assert.equal(workflowCalls(app).length, 1);
    assert.equal(app.calls.length, 4);
    const stream = workflowCalls(app)[0];
    app.role("admin");
    assert.equal(app.calls.length, 4);
    app.role("collaborator");
    await flush();
    assert.equal(stream.options.signal.aborted, true);
    assert.equal(app.timers.size, 0);
});

test("token changes stop the stream until the new token's role is confirmed", async () => {
    const app = createApp();
    app.role("admin");
    await flush();
    const first = workflowCalls(app)[0];
    app.emit("nutrifaq:admin-token-updated", { token: "token-2" });
    assert.equal(first.options.signal.aborted, true);
    app.role("admin", "token-1");
    assert.equal(workflowCalls(app).length, 1);
    app.role("admin", "token-2");
    await flush();
    assert.equal(workflowCalls(app).length, 2);
    app.emit("nutrifaq:admin-token-updated", { token: "" });
    assert.equal(workflowCalls(app)[1].options.signal.aborted, true);
});

test("forbidden workflow responses are reported without reconnecting", async () => {
    const app = createApp({ status: 403 });
    app.role("admin");
    await flush();
    assert.equal(workflowCalls(app).length, 1);
    assert.equal(app.errors.length, 1);
    assert.equal(app.timers.size, 0);
});

test("a disconnected admin stream reconnects unless the role changes", async () => {
    const app = createApp({ closeStream: true });
    app.role("admin");
    await flush();
    assert.equal(app.timers.size, 1);
    const reconnect = [...app.timers.values()][0];
    reconnect();
    await flush();
    assert.equal(workflowCalls(app).length, 2);
    app.role("collaborator");
    assert.equal(app.timers.size, 0);
});
