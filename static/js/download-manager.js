(function () {
    const BACKEND_URL = window.BACKEND_URL || "";
    const DEBUG_BLOB_CONTAINER = window.DEBUG_BLOB_CONTAINER || "nutrifaq-dbase-main";
    const DEBUG_BLOB_ROOT_FOLDER = window.DEBUG_BLOB_ROOT_FOLDER || "nutrifaq-dbase-main";
    const DOCUMENTS_PREFIX = `${DEBUG_BLOB_ROOT_FOLDER}/documents/`;
    const STORAGE_DOCUMENTS_PREFIX = `${DEBUG_BLOB_ROOT_FOLDER}/documents/`;
    const MODEL_STORAGE_KEY = "nutrifaq_selected_model";
    const LOGS_TAB_QUESTIONS = "questions";
    const LOGS_TAB_PUBLISH = "publish";
    const USER_PROFILE_KEY = "nutrifaq_user_profile";
    let activePublishLogsTab = LOGS_TAB_PUBLISH;
    let isLogsLoading = false;
    let isJsonExportInFlight = false;
    let currentUserRole = "";
    let confirmedAdminToken = "";
    let initializedAdminToken = "";

    function getStoredUserRole() {
        try {
            const rawProfile = JSON.parse(localStorage.getItem(USER_PROFILE_KEY) || "{}");
            return String(rawProfile.role || "").trim().toLowerCase();
        } catch (_) {
            return "";
        }
    }

    function isCollaborator() {
        return currentUserRole === "collaborator";
    }

    function applyCollaboratorRestrictions() {
        const collaborator = isCollaborator();
        const instructionsLink = document.getElementById("instructions-link");
        const downloadLink = document.getElementById("download-link");
        const validateLink = document.getElementById("validate-link");
        const instructionsSection = document.getElementById("instructions-section");
        const downloadSection = document.getElementById("download-section");
        const publishSection = document.getElementById("publish-section");
        const suggestedQuestionsPanel = document.getElementById("suggested-questions-panel");
        const suggestedPanelToggle = document.getElementById("toggle-suggested-panel-btn");
        const mainPane = document.querySelector(".main-pane");

        if (mainPane) {
            mainPane.classList.toggle("collaborator-mode", collaborator);
        }

        [instructionsLink, downloadLink, validateLink].forEach((link) => {
            if (link) {
                link.hidden = collaborator;
            }
        });
        [instructionsSection, downloadSection, publishSection].forEach((section) => {
            if (section) {
                section.hidden = collaborator;
                if (collaborator) {
                    section.style.display = "none";
                }
            }
        });

        if (suggestedQuestionsPanel) {
            suggestedQuestionsPanel.hidden = collaborator;
            suggestedQuestionsPanel.style.display = collaborator ? "none" : "";
        }
        if (suggestedPanelToggle) {
            suggestedPanelToggle.hidden = collaborator;
            suggestedPanelToggle.style.display = collaborator ? "none" : "";
        }
    }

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

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function currentLanguage() {
        try {
            if (window.ConfigModule && typeof window.ConfigModule.getCurrentLanguage === "function") {
                return window.ConfigModule.getCurrentLanguage() || "fr";
            }
        } catch (_) {
            // Ignore and use default.
        }
        return "fr";
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function withContainerQuery(url) {
        const separator = url.includes("?") ? "&" : "?";
        const params = new URLSearchParams({
            container: DEBUG_BLOB_CONTAINER,
            root_folder: DEBUG_BLOB_ROOT_FOLDER,
        });
        return `${url}${separator}${params.toString()}`;
    }

    const els = {
        instructionsSection: document.getElementById("instructions-section"),
        downloadSection: document.getElementById("download-section"),
        publishSection: document.getElementById("publish-section"),
        refreshFiles: document.getElementById("refresh-files"),
        downloadSelectedFiles: document.getElementById("download-selected-files"),
        deleteSelectedFiles: document.getElementById("delete-selected-files"),
        selectAllFiles: document.getElementById("select-all-files"),
        fileSearch: document.getElementById("download-file-search"),
        filesFoundCount: document.getElementById("files-found-count"),
        uploadFile: document.getElementById("upload-file"),
        dropZone: document.getElementById("dnd-upload-area"),
        browseBtn: document.getElementById("dnd-browse-btn"),
        fileName: document.getElementById("dnd-file-name"),
        startIndexing: document.getElementById("start-indexing"),
        resetProgressWrap: document.getElementById("reset-progress-wrap"),
        resetProgressBar: document.getElementById("reset-progress-bar"),
        resetProgressText: document.getElementById("reset-progress-text"),
        indexingProgressWrap: document.getElementById("indexing-progress-wrap"),
        indexingProgressBar: document.getElementById("indexing-progress-bar"),
        indexingProgressText: document.getElementById("indexing-progress-text"),
        cancelIndexing: document.getElementById("cancel-indexing"),
        indexingProgressWrapPublish: document.getElementById("indexing-progress-wrap-publish"),
        indexingProgressBarPublish: document.getElementById("indexing-progress-bar-publish"),
        indexingProgressTextPublish: document.getElementById("indexing-progress-text-publish"),
        filesTbody: document.getElementById("files-tbody"),
        statusMessage: document.getElementById("status-message"),
        publishSubmit: document.getElementById("publish-submit"),
        publishCancel: document.getElementById("publish-cancel"),
        publishStatus: document.getElementById("publish-status"),
        publishFinishMessage: document.getElementById("publish-finish-message"),
        publishProgressWrap: document.getElementById("publish-progress-wrap"),
        publishProgressBar: document.getElementById("publish-progress-bar"),
        publishProgressText: document.getElementById("publish-progress-text"),
        publishProgressMessage: document.getElementById("publish-progress-message"),
        publishLogsList: document.getElementById("publish-logs-list"),
        publishRefreshLogs: document.getElementById("publish-refresh-logs"),
        publishResetLogs: document.getElementById("publish-reset-logs"),
        publishExportLogs: document.getElementById("publish-export-logs"),
        publishExportJsonLogs: document.getElementById("publish-export-json-logs"),
        publishScheduleRecurrence: document.getElementById("publish-schedule-recurrence"),
        publishScheduleDate: document.getElementById("publish-schedule-date"),
        publishScheduleTime: document.getElementById("publish-schedule-time"),
        publishScheduleWeekday: document.getElementById("publish-schedule-weekday"),
        publishScheduleSubmit: document.getElementById("publish-schedule-submit"),
        publishScheduleRefresh: document.getElementById("publish-schedule-refresh"),
        publishScheduleList: document.getElementById("publish-schedule-list"),
        publishScheduleDateField: document.getElementById("publish-schedule-date-field"),
        publishScheduleWeekdayField: document.getElementById("publish-schedule-weekday-field"),
        indexingActionLoadingOverlay: document.getElementById("indexing-action-loading-overlay")
    };
    let indexingActionLoadingCount = 0;

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function hydratePublishElements() {
        els.instructionsSection = document.getElementById("instructions-section");
        els.cancelIndexing = document.getElementById("cancel-indexing");
        els.publishSection = document.getElementById("publish-section");
        els.indexingProgressWrapPublish = document.getElementById("indexing-progress-wrap-publish");
        els.indexingProgressBarPublish = document.getElementById("indexing-progress-bar-publish");
        els.indexingProgressTextPublish = document.getElementById("indexing-progress-text-publish");
        els.publishSubmit = document.getElementById("publish-submit");
        els.publishCancel = document.getElementById("publish-cancel");
        els.publishStatus = document.getElementById("publish-status");
        els.publishFinishMessage = document.getElementById("publish-finish-message");
        els.publishProgressWrap = document.getElementById("publish-progress-wrap");
        els.publishProgressBar = document.getElementById("publish-progress-bar");
        els.publishProgressText = document.getElementById("publish-progress-text");
        els.publishProgressMessage = document.getElementById("publish-progress-message");
        els.publishLogsList = document.getElementById("publish-logs-list");
        els.publishRefreshLogs = document.getElementById("publish-refresh-logs");
        els.publishResetLogs = document.getElementById("publish-reset-logs");
        els.publishExportLogs = document.getElementById("publish-export-logs");
        els.publishExportJsonLogs = document.getElementById("publish-export-json-logs");
        els.publishScheduleRecurrence = document.getElementById("publish-schedule-recurrence");
        els.publishScheduleDate = document.getElementById("publish-schedule-date");
        els.publishScheduleTime = document.getElementById("publish-schedule-time");
        els.publishScheduleWeekday = document.getElementById("publish-schedule-weekday");
        els.publishScheduleSubmit = document.getElementById("publish-schedule-submit");
        els.publishScheduleRefresh = document.getElementById("publish-schedule-refresh");
        els.publishScheduleList = document.getElementById("publish-schedule-list");
        els.publishScheduleDateField = document.getElementById("publish-schedule-date-field");
        els.publishScheduleWeekdayField = document.getElementById("publish-schedule-weekday-field");
    }

    function getSelectedPublishModel() {
        const sidebarSelector = document.getElementById("model-selector");
        const sidebarModel = sidebarSelector ? String(sidebarSelector.value || "").trim() : "";
        if (sidebarModel) {
            return sidebarModel;
        }
        return String(localStorage.getItem(MODEL_STORAGE_KEY) || "").trim();
    }

    // Purpose: Updates UI or local state so downstream interactions stay consistent.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function setPublishProgress(value, text) {
        const progressValue = Math.max(0, Math.min(100, Number(value) || 0));
        if (els.publishProgressWrap) {
            els.publishProgressWrap.style.display = "grid";
        }
        if (els.publishProgressBar) {
            els.publishProgressBar.style.width = `${progressValue}%`;
        }
        if (els.publishProgressText) {
            els.publishProgressText.textContent = text || `${progressValue}%`;
        }
    }

    function setPublishProgressMessage(message) {
        if (!els.publishProgressMessage) {
            return;
        }
        const text = String(message || "").trim();
        els.publishProgressMessage.textContent = text;
        els.publishProgressMessage.hidden = !text;
    }

    function setPublishProgressWithMessage(value, message) {
        const progressValue = Math.max(0, Math.min(100, Number(value) || 0));
        const normalizedMessage = String(message || "").trim();
        const progressText = normalizedMessage
            ? `${normalizedMessage} (${Math.round(progressValue)}%)`
            : `${Math.round(progressValue)}%`;
        setPublishProgress(progressValue, progressText);
        setPublishProgressMessage("");
    }

    function applyImmediateCancelUi() {
        suppressImmediateScheduleBadge = true;
        lastKnownActiveSchedule = null;
        if (els.publishScheduleList) {
            els.publishScheduleList.innerHTML = `<p class="publish-schedule-empty">${escapeHtml(tr("publish.schedule.empty", "Aucune planification active."))}</p>`;
        }
        hidePublishProgress();
        setPublishFinishMessage("");
    }

    function getPublishTransferProgressMessage(data, fallbackMessage) {
        const details = data && typeof data.details === "object" ? data.details : null;
        if (!details) {
            return fallbackMessage;
        }

        const current = Number(details.transfer_current || 0);
        const total = Number(details.transfer_total || 0);
        const transferFile = String(details.transfer_file || "").trim();
        const transferPhase = String(details.transfer_phase || "").trim();

        if (!transferFile || !Number.isFinite(current) || !Number.isFinite(total) || total <= 0) {
            return fallbackMessage;
        }

        const params = {
            current: Math.max(0, Math.round(current)),
            total: Math.max(0, Math.round(total)),
            file: transferFile,
        };

        if (transferPhase === "backup") {
            return tr(
                "publish.status.backingUpFile",
                "Sauvegarde ({current}/{total}) : {file}",
                params
            );
        }

        if (transferPhase === "saving_database") {
            return tr(
                "publish.status.savingDatabaseFile",
                "Transfert ({current}/{total}) : {file}",
                params
            );
        }

        return tr(
            "publish.status.transferringFile",
            "Transfert ({current}/{total}) : {file}",
            params
        );
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function hidePublishProgress() {
        if (els.publishProgressWrap) {
            els.publishProgressWrap.style.display = "none";
        }
        if (els.publishProgressBar) {
            els.publishProgressBar.style.width = "0%";
        }
        if (els.publishProgressText) {
            els.publishProgressText.textContent = "0%";
        }
        setPublishProgressMessage("");
    }

    // Purpose: Updates UI or local state so downstream interactions stay consistent.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function setPublishFinishMessage(message) {
        if (!els.publishFinishMessage) {
            return;
        }
        els.publishFinishMessage.textContent = message || "";
        els.publishFinishMessage.hidden = !message;
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function ensurePublishRefreshControl() {
        if (!els.publishSection) {
            return;
        }

        const logsCard = els.publishSection.querySelector(".publish-logs-card");
        if (!logsCard) {
            return;
        }

        let logsHeader = logsCard.querySelector(".publish-logs-header");
        const heading = logsCard.querySelector("h3");

        if (!logsHeader) {
            logsHeader = document.createElement("div");
            logsHeader.className = "publish-logs-header";
            if (heading) {
                logsCard.insertBefore(logsHeader, heading);
                logsHeader.appendChild(heading);
            } else {
                const fallbackHeading = document.createElement("h3");
                fallbackHeading.textContent = tr("publish.ui.logsTitle", "Historique d'activite");
                logsHeader.appendChild(fallbackHeading);
                logsCard.insertBefore(logsHeader, logsCard.firstChild);
            }
        }

        let headerActions = logsHeader.querySelector(".publish-logs-actions");
        if (!headerActions) {
            headerActions = document.createElement("div");
            headerActions.className = "publish-logs-actions";
            logsHeader.appendChild(headerActions);
        }

        if (!headerActions.querySelector("#publish-refresh-logs")) {
            const refreshBtn = document.createElement("button");
            refreshBtn.id = "publish-refresh-logs";
            refreshBtn.type = "button";
            refreshBtn.className = "dm-btn secondary publish-refresh-logs-btn";
            refreshBtn.textContent = tr("publish.logs.refresh", "Refresh");
            headerActions.appendChild(refreshBtn);
        }

        if (!headerActions.querySelector("#publish-reset-logs")) {
            const resetBtn = document.createElement("button");
            resetBtn.id = "publish-reset-logs";
            resetBtn.type = "button";
            resetBtn.className = "dm-btn secondary publish-reset-logs-btn";
            resetBtn.textContent = tr("publish.logs.reset", "Reinit");
            headerActions.appendChild(resetBtn);
        }

        if (!headerActions.querySelector("#publish-export-logs")) {
            const exportBtn = document.createElement("button");
            exportBtn.id = "publish-export-logs";
            exportBtn.type = "button";
            exportBtn.className = "dm-btn primary publish-export-logs-btn";
            exportBtn.textContent = tr("publish.logs.export", "Export PDF");
            headerActions.appendChild(exportBtn);
        }

        if (!headerActions.querySelector("#publish-export-json-logs")) {
            const exportJsonBtn = document.createElement("button");
            exportJsonBtn.id = "publish-export-json-logs";
            exportJsonBtn.type = "button";
            exportJsonBtn.className = "dm-btn primary publish-export-logs-btn";
            exportJsonBtn.textContent = tr("publish.logs.exportJson", "Export JSON");
            headerActions.appendChild(exportJsonBtn);
        }

        if (!logsCard.querySelector("#publish-logs-tabs")) {
            const tabs = document.createElement("div");
            tabs.id = "publish-logs-tabs";
            tabs.className = "publish-logs-tabs";
            tabs.innerHTML = `
                <button id="publish-logs-tab-questions" class="publish-logs-tab" type="button" data-tab="${LOGS_TAB_QUESTIONS}">${escapeHtml(tr("publish.logs.tabs.questions", "Questions"))}</button>
                <button id="publish-logs-tab-publish" class="publish-logs-tab" type="button" data-tab="${LOGS_TAB_PUBLISH}">${escapeHtml(tr("publish.logs.tabs.publish", "Publications"))}</button>
            `;
            logsHeader.insertAdjacentElement("afterend", tabs);
        }

        hydratePublishElements();
        applyPublishTranslations();
    }

    // Purpose: Updates UI or local state so downstream interactions stay consistent.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function updateLogsActionsVisibility() {
        const isQuestionsTab = activePublishLogsTab === LOGS_TAB_QUESTIONS;
        if (els.publishRefreshLogs) {
            els.publishRefreshLogs.disabled = isLogsLoading;
            els.publishRefreshLogs.setAttribute("aria-disabled", String(isLogsLoading));
        }
        if (els.publishResetLogs) {
            els.publishResetLogs.style.display = "inline-flex";
            els.publishResetLogs.disabled = !isQuestionsTab;
            els.publishResetLogs.setAttribute("aria-disabled", String(!isQuestionsTab));
        }
        if (els.publishExportJsonLogs) {
            const disabled = !isQuestionsTab || isJsonExportInFlight;
            els.publishExportJsonLogs.disabled = disabled;
            els.publishExportJsonLogs.setAttribute("aria-disabled", String(disabled));
        }
    }

    // Purpose: Keeps frontend state synchronized with server or shared UI state.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function syncPublishLogsTabButtons() {
        updateLogsActionsVisibility();
        if (!els.publishSection) {
            return;
        }
        const questionTab = els.publishSection.querySelector("#publish-logs-tab-questions");
        const publishTab = els.publishSection.querySelector("#publish-logs-tab-publish");

        const isQuestions = activePublishLogsTab === LOGS_TAB_QUESTIONS;
        if (questionTab) {
            questionTab.classList.toggle("active", isQuestions);
            questionTab.setAttribute("aria-selected", String(isQuestions));
        }
        if (publishTab) {
            publishTab.classList.toggle("active", !isQuestions);
            publishTab.setAttribute("aria-selected", String(!isQuestions));
        }
        [questionTab, publishTab].forEach((tab) => {
            if (tab) {
                tab.disabled = isLogsLoading;
                tab.setAttribute("aria-disabled", String(isLogsLoading));
            }
        });

    }

    async function setActivePublishLogsTab(tabKey) {
        if (isLogsLoading) {
            return;
        }
        activePublishLogsTab = tabKey === LOGS_TAB_PUBLISH ? LOGS_TAB_PUBLISH : LOGS_TAB_QUESTIONS;
        syncPublishLogsTabButtons();
        await loadActivePublishLogs();
    }

    function initializePublishLogsTabDefault() {
        activePublishLogsTab = LOGS_TAB_PUBLISH;
        syncPublishLogsTabButtons();
    }

    // Purpose: Attaches event listeners and links UI controls to their handlers.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function bindPublishLogsTabButtons() {
        if (!els.publishSection) {
            return;
        }

        const questionTab = els.publishSection.querySelector("#publish-logs-tab-questions");
        const publishTab = els.publishSection.querySelector("#publish-logs-tab-publish");

        if (questionTab && questionTab.dataset.bound !== "1") {
            questionTab.dataset.bound = "1";
            questionTab.addEventListener("click", async () => {
                if (activePublishLogsTab !== LOGS_TAB_QUESTIONS) {
                    await setActivePublishLogsTab(LOGS_TAB_QUESTIONS);
                }
            });
        }

        if (publishTab && publishTab.dataset.bound !== "1") {
            publishTab.dataset.bound = "1";
            publishTab.addEventListener("click", async () => {
                if (activePublishLogsTab !== LOGS_TAB_PUBLISH) {
                    await setActivePublishLogsTab(LOGS_TAB_PUBLISH);
                }
            });
        }

        syncPublishLogsTabButtons();
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function applyPublishTranslations() {
        if (!els.publishSection) {
            return;
        }

        const sectionTitle = els.publishSection.querySelector(".publish-controls-card h2");
        if (sectionTitle) {
            sectionTitle.textContent = tr("publish.ui.sectionTitle", "Publier");
        }

        if (els.publishSubmit) {
            els.publishSubmit.textContent = tr("publish.confirm.action", "Publier");
            els.publishSubmit.style.display = "none";
        }

        if (els.publishCancel) {
            els.publishCancel.textContent = tr("publish.cancel.action", "Annuler");
        }

        const logsTitle = els.publishSection.querySelector(".publish-logs-header h3");
        if (logsTitle) {
            logsTitle.textContent = tr("publish.ui.logsTitle", "Historique d'activite");
        }

        if (els.publishRefreshLogs) {
            els.publishRefreshLogs.textContent = tr("publish.logs.refresh", "Refresh");
        }

        if (els.publishExportLogs) {
            els.publishExportLogs.textContent = tr("publish.logs.export", "Export PDF");
        }
        if (els.publishExportJsonLogs) {
            els.publishExportJsonLogs.textContent = tr("publish.logs.exportJson", "Export JSON");
        }

        if (els.publishResetLogs) {
            els.publishResetLogs.textContent = tr("publish.logs.reset", "Reinit");
        }

        const questionTab = els.publishSection.querySelector("#publish-logs-tab-questions");
        if (questionTab) {
            questionTab.textContent = tr("publish.logs.tabs.questions", "Questions");
        }
        const publishTab = els.publishSection.querySelector("#publish-logs-tab-publish");
        if (publishTab) {
            publishTab.textContent = tr("publish.logs.tabs.publish", "Publications");
        }

        const scheduleTitle = els.publishSection.querySelector(".publish-schedule-header h3");
        if (scheduleTitle) {
            scheduleTitle.textContent = tr("publish.schedule.title", "Planifier la publication");
        }

        const recurrenceLabel = els.publishSection.querySelector('label[for="publish-schedule-recurrence"]');
        if (recurrenceLabel) {
            recurrenceLabel.textContent = tr("publish.schedule.frequency", "Fréquence");
        }

        const dateLabel = els.publishSection.querySelector('label[for="publish-schedule-date"]');
        if (dateLabel) {
            dateLabel.textContent = tr("publish.schedule.date", "Date");
        }

        const timeLabel = els.publishSection.querySelector('label[for="publish-schedule-time"]');
        if (timeLabel) {
            timeLabel.textContent = tr("publish.schedule.time", "Heure");
        }

        const weekdayLabel = els.publishSection.querySelector('label[for="publish-schedule-weekday"]');
        if (weekdayLabel) {
            weekdayLabel.textContent = tr("publish.schedule.weekday", "Jour");
        }

        const scheduleListTitle = els.publishSection.querySelector(".publish-schedule-list-header span");
        if (scheduleListTitle) {
            scheduleListTitle.textContent = tr("publish.schedule.listTitle", "Planifications actives");
        }

        const scheduleRefresh = els.publishSection.querySelector("#publish-schedule-refresh");
        if (scheduleRefresh) {
            scheduleRefresh.textContent = tr("publish.schedule.refresh", "Rafraichir");
        }

        const scheduleSubmit = els.publishSection.querySelector("#publish-schedule-submit");
        if (scheduleSubmit) {
            scheduleSubmit.textContent = tr("publish.schedule.submitAction", "Publier");
        }

        const scheduleOptionMap = [
            ["#publish-schedule-recurrence option[value='manual']", "publish.schedule.manual", "Immédiat"],
            ["#publish-schedule-recurrence option[value='once']", "publish.schedule.once", "Une fois"],
            ["#publish-schedule-recurrence option[value='daily']", "publish.schedule.daily", "Tous les jours"],
            ["#publish-schedule-recurrence option[value='weekly']", "publish.schedule.weekly", "Chaque semaine"],
            ["#publish-schedule-weekday option[value='0']", "publish.schedule.weekday0", "Dimanche"],
            ["#publish-schedule-weekday option[value='1']", "publish.schedule.weekday1", "Lundi"],
            ["#publish-schedule-weekday option[value='2']", "publish.schedule.weekday2", "Mardi"],
            ["#publish-schedule-weekday option[value='3']", "publish.schedule.weekday3", "Mercredi"],
            ["#publish-schedule-weekday option[value='4']", "publish.schedule.weekday4", "Jeudi"],
            ["#publish-schedule-weekday option[value='5']", "publish.schedule.weekday5", "Vendredi"],
            ["#publish-schedule-weekday option[value='6']", "publish.schedule.weekday6", "Samedi"],
        ];

        scheduleOptionMap.forEach(([selector, key, fallback]) => {
            const option = els.publishSection.querySelector(selector);
            if (option) {
                option.textContent = tr(key, fallback);
            }
        });

        const scheduleEmpty = els.publishSection.querySelector(".publish-schedule-empty");
        if (scheduleEmpty) {
            scheduleEmpty.textContent = tr("publish.schedule.loading", "Chargement...");
        }

        const emptyState = els.publishSection.querySelector(".publish-log-empty");
        if (emptyState && !els.publishSection.querySelector(".publish-log-item")) {
            emptyState.textContent = tr("publish.logs.loading", "Chargement des logs...");
        }
    }

    // Purpose: Attaches event listeners and links UI controls to their handlers.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function bindPublishRefreshButton() {
        if (!els.publishRefreshLogs || els.publishRefreshLogs.dataset.bound === "1") {
            return;
        }
        els.publishRefreshLogs.dataset.bound = "1";
        els.publishRefreshLogs.addEventListener("click", async () => {
            await loadActivePublishLogs();
        });
    }

    function bindPublishSubmitButton() {
        if (!els.publishSubmit || els.publishSubmit.dataset.bound === "1") {
            return;
        }
        els.publishSubmit.dataset.bound = "1";
        els.publishSubmit.addEventListener("click", onPublishSubmit);
    }

    function updatePublishScheduleFields() {
        const scheduleType = els.publishScheduleRecurrence ? String(els.publishScheduleRecurrence.value || "manual") : "manual";
        const hasDate = scheduleType === "once";
        const showTime = scheduleType !== "manual";

        if (els.publishScheduleDate && els.publishScheduleDate.dataset.initialized !== "1") {
            const now = new Date();
            const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
            els.publishScheduleDate.value = localDate;
            els.publishScheduleDate.dataset.initialized = "1";
        }
        if (els.publishScheduleTime && els.publishScheduleTime.dataset.initialized !== "1") {
            const now = new Date();
            const hours = String(now.getHours()).padStart(2, "0");
            const minutes = String(now.getMinutes()).padStart(2, "0");
            els.publishScheduleTime.value = `${hours}:${minutes}`;
            els.publishScheduleTime.dataset.initialized = "1";
        }
        if (els.publishScheduleWeekday && els.publishScheduleWeekday.dataset.initialized !== "1") {
            const now = new Date();
            els.publishScheduleWeekday.value = String(now.getDay());
            els.publishScheduleWeekday.dataset.initialized = "1";
        }

        if (els.publishScheduleDateField) {
            els.publishScheduleDateField.style.display = "flex";
            const dateInput = els.publishScheduleDateField.querySelector("input");
            if (dateInput) {
                dateInput.disabled = !hasDate;
            }
        }
        if (els.publishScheduleWeekdayField) {
            const weekdayInput = els.publishScheduleWeekdayField.querySelector("select");
            const isWeekly = scheduleType === "weekly";
            els.publishScheduleWeekdayField.style.display = "flex";
            if (weekdayInput) {
                weekdayInput.disabled = !isWeekly;
            }
        }
        if (els.publishScheduleTime) {
            const timeField = els.publishScheduleTime.closest(".publish-schedule-field");
            if (timeField) {
                timeField.style.display = "flex";
                els.publishScheduleTime.disabled = !showTime;
            }
        }
    }

    function formatSimpleScheduleDate(rawValue) {
        if (!rawValue || rawValue === "-") {
            return "—";
        }

        const text = String(rawValue).trim();
        const normalized = text.includes("T") ? text : text.replace(" ", "T");
        const parsed = new Date(normalized);
        if (Number.isNaN(parsed.getTime())) {
            return text;
        }

        return parsed.toLocaleString(undefined, {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
        }).replace(/,\s*/, " ");
    }

    function getPublishScheduleDisplayType(job) {
        const scheduleKind = getPublishScheduleKind(job);
        if (scheduleKind === "immediate") {
            return tr("publish.schedule.immediateBadge", "Immédiat");
        }
        if (scheduleKind === "weekly") {
            return tr("publish.schedule.weekly", "Chaque semaine");
        }
        if (scheduleKind === "daily") {
            return tr("publish.schedule.daily", "Tous les jours");
        }
        if (scheduleKind === "once") {
            return tr("publish.schedule.once", "Une fois");
        }
        if (scheduleKind === "interval") {
            return tr("publish.schedule.interval", "Intervalle");
        }
        return tr("publish.schedule.planification", "Planification");
    }

    function getPublishScheduleKind(job) {
        if (job && (job.immediate === true || String(job.immediate || "").toLowerCase() === "true")) {
            return "immediate";
        }
        const recurrence = job && job.recurrence ? String(job.recurrence).toLowerCase() : "";
        const trigger = job && job.trigger ? String(job.trigger).toLowerCase() : "";
        const scheduleText = job && job.schedule ? String(job.schedule).trim() : "";
        const cronMatch = scheduleText.match(/^\S+\s+\S+\s+\*\s+\*\s+(\S+)$/);
        const cronDayOfWeek = cronMatch && cronMatch[1] ? String(cronMatch[1]).toLowerCase() : "";
        const triggerDayOfWeekMatch = trigger.match(/day_of_week='([^']+)'/);
        const triggerDayOfWeek = triggerDayOfWeekMatch && triggerDayOfWeekMatch[1] ? String(triggerDayOfWeekMatch[1]).toLowerCase() : "";
        const resolvedDayOfWeek = triggerDayOfWeek || cronDayOfWeek;

        if (
            recurrence.includes("weekly")
            || (resolvedDayOfWeek && !["*", "0-6", "1-7", "mon-sun"].includes(resolvedDayOfWeek))
        ) {
            return "weekly";
        }
        if (
            recurrence.includes("daily")
            || ["*", "0-6", "1-7", "mon-sun"].includes(resolvedDayOfWeek)
            || /^\d+\s+\d+\s+\*\s+\*\s+\*$/.test(scheduleText)
        ) {
            return "daily";
        }
        if (
            recurrence.includes("once") ||
            recurrence.includes("one_time") ||
            recurrence.includes("one-time") ||
            recurrence.includes("date") ||
            recurrence.includes("manual") ||
            recurrence.includes("immediate") ||
            trigger.includes("date") ||
            trigger.includes("manual") ||
            trigger.includes("immediate")
        ) {
            return "once";
        }
        if (trigger.includes("interval") || recurrence.includes("interval")) {
            return "interval";
        }
        return "generic";
    }

    function getPublishScheduleMetaText(job, scheduleKind) {
        const nextRun = job && job.next_run_time ? String(job.next_run_time) : (job && job.schedule ? String(job.schedule) : "—");
        const formattedDate = formatSimpleScheduleDate(nextRun);
        if (scheduleKind === "daily" || scheduleKind === "weekly") {
            return tr("publish.schedule.nextRun", "Prochaine exécution") + " : " + formattedDate;
        }
        return formattedDate;
    }

    let schedulerProcessingSyncInFlight = false;
    let lastSchedulerProcessingRunning = false;
    let isScheduleCancellationInFlight = false;
    let lastKnownActiveSchedule = null;
    let suppressImmediateScheduleBadge = false;
    let lastSchedulerStatusSnapshot = null;

    function stopAllProcessingStatusPolling() {
        stopPublishStatusPolling();
        stopIndexingStatusPolling();
    }

    async function fetchPublishSchedulerStatus() {
        const payload = await fetchJson(`${BACKEND_URL}/api/publish/schedule/status`, {
            headers: {
                ...authHeaders()
            }
        });
        if (payload && typeof payload === "object") {
            lastSchedulerStatusSnapshot = payload;
        }
        return payload;
    }

    async function resolveSchedulerStatus(schedulerStatusInput = null, allowFetch = false) {
        if (schedulerStatusInput && typeof schedulerStatusInput === "object") {
            lastSchedulerStatusSnapshot = schedulerStatusInput;
            return schedulerStatusInput;
        }
        if (lastSchedulerStatusSnapshot && typeof lastSchedulerStatusSnapshot === "object") {
            return lastSchedulerStatusSnapshot;
        }
        if (allowFetch) {
            return fetchPublishSchedulerStatus();
        }
        return null;
    }

    async function syncScheduledProcessingState(schedulerStatusInput = null, allowFetch = false) {
        if (isScheduleCancellationInFlight) {
            return;
        }
        if (schedulerProcessingSyncInFlight) {
            return;
        }
        schedulerProcessingSyncInFlight = true;
        try {
            const schedulerStatus = await resolveSchedulerStatus(schedulerStatusInput, allowFetch);
            if (!schedulerStatus) {
                return;
            }
            const publishRunning = Boolean(schedulerStatus && schedulerStatus.publish_running);
            const indexingRunning = Boolean(schedulerStatus && schedulerStatus.indexing_running);
            const transitionRunning = Boolean(schedulerStatus && schedulerStatus.transition_running);
            const processingRunning = Boolean(schedulerStatus && schedulerStatus.processing_running);
            const wasProcessingRunning = lastSchedulerProcessingRunning;
            const shouldPollProcessing = processingRunning || wasProcessingRunning;
            lastSchedulerProcessingRunning = processingRunning;

            if (!processingRunning && wasProcessingRunning) {
                await restorePublishUiFromServer();
                stopAllProcessingStatusPolling();
                return;
            }

            if (!shouldPollProcessing) {
                stopAllProcessingStatusPolling();
                return;
            }

            if (publishRunning) {
                stopIndexingStatusPolling();
                setPublishStatus(tr("publish.status.inProgress", "Publication en cours..."), false);
                await restorePublishUiFromServer();
                return;
            }

            if (indexingRunning) {
                stopPublishStatusPolling();
                await resumeIndexingIfRunning();
                return;
            }

            if (transitionRunning || processingRunning) {
                await restorePublishUiFromServer();
            }
        } finally {
            schedulerProcessingSyncInFlight = false;
        }
    }

    function startPublishScheduleAutoRefresh() {
        // Polling removed: scheduler updates are pushed through workflow events.
    }

    function stopPublishScheduleAutoRefresh() {
        // Polling removed: no interval to stop.
    }

    function isPublishViewActive() {
        if (!els.publishSection) {
            return false;
        }
        const style = window.getComputedStyle(els.publishSection);
        return style.display !== "none" && style.visibility !== "hidden";
    }

    function bindPageVisibilitySync() {
        if (USE_WORKFLOW_EVENTS) {
            return;
        }
        document.addEventListener("visibilitychange", () => {
            if (document.hidden || !isPublishViewActive()) {
                return;
            }

            fetchPublishSchedulerStatus().then((schedulerStatus) => {
                return Promise.allSettled([
                    loadScheduledPublishJobs(schedulerStatus),
                    syncScheduledProcessingState(schedulerStatus),
                ]);
            }).catch(() => {
                // Ignore transient refresh failures.
            });
        });
    }

    async function loadScheduledPublishJobs(schedulerStatusInput = null, allowFetch = false) {
        if (!els.publishScheduleList) {
            return;
        }

        try {
            const data = await resolveSchedulerStatus(schedulerStatusInput, allowFetch);
            if (!data) {
                return;
            }
            const processingRunning = Boolean(data && data.processing_running);
            const rawActiveSchedule = data && data.active_schedule ? data.active_schedule : null;
            const rawActiveScheduleKind = rawActiveSchedule ? getPublishScheduleKind(rawActiveSchedule) : "";
            if (!processingRunning && !rawActiveSchedule) {
                suppressImmediateScheduleBadge = false;
            }
            const shouldHideImmediateActiveSchedule = suppressImmediateScheduleBadge && rawActiveScheduleKind === "immediate";
            const activeSchedule = shouldHideImmediateActiveSchedule ? null : rawActiveSchedule;
            if (activeSchedule) {
                lastKnownActiveSchedule = activeSchedule;
            } else if (!processingRunning) {
                lastKnownActiveSchedule = null;
            }
            const displaySchedule = activeSchedule || (processingRunning ? lastKnownActiveSchedule : null);
            const activeJobs = displaySchedule ? [displaySchedule] : [];

            if (!activeJobs.length) {
                els.publishScheduleList.innerHTML = '<p class="publish-schedule-empty">Aucune planification active.</p>';
                return;
            }

            els.publishScheduleList.innerHTML = activeJobs.map((job) => {
                const scheduleKind = getPublishScheduleKind(job);
                const title = getPublishScheduleDisplayType(job);
                const metaText = getPublishScheduleMetaText(job, scheduleKind);
                const metaClass = scheduleKind === "daily" || scheduleKind === "weekly"
                    ? "publish-schedule-item-meta is-recurring"
                    : "publish-schedule-item-meta";
                return `
                    <div class="publish-schedule-item">
                        <div class="publish-schedule-item-main">
                            <span class="publish-schedule-item-title">${escapeHtml(title)}</span>
                            <div class="${metaClass}">${escapeHtml(metaText)}</div>
                        </div>
                        <button type="button" class="dm-btn danger publish-schedule-delete" data-job-id="${escapeHtml(String(job.id || ""))}" data-schedule-kind="${escapeHtml(scheduleKind)}">${escapeHtml(tr("publish.cancel.action", "Annuler"))}</button>
                    </div>
                `;
            }).join("");

            els.publishScheduleList.querySelectorAll(".publish-schedule-delete").forEach((button) => {
                button.addEventListener("click", async () => {
                    const jobId = button.getAttribute("data-job-id");
                    const scheduleKind = String(button.getAttribute("data-schedule-kind") || "").toLowerCase();
                    const isImmediateSchedule = scheduleKind === "immediate";
                    if (!jobId) {
                        return;
                    }
                    const confirmed = await confirmAction({
                        title: tr("publish.schedule.delete.title", "Supprimer la planification ?"),
                        text: tr("publish.schedule.delete.text", "Voulez-vous vraiment supprimer cette planification automatique ?"),
                        confirmText: tr("publish.schedule.delete.action", "Supprimer"),
                        cancelText: tr("publish.schedule.delete.cancel", "Non")
                    });
                    if (!confirmed) {
                        return;
                    }

                    const originalLabel = button.textContent;
                    button.disabled = true;
                    button.textContent = tr("publish.schedule.deleting", "Suppression...");
                    setPublishStatus(tr("publish.schedule.deletingStatus", "Suppression de la planification en cours..."), false);
                    isScheduleCancellationInFlight = true;
                    stopAllProcessingStatusPolling();

                    try {
                        const response = await fetch(`${BACKEND_URL}/api/publish/schedule/${encodeURIComponent(jobId)}`, {
                            method: "DELETE",
                            headers: {
                                ...authHeaders(),
                                "Content-Type": "application/json",
                            }
                        });
                        const payload = await response.json().catch(() => ({}));
                        if (!response.ok) {
                            throw new Error(payload.detail || payload.message || response.statusText || tr("publish.schedule.deleteError", "Impossible de supprimer la planification."));
                        }
                        setPublishStatus(tr("publish.schedule.deleted", "Planification supprimée."), false);
                        if (isImmediateSchedule) {
                            applyImmediateCancelUi();
                        }
                        await loadScheduledPublishJobs(null, !USE_WORKFLOW_EVENTS);
                    } catch (error) {
                        const message = error && error.message ? error.message : tr("publish.schedule.deleteError", "Impossible de supprimer la planification.");
                        setPublishStatus(message, true);
                    } finally {
                        isScheduleCancellationInFlight = false;
                        await syncScheduledProcessingState(null, !USE_WORKFLOW_EVENTS);
                        button.disabled = false;
                        button.textContent = originalLabel;
                    }
                });
            });
        } catch (error) {
            els.publishScheduleList.innerHTML = '<p class="publish-schedule-empty">Chargement impossible.</p>';
        }
    }

    function setPublishScheduleControlsDisabled(isDisabled, statusMessage) {
        const controls = [
            els.publishScheduleRecurrence,
            els.publishScheduleDate,
            els.publishScheduleTime,
            els.publishScheduleWeekday,
            els.publishScheduleSubmit,
            els.publishScheduleRefresh,
        ].filter(Boolean);

        controls.forEach((control) => {
            control.disabled = Boolean(isDisabled);
        });

        if (!isDisabled) {
            updatePublishScheduleFields();
        }

        if (typeof statusMessage === "string" && statusMessage.trim()) {
            setPublishStatus(statusMessage, false);
        }
    }

    async function onPublishScheduleSubmit() {
        const selectedModel = getSelectedPublishModel();
        const selectedProvider = "azure";
        suppressImmediateScheduleBadge = false;

        if (!selectedModel) {
            setPublishStatus(tr("publish.status.modelRequired", "Veuillez selectionner un modele."), true);
            return;
        }

        const recurrence = els.publishScheduleRecurrence ? String(els.publishScheduleRecurrence.value || "manual") : "manual";
        const timeValue = els.publishScheduleTime && els.publishScheduleTime.value ? String(els.publishScheduleTime.value) : "09:00";
        const dateValue = els.publishScheduleDate && els.publishScheduleDate.value ? String(els.publishScheduleDate.value) : "";
        const weekdayValue = els.publishScheduleWeekday ? String(els.publishScheduleWeekday.value || "0") : "0";
        const timezoneName = (Intl.DateTimeFormat && Intl.DateTimeFormat().resolvedOptions && Intl.DateTimeFormat().resolvedOptions().timeZone)
            ? Intl.DateTimeFormat().resolvedOptions().timeZone
            : "UTC";

        if (recurrence === "once" && !dateValue) {
            setPublishStatus(tr("publish.schedule.dateRequired", "Veuillez choisir une date pour la planification."), true);
            return;
        }

        const confirmed = await confirmAction({
            title: tr("publish.schedule.submitTitle", "Publier ?"),
            text: tr("publish.schedule.submitText", "La publication sera programmee selon la configuration choisie."),
            confirmText: tr("publish.schedule.submitAction", "Publier")
        });

        if (!confirmed) {
            return;
        }

        setPublishScheduleControlsDisabled(true, tr("publish.schedule.saving", "Planification en cours..."));

        const body = {
            model: selectedModel,
            provider: selectedProvider,
            timezone_name: timezoneName,
            job_id: "active-publish-schedule",
        };

        try {
            if (recurrence === "manual") {
                body.run_at = new Date().toISOString();
                body.recurrence = "immediate";
                body.user_time = null;
                body.cron = null;
                body.job_id = "active-publish-schedule";
            } else if (recurrence === "daily") {
                body.user_time = timeValue;
                body.recurrence = "daily";
            } else if (recurrence === "weekly") {
                const [hour, minute] = String(timeValue).split(":").map((part) => Number(part) || 0);
                const dayOfWeek = Number(weekdayValue) || 0;
                const weekdayCronTokens = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
                const dayOfWeekToken = weekdayCronTokens[dayOfWeek] || "sun";
                body.cron = `${minute} ${hour} * * ${dayOfWeekToken}`;
                body.recurrence = "weekly";
            } else if (recurrence === "once") {
                const scheduledDate = dateValue || new Date().toISOString().slice(0, 10);
                body.run_at = `${scheduledDate}T${timeValue}:00`;
                body.recurrence = "once";
            }

            const response = await fetch(`${BACKEND_URL}/api/publish/schedule`, {
                method: "POST",
                headers: {
                    ...authHeaders(),
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(body),
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) {
                const defaultError = tr("publish.schedule.error", "Erreur lors de la planification.");
                const messageKey = typeof payload.message_key === "string" && payload.message_key.trim() ? payload.message_key : "publish.schedule.error";
                throw new Error(localizeMessageWithKey(messageKey, payload.detail || payload.message || response.statusText || defaultError));
            }
            const successKey = typeof payload.message_key === "string" && payload.message_key.trim()
                ? payload.message_key
                : (typeof payload.code === "string" && payload.code.trim() ? payload.code : "publish.schedule.saved");
            const successFallback = typeof payload.message === "string" && payload.message.trim() ? payload.message : tr("publish.schedule.saved", "Planification enregistrée.");
            setPublishStatus(localizeMessageWithKey(successKey, successFallback), false);
            if (!USE_WORKFLOW_EVENTS) {
                await Promise.allSettled([
                    loadScheduledPublishJobs(null, true),
                    syncScheduledProcessingState(null, true),
                ]);
            }
        } catch (error) {
            const message = error && error.message ? error.message : tr("publish.schedule.error", "Erreur lors de la planification.");
            setPublishStatus(message, true);
        } finally {
            setPublishScheduleControlsDisabled(false, "");
        }
    }

    function bindPublishScheduleControls() {
        if (!els.publishSection) {
            return;
        }

        if (els.publishScheduleRecurrence && els.publishScheduleRecurrence.dataset.bound !== "1") {
            els.publishScheduleRecurrence.dataset.bound = "1";
            els.publishScheduleRecurrence.addEventListener("change", updatePublishScheduleFields);
        }

        if (els.publishScheduleSubmit && els.publishScheduleSubmit.dataset.bound !== "1") {
            els.publishScheduleSubmit.dataset.bound = "1";
            els.publishScheduleSubmit.addEventListener("click", onPublishScheduleSubmit);
        }

        if (els.publishScheduleRefresh && els.publishScheduleRefresh.dataset.bound !== "1") {
            els.publishScheduleRefresh.dataset.bound = "1";
            els.publishScheduleRefresh.addEventListener("click", async () => {
                await Promise.allSettled([
                    loadScheduledPublishJobs(null, true),
                    syncScheduledProcessingState(null, true),
                ]);
            });
        }

        updatePublishScheduleFields();
    }

    async function resetQuestionLogs() {
        const confirmed = await confirmAction({
            title: tr("publish.logs.questionsResetTitle", "Reset question logs?"),
            text: tr("publish.logs.questionsResetConfirm", "Voulez-vous vraiment reinitialiser le journal des questions ?"),
            confirmText: tr("publish.logs.questionsResetAction", "Reset")
        });

        if (!confirmed) {
            return;
        }

        try {
            setPublishStatus(tr("publish.logs.reset", "Reset"), false);
            const response = await fetch(`${BACKEND_URL}/api/reset_question_log`, {
                method: "POST",
                headers: {
                    ...authHeaders(),
                    "Content-Type": "application/json",
                }
            });

            const payload = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(payload.detail || payload.message || response.statusText || tr("publish.logs.questionsResetError", "Erreur lors de la reinitialisation du journal des questions: {error}", { error: response.statusText }));
            }

            await loadActivePublishLogs();
            setPublishStatus(tr("publish.logs.questionsResetSuccess", "Le journal des questions a ete reinitialise."), false);
        } catch (error) {
            const message = error && error.message ? error.message : tr("publish.logs.questionsResetError", "Erreur lors de la reinitialisation du journal des questions: {error}", { error: "inconnu" });
            setPublishStatus(message, true);
        }
    }

    // Purpose: Attaches event listeners and links UI controls to their handlers.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function bindPublishResetButton() {
        if (!els.publishResetLogs || els.publishResetLogs.dataset.bound === "1") {
            return;
        }
        els.publishResetLogs.dataset.bound = "1";
        els.publishResetLogs.addEventListener("click", async () => {
            if (activePublishLogsTab === LOGS_TAB_QUESTIONS) {
                await resetQuestionLogs();
            }
        });
    }

    // Purpose: Fetches and prepares data needed by the UI flow that calls this function.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function getCurrentExportTitle() {
        if (activePublishLogsTab === LOGS_TAB_PUBLISH) {
            return tr("publish.logs.exportTitlePublish", "Rapport d'activite : Publications");
        }
        return tr("publish.logs.exportTitleQuestions", "Rapport d'activite : Discussions");
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function buildPublishLogsExportElement() {
        const title = getCurrentExportTitle();
        const now = new Date().toLocaleString(currentLanguage() === "en" ? "en-CA" : "fr-CA");

        const exportRoot = document.createElement("div");
        exportRoot.className = "publish-export-root";
        exportRoot.style.fontFamily = '"Segoe UI", Arial, sans-serif';
        exportRoot.style.color = "#1f2937";
        exportRoot.style.padding = "10mm";
        exportRoot.style.background = "#ffffff";
        exportRoot.style.width = "190mm";

        const heading = document.createElement("h1");
        heading.textContent = title;
        heading.style.margin = "0 0 6px";
        heading.style.fontSize = "24px";

        const meta = document.createElement("p");
        meta.textContent = now;
        meta.style.margin = "0 0 16px";
        meta.style.color = "#4b5563";
        meta.style.fontSize = "13px";

        const logsClone = els.publishLogsList.cloneNode(true);
        logsClone.style.maxHeight = "none";
        logsClone.style.height = "auto";
        logsClone.style.overflow = "visible";
        logsClone.style.display = "block";
        logsClone.style.gap = "0";

        logsClone.querySelectorAll("*").forEach((node) => {
            if (node && node.style) {
                node.style.maxHeight = "none";
            }
        });

        logsClone.querySelectorAll(".publish-log-item").forEach((item) => {
            item.style.border = "1px solid #d1e2dd";
            item.style.borderRadius = "10px";
            item.style.padding = "10px";
            item.style.marginBottom = "10px";
            item.style.breakInside = "avoid";
            item.style.pageBreakInside = "avoid";
        });
        logsClone.querySelectorAll(".publish-log-block").forEach((item) => {
            item.style.border = "1px solid #e5ece9";
            item.style.borderRadius = "8px";
            item.style.padding = "8px";
            item.style.marginTop = "6px";
        });

        exportRoot.appendChild(heading);
        exportRoot.appendChild(meta);
        exportRoot.appendChild(logsClone);
        return exportRoot;
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function slugifyFilePart(value) {
        return String(value || "")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
            || "logs";
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function buildExportFilename() {
        const now = new Date();
        const yyyy = now.getFullYear();
        const mm = String(now.getMonth() + 1).padStart(2, "0");
        const dd = String(now.getDate()).padStart(2, "0");
        const hh = String(now.getHours()).padStart(2, "0");
        const min = String(now.getMinutes()).padStart(2, "0");
        const titlePart = slugifyFilePart(getCurrentExportTitle());
        return `${titlePart}-${yyyy}${mm}${dd}-${hh}${min}.pdf`;
    }

    // Purpose: Fetches and prepares data needed by the UI flow that calls this function.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function loadHtml2PdfLibrary() {
        if (window.html2pdf) {
            return Promise.resolve();
        }

        const existing = document.querySelector('script[data-lib="html2pdf"]');
        if (existing) {
            return new Promise((resolve, reject) => {
                existing.addEventListener("load", () => resolve(), { once: true });
                existing.addEventListener("error", () => reject(new Error("html2pdf load failed")), { once: true });
            });
        }

        return new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = "https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js";
            script.async = true;
            script.dataset.lib = "html2pdf";
            script.addEventListener("load", () => resolve(), { once: true });
            script.addEventListener("error", () => reject(new Error("html2pdf load failed")), { once: true });
            document.head.appendChild(script);
        });
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function addPdfFooter(pdf) {
        if (!pdf || !pdf.internal || !pdf.internal.getNumberOfPages) {
            return;
        }

        const totalPages = pdf.internal.getNumberOfPages();
        const footerText = tr("publish.logs.footerText", "IMX Technologie Copyright © 2026");

        for (let page = 1; page <= totalPages; page += 1) {
            pdf.setPage(page);

            const pageWidth = pdf.internal.pageSize.getWidth();
            const pageHeight = pdf.internal.pageSize.getHeight();
            const centerX = pageWidth / 2;
            const rightX = pageWidth - 8;
            const footerY = pageHeight - 5;

            pdf.setFontSize(9);
            pdf.setTextColor(110, 118, 123);
            pdf.text(footerText, centerX, footerY, { align: "center" });
            pdf.text(`(${page}/${totalPages})`, rightX, footerY, { align: "right" });
        }
    }

    async function downloadPublishLogsPdf() {
        await loadHtml2PdfLibrary();

        if (!window.html2pdf || typeof window.html2pdf !== "function") {
            throw new Error(tr("publish.logs.pdfLibUnavailable", "Librairie PDF indisponible."));
        }

        const wrapper = document.createElement("div");
        wrapper.style.position = "fixed";
        wrapper.style.left = "0";
        wrapper.style.top = "0";
        wrapper.style.width = "210mm";
        wrapper.style.opacity = "0";
        wrapper.style.pointerEvents = "none";
        wrapper.style.zIndex = "-1";
        const exportNode = buildPublishLogsExportElement();
        wrapper.appendChild(exportNode);
        document.body.appendChild(wrapper);

        try {
            const filename = buildExportFilename();
            const sourceNode = exportNode;
            const options = {
                margin: [8, 8, 14, 8],
                filename,
                image: { type: "jpeg", quality: 0.98 },
                html2canvas: { scale: 2, useCORS: true },
                jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
                pagebreak: { mode: ["css", "legacy"] }
            };

            const worker = window.html2pdf().set(options).from(sourceNode).toPdf();
            await worker.get("pdf").then((pdf) => {
                addPdfFooter(pdf);
            });
            await worker.save();
        } finally {
            wrapper.remove();
        }
    }

    async function exportPublishLogsToPdf() {
        if (!els.publishLogsList) {
            return;
        }

        const hasLogs = els.publishLogsList.querySelector(".publish-log-item");
        if (!hasLogs) {
            setPublishStatus(tr("publish.logs.nothingToExport", "Aucun log a exporter."), true);
            return;
        }

        try {
            setPublishStatus(tr("publish.logs.exportInProgress", "Generation du PDF en cours..."), false);
            await downloadPublishLogsPdf();
            setPublishStatus(tr("publish.logs.exportDone", "PDF telecharge."), false);
        } catch (error) {
            const message = error && error.message ? error.message : tr("publish.logs.exportFailed", "Echec de l'export PDF.");
            setPublishStatus(tr("publish.logs.exportFailedWithError", "Echec de l'export PDF: {error}", { error: message }), true);
        }
    }

    async function exportQuestionLogsToJson() {
        if (activePublishLogsTab !== LOGS_TAB_QUESTIONS || isJsonExportInFlight) {
            return;
        }
        isJsonExportInFlight = true;
        updateLogsActionsVisibility();
        try {
            setPublishStatus(tr("publish.logs.jsonExportInProgress", "Preparing JSON..."), false);
            const entries = await fetchJson(`${BACKEND_URL}/api/download_log`, {
                headers: { ...authHeaders() }
            });
            if (!Array.isArray(entries)) {
                throw new Error(tr("publish.logs.jsonExportInvalidData", "Invalid conversation history response."));
            }
            const blob = new Blob([JSON.stringify(entries, null, 2)], { type: "application/json;charset=utf-8" });
            const objectUrl = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            try {
                anchor.href = objectUrl;
                anchor.download = "question_logs.json";
                document.body.appendChild(anchor);
                anchor.click();
            } finally {
                anchor.remove();
                URL.revokeObjectURL(objectUrl);
            }
            setPublishStatus(tr("publish.logs.jsonExportDone", "JSON downloaded."), false);
        } catch (error) {
            setPublishStatus(tr("publish.logs.jsonExportFailedWithError", "JSON export failed: {error}", {
                error: error.message
            }), true);
        } finally {
            isJsonExportInFlight = false;
            updateLogsActionsVisibility();
        }
    }

    // Purpose: Attaches event listeners and links UI controls to their handlers.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function bindPublishExportButton() {
        if (els.publishExportLogs && els.publishExportLogs.dataset.bound !== "1") {
            els.publishExportLogs.dataset.bound = "1";
            els.publishExportLogs.addEventListener("click", exportPublishLogsToPdf);
        }
        if (els.publishExportJsonLogs && els.publishExportJsonLogs.dataset.bound !== "1") {
            els.publishExportJsonLogs.dataset.bound = "1";
            els.publishExportJsonLogs.addEventListener("click", exportQuestionLogsToJson);
        }
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function ensurePublishSectionMounted() {
        if (document.getElementById("publish-section")) {
            hydratePublishElements();
            ensurePublishRefreshControl();
            bindPublishLogsTabButtons();
            bindPublishRefreshButton();
            bindPublishResetButton();
            bindPublishExportButton();
            bindPublishScheduleControls();
            syncPublishLogsTabButtons();
            applyPublishTranslations();
            return;
        }

        const panel = document.getElementById("download-manager-panel");
        if (!panel) {
            return;
        }

        const publishSection = document.createElement("section");
        publishSection.id = "publish-section";
        publishSection.className = "publish-section";
        publishSection.setAttribute("aria-label", "Publication");
        publishSection.style.display = "none";
        publishSection.innerHTML = `
            <div class="publish-controls-card">
                <h2>${escapeHtml(tr("publish.ui.sectionTitle", "Publier"))}</h2>
                <div class="publish-controls-grid">
                    <div class="download-control-group actions" style="display:none;">
                        <button id="publish-submit" class="dm-btn primary" type="button">${escapeHtml(tr("publish.confirm.action", "Publier"))}</button>
                    </div>
                </div>

                <div class="publish-schedule-panel">
                    <div class="publish-schedule-header">
                        <h3>${escapeHtml(tr("publish.schedule.title", "Planifier la publication"))}</h3>
                    </div>
                    <div class="publish-schedule-grid">
                        <div class="publish-schedule-field">
                            <label for="publish-schedule-recurrence">${escapeHtml(tr("publish.schedule.frequency", "Fréquence"))}</label>
                            <select id="publish-schedule-recurrence" class="publish-schedule-select">
                                <option value="once">${escapeHtml(tr("publish.schedule.once", "Une fois"))}</option>
                                <option value="daily">${escapeHtml(tr("publish.schedule.daily", "Tous les jours"))}</option>
                                <option value="weekly">${escapeHtml(tr("publish.schedule.weekly", "Chaque semaine"))}</option>
                            </select>
                        </div>
                        <div id="publish-schedule-date-field" class="publish-schedule-field">
                            <label for="publish-schedule-date">${escapeHtml(tr("publish.schedule.date", "Date"))}</label>
                            <input id="publish-schedule-date" type="date" />
                        </div>
                        <div class="publish-schedule-field">
                            <label for="publish-schedule-time">${escapeHtml(tr("publish.schedule.time", "Heure"))}</label>
                            <input id="publish-schedule-time" type="time" value="09:00" />
                        </div>
                        <div id="publish-schedule-weekday-field" class="publish-schedule-field" style="display:none;">
                            <label for="publish-schedule-weekday">${escapeHtml(tr("publish.schedule.weekday", "Jour"))}</label>
                            <select id="publish-schedule-weekday" class="publish-schedule-select">
                                <option value="0">${escapeHtml(tr("publish.schedule.weekday0", "Dimanche"))}</option>
                                <option value="1">${escapeHtml(tr("publish.schedule.weekday1", "Lundi"))}</option>
                                <option value="2">${escapeHtml(tr("publish.schedule.weekday2", "Mardi"))}</option>
                                <option value="3">${escapeHtml(tr("publish.schedule.weekday3", "Mercredi"))}</option>
                                <option value="4">${escapeHtml(tr("publish.schedule.weekday4", "Jeudi"))}</option>
                                <option value="5">${escapeHtml(tr("publish.schedule.weekday5", "Vendredi"))}</option>
                                <option value="6">${escapeHtml(tr("publish.schedule.weekday6", "Samedi"))}</option>
                            </select>
                        </div>
                        <div class="publish-schedule-field publish-schedule-action">
                            <label>&nbsp;</label>
                            <button id="publish-schedule-submit" class="dm-btn secondary" type="button">${escapeHtml(tr("publish.schedule.submitAction", "Publier"))}</button>
                        </div>
                    </div>
                    <div class="publish-schedule-list-wrap">
                        <div class="publish-schedule-list-header">
                            <span>${escapeHtml(tr("publish.schedule.listTitle", "Planifications actives"))}</span>
                            <button id="publish-schedule-refresh" class="dm-btn secondary publish-schedule-refresh" type="button">${escapeHtml(tr("publish.schedule.refresh", "Rafraichir"))}</button>
                        </div>
                        <div id="publish-schedule-list" class="publish-schedule-list">
                            <p class="publish-schedule-empty">${escapeHtml(tr("publish.schedule.loading", "Chargement..."))}</p>
                        </div>
                    </div>
                </div>

                <div id="publish-progress-wrap" class="publish-progress-wrap" style="display:none;">
                    <div class="publish-progress-main">
                        <div class="publish-progress-track">
                            <div id="publish-progress-bar" class="publish-progress-bar" style="width:0%;"></div>
                        </div>
                        <div id="publish-progress-text" class="publish-progress-text">0%</div>
                        <div id="publish-progress-message" class="publish-progress-message" hidden></div>
                    </div>
                </div>

                <p id="publish-status" class="status-message">${escapeHtml(tr("publish.status.ready", "Prêt."))}</p>
                <p id="publish-finish-message" class="publish-finish-message" hidden></p>
            </div>

            <div class="publish-logs-card" aria-live="polite">
                <div class="publish-logs-header">
                    <h3>${escapeHtml(tr("publish.ui.logsTitle", "Historique d'activite"))}</h3>
                    <div class="publish-logs-actions">
                        <button id="publish-refresh-logs" class="dm-btn secondary publish-refresh-logs-btn" type="button">${escapeHtml(tr("publish.logs.refresh", "Refresh"))}</button>
                        <button id="publish-reset-logs" class="dm-btn secondary publish-reset-logs-btn" type="button">${escapeHtml(tr("publish.logs.reset", "Reinit"))}</button>
                        <button id="publish-export-logs" class="dm-btn primary publish-export-logs-btn" type="button">${escapeHtml(tr("publish.logs.export", "Export PDF"))}</button>
                        <button id="publish-export-json-logs" class="dm-btn primary publish-export-logs-btn" type="button">${escapeHtml(tr("publish.logs.exportJson", "Export JSON"))}</button>
                    </div>
                </div>
                <div id="publish-logs-tabs" class="publish-logs-tabs">
                    <button id="publish-logs-tab-questions" class="publish-logs-tab" type="button" data-tab="${LOGS_TAB_QUESTIONS}">${escapeHtml(tr("publish.logs.tabs.questions", "Questions"))}</button>
                    <button id="publish-logs-tab-publish" class="publish-logs-tab" type="button" data-tab="${LOGS_TAB_PUBLISH}">${escapeHtml(tr("publish.logs.tabs.publish", "Publications"))}</button>
                </div>
                <div id="publish-logs-list" class="publish-logs-list">
                    <p class="publish-log-empty">${escapeHtml(tr("publish.logs.loading", "Chargement des logs..."))}</p>
                </div>
            </div>
        `;

        panel.appendChild(publishSection);
        hydratePublishElements();

        bindPublishSubmitButton();
        ensurePublishRefreshControl();
        bindPublishLogsTabButtons();
        bindPublishRefreshButton();
        bindPublishResetButton();
        bindPublishExportButton();
        bindPublishScheduleControls();
        initializePublishLogsTabDefault();
        syncPublishLogsTabButtons();
    }

    const TOKEN_KEY = "nutrifaq_admin_bearer_token";
    const USE_WORKFLOW_EVENTS = true;
    let indexingAbortController = null;
    let statusRequestInFlight = false;
    let isIndexingRunning = false;
    let indexingProgressSource = "manual";
    let currentStepKey = null;
    let currentStepPercent = 0;
    let hasObservedRunningStatus = false;
    let currentFiles = [];
    let workflowEventsAbortController = null;
    let workflowEventsReconnectTimer = null;
    let workflowEventsBuffer = "";
    let lastPublishTerminalEventToken = null;

    const STEP_LABELS = {
        extract_docx: "downloadManager.steps.extract_docx",
        extract_references: "downloadManager.steps.extract_references",
        generate_questions: "downloadManager.steps.generate_questions",
        index_chromadb_json: "downloadManager.steps.index_chromadb_json"
    };

    // Purpose: Fetches and prepares data needed by the UI flow that calls this function.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function getStepLabel(stepKey) {
        const fallbacks = {
            extract_docx: "Extraction des documents",
            extract_references: "Extraction des references",
            generate_questions: "Generation des questions",
            index_chromadb_json: "Indexation ChromaDB"
        };
        const key = STEP_LABELS[stepKey];
        return key ? tr(key, fallbacks[stepKey] || stepKey) : (fallbacks[stepKey] || stepKey);
    }

    const STEP_PROGRESS = {
        extract_docx: 18,
        extract_references: 34,
        generate_questions: 74,
        index_chromadb_json: 92
    };

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function hasSweetAlert() {
        return Boolean(window.Swal && typeof window.Swal.fire === "function");
    }

    async function confirmAction({ title, text, confirmText, cancelText }) {
        if (hasSweetAlert()) {
            const result = await window.Swal.fire({
                title,
                text,
                icon: "warning",
                showCancelButton: true,
                confirmButtonText: confirmText || tr("downloadManager.confirm.default", "Confirmer"),
                cancelButtonText: cancelText || tr("downloadManager.confirm.cancel", "Annuler"),
                reverseButtons: true,
            });
            return Boolean(result.isConfirmed);
        }
        return confirm(text || title);
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function showAlertMessage(message, isError) {
        if (hasSweetAlert()) {
            return window.Swal.fire({
                title: isError
                    ? tr("downloadManager.alert.errorTitle", "Erreur")
                    : tr("downloadManager.alert.infoTitle", "Information"),
                text: message,
                icon: isError ? "error" : "info",
                confirmButtonText: tr("downloadManager.alert.ok", "OK"),
            });
        }
        alert(message);
        return Promise.resolve();
    }

    // Purpose: Updates UI or local state so downstream interactions stay consistent.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function setIndexingProgress(value, text) {
        const clamped = Math.max(0, Math.min(100, Number(value) || 0));
        if (els.indexingProgressBar) {
            els.indexingProgressBar.style.width = `${clamped}%`;
        }
        if (els.indexingProgressText) {
            els.indexingProgressText.textContent = text || `${clamped}%`;
        }
        if (els.indexingProgressBarPublish) {
            els.indexingProgressBarPublish.style.width = `${clamped}%`;
        }
        if (els.indexingProgressTextPublish) {
            els.indexingProgressTextPublish.textContent = text || `${clamped}%`;
        }
    }

    function setIndexingProgressVisible(isVisible) {
        const visible = Boolean(isVisible);
        const showIndexer = visible && indexingProgressSource === "manual";
        const showPublish = visible && indexingProgressSource === "scheduled";
        if (els.indexingProgressWrap) {
            els.indexingProgressWrap.classList.toggle("is-visible", showIndexer);
        }
        if (els.indexingProgressWrapPublish) {
            els.indexingProgressWrapPublish.classList.toggle("is-visible", showPublish);
        }
    }

    function hideIndexingProgressForPublishingPhase() {
        stopIndexingStatusPolling();
        setIndexingProgressVisible(false);
    }

    function setIndexingCancelEnabled(isEnabled) {
        if (!els.cancelIndexing) {
            return;
        }
        els.cancelIndexing.disabled = !Boolean(isEnabled);
    }

    // Purpose: Updates UI or local state so downstream interactions stay consistent.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function setDownloadStatusRowDisabled(isDisabled) {
        const row = document.querySelector("#download-section .download-status-row");
        if (!row) {
            return;
        }

        const disabled = Boolean(isDisabled);
        row.classList.toggle("is-disabled", disabled);
        row.setAttribute("aria-disabled", String(disabled));
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function beginIndexingProgress(source) {
        indexingProgressSource = source === "scheduled" ? "scheduled" : "manual";
        isIndexingRunning = true;
        hasObservedRunningStatus = false;
        setDownloadStatusRowDisabled(true);
        currentStepKey = null;
        currentStepPercent = 0;

        const preparingText = tr("downloadManager.progress.preparing", "Préparation...");
        if (els.indexingProgressBar) {
            els.indexingProgressBar.style.width = "0%";
        }
        if (els.indexingProgressText) {
            els.indexingProgressText.textContent = preparingText;
        }
        setIndexingProgressVisible(true);
        if (els.startIndexing) {
            els.startIndexing.disabled = true;
            els.startIndexing.textContent = tr("downloadManager.buttons.indexingInProgress", "Indexage en cours...");
        }
        setIndexingCancelEnabled(true);

        setIndexingProgress(0, preparingText);
        if (indexingProgressSource === "scheduled") {
            setPublishStatus(
                tr("downloadManager.status.indexingInProgress", "Indexation en cours... cela peut prendre plusieurs minutes."),
                false
            );
        }

        startIndexingStatusPolling();
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function finishIndexingProgress(success) {
        isIndexingRunning = false;
        hasObservedRunningStatus = false;
        setDownloadStatusRowDisabled(false);
        currentStepKey = null;
        currentStepPercent = 0;
        stopIndexingStatusPolling();

        setIndexingProgress(100, success
            ? tr("downloadManager.progress.completed", "Terminé")
            : tr("downloadManager.progress.interrupted", "Interrompu"));

        if (els.startIndexing) {
            els.startIndexing.disabled = false;
            els.startIndexing.textContent = tr("downloadManager.buttons.startIndexing", "Démarrer un indexage");
        }
        setIndexingCancelEnabled(false);

        window.setTimeout(() => {
            setIndexingProgressVisible(false);
            setIndexingProgress(0, "0%");
        }, success ? 1200 : 2000);
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function stopIndexingStatusPolling() {
        // Polling removed: no interval to stop.
    }

    async function refreshIndexingStatus() {
        if (!isIndexingRunning || statusRequestInFlight) {
            return;
        }
        statusRequestInFlight = true;
        try {
            const payload = await fetchJson(`${BACKEND_URL}/api/database/indexing/status`, {
                headers: {
                    ...authHeaders()
                }
            });

            const regen = payload && payload.indexing ? payload.indexing : {};
            const wasCancelled = Boolean(regen.cancel_requested);
            if (wasCancelled) {
                stopIndexingStatusPolling();
                finishIndexingProgress(false);
                const cancelledText = tr("downloadManager.status.indexingCancelled", "Indexage annulé.");
                setStatus(cancelledText, true);
                if (indexingProgressSource === "scheduled") {
                    setPublishStatus(cancelledText, true);
                }
                return;
            }

            if (regen.running) {
                hasObservedRunningStatus = true;
            }

            if (!regen.running) {
                if (!hasObservedRunningStatus) {
                    return;
                }
                stopIndexingStatusPolling();
                const completedStatus = tr("downloadManager.progress.completed", "Terminé");
                setStatus(
                    tr(
                        "downloadManager.status.indexingCompleted",
                        "Indexation terminée. Statut : {status}",
                        { status: completedStatus }
                    ),
                    false
                );
                if (indexingProgressSource === "scheduled") {
                    setPublishStatus(
                        tr(
                            "downloadManager.status.indexingCompleted",
                            "Indexation terminée. Statut : {status}",
                            { status: completedStatus }
                        ),
                        false
                    );
                }
                finishIndexingProgress(true);
                return;
            }

            const stepKey = regen.current_step || null;
            const liveProgressPercent = Number.isFinite(Number(regen.progress_percent))
                ? Number(regen.progress_percent)
                : null;
            const liveProgressValue = Number.isFinite(Number(regen.progress_value))
                ? Number(regen.progress_value)
                : null;
            const liveProgressTotal = Number.isFinite(Number(regen.progress_total))
                ? Number(regen.progress_total)
                : null;
            const liveProgressKind = regen.progress_kind || "";

            currentStepKey = stepKey;
            if (liveProgressPercent !== null) {
                currentStepPercent = Math.max(0, Math.min(100, liveProgressPercent));
            } else if (liveProgressTotal && liveProgressValue !== null) {
                currentStepPercent = Math.max(0, Math.min(100, (liveProgressValue / liveProgressTotal) * 100));
            } else {
                currentStepPercent = 0;
            }

            const label = stepKey
                ? (regen.current_step_label || getStepLabel(stepKey))
                : tr("downloadManager.status.indexingInProgress", "Indexage en cours...");
            const metricUnit = liveProgressKind === "tokens"
                ? "tokens"
                : (liveProgressKind === "files" ? "fichiers" : "questions");
            const metricText = liveProgressTotal && liveProgressValue !== null
                ? ` (${Math.round(liveProgressValue)}/${Math.round(liveProgressTotal)} ${metricUnit})`
                : "";
            const displayText = `${label}${metricText} (${Math.round(currentStepPercent)}%)`;
            setIndexingProgressVisible(true);
            if (indexingProgressSource !== "scheduled") {
                setStatus(
                    tr("downloadManager.status.indexingInProgress", "Indexage en cours... cela peut prendre plusieurs minutes."),
                    false
                );
            }
            if (indexingProgressSource === "scheduled") {
                setPublishStatus(
                    tr("downloadManager.status.indexingInProgress", "Indexation en cours... cela peut prendre plusieurs minutes."),
                    false
                );
            }
            setIndexingProgress(currentStepPercent, displayText);
        } catch (_) {
            // Ignore transient status polling errors while indexing is running.
        } finally {
            statusRequestInFlight = false;
        }
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function startIndexingStatusPolling() {
        if (isScheduleCancellationInFlight) {
            return;
        }
        // Polling removed. Keep a one-shot status refresh for transition windows.
        refreshIndexingStatus().catch(() => {
            // Ignore transient refresh failures.
        });
    }

    async function resumeIndexingIfRunning() {
        try {
            const payload = await fetchJson(`${BACKEND_URL}/api/database/indexing/status`, {
                headers: {
                    ...authHeaders()
                }
            });
            const regen = payload && payload.indexing ? payload.indexing : {};
            if (!regen.running) {
                return;
            }
            if (!isIndexingRunning) {
                beginIndexingProgress("scheduled");
            }
            const stepKey = regen.current_step || null;
            const stepLabel = stepKey ? (regen.current_step_label || getStepLabel(stepKey)) : tr("downloadManager.status.indexingInProgress", "Indexage en cours...");
            const percent = Number.isFinite(Number(regen.progress_percent))
                ? Number(regen.progress_percent)
                : (
                    Number.isFinite(Number(regen.progress_value)) && Number.isFinite(Number(regen.progress_total)) && Number(regen.progress_total) > 0
                        ? (Number(regen.progress_value) / Number(regen.progress_total)) * 100
                        : 0
                );
            const displayText = stepKey
                ? `${stepLabel} (${Math.round(percent)}%)`
                : `${tr("downloadManager.status.indexingInProgress", "Indexage en cours...")} (${Math.round(percent)}%)`;
            setIndexingProgress(percent, displayText);
            setStatus(displayText, false);
            if (indexingProgressSource === "scheduled") {
                setPublishStatus(
                    tr("downloadManager.status.indexingInProgress", "Indexation en cours... cela peut prendre plusieurs minutes."),
                    false
                );
            }
            setIndexingProgressVisible(true);
            await refreshIndexingStatus();
        } catch (_) {
            // Ignore status bootstrap errors on page load.
        }
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function hideIntegratedPanels() {
        const downloadPanel = document.getElementById("download-manager-panel");
        const authPanel = document.getElementById("azure-auth-panel");
        stopPublishScheduleAutoRefresh();
        if (downloadPanel) {
            downloadPanel.style.display = "none";
        }
        if (authPanel) {
            authPanel.style.display = "none";
        }
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function localizeMessageWithKey(messageKey, fallbackText, params) {
        if (!messageKey || typeof messageKey !== "string") {
            return tr("publish.status.error", fallbackText, params);
        }
        return tr(messageKey, fallbackText, params);
    }

    // Purpose: Updates UI or local state so downstream interactions stay consistent.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function setPublishStatus(message, isError) {
        if (!els.publishStatus) {
            return;
        }
        els.publishStatus.textContent = message;
        els.publishStatus.classList.toggle("error", Boolean(isError));
    }

    // Purpose: Updates UI or local state so downstream interactions stay consistent.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function setPublishControlsDisabled(isDisabled) {
        const disabled = Boolean(isDisabled);
        if (!els.publishSection) {
            return;
        }

        const grid = els.publishSection.querySelector(".publish-controls-grid");
        if (grid) {
            grid.classList.toggle("is-disabled", disabled);
            grid.setAttribute("aria-disabled", String(disabled));
            const controls = grid.querySelectorAll("button, select, input, textarea");
            controls.forEach((control) => {
                control.disabled = disabled;
            });
        }

        if (els.publishCancel) {
            els.publishCancel.disabled = !disabled;
            els.publishCancel.style.display = disabled ? "inline-flex" : "none";
        }
    }

    // Purpose: Updates UI or local state so downstream interactions stay consistent.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function setSuggestedPanelEmpty(isEmpty) {
        const panel = document.getElementById("suggested-questions-panel");
        if (!panel) {
            return;
        }
        panel.classList.toggle("panel-empty", Boolean(isEmpty));
    }

    // Purpose: Fetches and prepares data needed by the UI flow that calls this function.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function getDownloadViewSections() {
        const activeDownloadSection = document.getElementById("download-section");
        if (activeDownloadSection) {
            return activeDownloadSection.querySelectorAll("section");
        }

        return [];
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function activateInstructionsView() {
        if (isCollaborator()) {
            activateTesterView();
            return;
        }
        const panel = document.getElementById("download-manager-panel");
        const chatContainer = document.getElementById("chat-container");
        const chatMainLayout = document.getElementById("chat-main-layout");
        const chatInputArea = document.getElementById("chat-input-area");
        const emptyState = document.getElementById("empty-state");
        const chatTopSpacer = document.getElementById("chat-top-spacer");
        const mainPane = document.querySelector(".main-pane");
        const chatSection = document.getElementById("chat-section");
        const downloadSection = document.getElementById("download-section");

        hideIntegratedPanels();

        if (mainPane) {
            mainPane.classList.add("non-chat-mode");
        }

        if (chatMainLayout) {
            chatMainLayout.style.display = "none";
        }
        if (chatInputArea) {
            chatInputArea.style.display = "none";
        }

        const panelSections = panel ? panel.querySelectorAll("section") : [];
        panelSections.forEach((section) => {
            section.style.display = (section.id === "instructions-section") ? "flex" : "none";
        });

        if (chatSection) {
            chatSection.style.display = "none";
        }
        if (downloadSection) {
            downloadSection.style.display = "none";
        }
        if (els.instructionsSection) {
            els.instructionsSection.style.display = "flex";
        }
        if (els.downloadSection) {
            els.downloadSection.style.display = "none";
        }
        if (els.publishSection) {
            els.publishSection.style.display = "none";
        }
        if (panel) {
            panel.style.display = "flex";
        }
        if (chatContainer) {
            chatContainer.classList.add("download-mode");
            chatContainer.scrollTo({ top: 0, behavior: "smooth" });
        }
        setSuggestedPanelEmpty(true);
        if (chatInputArea) {
            chatInputArea.style.display = "none";
        }
        if (emptyState) {
            emptyState.style.display = "none";
        }
        if (chatTopSpacer) {
            chatTopSpacer.style.display = "none";
        }
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function activateDownloadView() {
        if (isCollaborator()) {
            activateTesterView();
            return;
        }
        const panel = document.getElementById("download-manager-panel");
        const chatContainer = document.getElementById("chat-container");
        const chatInputArea = document.getElementById("chat-input-area");
        const emptyState = document.getElementById("empty-state");
        const chatTopSpacer = document.getElementById("chat-top-spacer");
        const mainPane = document.querySelector(".main-pane");
        const chatSection = document.getElementById("chat-section");
        const instructionsSection = document.getElementById("instructions-section");

        hideIntegratedPanels();

        if (mainPane) {
            mainPane.classList.add("non-chat-mode");
        }

        if (chatInputArea) {
            chatInputArea.style.display = "none";
        }

        if (chatSection) {
            chatSection.style.display = "none";
        }
        if (instructionsSection) {
            instructionsSection.style.display = "none";
        }

        ensurePublishSectionMounted();

        const panelSections = getDownloadViewSections();
        panelSections.forEach((section) => {
            const shouldShow = section.id === "download-section" ||
                section.classList.contains("download-dropzone-section") ||
                section.classList.contains("download-status-row") ||
                section.classList.contains("download-files-list") ||
                section.id === "indexing-progress-wrap";
            section.style.display = shouldShow ? "" : "none";
        });

        if (els.instructionsSection) {
            els.instructionsSection.style.display = "none";
        }
        if (els.downloadSection) {
            els.downloadSection.style.display = "flex";
        }
        if (els.publishSection) {
            els.publishSection.style.display = "none";
        }

        if (panel) {
            panel.style.display = "flex";
        }
        if (chatContainer) {
            chatContainer.classList.add("download-mode");
            chatContainer.scrollTo({ top: 0, behavior: "smooth" });
        }
        setSuggestedPanelEmpty(true);
        if (chatInputArea) {
            chatInputArea.style.display = "none";
        }
        if (emptyState) {
            emptyState.style.display = "none";
        }
        if (chatTopSpacer) {
            chatTopSpacer.style.display = "none";
        }
        refreshFilesForDownloadView();
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function refreshFilesForDownloadView() {
        loadFiles().catch(() => {
            // Errors are already handled inside loadFiles.
        });
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function activatePublishView() {
        if (isCollaborator()) {
            activateTesterView();
            return;
        }
        const panel = document.getElementById("download-manager-panel");
        const chatContainer = document.getElementById("chat-container");
        const chatInputArea = document.getElementById("chat-input-area");
        const emptyState = document.getElementById("empty-state");
        const mainPane = document.querySelector(".main-pane");
        const chatSection = document.getElementById("chat-section");
        const instructionsSection = document.getElementById("instructions-section");
        const downloadSection = document.getElementById("download-section");

        hideIntegratedPanels();

        if (mainPane) {
            mainPane.classList.add("non-chat-mode");
        }

        if (chatInputArea) {
            chatInputArea.style.display = "none";
        }

        ensurePublishSectionMounted();

        if (panel) {
            const panelSections = panel.querySelectorAll("section");
            panelSections.forEach((section) => {
                section.style.display = (section.id === "publish-section") ? "flex" : "none";
            });
        }

        if (chatSection) {
            chatSection.style.display = "none";
        }
        if (instructionsSection) {
            instructionsSection.style.display = "none";
        }
        if (downloadSection) {
            downloadSection.style.display = "none";
        }

        if (els.instructionsSection) {
            els.instructionsSection.style.display = "none";
        }
        if (els.downloadSection) {
            els.downloadSection.style.display = "none";
        }
        if (els.publishSection) {
            els.publishSection.style.display = "flex";
        }
        if (chatContainer) {
            chatContainer.classList.add("download-mode");
            chatContainer.scrollTo({ top: 0, behavior: "smooth" });
        }
        setSuggestedPanelEmpty(true);
        if (chatInputArea) {
            chatInputArea.style.display = "none";
        }
        if (emptyState) {
            emptyState.style.display = "none";
        }
        startPublishScheduleAutoRefresh();
        loadScheduledPublishJobs(null, true).catch(() => {
            // Ignore transient refresh failures.
        });
        syncScheduledProcessingState(null, true).catch(() => {
            // Ignore transient refresh failures.
        });
    }

    // Purpose: Keeps frontend state synchronized with server or shared UI state.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function syncSuggestedPanelToggleButton() {
        const button = document.getElementById("toggle-suggested-panel-btn");
        const mainPane = document.querySelector(".main-pane");
        if (!button || !mainPane) {
            return;
        }
        if (isCollaborator()) {
            button.hidden = true;
            button.style.display = "none";
            return;
        }

        const isCollapsed = mainPane.classList.contains("suggested-panel-collapsed");
        button.setAttribute("aria-label", isCollapsed ? "Afficher la liste des questions" : "Masquer la liste des questions");
        button.title = isCollapsed ? "Afficher la liste des questions" : "Masquer la liste des questions";
        button.innerHTML = isCollapsed
            ? '<i class="bi bi-question-circle"></i>'
            : '<i class="bi bi-question-circle-fill"></i>';
        button.style.display = "inline-flex";
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function toggleSuggestedQuestionsPanel() {
        const mainPane = document.querySelector(".main-pane");
        if (!mainPane) {
            return;
        }
        mainPane.classList.toggle("suggested-panel-collapsed");
        syncSuggestedPanelToggleButton();
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function refreshSuggestedQuestionsForChatView() {
        const loader = window.ChatModule && window.ChatModule.loadSuggestedQuestions;
        if (typeof loader !== "function") {
            return;
        }

        loader().catch(() => {
            // Keep navigation responsive even if refresh fails.
        });
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function activateTesterView() {
        const chatContainer = document.getElementById("chat-container");
        const chatMainLayout = document.getElementById("chat-main-layout");
        const chatInputArea = document.getElementById("chat-input-area");
        const emptyState = document.getElementById("empty-state");
        const mainPane = document.querySelector(".main-pane");
        const chatSection = document.getElementById("chat-section");
        const instructionsSection = document.getElementById("instructions-section");
        const downloadSection = document.getElementById("download-section");
        const publishSection = document.getElementById("publish-section");

        hideIntegratedPanels();
        if (mainPane) {
            mainPane.classList.remove("non-chat-mode");
            const isMobile = typeof window.matchMedia === "function" && window.matchMedia("(max-width: 768px)").matches;
            mainPane.classList.toggle("suggested-panel-collapsed", isMobile);
        }
        if (chatSection) {
            chatSection.style.display = "grid";
        }
        if (instructionsSection) {
            instructionsSection.style.display = "none";
        }
        if (downloadSection) {
            downloadSection.style.display = "none";
        }
        if (publishSection) {
            publishSection.style.display = "none";
        }
        const suggestedQuestionsPanel = document.getElementById("suggested-questions-panel");
        const suggestedPanelToggle = document.getElementById("toggle-suggested-panel-btn");
        if (isCollaborator()) {
            if (suggestedQuestionsPanel) {
                suggestedQuestionsPanel.hidden = true;
                suggestedQuestionsPanel.style.display = "none";
            }
            if (suggestedPanelToggle) {
                suggestedPanelToggle.hidden = true;
                suggestedPanelToggle.style.display = "none";
            }
        }
        if (chatContainer) {
            chatContainer.classList.remove("download-mode");
            chatContainer.scrollTo({ top: 0, behavior: "smooth" });
        }
        if (chatMainLayout) {
            chatMainLayout.style.display = "grid";
        }
        setSuggestedPanelEmpty(false);
        if (chatInputArea) {
            chatInputArea.style.display = "flex";
        }
        if (emptyState && !document.querySelector("#chat-container .message")) {
            emptyState.style.display = "";
        }
        syncSuggestedPanelToggleButton();
        refreshSuggestedQuestionsForChatView();
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function activateAuthView() {
        const authPanel = document.getElementById("azure-auth-panel");
        const chatContainer = document.getElementById("chat-container");
        const chatInputArea = document.getElementById("chat-input-area");
        const emptyState = document.getElementById("empty-state");
        const chatTopSpacer = document.getElementById("chat-top-spacer");

        hideIntegratedPanels();

        if (authPanel) {
            authPanel.style.display = "block";
        }
        if (chatContainer) {
            chatContainer.classList.add("download-mode");
            chatContainer.scrollTo({ top: 0, behavior: "smooth" });
        }
        setSuggestedPanelEmpty(true);
        if (chatInputArea) {
            chatInputArea.style.display = "none";
        }
        if (emptyState) {
            emptyState.style.display = "none";
        }
        if (chatTopSpacer) {
            chatTopSpacer.style.display = "none";
        }
    }

    // Purpose: Attaches event listeners and links UI controls to their handlers.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function bindNavigationToggles() {
        const instructionsLink = document.getElementById("instructions-link");
        const downloadLink = document.getElementById("download-link");
        const testerLink = document.getElementById("tester-link");
        const authLink = document.getElementById("auth-link");
        const validateLink = document.getElementById("validate-link");
        const toggleSuggestedPanelButton = document.getElementById("toggle-suggested-panel-btn");
        const closeSuggestedPanelButton = document.getElementById("close-suggested-panel-btn");
        const chatContainer = document.getElementById("chat-container");

        if (toggleSuggestedPanelButton) {
            toggleSuggestedPanelButton.addEventListener("click", (event) => {
                event.preventDefault();
                event.stopPropagation();
                toggleSuggestedQuestionsPanel();
            });
        }

        if (chatContainer) {
            chatContainer.addEventListener("click", (event) => {
                const isMobile = typeof window.matchMedia === "function" && window.matchMedia("(max-width: 768px)").matches;
                if (!isMobile) {
                    return;
                }

                if (event.target && event.target.closest("#toggle-suggested-panel-btn")) {
                    return;
                }

                const mainPane = document.querySelector(".main-pane");
                if (!mainPane || mainPane.classList.contains("suggested-panel-collapsed")) {
                    return;
                }

                mainPane.classList.add("suggested-panel-collapsed");
                syncSuggestedPanelToggleButton();
            });
        }

        if (closeSuggestedPanelButton) {
            closeSuggestedPanelButton.addEventListener("click", (event) => {
                event.preventDefault();
                event.stopPropagation();
                const isMobile = typeof window.matchMedia === "function" && window.matchMedia("(max-width: 768px)").matches;
                if (!isMobile) {
                    return;
                }
                const mainPane = document.querySelector(".main-pane");
                if (!mainPane) {
                    return;
                }
                mainPane.classList.add("suggested-panel-collapsed");
                syncSuggestedPanelToggleButton();
            });
        }

        if (instructionsLink) {
            instructionsLink.addEventListener("click", (event) => {
                event.preventDefault();
                activateInstructionsView();
            });
        }

        if (downloadLink) {
            downloadLink.addEventListener("click", (event) => {
                event.preventDefault();
                activateDownloadView();
            });
        }

        if (testerLink) {
            testerLink.addEventListener("click", (event) => {
                event.preventDefault();
                activateTesterView();
            });
        }

        if (authLink) {
            authLink.addEventListener("click", (event) => {
                event.preventDefault();
                activateAuthView();
            });
        }

        if (validateLink) {
            validateLink.addEventListener("click", async (event) => {
                event.preventDefault();
                activatePublishView();
                await Promise.allSettled([loadPublishModels(), loadActivePublishLogs()]);
            });
        }
    }

    // Purpose: Attaches event listeners and links UI controls to their handlers.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function bindTokenSync() {
        window.addEventListener("nutrifaq:admin-token-updated", (event) => {
            const token = (event.detail && event.detail.token) || "";
            if (token) {
                localStorage.setItem(TOKEN_KEY, token);
            } else {
                localStorage.removeItem(TOKEN_KEY);
            }
            if (!token || token !== confirmedAdminToken) {
                confirmedAdminToken = "";
                initializedAdminToken = "";
                stopWorkflowEventsStream();
            }
        });
        window.addEventListener("nutrifaq:user-role-updated", (event) => {
            const wasCollaborator = isCollaborator();
            const role = String(event.detail && event.detail.role || "").trim().toLowerCase();
            const roleToken = event.detail && event.detail.token || "";
            if (roleToken && roleToken !== getToken()) {
                return;
            }
            currentUserRole = role || getStoredUserRole();
            confirmedAdminToken = role === "admin" && roleToken ? roleToken : "";
            applyCollaboratorRestrictions();
            if (isCollaborator() && !wasCollaborator) {
                activateTesterView();
            }
            if (!confirmedAdminToken) {
                initializedAdminToken = "";
                stopWorkflowEventsStream();
                return;
            }
            if (initializedAdminToken !== confirmedAdminToken) {
                initializedAdminToken = confirmedAdminToken;
                restorePublishUiFromServer();
                loadFiles();
                resumeIndexingIfRunning();
            }
            startWorkflowEventsStream();
        });
    }

    // Purpose: Initializes module behavior and wires startup dependencies.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function initializeLandingView() {
        if (isCollaborator()) {
            activateTesterView();
            return;
        }
        const hasAnyExplicitView = window.location.hash && window.location.hash !== "#";
        if (hasAnyExplicitView) {
            return;
        }
        activateInstructionsView();
    }

    // Purpose: Updates UI or local state so downstream interactions stay consistent.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function setStatus(message, isError) {
        if (!els.statusMessage) {
            return;
        }
        els.statusMessage.textContent = message;
        els.statusMessage.classList.toggle("error", Boolean(isError));
    }

    function showIndexingActionLoading() {
        if (!els.indexingActionLoadingOverlay) {
            return;
        }
        indexingActionLoadingCount += 1;
        els.indexingActionLoadingOverlay.hidden = false;
    }

    function hideIndexingActionLoading() {
        if (!els.indexingActionLoadingOverlay) {
            return;
        }
        indexingActionLoadingCount = Math.max(0, indexingActionLoadingCount - 1);
        if (indexingActionLoadingCount === 0) {
            els.indexingActionLoadingOverlay.hidden = true;
        }
    }

    // Purpose: Keeps frontend state synchronized with server or shared UI state.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function syncPublishReadyLabelWithTranslations() {
        if (!els.publishStatus) {
            return;
        }
        const current = String(els.publishStatus.textContent || "").trim();
        if (current === "" || current === "Pret." || current === "Prêt." || current === "Ready.") {
            setPublishStatus(tr("publish.status.ready", "Prêt."), false);
        }
    }

    // Purpose: Attaches event listeners and links UI controls to their handlers.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function bindConfigLanguageSync() {
        window.addEventListener("nutrifaq:language-updated", () => {
            applyPublishTranslations();
            syncPublishReadyLabelWithTranslations();
        });
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function ensurePublishDefaults() {
        setPublishStatus(tr("publish.status.ready", "Prêt."), false);
        setPublishControlsDisabled(false);
    }

    async function loadPublishModels() {
        return;
    }

    // Purpose: Renders computed content into the DOM for the current view state.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function renderQuestionLogs(entries) {
        if (!els.publishLogsList) {
            return;
        }

        // Purpose: Renders computed content into the DOM for the current view state.
        // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
        const renderLogMarkdown = (value) => {
            const text = String(value || "").trim();
            if (!text) {
                return `<p>${escapeHtml(tr("publish.logs.responseMissing", "Reponse non disponible."))}</p>`;
            }
            if (typeof marked !== "undefined" && typeof DOMPurify !== "undefined") {
                return DOMPurify.sanitize(marked.parse(text), { ADD_ATTR: ["target"] });
            }
            const escaped = escapeHtml(text).replace(/\n/g, "<br>");
            return `<p>${escaped}</p>`;
        };

        if (!Array.isArray(entries) || !entries.length) {
            els.publishLogsList.innerHTML = `<p class="publish-log-empty">${escapeHtml(tr("publish.logs.questionsEmpty", "Aucun log de questions disponible."))}</p>`;
            return;
        }

        const rows = entries.slice().reverse().map((entry) => {
            const details = entry && typeof entry.details === "object" ? entry.details : {}; const resultDetails = entry && typeof entry.result === "object" ? entry.result : {}; const scheduledFor = details.scheduled_for || details.run_at || details.triggered_at || entry.scheduled_for || resultDetails.scheduled_for || resultDetails.run_at || resultDetails.triggered_at || entry.timestamp || "-"; const timestampRaw = String(scheduledFor);
            const modelRaw = String(entry.model_used || entry.model || tr("publish.logs.modelUnknown", "inconnu"));
            const username = String(entry.username || "").trim() || tr("publish.logs.userUnknown", "Non enregistré");
            const sessionId = String(entry.session_id || "-");
            const questionText = String(entry.question || "").trim();
            const responseText = String(entry.response || "").trim();
            const comments = Array.isArray(entry.comments)
                ? entry.comments
                    .filter((item) => item && typeof item.comment === "string" && item.comment.trim())
                : [];
            const likeValue = entry.likes && typeof entry.likes.like === "boolean" ? entry.likes.like : null;

            const likeLabel = likeValue === true
                ? tr("messages.like", "Like")
                : likeValue === false
                    ? tr("messages.dislike", "Dislike")
                    : tr("publish.logs.noVote", "Aucun vote");

            const questionHtml = questionText ? escapeHtml(questionText) : escapeHtml(tr("publish.logs.questionMissing", "Question non disponible."));
            const responseFullText = responseText || tr("publish.logs.responseMissing", "Reponse non disponible.");
            const responseFullHtml = renderLogMarkdown(responseFullText);
            const commentsHtml = comments.map((item) => `
                    <div class="publish-log-block">
                        <p class="publish-log-label">${escapeHtml(tr("messages.comment", "Commentaire"))}</p>
                        <div class="publish-log-response markdown">${renderLogMarkdown(item.comment.trim())}</div>
                    </div>
                `).join("");

            return `
                <article class="publish-log-item">
                    <div class="publish-log-meta">
                        <span><strong>${escapeHtml(tr("publish.logs.dateLabel", "Date"))}:</strong> ${escapeHtml(formatDate(timestampRaw))}</span>
                        <span><strong>${escapeHtml(tr("publish.logs.userLabel", "Utilisateur"))}:</strong> ${escapeHtml(username)}</span>
                        <span><strong>${escapeHtml(tr("publish.logs.sessionIdLabel", "ID de session"))}:</strong> ${escapeHtml(sessionId)}</span>
                        <span><strong>${escapeHtml(tr("publish.logs.modelLabel", "Modèle"))}:</strong> ${escapeHtml(modelRaw)}</span>
                        <span><strong>${escapeHtml(tr("publish.logs.voteLabel", "Vote"))}:</strong> ${escapeHtml(likeLabel)}</span>
                    </div>
                    <div class="publish-log-block">
                        <p class="publish-log-label">${escapeHtml(tr("publish.logs.questionLabel", "Question"))}</p>
                        <p class="publish-log-question">${questionHtml}</p>
                    </div>
                    <div class="publish-log-block publish-log-answer-block">
                        <p class="publish-log-label">${escapeHtml(tr("publish.logs.responseLabel", "Réponse"))}</p>
                        <div class="publish-log-response markdown">${responseFullHtml}</div>
                    </div>
                    ${commentsHtml}
                </article>
            `;
        });

        els.publishLogsList.innerHTML = rows.join("");
    }

    async function loadQuestionLogs() {
        if (!els.publishLogsList) {
            return;
        }

        els.publishLogsList.innerHTML = `<p class="publish-log-empty">${escapeHtml(tr("publish.logs.loading", "Chargement des logs..."))}</p>`;

        try {
            const data = await fetchJson(`${BACKEND_URL}/api/download_log`, {
                headers: {
                    ...authHeaders()
                }
            });
            const entries = Array.isArray(data) ? data : [];
            renderQuestionLogs(entries);
        } catch (error) {
            els.publishLogsList.innerHTML = `<p class="publish-log-empty">${escapeHtml(tr("publish.logs.questionsError", "Erreur de chargement des logs de questions : {error}", { error: error.message }))}</p>`;
        }
    }

    // Purpose: Renders computed content into the DOM for the current view state.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function renderPublishLogs(logs) {
        if (!els.publishLogsList) {
            return;
        }

        if (!Array.isArray(logs) || !logs.length) {
            els.publishLogsList.innerHTML = `<p class="publish-log-empty">${escapeHtml(tr("publish.logs.publishEmpty", "Aucun log de publication disponible."))}</p>`;
            return;
        }

        const rows = logs.slice().reverse().map((entry, index) => {
            const details = entry && typeof entry.details === "object" ? entry.details : {};
            const resultDetails = details && typeof details.result === "object"
                ? details.result
                : (entry && typeof entry.result === "object" ? entry.result : {});
            const scheduledFor = details.scheduled_for || details.run_at || details.triggered_at || entry.scheduled_for || resultDetails.scheduled_for || resultDetails.run_at || resultDetails.triggered_at || entry.timestamp || "-";
            const timestampRaw = String(scheduledFor);
            const modelRaw = String(entry.model_used || entry.model || details.model_used || details.model || tr("publish.logs.modelUnknown", "inconnu"));
            const providerRaw = String(entry.provider_used || entry.provider || details.provider_used || details.provider || tr("publish.logs.providerUnknown", "inconnu"));
            const filesCountRaw = Number(entry.files_count || details.files_count || details.uploaded_files_count || 0);
            const statusRaw = String(entry.status || details.status || resultDetails.status || entry.event || tr("publish.logs.statusUnknown", "inconnu"));
            const errorRaw = String(
                entry.error
                || details.error
                || resultDetails.error
                || (details.publish_status && details.publish_status.error)
                || (resultDetails.publish_status && resultDetails.publish_status.error)
                || ""
            ).trim();

            const ts = escapeHtml(formatDate(timestampRaw));
            const model = escapeHtml(modelRaw);
            const provider = escapeHtml(providerRaw);
            const status = escapeHtml(statusRaw);
            const filesCount = Number.isFinite(filesCountRaw) ? filesCountRaw : 0;
            const errorHtml = errorRaw
                ? `
                    <div class="publish-log-block">
                        <p class="publish-log-label">${escapeHtml(tr("publish.logs.errorDetailsLabel", "Détail de l'erreur"))}</p>
                        <p class="publish-log-response">${escapeHtml(errorRaw)}</p>
                    </div>
                `
                : "";

            return `
                <article class="publish-log-item">
                    <div class="publish-log-meta">
                        <span><strong>${escapeHtml(tr("publish.logs.dateLabel", "Date"))}:</strong> ${ts}</span>
                        <span><strong>${escapeHtml(tr("publish.logs.providerLabel", "Fournisseur"))}:</strong> ${provider}</span>
                        <span><strong>${escapeHtml(tr("publish.logs.modelLabel", "Modèle"))}:</strong> ${model}</span>
                        <span><strong>${escapeHtml(tr("publish.logs.filesLabel", "Fichiers"))}:</strong> ${filesCount}</span>
                        <span><strong>${escapeHtml(tr("publish.logs.statusLabel", "Statut"))}:</strong> ${status}</span>
                    </div>
                    ${errorHtml}
                </article>
            `;
        });

        els.publishLogsList.innerHTML = rows.join("");
    }

    async function loadPublishLogs() {
        if (!els.publishLogsList) {
            return;
        }
        els.publishLogsList.innerHTML = `<p class="publish-log-empty">${escapeHtml(tr("publish.logs.loading", "Chargement des logs..."))}</p>`;

        try {
            const data = await fetchJson(`${BACKEND_URL}/api/publish/log`, {
                headers: {
                    ...authHeaders()
                }
            });
            const entries = data && Array.isArray(data.entries) ? data.entries : [];
            renderPublishLogs(entries);
        } catch (error) {
            els.publishLogsList.innerHTML = `<p class="publish-log-empty">${escapeHtml(tr("publish.logs.publishError", "Erreur de chargement des logs de publication : {error}", { error: error.message }))}</p>`;
        }
    }

    async function loadActivePublishLogs() {
        if (isLogsLoading) {
            return;
        }
        isLogsLoading = true;
        syncPublishLogsTabButtons();
        showIndexingActionLoading();
        try {
            if (activePublishLogsTab === LOGS_TAB_PUBLISH) {
                await loadPublishLogs();
            } else {
                await loadQuestionLogs();
            }
        } finally {
            hideIndexingActionLoading();
            isLogsLoading = false;
            syncPublishLogsTabButtons();
        }
    }

    function stopPublishStatusPolling() {
        // Polling removed: no interval to stop.
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function startPublishStatusPolling() {
        if (isScheduleCancellationInFlight) {
            return;
        }
        // Polling removed. Keep a one-shot status refresh for transition windows.
        restorePublishUiFromServer().catch(() => {
            // Ignore transient refresh failures.
        });
    }

    async function onPublishCancel() {
        try {
            if (!els.publishCancel || els.publishCancel.disabled) {
                return;
            }
            setPublishStatus(tr("publish.status.cancelRequested", "Annulation demandée..."), false);
            hidePublishProgress();
            await fetchJson(`${BACKEND_URL}/api/publish/cancel`, {
                method: "POST",
                headers: {
                    ...authHeaders(),
                    "Content-Type": "application/json",
                }
            });
            setPublishControlsDisabled(true);
        } catch (error) {
            const message = error && error.message ? error.message : tr("publish.status.cancelError", "Erreur lors de l'annulation.");
            setPublishStatus(message, true);
        }
    }

    async function restorePublishUiFromServer() {
        try {
            const data = await fetchJson(`${BACKEND_URL}/api/publish/status`, {
                headers: { ...authHeaders() }
            });
            const running = Boolean(data && data.running);
            const indexingRunning = Boolean(data && data.indexation && data.indexation.running);
            const status = String((data && data.status) || "idle");
            const isCancelling = Boolean(data && data.cancel_requested) || status.toLowerCase() === "cancelling";
            const message = (data && data.message) ? String(data.message) : "";
            const messageKey = typeof data?.message_key === "string" && data.message_key.trim() ? data.message_key : null;
            const progress = Number((data && data.progress) || 0);

            if (isCancelling) {
                setPublishStatus(tr("publish.status.cancelRequested", "Annulation demandée..."), false);
                applyImmediateCancelUi();
                setPublishControlsDisabled(true);
                return;
            }

            if (running) {
                const localizedMessage = localizeMessageWithKey(
                    messageKey,
                    message || tr("publish.status.preparing", "Préparation de la publication...")
                );
                const progressMessage = getPublishTransferProgressMessage(data, localizedMessage);
                setPublishProgressWithMessage(progress || 0, progressMessage);
                hideIndexingProgressForPublishingPhase();
                const operation = String((data && data.operation) || "publish");
                const workflowMessage = operation === "revert"
                    ? tr("publish.revert.inProgress", "Restauration en cours...")
                    : tr("publish.status.inProgress", "Publication en cours...");
                setPublishStatus(workflowMessage, false);
                setPublishControlsDisabled(true);
                return;
            }

            if (indexingRunning) {
                stopPublishStatusPolling();
                setPublishStatus(
                    tr("downloadManager.status.indexingInProgress", "Indexation en cours... cela peut prendre plusieurs minutes."),
                    false
                );
                setPublishControlsDisabled(true);
                await resumeIndexingIfRunning();
                return;
            }

            if (status === "cancelled") {
                setPublishStatus(tr("publish.status.cancelRequested", "Publication annulée."), false);
                applyImmediateCancelUi();
                return;
            }

            if (status === "completed") {
                const filesCount = Number((data && data.uploaded_files_count) || 0);
                const completedAtRaw = data && data.updated_at ? String(data.updated_at) : "";
                const completedAt = completedAtRaw
                    ? (Number.isNaN(new Date(completedAtRaw).getTime()) ? completedAtRaw : new Date(completedAtRaw).toLocaleString())
                    : new Date().toLocaleString();
                const operation = String((data && data.operation) || "publish");
                const completedText = operation === "revert"
                    ? localizeMessageWithKey(
                        "publish.revert.done",
                        "Restauration terminée ({count} fichiers): {timestamp}",
                        { count: filesCount, timestamp: completedAt }
                    )
                    : localizeMessageWithKey(
                        "publish.status.completed",
                        "Publication terminée ({count} fichiers): {timestamp}",
                        { count: filesCount, timestamp: completedAt }
                    );
                setPublishStatus(completedText, false);
                hidePublishProgress();
                return;
            }

            if (status === "error") {
                setPublishStatus(data && data.error ? String(data.error) : tr("publish.status.error", "Publication failed."), true);
                setPublishProgress(100, "100%");
                setPublishProgressMessage("");
                return;
            }

            setPublishStatus(tr("publish.status.ready", "Prêt."), false);
            setPublishControlsDisabled(false);
            hidePublishProgress();
        } catch (_) {
            setPublishStatus(tr("publish.status.ready", "Prêt."), false);
            setPublishControlsDisabled(false);
            hidePublishProgress();
        }
    }

    async function onPublishSubmit() {
        const selectedModel = getSelectedPublishModel();
        const selectedProvider = "azure";

        if (!selectedModel) {
            setPublishStatus(tr("publish.status.modelRequired", "Veuillez selectionner un modele."), true);
            return;
        }

        const confirmed = await confirmAction({
            title: tr("publish.confirm.title", "Confirmer la publication ?"),
            text: tr("publish.confirm.warning", "Attention: une fois lancee, la publication ne peut pas etre annulee pendant son execution."),
            confirmText: tr("publish.confirm.action", "Publier"),
        });

        if (!confirmed) {
            return;
        }

        hideIndexingProgressForPublishingPhase();
        setPublishProgressWithMessage(5, tr("publish.status.preparing", "Préparation de la publication..."));
        setPublishStatus("", false);
        setPublishFinishMessage("");
        setPublishControlsDisabled(true);

        try {
            const body = {
                model: selectedModel,
                provider: selectedProvider,
            };

            const response = await fetch(`${BACKEND_URL}/api/publish`, {
                method: "POST",
                headers: {
                    ...authHeaders(),
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(body),
            });

            const payload = await response.json().catch(() => ({}));
            if (!response.ok) {
                const defaultError = tr("publish.status.error", "Publication failed.");
                const messageKey = typeof payload.message_key === "string" && payload.message_key.trim() ? payload.message_key : "publish.status.error";
                throw new Error(localizeMessageWithKey(messageKey, payload.detail || payload.message || response.statusText || defaultError));
            }

            startPublishStatusPolling();
        } catch (error) {
            const message = error && error.message ? error.message : tr("publish.status.error", "Publication failed.");
            setPublishStatus(message, true);
            setPublishFinishMessage("");
            hidePublishProgress();
            setPublishControlsDisabled(false);
        }
    }

    function initPublishCancelButton() {
        if (!els.publishCancel) {
            return;
        }
        els.publishCancel.addEventListener("click", onPublishCancel);
        els.publishCancel.style.display = "none";
        els.publishCancel.disabled = true;
    }

    async function onRevertSubmit() {
        const confirmed = await confirmAction({
            title: tr("publish.revert.title", "Confirmer la restauration ?"),
            text: tr("publish.revert.warning", "Attention : la restauration remplacera la base principale par la version precedente."),
            confirmText: tr("publish.revert.action", "Rétablir"),
        });

        if (!confirmed) {
            return;
        }

        hideIndexingProgressForPublishingPhase();
        setPublishProgressWithMessage(5, tr("publish.revert.inProgress", "Restauration en cours..."));
        setPublishStatus("", false);
        setPublishFinishMessage("");
        setPublishControlsDisabled(true);

        try {
            const response = await fetch(`${BACKEND_URL}/api/publish/revert`, {
                method: "POST",
                headers: {
                    ...authHeaders(),
                    "Content-Type": "application/json",
                },
            });

            const payload = await response.json().catch(() => ({}));
            if (!response.ok) {
                const defaultError = tr("publish.revert.error", "Restore failed.");
                const messageKey = typeof payload.message_key === "string" && payload.message_key.trim() ? payload.message_key : "publish.revert.error";
                throw new Error(localizeMessageWithKey(messageKey, payload.detail || payload.message || response.statusText || defaultError));
            }

            startPublishStatusPolling();
        } catch (error) {
            const message = error && error.message ? error.message : tr("publish.revert.error", "Restore failed.");
            setPublishStatus(message, true);
            setPublishFinishMessage("");
            hidePublishProgress();
            setPublishControlsDisabled(false);
        }
    }

    // Purpose: Fetches and prepares data needed by the UI flow that calls this function.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function getToken() {
        return localStorage.getItem(TOKEN_KEY) || "";
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function authHeaders() {
        const token = getToken();
        if (!token) {
            throw new Error(tr("downloadManager.errors.tokenRequired", "Token admin requis."));
        }
        return {
            Authorization: `Bearer ${token}`
        };
    }

    async function fetchJson(url, options) {
        const response = await fetch(url, options);
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
            const detail = payload.detail || payload.message || JSON.stringify(payload) || response.statusText;
            throw new Error(detail);
        }
        return payload;
    }

    function scheduleWorkflowEventsReconnect() {
        if (!USE_WORKFLOW_EVENTS || !confirmedAdminToken || confirmedAdminToken !== getToken() || workflowEventsReconnectTimer !== null) {
            return;
        }
        workflowEventsReconnectTimer = window.setTimeout(() => {
            workflowEventsReconnectTimer = null;
            startWorkflowEventsStream().catch(() => {
                // Reconnect errors are handled internally.
            });
        }, 1500);
    }

    function stopWorkflowEventsStream() {
        if (workflowEventsReconnectTimer !== null) {
            window.clearTimeout(workflowEventsReconnectTimer);
            workflowEventsReconnectTimer = null;
        }
        if (workflowEventsAbortController) {
            workflowEventsAbortController.abort();
            workflowEventsAbortController = null;
        }
        workflowEventsBuffer = "";
    }

    function handleRealtimeScheduleState(payload) {
        const data = payload && typeof payload === "object" ? payload : {};
        if (data.immediate_schedule_cleared) {
            applyImmediateCancelUi();
        }
        loadScheduledPublishJobs(data, false).catch(() => {
            // Ignore transient refresh failures.
        });
        syncScheduledProcessingState(data, false).catch(() => {
            // Ignore transient refresh failures.
        });
    }

    async function handleRealtimePublishState(payload, options = {}) {
        const data = payload && typeof payload === "object" ? payload : {};
        const fromBootstrap = Boolean(options && options.bootstrap);
        const progress = Number(data.progress || 0);
        const running = Boolean(data.running);
        const status = String(data.status || "idle").toLowerCase();
        const isCancelling = Boolean(data.cancel_requested) || status === "cancelling";
        const message = data.message || "";
        const messageKey = typeof data.message_key === "string" && data.message_key.trim() ? data.message_key : null;
        const eventToken = `${status}:${String(data.updated_at || "")}`;

        if (running) {
            lastPublishTerminalEventToken = null;
        }

        setPublishControlsDisabled(running);

        if (isCancelling) {
            applyImmediateCancelUi();
            setPublishStatus(tr("publish.status.cancelRequested", "Annulation demandée..."), false);
            return;
        }

        if (running || progress > 0) {
            const localizedMessage = localizeMessageWithKey(
                messageKey,
                message || tr("publish.status.preparing", "Préparation de la publication...")
            );
            const progressMessage = getPublishTransferProgressMessage(data, localizedMessage);
            setPublishProgressWithMessage(progress, progressMessage);
            if (running) {
                hideIndexingProgressForPublishingPhase();
                const operation = String(data.operation || "publish");
                const workflowMessage = operation === "revert"
                    ? tr("publish.revert.inProgress", "Restauration en cours...")
                    : tr("publish.status.inProgress", "Publication en cours...");
                setPublishStatus(workflowMessage, false);
            }
        }

        if (!running && status === "completed") {
            if (lastPublishTerminalEventToken === eventToken) {
                return;
            }
            lastPublishTerminalEventToken = eventToken;
            const filesCount = Number(data.uploaded_files_count || 0);
            const timestamp = new Date().toLocaleString();
            const operation = String(data.operation || "publish");
            if (operation === "revert") {
                setPublishStatus(
                    localizeMessageWithKey(
                        "publish.revert.done",
                        "Restore completed ({count} files): {timestamp}",
                        { count: filesCount, timestamp }
                    ),
                    false
                );
            } else {
                setPublishStatus(
                    localizeMessageWithKey(
                        "publish.status.completed",
                        "Publication completed ({count} files): {timestamp}",
                        { count: filesCount, timestamp }
                    ),
                    false
                );
            }
            hidePublishProgress();
            setPublishFinishMessage("");
            await loadActivePublishLogs();
            return;
        }

        if (!running && status === "cancelled") {
            if (lastPublishTerminalEventToken === eventToken) {
                return;
            }
            lastPublishTerminalEventToken = eventToken;
            setPublishStatus(tr("publish.status.cancelRequested", "Publication annulée."), false);
            applyImmediateCancelUi();
            await loadActivePublishLogs();
            return;
        }

        if (!running && status === "error") {
            if (lastPublishTerminalEventToken === eventToken) {
                return;
            }
            lastPublishTerminalEventToken = eventToken;
            const operation = String(data.operation || "publish");
            const defaultError = operation === "revert" ? tr("publish.revert.error", "Restore failed.") : tr("publish.status.error", "Publication failed.");
            const errorKey = typeof data.error_key === "string" && data.error_key.trim() ? data.error_key : (operation === "revert" ? "publish.revert.error" : "publish.status.error");
            setPublishStatus(localizeMessageWithKey(errorKey, data.error || defaultError), true);
            setPublishFinishMessage("");
            setPublishProgress(100, "100%");
            setPublishProgressMessage("");
            await loadActivePublishLogs();
        }
    }

    function handleRealtimeIndexingState(payload) {
        const data = payload && typeof payload === "object" ? payload : {};
        const running = Boolean(data.running);
        const wasCancelled = Boolean(data.cancel_requested);

        if (wasCancelled) {
            stopIndexingStatusPolling();
            finishIndexingProgress(false);
            const cancelledText = tr("downloadManager.status.indexingCancelled", "Indexage annulé.");
            setStatus(cancelledText, true);
            if (indexingProgressSource === "scheduled") {
                setPublishStatus(cancelledText, true);
            }
            return;
        }

        if (!running) {
            if (!hasObservedRunningStatus && !isIndexingRunning) {
                return;
            }
            stopIndexingStatusPolling();
            const completedStatus = tr("downloadManager.progress.completed", "Terminé");
            setStatus(
                tr("downloadManager.status.indexingCompleted", "Indexation terminée. Statut : {status}", { status: completedStatus }),
                false
            );
            if (indexingProgressSource === "scheduled") {
                setPublishStatus(
                    tr("downloadManager.status.indexingCompleted", "Indexation terminée. Statut : {status}", { status: completedStatus }),
                    false
                );
            }
            finishIndexingProgress(true);
            return;
        }

        hasObservedRunningStatus = true;
        if (!isIndexingRunning) {
            beginIndexingProgress(isPublishViewActive() ? "scheduled" : "manual");
        }

        const stepKey = data.current_step || null;
        const liveProgressPercent = Number.isFinite(Number(data.progress_percent))
            ? Number(data.progress_percent)
            : null;
        const liveProgressValue = Number.isFinite(Number(data.progress_value))
            ? Number(data.progress_value)
            : null;
        const liveProgressTotal = Number.isFinite(Number(data.progress_total))
            ? Number(data.progress_total)
            : null;
        const liveProgressKind = data.progress_kind || "";

        currentStepKey = stepKey;
        if (liveProgressPercent !== null) {
            currentStepPercent = Math.max(0, Math.min(100, liveProgressPercent));
        } else if (liveProgressTotal && liveProgressValue !== null) {
            currentStepPercent = Math.max(0, Math.min(100, (liveProgressValue / liveProgressTotal) * 100));
        } else {
            currentStepPercent = 0;
        }

        const label = stepKey
            ? (data.current_step_label || getStepLabel(stepKey))
            : tr("downloadManager.status.indexingInProgress", "Indexage en cours...");
        const metricUnit = liveProgressKind === "tokens"
            ? "tokens"
            : (liveProgressKind === "files" ? "fichiers" : "questions");
        const metricText = liveProgressTotal && liveProgressValue !== null
            ? ` (${Math.round(liveProgressValue)}/${Math.round(liveProgressTotal)} ${metricUnit})`
            : "";
        const displayText = `${label}${metricText} (${Math.round(currentStepPercent)}%)`;
        setIndexingProgressVisible(true);
        if (indexingProgressSource !== "scheduled") {
            setStatus(tr("downloadManager.status.indexingInProgress", "Indexage en cours... cela peut prendre plusieurs minutes."), false);
        }
        if (indexingProgressSource === "scheduled") {
            setPublishStatus(tr("downloadManager.status.indexingInProgress", "Indexation en cours... cela peut prendre plusieurs minutes."), false);
        }
        setIndexingProgress(currentStepPercent, displayText);
    }

    function processWorkflowEventChunk(chunkText) {
        const normalized = String(chunkText || "").replace(/\r/g, "");
        const lines = normalized.split("\n");
        let eventName = "message";
        const dataLines = [];
        for (const line of lines) {
            if (!line || line.startsWith(":")) {
                continue;
            }
            if (line.startsWith("event:")) {
                eventName = line.slice(6).trim() || "message";
                continue;
            }
            if (line.startsWith("data:")) {
                dataLines.push(line.slice(5).trimStart());
            }
        }
        if (!dataLines.length) {
            return;
        }

        try {
            const envelope = JSON.parse(dataLines.join("\n"));
            const type = String((envelope && envelope.type) || eventName || "message");
            const payload = envelope && typeof envelope.payload === "object" ? envelope.payload : {};
            if (type === "workflow.connected") {
                const schedulerStatus = payload && typeof payload.schedule_status === "object"
                    ? payload.schedule_status
                    : null;
                const publishStatus = payload && typeof payload.publish_status === "object"
                    ? payload.publish_status
                    : null;
                const indexingStatus = payload && typeof payload.indexing_status === "object"
                    ? payload.indexing_status
                    : null;

                if (schedulerStatus) {
                    handleRealtimeScheduleState(schedulerStatus);
                }
                if (publishStatus) {
                    handleRealtimePublishState(publishStatus, { bootstrap: true }).catch(() => {
                        // Ignore transient UI update failures.
                    });
                }
                if (indexingStatus) {
                    handleRealtimeIndexingState(indexingStatus);
                }
                return;
            }
            if (type === "publish.state") {
                handleRealtimePublishState(payload).catch(() => {
                    // Ignore transient UI update failures.
                });
                return;
            }
            if (type === "indexing.state") {
                handleRealtimeIndexingState(payload);
                return;
            }
            if (type === "schedule.state") {
                handleRealtimeScheduleState(payload);
                return;
            }
            if (type === "schedule.set") {
                const messageKey = typeof payload.message_key === "string" && payload.message_key.trim()
                    ? payload.message_key
                    : "publish.schedule.saved";
                const fallbackMessage = typeof payload.message === "string" && payload.message.trim()
                    ? payload.message
                    : tr("publish.schedule.saved", "Planification enregistrée.");
                const provisionalSchedule = {
                    status: "ok",
                    processing_running: false,
                    publish_running: false,
                    indexing_running: false,
                    transition_running: false,
                    active_schedule: {
                        id: String(payload.job_id || "active-publish-schedule"),
                        job_id: String(payload.job_id || "active-publish-schedule"),
                        recurrence: String(payload.recurrence || "once"),
                        schedule: String(payload.schedule || ""),
                        next_run_time: String(payload.next_run_time || payload.schedule || ""),
                        immediate: Boolean(payload.immediate),
                    },
                    has_active_schedule: true,
                };
                handleRealtimeScheduleState(provisionalSchedule);
                setPublishStatus(localizeMessageWithKey(messageKey, fallbackMessage), false);
                return;
            }
            if (type === "schedule.cleared") {
                applyImmediateCancelUi();
                return;
            }
        } catch (_) {
            // Ignore malformed event chunks.
        }
    }

    async function startWorkflowEventsStream() {
        if (!USE_WORKFLOW_EVENTS || !confirmedAdminToken || confirmedAdminToken !== getToken() || workflowEventsAbortController || workflowEventsReconnectTimer !== null) {
            return;
        }

        const controller = new AbortController();
        workflowEventsAbortController = controller;
        workflowEventsBuffer = "";
        let reconnect = true;

        try {
            const response = await fetch(`${BACKEND_URL}/api/workflow/events`, {
                method: "GET",
                headers: {
                    ...authHeaders(),
                    Accept: "text/event-stream",
                },
                cache: "no-store",
                signal: controller.signal,
            });

            if (response.status === 401 || response.status === 403) {
                reconnect = false;
                console.error(`Workflow events authorization failed (${response.status}).`);
                return;
            }
            if (!response.ok || !response.body) {
                throw new Error(response.statusText || "Workflow events stream failed.");
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder("utf-8");

            while (true) {
                const readResult = await reader.read();
                if (readResult.done) {
                    break;
                }
                workflowEventsBuffer += decoder.decode(readResult.value, { stream: true }).replace(/\r/g, "");
                let delimiterIndex = workflowEventsBuffer.indexOf("\n\n");
                while (delimiterIndex >= 0) {
                    const chunk = workflowEventsBuffer.slice(0, delimiterIndex);
                    workflowEventsBuffer = workflowEventsBuffer.slice(delimiterIndex + 2);
                    processWorkflowEventChunk(chunk);
                    delimiterIndex = workflowEventsBuffer.indexOf("\n\n");
                }
            }
        } catch (_) {
            // Reconnect is handled below.
        } finally {
            if (workflowEventsAbortController === controller) {
                workflowEventsAbortController = null;
            }
            if (reconnect && !controller.signal.aborted) {
                scheduleWorkflowEventsReconnect();
            }
        }
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function formatBytes(size) {
        const value = Number(size || 0);
        if (!Number.isFinite(value) || value < 1024) {
            return `${value} o`;
        }
        const units = ["Ko", "Mo", "Go", "To"];
        let unitIndex = -1;
        let current = value;
        while (current >= 1024 && unitIndex < units.length - 1) {
            current /= 1024;
            unitIndex += 1;
        }
        return `${current.toFixed(1)} ${units[unitIndex]}`;
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function formatDate(value) {
        if (!value) {
            return "-";
        }

        // Accept ISO strings, epoch milliseconds, and epoch seconds.
        let normalizedValue = value;
        const numericValue = Number(value);
        if (Number.isFinite(numericValue)) {
            normalizedValue = numericValue < 1e12 ? numericValue * 1000 : numericValue;
        }

        const date = new Date(normalizedValue);
        if (Number.isNaN(date.getTime())) {
            return String(value);
        }
        const locale = currentLanguage() === "en" ? "en-CA" : "fr-CA";
        return date.toLocaleString(locale);
    }

    // Purpose: Renders computed content into the DOM for the current view state.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    let fileSearchQuery = "";
    let selectedFileNames = new Set();

    function getSelectedFileNames() {
        return [...selectedFileNames].filter(Boolean);
    }

    function isFileSelected(blobName) {
        return Boolean(blobName) && selectedFileNames.has(blobName);
    }

    function setFileSelection(blobName, isSelected) {
        if (!blobName) {
            return;
        }

        if (isSelected) {
            selectedFileNames.add(blobName);
        } else {
            selectedFileNames.delete(blobName);
        }
        if (els.downloadSelectedFiles) {
            els.downloadSelectedFiles.disabled = getSelectedFileNames().length === 0;
        }
        if (els.deleteSelectedFiles) {
            els.deleteSelectedFiles.disabled = getSelectedFileNames().length === 0;
        }
        if (els.selectAllFiles) {
            const visibleFiles = getVisibleFiles();
            const allSelected = visibleFiles.length > 0 && visibleFiles.every((file) => {
                const candidate = file.blob_name || file.name || "";
                return isFileSelected(candidate);
            });
            const someSelected = visibleFiles.some((file) => {
                const candidate = file.blob_name || file.name || "";
                return isFileSelected(candidate);
            });
            els.selectAllFiles.checked = allSelected;
            els.selectAllFiles.indeterminate = !allSelected && someSelected;
        }
    }

    function renderRows(files) {
        if (!els.filesTbody) {
            return;
        }

        if (!files.length) {
            els.filesTbody.innerHTML = `<tr><td colspan="4">${escapeHtml(tr("downloadManager.table.noFiles", "Aucun fichier trouvé pour ce filtre."))}</td></tr>`;
            return;
        }

        const rows = files.map((file) => {
            const blobName = file.blob_name || file.name || "";
            const fileName = file.filename || (blobName ? blobName.split("/").pop() : "") || "-";
            const lastModified = formatDate(file.last_modified);
            const size = formatBytes(file.size_bytes ?? file.size);
            const downloadLabel = tr("downloadManager.table.download", "Indexer");
            const checked = isFileSelected(blobName) ? "checked" : "";
            return `
                <tr>
                    <td style="text-align: center; width: 42px;">
                        <input type="checkbox" data-select-file="true" data-name="${encodeURIComponent(blobName)}" aria-label="${escapeHtml(tr("downloadManager.table.selectFile", "Sélectionner {name}", { name: fileName }))}" ${checked} />
                    </td>
                    <td>${escapeHtml(fileName)}</td>
                    <td>${escapeHtml(size)}</td>
                    <td>${escapeHtml(lastModified)}</td>
                    <td>
                        <button class="dm-btn table-action icon-only" data-action="download" data-name="${encodeURIComponent(blobName)}" title="${escapeHtml(downloadLabel)}" aria-label="${escapeHtml(downloadLabel)}">
                            <i class="bi bi-download" aria-hidden="true"></i>
                        </button>
                    </td>
                </tr>
            `;
        });

        els.filesTbody.innerHTML = rows.join("");
        if (els.selectAllFiles) {
            const visibleFiles = getVisibleFiles();
            const allSelected = visibleFiles.length > 0 && visibleFiles.every((file) => {
                const candidate = file.blob_name || file.name || "";
                return isFileSelected(candidate);
            });
            const someSelected = visibleFiles.some((file) => {
                const candidate = file.blob_name || file.name || "";
                return isFileSelected(candidate);
            });
            els.selectAllFiles.checked = allSelected;
            els.selectAllFiles.indeterminate = !allSelected && someSelected;
        }
        if (els.downloadSelectedFiles) {
            els.downloadSelectedFiles.disabled = getSelectedFileNames().length === 0;
        }
        if (els.deleteSelectedFiles) {
            els.deleteSelectedFiles.disabled = getSelectedFileNames().length === 0;
        }
    }

    function resetSelectedFiles() {
        selectedFileNames.clear();
        if (els.downloadSelectedFiles) {
            els.downloadSelectedFiles.disabled = true;
        }
        if (els.deleteSelectedFiles) {
            els.deleteSelectedFiles.disabled = true;
        }
        if (els.selectAllFiles) {
            els.selectAllFiles.checked = false;
            els.selectAllFiles.indeterminate = false;
        }
    }

    function updateFilesFoundCountLabel(count) {
        if (!els.filesFoundCount) {
            return;
        }

        const total = Number(count || 0);
        els.filesFoundCount.textContent = tr("downloadManager.table.count", "{count} fichier(s)", {
            count: total
        });
    }

    function getVisibleFiles() {
        const query = fileSearchQuery.trim().toLowerCase();
        if (!query) {
            return [...currentFiles];
        }

        return currentFiles.filter((file) => {
            const blobName = file.blob_name || file.name || "";
            const fileName = file.filename || (blobName ? blobName.split("/").pop() : "") || "";
            const searchableText = `${blobName} ${fileName}`.toLowerCase();
            return searchableText.includes(query);
        });
    }

    function setFilesFoundStatus(count) {
        setStatus(tr("downloadManager.status.filesFound", "{count} fichier(s) trouvé(s).", {
            count: Number(count || 0),
            container: tr("downloadManager.status.defaultContainer", "le conteneur")
        }), false);
        updateFilesFoundCountLabel(count);
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function upsertLocalFileEntry(file) {
        if (!file) {
            return;
        }

        const blobName = file.blob_name || file.name || "";
        if (!blobName) {
            return;
        }

        const normalized = {
            ...file,
            name: blobName,
            blob_name: blobName,
            filename: file.filename || blobName.split("/").pop() || "-",
            size: Number(file.size_bytes ?? file.size ?? 0),
            last_modified: file.last_modified || new Date().toISOString(),
        };

        const index = currentFiles.findIndex((entry) => {
            const entryName = entry.blob_name || entry.name || "";
            return entryName === blobName;
        });

        if (index >= 0) {
            currentFiles[index] = normalized;
        } else {
            currentFiles.push(normalized);
        }
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function removeLocalFileEntry(blobName) {
        if (!blobName) {
            return false;
        }

        const before = currentFiles.length;
        currentFiles = currentFiles.filter((entry) => {
            const entryName = entry.blob_name || entry.name || "";
            return entryName !== blobName;
        });
        return currentFiles.length < before;
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function refreshLocalFilesTable() {
        const visibleFiles = getVisibleFiles();
        renderRows(visibleFiles);
        setFilesFoundStatus(visibleFiles.length);
    }

    async function downloadSelectedFiles() {
        const selected = getSelectedFileNames();
        if (!selected.length) {
            return;
        }

        await downloadFilesZip(selected);
    }

    async function deleteSelectedFiles() {
        const selected = getSelectedFileNames();
        if (!selected.length) {
            return;
        }

        const selectedLabel = selected.length === 1 ? selected[0].split("/").pop() : `${selected.length} fichiers`;
        const confirmed = await confirmAction({
            title: tr("downloadManager.confirm.deleteSelectedTitle", "Supprimer les fichiers sélectionnés ?"),
            text: selectedLabel,
            confirmText: tr("downloadManager.confirm.delete", "Supprimer"),
        });
        if (!confirmed) {
            return;
        }

        try {
            showIndexingActionLoading();
            setStatus(tr("downloadManager.status.deletingSelected", "Suppression des fichiers sélectionnés..."), false);
            for (const blobName of [...selected]) {
                await fetchJson(withContainerQuery(`${BACKEND_URL}/api/blob/files/${encodeURI(blobName)}`), {
                    method: "DELETE",
                    headers: {
                        ...authHeaders()
                    }
                });
                removeLocalFileEntry(blobName);
            }
            resetSelectedFiles();
            refreshLocalFilesTable();
            setStatus(tr("downloadManager.status.deletedSelected", "Fichiers supprimés: {count}", { count: selected.length }), false);
        } catch (error) {
            setStatus(tr("downloadManager.status.deleteError", "Erreur suppression: {error}", { error: error.message }), true);
        } finally {
            hideIndexingActionLoading();
        }
    }

    // Purpose: Implements a focused frontend behavior used by this module.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function escapeHtml(value) {
        return String(value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/\"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    async function loadFiles() {
        try {
            showIndexingActionLoading();
            setStatus(tr("downloadManager.status.loadingFiles", "Chargement des fichiers Azure..."), false);
            if (els.filesTbody) {
                els.filesTbody.innerHTML = `<tr><td colspan="5">${escapeHtml(tr("downloadManager.table.loading", "Chargement..."))}</td></tr>`;
            }
            const prefix = DOCUMENTS_PREFIX;
            const query = prefix ? `?prefix=${encodeURIComponent(prefix)}` : "";
            const data = await fetchJson(withContainerQuery(`${BACKEND_URL}/api/blob/files${query}`), {
                headers: {
                    ...authHeaders()
                }
            });
            currentFiles = Array.isArray(data.files) ? data.files : [];
            refreshLocalFilesTable();
        } catch (error) {
            if (els.filesTbody) {
                els.filesTbody.innerHTML = `<tr><td colspan="5">${escapeHtml(tr("downloadManager.table.errorPrefix", "Erreur: "))}${escapeHtml(error.message)}</td></tr>`;
            }
            setStatus(tr("downloadManager.status.loadError", "Erreur de chargement: {error}", { error: error.message }), true);
        } finally {
            hideIndexingActionLoading();
        }
    }

    async function deleteFile(blobName) {
        if (!blobName) {
            return;
        }
        const confirmed = await confirmAction({
            title: tr("downloadManager.confirm.deleteTitle", "Supprimer ce fichier ?"),
            text: blobName,
            confirmText: tr("downloadManager.confirm.delete", "Supprimer"),
        });
        if (!confirmed) {
            return;
        }

        try {
            showIndexingActionLoading();
            setStatus(tr("downloadManager.status.deleting", "Suppression de {name}...", { name: blobName }), false);
            await fetchJson(withContainerQuery(`${BACKEND_URL}/api/blob/files/${encodeURI(blobName)}`), {
                method: "DELETE",
                headers: {
                    ...authHeaders()
                }
            });
            setStatus(tr("downloadManager.status.deleted", "Fichier supprimé: {name}", { name: blobName }), false);
            const removed = removeLocalFileEntry(blobName);
            if (removed) {
                refreshLocalFilesTable();
            } else {
                await loadFiles();
            }
        } catch (error) {
            setStatus(tr("downloadManager.status.deleteError", "Erreur suppression: {error}", { error: error.message }), true);
        } finally {
            hideIndexingActionLoading();
        }
    }

    async function downloadFilesZip(blobNames) {
        const names = Array.isArray(blobNames) ? blobNames.filter(Boolean) : [];
        if (!names.length) {
            return;
        }

        try {
            showIndexingActionLoading();
            const response = await fetch(withContainerQuery(`${BACKEND_URL}/api/blob/files/download-all`), {
                method: "POST",
                headers: {
                    ...authHeaders(),
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(names),
            });
            if (!response.ok) {
                const payload = await response.json().catch(() => ({}));
                throw new Error(payload.detail || response.statusText);
            }

            const blob = await response.blob();
            const objectUrl = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = objectUrl;
            anchor.download = "selected-files.zip";
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(objectUrl);

            setStatus(tr("downloadManager.status.downloadStarted", "Téléchargement lancé: {count} fichier(s)", { count: names.length }), false);
        } catch (error) {
            setStatus(tr("downloadManager.status.downloadError", "Erreur téléchargement: {error}", { error: error.message }), true);
        } finally {
            hideIndexingActionLoading();
        }
    }

    async function downloadFile(blobName) {
        if (!blobName) {
            return;
        }

        try {
            showIndexingActionLoading();
            const headers = authHeaders();
            const url = withContainerQuery(`${BACKEND_URL}/api/blob/files/${encodeURI(blobName)}/download`);
            const response = await fetch(url, { headers });
            if (!response.ok) {
                const payload = await response.json().catch(() => ({}));
                throw new Error(payload.detail || response.statusText);
            }

            const blob = await response.blob();
            const objectUrl = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = objectUrl;
            anchor.download = blobName.split("/").pop() || "download";
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(objectUrl);

            setStatus(tr("downloadManager.status.downloadStarted", "Téléchargement lancé: {name}", { name: blobName }), false);
        } catch (error) {
            setStatus(tr("downloadManager.status.downloadError", "Erreur téléchargement: {error}", { error: error.message }), true);
        } finally {
            hideIndexingActionLoading();
        }
    }

    async function uploadFile(inputFile, options = {}) {
        const suppressSuccessStatus = Boolean(options && options.suppressSuccessStatus);
        if (!inputFile) {
            setStatus(tr("downloadManager.status.selectLocalFile", "Sélectionnez un fichier local."), true);
            return false;
        }

        const safeFileName = (inputFile.name || "").split(/[\\/]/).pop() || "upload.bin";
        const blobName = `${STORAGE_DOCUMENTS_PREFIX}${safeFileName}`;

        try {
            setStatus(tr("downloadManager.status.uploading", "Téléversement en cours..."), false);
            const form = new FormData();
            form.append("file", inputFile);
            const response = await fetch(withContainerQuery(`${BACKEND_URL}/api/blob/files/${encodeURI(blobName)}`), {
                method: "POST",
                headers: {
                    ...authHeaders()
                },
                body: form
            });

            const payload = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(payload.detail || payload.message || response.statusText);
            }

            const resolvedBlobName = payload.blob_name || blobName;
            upsertLocalFileEntry({
                blob_name: resolvedBlobName,
                name: resolvedBlobName,
                filename: safeFileName,
                size: Number(inputFile.size || 0),
                last_modified: new Date().toISOString(),
            });
            refreshLocalFilesTable();

            if (!suppressSuccessStatus) {
                setStatus(tr("downloadManager.status.uploaded", "Fichier téléversé: {name}", { name: resolvedBlobName }), false);
            }
            return true;
        } catch (error) {
            setStatus(tr("downloadManager.status.uploadError", "Erreur upload: {error}", { error: error.message }), true);
            return false;
        }
    }

    // Purpose: Attaches event listeners and links UI controls to their handlers.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function bindDragAndDrop() {
        const zone = els.dropZone;
        const fileInput = els.uploadFile;
        const browseBtn = els.browseBtn;

        if (!zone || !fileInput) {
            return;
        }

        // Purpose: Updates UI or local state so downstream interactions stay consistent.
        // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
        const setDragState = (active) => {
            zone.classList.toggle("is-dragover", Boolean(active));
        };

        // Purpose: Implements a focused frontend behavior used by this module.
        // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
        const preventDefaults = (event) => {
            event.preventDefault();
            event.stopPropagation();
        };

        // Purpose: Handles a user or system event and coordinates the related UI actions.
        // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
        const handleSelectedFiles = async (files) => {
            const selectedFiles = Array.from(files || []).filter(Boolean);
            if (selectedFiles.length === 0) {
                return;
            }

            if (els.fileName) {
                if (selectedFiles.length === 1) {
                    els.fileName.textContent = tr("downloadManager.status.fileSelected", "Fichier sélectionné: {name}", { name: selectedFiles[0].name });
                } else {
                    els.fileName.textContent = tr(
                        "downloadManager.status.filesSelected",
                        "{count} fichiers sélectionnés.",
                        { count: selectedFiles.length }
                    );
                }
            }

            showIndexingActionLoading();
            try {
                let uploadedCount = 0;
                for (const file of selectedFiles) {
                    const uploaded = await uploadFile(file, { suppressSuccessStatus: selectedFiles.length > 1 });
                    if (uploaded) {
                        uploadedCount += 1;
                    }
                }

                if (selectedFiles.length > 1) {
                    setStatus(
                        tr("downloadManager.status.uploadedCount", "{count} fichiers téléversés.", { count: uploadedCount }),
                        uploadedCount === 0
                    );
                }
            } finally {
                hideIndexingActionLoading();
            }

            fileInput.value = "";
        };

        ["dragenter", "dragover"].forEach((eventName) => {
            zone.addEventListener(eventName, (event) => {
                preventDefaults(event);
                setDragState(true);
            });
        });

        ["dragleave", "dragend", "drop"].forEach((eventName) => {
            zone.addEventListener(eventName, (event) => {
                preventDefaults(event);
                setDragState(false);
            });
        });

        zone.addEventListener("drop", async (event) => {
            const files = event.dataTransfer && event.dataTransfer.files ? event.dataTransfer.files : [];
            await handleSelectedFiles(files);
        });

        // Purpose: Implements a focused frontend behavior used by this module.
        // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
        const openPicker = () => fileInput.click();

        zone.addEventListener("click", openPicker);
        zone.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openPicker();
            }
        });

        if (browseBtn) {
            browseBtn.addEventListener("click", (event) => {
                event.preventDefault();
                event.stopPropagation();
                openPicker();
            });
        }

        fileInput.addEventListener("change", async (event) => {
            const files = event.target && event.target.files ? event.target.files : [];
            await handleSelectedFiles(files);
        });
    }

    async function startIndexing() {
        const confirmed = await confirmAction({
            title: tr("downloadManager.confirm.startIndexingTitle", "Démarrer l'indexage ?"),
            text: tr("downloadManager.confirm.startIndexingText", "La régénération et l'indexation peuvent prendre plusieurs minutes."),
            confirmText: tr("downloadManager.confirm.start", "Démarrer"),
        });
        if (!confirmed) {
            return;
        }

        try {
            beginIndexingProgress("manual");
            indexingAbortController = new AbortController();
            setStatus(tr("downloadManager.status.indexingInProgress", "Indexage en cours... cela peut prendre plusieurs minutes."), false);
            const selectedModel = String(localStorage.getItem('nutrifaq_selected_model') || '').trim();
            const processOnlyNewFiles = Boolean(document.getElementById("process-new-files-only")?.checked);
            const baseUrl = BACKEND_URL || window.location.origin;
            const indexingUrl = new URL("/api/database/indexing", baseUrl);
            indexingUrl.searchParams.set("process_only_new_files", String(processOnlyNewFiles));
            const result = await fetchJson(indexingUrl.toString(), {
                method: "POST",
                headers: {
                    ...authHeaders(),
                    ...(selectedModel ? { 'X-Selected-Model': selectedModel } : {}),
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ process_only_new_files: processOnlyNewFiles }),
                signal: indexingAbortController.signal
            });

            const finalStatus = String(result && result.status ? result.status : "").trim().toLowerCase();
            if (finalStatus === "busy") {
                setStatus(tr("downloadManager.status.indexingBusy", "Un indexage est déjà en cours."), true);
                finishIndexingProgress(false);
                showAlertMessage(tr("downloadManager.status.indexingBusy", "Un indexage est déjà en cours."), true);
                return;
            }
            if (finalStatus === "started" || finalStatus === "ok" || !finalStatus) {
                setStatus(tr("downloadManager.status.indexingInProgress", "Indexage démarré..."), false);
                return;
            }
            if (finalStatus === "cancelled") {
                setStatus(tr("downloadManager.status.indexingCancelled", "Indexage annulé."), true);
                finishIndexingProgress(false);
            } else if (finalStatus === "success" || finalStatus === "completed") {
                setStatus(tr("downloadManager.status.indexingDone", "Indexage terminé."), false);
                finishIndexingProgress(true);
            } else if (finalStatus === "error") {
                const detail = (result && (result.message || result.detail)) ? String(result.message || result.detail) : "unknown";
                throw new Error(detail);
            } else {
                setStatus(tr("downloadManager.status.indexingInProgress", "Indexage démarré..."), false);
                return;
            }
        } catch (error) {
            if (error && error.name === "AbortError") {
                setStatus(tr("downloadManager.status.indexingCancelled", "Indexage annulé."), true);
            } else {
                setStatus(tr("downloadManager.status.indexingError", "Erreur indexage: {error}", { error: error.message }), true);
                showAlertMessage(tr("downloadManager.status.indexingError", "Erreur indexage: {error}", { error: error.message }), true);
            }
            finishIndexingProgress(false);
        } finally {
            indexingAbortController = null;
        }
    }

    async function onIndexingCancel() {
        if (!isIndexingRunning || !els.cancelIndexing || els.cancelIndexing.disabled) {
            return;
        }
        try {
            setIndexingCancelEnabled(false);
            setStatus(tr("downloadManager.status.indexingCancelRequested", "Annulation de l'indexage demandée..."), false);
            await fetchJson(`${BACKEND_URL}/api/database/indexing/cancel`, {
                method: "POST",
                headers: {
                    ...authHeaders(),
                    "Content-Type": "application/json",
                }
            });
        } catch (error) {
            const message = error && error.message
                ? error.message
                : tr("downloadManager.status.indexingCancelError", "Erreur lors de l'annulation de l'indexage.");
            setStatus(message, true);
            if (isIndexingRunning) {
                setIndexingCancelEnabled(true);
            }
        }
    }

    function initIndexingCancelButton() {
        if (!els.cancelIndexing || els.cancelIndexing.dataset.bound === "1") {
            return;
        }
        els.cancelIndexing.dataset.bound = "1";
        els.cancelIndexing.textContent = tr("publish.cancel.action", "Annuler");
        els.cancelIndexing.addEventListener("click", onIndexingCancel);
        setIndexingCancelEnabled(false);
    }

    // Purpose: Attaches event listeners and links UI controls to their handlers.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function bindTableActions() {
        if (!els.filesTbody) {
            return;
        }

        els.filesTbody.addEventListener("click", (event) => {
            const button = event.target.closest("button[data-action]");
            if (!button) {
                return;
            }
            const action = button.getAttribute("data-action");
            const blobName = decodeURIComponent(button.getAttribute("data-name") || "");
            if (action === "download") {
                downloadFile(blobName);
            } else if (action === "delete") {
                deleteFile(blobName);
            }
        });

        els.filesTbody.addEventListener("change", (event) => {
            const checkbox = event.target.closest("input[data-select-file]");
            if (!checkbox) {
                return;
            }
            const blobName = decodeURIComponent(checkbox.getAttribute("data-name") || "");
            setFileSelection(blobName, checkbox.checked);
        });
    }

    function bindBulkFileSelectionControls() {
        if (els.selectAllFiles) {
            els.selectAllFiles.addEventListener("change", (event) => {
                const checked = Boolean(event.target.checked);
                const visibleFiles = getVisibleFiles();
                visibleFiles.forEach((file) => {
                    const blobName = file.blob_name || file.name || "";
                    setFileSelection(blobName, checked);
                    const rowCheckbox = els.filesTbody && els.filesTbody.querySelector(`input[data-select-file][data-name="${encodeURIComponent(blobName)}"]`);
                    if (rowCheckbox) {
                        rowCheckbox.checked = checked;
                    }
                });
            });
        }

        if (els.downloadSelectedFiles) {
            els.downloadSelectedFiles.addEventListener("click", downloadSelectedFiles);
            els.downloadSelectedFiles.disabled = true;
        }

        if (els.deleteSelectedFiles) {
            els.deleteSelectedFiles.addEventListener("click", deleteSelectedFiles);
            els.deleteSelectedFiles.disabled = true;
        }
    }

    // Purpose: Initializes module behavior and wires startup dependencies.
    // Inputs/Outputs: Uses the function parameters and returns the value expected by its callers.
    function init() {
        currentUserRole = getStoredUserRole();
        applyCollaboratorRestrictions();
        ensurePublishSectionMounted();
        ensurePublishRefreshControl();
        initIndexingCancelButton();
        initPublishCancelButton();
        bindNavigationToggles();
        bindTokenSync();
        bindConfigLanguageSync();
        bindPageVisibilitySync();
        initializeLandingView();

        if (els.refreshFiles) {
            els.refreshFiles.addEventListener("click", loadFiles);
        }
        if (els.startIndexing) {
            els.startIndexing.addEventListener("click", startIndexing);
        }
        bindPublishSubmitButton();
        bindPublishRefreshButton();
        bindPublishExportButton();

        bindDragAndDrop();
        bindTableActions();
        bindBulkFileSelectionControls();
        if (els.fileSearch) {
            els.fileSearch.addEventListener("input", (event) => {
                fileSearchQuery = event.target && typeof event.target.value === "string" ? event.target.value : "";
                refreshLocalFilesTable();
            });
        }
        ensurePublishDefaults();
        window.addEventListener("beforeunload", stopWorkflowEventsStream);
    }

    document.addEventListener("DOMContentLoaded", init);
})();
