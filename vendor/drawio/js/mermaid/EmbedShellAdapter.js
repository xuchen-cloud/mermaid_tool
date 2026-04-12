(function(global) {
    var DEFAULT_EMBED_CONFIG = {
        profile: 'mermaid-shell-v1',
        rev: 'dev',
        chromePolicy: 'outer-zoom-only',
        language: 'en'
    };

    function normalizeText(value) {
        return String(value || '').replace(/\s+/g, ' ').trim();
    }

    function normalizeEmbedLanguage(value) {
        var normalizedValue = normalizeText(value).toLowerCase();
        return normalizedValue === 'zh' || normalizedValue === 'zh-cn' ? 'zh' : 'en';
    }

    function normalizeLayoutNumber(value, fallback) {
        var numericValue = Number(value);

        return isFinite(numericValue) ? Math.max(0, numericValue) : fallback;
    }

    function isElement(node) {
        return node != null && node.nodeType === 1;
    }

    function nodeHasClass(node, className) {
        return isElement(node) &&
            node.classList != null &&
            node.classList.contains(className);
    }

    function getEmbedConfig() {
        var rawConfig = global.__MERMAID_DRAWIO_EMBED__ || {};

        return {
            profile: normalizeText(rawConfig.profile) || DEFAULT_EMBED_CONFIG.profile,
            rev: normalizeText(rawConfig.rev) || DEFAULT_EMBED_CONFIG.rev,
            chromePolicy: normalizeText(rawConfig.chromePolicy) || DEFAULT_EMBED_CONFIG.chromePolicy,
            language: normalizeEmbedLanguage(rawConfig.language || DEFAULT_EMBED_CONFIG.language)
        };
    }

    function applyEmbedAttributes(doc) {
        if (doc == null || doc.documentElement == null) {
            return;
        }

        var embedConfig = getEmbedConfig();
        doc.documentElement.setAttribute('data-mermaid-embed-profile', embedConfig.profile);
        doc.documentElement.setAttribute('data-mermaid-embed-rev', embedConfig.rev);
        doc.documentElement.setAttribute('data-mermaid-chrome-policy', embedConfig.chromePolicy);
        doc.documentElement.setAttribute('data-mermaid-embed-language', embedConfig.language);
        doc.documentElement.lang = embedConfig.language;

        if (doc.body != null) {
            doc.body.setAttribute('data-mermaid-embed-profile', embedConfig.profile);
            doc.body.setAttribute('data-mermaid-chrome-policy', embedConfig.chromePolicy);
            doc.body.setAttribute('data-mermaid-embed-language', embedConfig.language);
        }
    }

    function getCurrentDrawioLanguage() {
        if (typeof mxClient !== 'undefined' && mxClient.language != null) {
            return normalizeEmbedLanguage(mxClient.language);
        }

        if (typeof mxSettings !== 'undefined' && typeof mxSettings.getLanguage === 'function') {
            return normalizeEmbedLanguage(mxSettings.getLanguage());
        }

        if (typeof global.mxLanguage !== 'undefined' && global.mxLanguage != null) {
            return normalizeEmbedLanguage(global.mxLanguage);
        }

        return getEmbedConfig().language;
    }

    function applyActiveLanguageAttributes(doc, language) {
        if (doc == null || doc.documentElement == null) {
            return;
        }

        var normalizedLanguage = normalizeEmbedLanguage(language);
        doc.documentElement.setAttribute('data-mermaid-active-language', normalizedLanguage);
        doc.documentElement.lang = normalizedLanguage;

        if (doc.body != null) {
            doc.body.setAttribute('data-mermaid-active-language', normalizedLanguage);
        }
    }

    function updateEmbedLanguage(language) {
        var embedConfig = getEmbedConfig();
        var normalizedLanguage = normalizeEmbedLanguage(language);

        global.__MERMAID_DRAWIO_EMBED__ = {
            profile: embedConfig.profile,
            rev: embedConfig.rev,
            chromePolicy: embedConfig.chromePolicy,
            language: normalizedLanguage
        };

        applyEmbedAttributes(document);
        return normalizedLanguage;
    }

    function applyHostLanguage(editorUi, language) {
        var normalizedLanguage = updateEmbedLanguage(language);
        applyActiveLanguageAttributes(document, normalizedLanguage);

        if (
            editorUi == null ||
            typeof editorUi.setAndPersistLanguage !== 'function' ||
            getCurrentDrawioLanguage() === normalizedLanguage
        ) {
            return;
        }

        // Host language sync is intentionally one-way. draw.io can still change
        // its own language locally, but those manual changes must never mutate
        // the outer workbench language preference.
        editorUi.setAndPersistLanguage(normalizedLanguage);
    }

    function getChromeRoot(editorUi) {
        if (editorUi == null) {
            return null;
        }

        if (isElement(editorUi.container)) {
            return editorUi.container;
        }

        var graphContainer = editorUi.editor != null &&
            editorUi.editor.graph != null
            ? editorUi.editor.graph.container
            : null;

        if (isElement(graphContainer)) {
            return graphContainer;
        }

        return document.body;
    }

    function setRole(node, role) {
        if (!isElement(node) || role == null || role.length === 0) {
            return;
        }

        node.setAttribute('data-mermaid-role', role);
    }

    function setPanelRole(node, role) {
        if (!isElement(node)) {
            return;
        }

        if (role == null || role.length === 0) {
            node.removeAttribute('data-mermaid-panel');
            return;
        }

        node.setAttribute('data-mermaid-panel', role);
    }

    function setIconButtonRole(node, role) {
        if (!isElement(node)) {
            return;
        }

        setRole(node, role);
        node.setAttribute('data-mermaid-icon-button', 'true');
        node.style.backgroundImage = 'none';
    }

    function getLocalizedLabel(resourceKey, fallback) {
        if (typeof mxResources !== 'undefined') {
            var value = normalizeText(mxResources.get(resourceKey));

            if (value.length > 0) {
                return value;
            }
        }

        return fallback;
    }

    function startsWithAnyPrefix(value, prefixes) {
        if (value == null) {
            return false;
        }

        var normalizedValue = normalizeText(value);

        for (var i = 0; i < prefixes.length; i++) {
            if (normalizedValue.indexOf(prefixes[i]) === 0) {
                return true;
            }
        }

        return false;
    }

    function findButtonByTitle(root, prefixes) {
        if (!isElement(root)) {
            return null;
        }

        var candidates = root.querySelectorAll('[title]');

        for (var i = 0; i < candidates.length; i++) {
            if (startsWithAnyPrefix(candidates[i].getAttribute('title'), prefixes)) {
                return candidates[i];
            }
        }

        return null;
    }

    function resolveToolbarButton(menubar, selector, resourceKey, fallbackLabel) {
        if (!isElement(menubar)) {
            return null;
        }

        if (selector != null) {
            var directMatch = menubar.querySelector(selector);

            if (directMatch != null) {
                return directMatch;
            }
        }

        if (resourceKey == null) {
            return null;
        }

        return findButtonByTitle(menubar, [getLocalizedLabel(resourceKey, fallbackLabel)]);
    }

    function resolveZoomCluster(menubar) {
        if (!isElement(menubar)) {
            return null;
        }

        var directCluster = menubar.querySelector('.geMenubarZoomCluster');

        if (directCluster != null) {
            return directCluster;
        }

        var titlePrefixes = [
            getLocalizedLabel('zoomOut', 'Zoom Out'),
            getLocalizedLabel('fit', 'Fit'),
            getLocalizedLabel('zoomIn', 'Zoom In')
        ];
        var buttonGroups = menubar.querySelectorAll('.geButtonGroup');

        for (var i = 0; i < buttonGroups.length; i++) {
            var titledNodes = buttonGroups[i].querySelectorAll('[title]');

            for (var j = 0; j < titledNodes.length; j++) {
                if (startsWithAnyPrefix(titledNodes[j].getAttribute('title'), titlePrefixes)) {
                    return buttonGroups[i];
                }
            }
        }

        return null;
    }

    function resolveCommandButton(menubar, selector, prefixes) {
        if (!isElement(menubar)) {
            return null;
        }

        if (selector != null) {
            var directMatch = menubar.querySelector(selector);

            if (directMatch != null) {
                return directMatch;
            }
        }

        if (prefixes == null || prefixes.length === 0) {
            return null;
        }

        return findButtonByTitle(menubar, prefixes);
    }

    function hasVisibleChild(node) {
        return isElement(node) && node.children != null && node.children.length > 0;
    }

    function appendShellButton(parent, button) {
        if (!isElement(parent) || !isElement(button)) {
            return;
        }

        button.classList.add('mermaid-shell-button');
        parent.appendChild(button);
    }

    function shellContainsButtons(shellRoot, buttons) {
        if (!isElement(shellRoot)) {
            return false;
        }

        for (var i = 0; i < buttons.length; i++) {
            if (buttons[i] != null && !shellRoot.contains(buttons[i])) {
                return false;
            }
        }

        return true;
    }

    function buildToolbarShell(editorUi, menubar) {
        if (!isElement(menubar)) {
            return;
        }

        var menuButton = resolveToolbarButton(menubar, '.geMenubarButton--menu', 'diagram', 'Diagram');
        var insertButton = resolveToolbarButton(menubar, '.geMenubarButton--insert', 'insert', 'Insert');
        var shellButtons = [
            menuButton,
            insertButton
        ];
        var hasButtons = false;

        for (var i = 0; i < shellButtons.length; i++) {
            if (shellButtons[i] != null) {
                hasButtons = true;
                break;
            }
        }

        if (!hasButtons) {
            menubar.classList.remove('mermaid-shell-mounted');
            return;
        }

        var existingShell = menubar.querySelector('.mermaid-shell-toolbar');
        var existingShellHasLegacyPanelToggles = isElement(existingShell) &&
            existingShell.querySelector('[data-mermaid-role="toolbar-shapes"], [data-mermaid-role="toolbar-format"]') != null;

        if (!existingShellHasLegacyPanelToggles && shellContainsButtons(existingShell, shellButtons)) {
            menubar.classList.add('mermaid-shell-mounted');
            return;
        }

        var doc = menubar.ownerDocument || document;
        var shellRoot = doc.createElement('div');
        shellRoot.className = 'mermaid-shell-toolbar';
        shellRoot.setAttribute('data-mermaid-shell', 'toolbar');

        var primarySection = doc.createElement('div');
        primarySection.className = 'mermaid-shell-toolbar__section mermaid-shell-toolbar__section--primary';
        setRole(primarySection, 'toolbar-primary');

        var mainCluster = doc.createElement('div');
        mainCluster.className = 'mermaid-shell-toolbar__cluster mermaid-shell-toolbar__cluster--main';
        appendShellButton(mainCluster, menuButton);

        if (hasVisibleChild(mainCluster)) {
            primarySection.appendChild(mainCluster);
        }

        var secondarySection = doc.createElement('div');
        secondarySection.className = 'mermaid-shell-toolbar__section mermaid-shell-toolbar__section--secondary';
        setRole(secondarySection, 'toolbar-secondary');

        var trailingCluster = doc.createElement('div');
        trailingCluster.className = 'mermaid-shell-toolbar__cluster mermaid-shell-toolbar__cluster--trailing';
        appendShellButton(trailingCluster, insertButton);

        if (hasVisibleChild(trailingCluster)) {
            secondarySection.appendChild(trailingCluster);
        }

        shellRoot.appendChild(primarySection);

        if (hasVisibleChild(secondarySection)) {
            var spacer = doc.createElement('div');
            spacer.className = 'mermaid-shell-toolbar__spacer';
            spacer.setAttribute('aria-hidden', 'true');
            shellRoot.appendChild(spacer);
            shellRoot.appendChild(secondarySection);
        }

        menubar.textContent = '';
        menubar.appendChild(shellRoot);
        menubar.classList.add('mermaid-shell-mounted');
    }

    function applyChromePolicy(editorUi) {
        var chromeRoot = getChromeRoot(editorUi);

        if (chromeRoot == null) {
            return;
        }

        var embedConfig = getEmbedConfig();
        var zoomCluster = chromeRoot.querySelector('[data-mermaid-role="toolbar-zoom-cluster"]');
        var zoomTriggers = chromeRoot.querySelectorAll('[data-mermaid-role="toolbar-zoom-trigger"]');
        var shouldHideZoom = embedConfig.chromePolicy === 'outer-zoom-only';

        if (zoomCluster != null) {
            zoomCluster.style.display = shouldHideZoom ? 'none' : '';
        }

        for (var i = 0; i < zoomTriggers.length; i++) {
            zoomTriggers[i].style.display = shouldHideZoom ? 'none' : '';
        }
    }

    function triggerToolbarButton(editorUi, selector, resourceKey, fallbackLabel) {
        var chromeRoot = getChromeRoot(editorUi);

        if (chromeRoot == null) {
            return false;
        }

        var menubar = chromeRoot.querySelector('.geMenubarContainer');

        if (menubar == null) {
            return false;
        }

        var button = resolveToolbarButton(menubar, selector, resourceKey, fallbackLabel);

        if (!isElement(button)) {
            return false;
        }

        if (typeof button.click === 'function') {
            button.click();
            return true;
        }

        button.dispatchEvent(new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            view: global
        }));

        return true;
    }

    function applyToolbarSemantics(editorUi) {
        var chromeRoot = getChromeRoot(editorUi);

        if (chromeRoot == null) {
            return;
        }

        applyEmbedAttributes(chromeRoot.ownerDocument || document);

        var menubar = chromeRoot.querySelector('.geMenubarContainer');

        if (menubar == null) {
            return;
        }

        setRole(menubar, 'toolbar');
        setRole(menubar.querySelector('.geMenubarPrimaryControls'), 'toolbar-primary');
        setRole(menubar.querySelector('.geMenubarSecondaryControls'), 'toolbar-secondary');

        setIconButtonRole(resolveToolbarButton(menubar, '.geMenubarButton--menu', 'diagram', 'Diagram'), 'toolbar-menu');
        setIconButtonRole(resolveToolbarButton(menubar, '.geMenubarButton--shapes', 'shapes', 'Shapes'), 'toolbar-shapes');
        setIconButtonRole(resolveToolbarButton(menubar, '.geMenubarButton--format', 'format', 'Format'), 'toolbar-format');
        setIconButtonRole(resolveToolbarButton(menubar, '.geMenubarButton--insert', 'insert', 'Insert'), 'toolbar-insert');
        setIconButtonRole(resolveToolbarButton(menubar, '.geMenubarButton--delete', 'delete', 'Delete'), 'toolbar-delete');

        var zoomCluster = resolveZoomCluster(menubar);

        if (zoomCluster != null) {
            setRole(zoomCluster, 'toolbar-zoom-cluster');

            var zoomButtons = zoomCluster.querySelectorAll('a, button, input');

            for (var i = 0; i < zoomButtons.length; i++) {
                setRole(zoomButtons[i], zoomButtons[i].tagName === 'INPUT'
                    ? 'toolbar-zoom-trigger'
                    : 'toolbar-zoom-control');
            }
        }

        var legacyZoomInputs = chromeRoot.querySelectorAll('input.geZoomInput');

        for (var j = 0; j < legacyZoomInputs.length; j++) {
            if (legacyZoomInputs[j].getAttribute('data-mermaid-role') == null) {
                setRole(legacyZoomInputs[j], 'toolbar-zoom-trigger');
            }
        }

        buildToolbarShell(editorUi, menubar);
        applyChromePolicy(editorUi);
    }

    function markPanelWindow(windowInstance, role) {
        if (windowInstance == null || windowInstance.div == null) {
            return;
        }

        setPanelRole(windowInstance.div, role);
        windowInstance.div.setAttribute('data-mermaid-role', 'panel-window');
    }

    function inferPanelRoleFromChrome(windowInstance) {
        if (windowInstance == null) {
            return null;
        }

        var panelRole = null;

        if (windowInstance.div != null) {
            panelRole = windowInstance.div.getAttribute('data-mermaid-panel');

            if (panelRole === 'shapes' || panelRole === 'format') {
                return panelRole;
            }

            var railButton = windowInstance.div._mermaidToggleRail != null
                ? windowInstance.div._mermaidToggleRail._mermaidToggleButton
                : null;
            panelRole = railButton != null && railButton.dataset != null
                ? railButton.dataset.panelRole
                : null;

            if (panelRole === 'shapes' || panelRole === 'format') {
                return panelRole;
            }
        }

        var panelToggle = windowInstance.title != null
            ? windowInstance.title.querySelector('[data-mermaid-role="panel-header-toggle"]')
            : null;
        panelRole = panelToggle != null && panelToggle.dataset != null
            ? panelToggle.dataset.panelRole
            : null;

        if (panelRole === 'shapes' || panelRole === 'format') {
            return panelRole;
        }

        var titleText = normalizeText(windowInstance.title != null ? windowInstance.title.textContent : '');
        var shapesTitle = getLocalizedLabel('shapes', 'Shapes');
        var formatTitle = getLocalizedLabel('format', 'Format');

        if (titleText === shapesTitle || titleText.indexOf(shapesTitle + ' ') === 0) {
            return 'shapes';
        }

        if (titleText === formatTitle || titleText.indexOf(formatTitle + ' ') === 0) {
            return 'format';
        }

        return null;
    }

    function resolveMermaidChromePanelRole(windowInstance) {
        if (windowInstance == null) {
            return null;
        }

        if (windowInstance._mermaidPanelRole === 'shapes' || windowInstance._mermaidPanelRole === 'format') {
            return windowInstance._mermaidPanelRole;
        }

        return inferPanelRoleFromChrome(windowInstance);
    }

    function resolveMermaidChromeDockTarget(windowInstance) {
        if (windowInstance == null || windowInstance.div == null) {
            return null;
        }

        if (windowInstance.div.classList.contains('mermaid-docked-left')) {
            return 'left';
        }

        if (windowInstance.div.classList.contains('mermaid-docked-right')) {
            return 'right';
        }

        var dockTarget = windowInstance.div.getAttribute('data-mermaid-panel-dock');
        return dockTarget === 'left' || dockTarget === 'right' ? dockTarget : null;
    }

    function hasMermaidPanelHeaderToggle(windowInstance) {
        return windowInstance != null &&
            windowInstance.title != null &&
            windowInstance.title.querySelector('[data-mermaid-role="panel-header-toggle"]') != null;
    }

    function hasMermaidToggleRailButton(windowInstance) {
        return windowInstance != null &&
            windowInstance.div != null &&
            isElement(windowInstance.div._mermaidToggleRail) &&
            isElement(windowInstance.div._mermaidToggleRail._mermaidToggleButton);
    }

    function syncGlobalMermaidChromeReady(editorUi) {
        var htmlRoot = document != null ? document.documentElement : null;
        var body = document != null ? document.body : null;
        var chromeMode = 'pending';

        if (editorUi == null) {
            if (htmlRoot != null) {
                htmlRoot.setAttribute('data-mermaid-chrome-ready', 'false');
                htmlRoot.setAttribute('data-mermaid-chrome-mode', chromeMode);
            }

            if (body != null) {
                body.setAttribute('data-mermaid-chrome-ready', 'false');
                body.setAttribute('data-mermaid-chrome-mode', chromeMode);
            }

            return;
        }

        var shapesWindow = editorUi.sidebarWindow != null ? editorUi.sidebarWindow.window : null;
        var formatWindow = editorUi.formatWindow != null ? editorUi.formatWindow.window : null;
        var fullChromeReady = shapesWindow != null &&
            formatWindow != null &&
            resolveMermaidChromePanelRole(shapesWindow) === 'shapes' &&
            resolveMermaidChromePanelRole(formatWindow) === 'format' &&
            resolveMermaidChromeDockTarget(shapesWindow) === 'left' &&
            resolveMermaidChromeDockTarget(formatWindow) === 'right' &&
            hasMermaidPanelHeaderToggle(shapesWindow) &&
            hasMermaidPanelHeaderToggle(formatWindow) &&
            hasMermaidToggleRailButton(shapesWindow) &&
            hasMermaidToggleRailButton(formatWindow);
        var minimalShellReady = editorUi.diagramContainer != null &&
            document != null &&
            document.querySelector('[data-mermaid-role="toolbar-menu"]') != null &&
            document.querySelector('[data-mermaid-role="toolbar-insert"]') != null;
        var nextReady = minimalShellReady || fullChromeReady;

        if (fullChromeReady) {
            chromeMode = 'full';
        } else if (minimalShellReady) {
            chromeMode = 'minimal';
        }

        editorUi._mermaidChromeReady = nextReady;

        if (htmlRoot != null) {
            htmlRoot.setAttribute('data-mermaid-chrome-ready', nextReady ? 'true' : 'false');
            htmlRoot.setAttribute('data-mermaid-chrome-mode', chromeMode);
        }

        if (body != null) {
            body.setAttribute('data-mermaid-chrome-ready', nextReady ? 'true' : 'false');
            body.setAttribute('data-mermaid-chrome-mode', chromeMode);
        }

        if (nextReady && editorUi._mermaidChromeReadyNotified !== true) {
            editorUi._mermaidChromeReadyNotified = true;

            if (global.parent != null && typeof global.parent.postMessage === 'function') {
                global.parent.postMessage(JSON.stringify({
                    event: 'mermaidChromeReady'
                }), '*');
            }
        } else if (!nextReady) {
            editorUi._mermaidChromeReadyNotified = false;
        }
    }

    function initLayoutOverrides() {
        if (typeof mxWindow === 'undefined' || !mxWindow.prototype || typeof mxWindow.prototype.setLocation !== 'function') {
            global.setTimeout(initLayoutOverrides, 50);
            return;
        }

        if (mxWindow.prototype._mermaidShellLayoutOverrideApplied) {
            return;
        }

        mxWindow.prototype._mermaidShellLayoutOverrideApplied = true;

        var oldSetLoc = mxWindow.prototype.setLocation;
        var oldSetSize = mxWindow.prototype.setSize;
        var oldShow = mxWindow.prototype.show;
        var oldHide = mxWindow.prototype.hide;
        var oldDestroy = mxWindow.prototype.destroy;
        var oldSetTitle = mxWindow.prototype.setTitle;
        var dockedRailWidth = 5;
        var dockedToolbarTop = 0;
        var dockedPanelTransitionMs = 180;
        var railButtonInset = 6;
        var railButtonTop = 10;
        var railButtonSize = 28;
        var managedPanelMinWidth = 120;
        var defaultShapesPanelWidth = 212;
        var defaultFormatPanelWidth = 240;
        var defaultLayoutState = {
            safeInsetLeft: 0,
            safeInsetRight: 0,
            railWidth: dockedRailWidth
        };

        function setWindowWidth(windowInstance, width) {
            var cssWidth = width + 'px';
            windowInstance.div.style.width = cssWidth;

            if (windowInstance.table != null) {
                windowInstance.table.style.width = cssWidth;
            }
        }

        function getMermaidLayoutState() {
            var rawState = global.__MERMAID_LAYOUT_STATE__ || defaultLayoutState;

            return {
                safeInsetLeft: normalizeLayoutNumber(rawState.safeInsetLeft, defaultLayoutState.safeInsetLeft),
                safeInsetRight: normalizeLayoutNumber(rawState.safeInsetRight, defaultLayoutState.safeInsetRight),
                railWidth: normalizeLayoutNumber(rawState.railWidth, defaultLayoutState.railWidth)
            };
        }

        function applyMermaidLayoutState(nextState) {
            var normalizedState = {
                safeInsetLeft: normalizeLayoutNumber(nextState.safeInsetLeft, defaultLayoutState.safeInsetLeft),
                safeInsetRight: normalizeLayoutNumber(nextState.safeInsetRight, defaultLayoutState.safeInsetRight),
                railWidth: normalizeLayoutNumber(nextState.railWidth, defaultLayoutState.railWidth)
            };

            global.__MERMAID_LAYOUT_STATE__ = normalizedState;

            if (document != null && document.documentElement != null) {
                document.documentElement.style.setProperty('--mermaid-docked-rail-width', normalizedState.railWidth + 'px');
            }

            return normalizedState;
        }

        function getDefaultManagedWindowWidth(windowInstance, fallbackWidth) {
            if (isFinite(fallbackWidth) && fallbackWidth >= managedPanelMinWidth) {
                return fallbackWidth;
            }

            return getManagedPanelRole(windowInstance) === 'format'
                ? defaultFormatPanelWidth
                : defaultShapesPanelWidth;
        }

        function getValidManagedWindowWidth(width) {
            return isFinite(width) && width >= managedPanelMinWidth ? width : null;
        }

        function rememberManagedWindowWidth(windowInstance, width) {
            var nextWidth = getValidManagedWindowWidth(width);

            if (windowInstance == null || windowInstance.div == null || nextWidth == null) {
                return;
            }

            windowInstance.div._mermaidExpandedWidth = nextWidth;
        }

        function getManagedWindowWidth(windowInstance, fallbackWidth) {
            if (windowInstance == null || windowInstance.div == null) {
                return getDefaultManagedWindowWidth(windowInstance, fallbackWidth);
            }

            return getValidManagedWindowWidth(windowInstance.div._mermaidExpandedWidth) ||
                getValidManagedWindowWidth(parseInt(windowInstance.div.style.width, 10)) ||
                getValidManagedWindowWidth(windowInstance.div.offsetWidth) ||
                getDefaultManagedWindowWidth(windowInstance, fallbackWidth);
        }

        function getMermaidViewportWidth() {
            if (typeof global.getViewportWidth === 'function') {
                try {
                    var externalViewportWidth = global.getViewportWidth();

                    if (isFinite(externalViewportWidth) && externalViewportWidth > 0) {
                        return externalViewportWidth;
                    }
                } catch (e) {}
            }

            var documentWidth = document != null && document.documentElement != null
                ? document.documentElement.clientWidth
                : 0;
            var bodyWidth = document != null && document.body != null ? document.body.clientWidth : 0;
            var windowWidth = typeof global.innerWidth === 'number' ? global.innerWidth : 0;

            return Math.max(documentWidth, bodyWidth, windowWidth, 0);
        }

        function getDockedWindowX(side, width) {
            var layoutState = getMermaidLayoutState();
            var viewportWidth = getMermaidViewportWidth();

            if (side === 'right') {
                return Math.max(layoutState.safeInsetLeft, viewportWidth - layoutState.safeInsetRight - width);
            }

            return layoutState.safeInsetLeft;
        }

        function getCollapsedDockX(side, layoutState) {
            var nextLayoutState = layoutState || getMermaidLayoutState();

            if (side === 'right') {
                return Math.max(
                    nextLayoutState.safeInsetLeft,
                    getMermaidViewportWidth() - nextLayoutState.safeInsetRight - nextLayoutState.railWidth
                );
            }

            return nextLayoutState.safeInsetLeft;
        }

        function getManagedPanelRole(windowInstance) {
            if (windowInstance == null) {
                return null;
            }

            if (windowInstance._mermaidPanelRole === 'shapes' || windowInstance._mermaidPanelRole === 'format') {
                markPanelWindow(windowInstance, windowInstance._mermaidPanelRole);
                return windowInstance._mermaidPanelRole;
            }

            windowInstance._mermaidPanelRole = inferPanelRoleFromChrome(windowInstance);

            markPanelWindow(windowInstance, windowInstance._mermaidPanelRole || null);
            return windowInstance._mermaidPanelRole || null;
        }

        function getDockTarget(windowInstance) {
            if (windowInstance.div.classList.contains('mermaid-docked-left')) {
                return 'left';
            }

            if (windowInstance.div.classList.contains('mermaid-docked-right')) {
                return 'right';
            }

            return null;
        }

        function consumePanelToggleEvent(e) {
            if (e != null) {
                if (typeof e.preventDefault === 'function') {
                    e.preventDefault();
                }

                if (typeof e.stopPropagation === 'function') {
                    e.stopPropagation();
                }

                if (typeof e.stopImmediatePropagation === 'function') {
                    e.stopImmediatePropagation();
                }

                if (typeof mxEvent !== 'undefined' && mxEvent.consume) {
                    mxEvent.consume(e);
                }
            }
        }

        function toggleManagedPanelVisibility(windowInstance, e) {
            consumePanelToggleEvent(e);

            var dockTarget = getDockTarget(windowInstance);

            if (dockTarget == null) {
                return;
            }

            if (windowInstance.isVisible()) {
                rememberManagedWindowWidth(windowInstance, windowInstance.div.offsetWidth);
            }

            var actionName = getManagedPanelRole(windowInstance) === 'shapes' ? 'toggleShapes' : 'format';
            var editorUi = windowInstance._mermaidEditorUi || null;
            var action = editorUi != null && editorUi.actions != null ? editorUi.actions.get(actionName) : null;

            if (action != null && typeof action.funct === 'function') {
                action.funct();
            } else {
                windowInstance.setVisible(!windowInstance.isVisible());
            }
        }

        function isKeyboardToggleEvent(e) {
            return e != null && e.type === 'keydown' && (e.key === 'Enter' || e.key === ' ');
        }

        function isManagedPanelRailButtonEvent(rail, e) {
            if (!isElement(rail) || e == null) {
                return false;
            }

            var toggleButton = rail._mermaidToggleButton || null;
            var eventTarget = e.target;

            return isElement(toggleButton) &&
                isElement(eventTarget) &&
                (eventTarget === toggleButton || toggleButton.contains(eventTarget));
        }

        function activateManagedPanelRail(windowInstance, e) {
            var rail = windowInstance != null && windowInstance.div != null
                ? windowInstance.div._mermaidToggleRail
                : null;

            if (!isElement(rail)) {
                toggleManagedPanelVisibility(windowInstance, e);
                return;
            }

            if (isManagedPanelRailButtonEvent(rail, e)) {
                return;
            }

            if (rail.dataset.state === 'expanded') {
                toggleManagedPanelVisibility(windowInstance, e);
                return;
            }

            consumePanelToggleEvent(e);
        }

        function ensurePanelHeaderToggle(windowInstance, dockTarget, visibleState) {
            if (
                windowInstance == null ||
                windowInstance.div == null ||
                windowInstance.title == null ||
                getManagedPanelRole(windowInstance) == null
            ) {
                return;
            }

            var panelRole = getManagedPanelRole(windowInstance);
            var nextDockTarget = dockTarget || getDockTarget(windowInstance);
            var nextVisibleState = visibleState != null ? visibleState : windowInstance.isVisible();
            var titleCell = windowInstance.title;
            var header = titleCell.querySelector('.mermaid-panel-header');

            if (!isElement(header)) {
                header = document.createElement('div');
                header.className = 'mermaid-panel-header';
            }

            var label = header.querySelector('.mermaid-panel-header__label');

            if (!isElement(label)) {
                label = document.createElement('span');
                label.className = 'mermaid-panel-header__label';
                header.appendChild(label);
            }

            var buttons = windowInstance.buttons != null ? windowInstance.buttons : null;

            if (buttons != null) {
                if (buttons.className.indexOf('mermaid-panel-header__actions') === -1) {
                    buttons.className += (buttons.className ? ' ' : '') + 'mermaid-panel-header__actions';
                }

                buttons.style.position = 'static';
                buttons.style.right = 'auto';
                buttons.style.display = 'inline-flex';
                buttons.style.marginLeft = 'auto';
            }

            var child = titleCell.firstChild;

            while (child != null) {
                var nextChild = child.nextSibling;

                if (child.nodeType === 3) {
                    titleCell.removeChild(child);
                } else if (child === buttons) {
                    header.appendChild(child);
                }

                child = nextChild;
            }

            var panelTitle = typeof windowInstance._mermaidPanelTitleText === 'string'
                ? windowInstance._mermaidPanelTitleText
                : '';

            if (!panelTitle) {
                panelTitle = panelRole === 'format'
                    ? getLocalizedLabel('format', 'Format')
                    : getLocalizedLabel('shapes', 'Shapes');
            }

            label.textContent = panelTitle;

            if (header.parentNode !== titleCell) {
                titleCell.appendChild(header);
            }

            var toggleBtn = header.querySelector('[data-mermaid-role="panel-header-toggle"]');

            if (!isElement(toggleBtn)) {
                toggleBtn = document.createElement('button');
                toggleBtn.className = 'mermaid-panel-header__toggle';
                toggleBtn.setAttribute('type', 'button');
                toggleBtn.setAttribute('data-mermaid-role', 'panel-header-toggle');
                toggleBtn.addEventListener('mousedown', consumePanelToggleEvent, true);
                toggleBtn.addEventListener('click', function(e) {
                    toggleManagedPanelVisibility(windowInstance, e);
                }, true);
            }

            toggleBtn.dataset.panelRole = panelRole;
            toggleBtn.dataset.side = nextDockTarget || (panelRole === 'format' ? 'right' : 'left');
            toggleBtn.title = getPanelToggleLabel(panelRole, true);
            toggleBtn.setAttribute('aria-label', toggleBtn.title);
            toggleBtn.hidden = nextDockTarget == null || !nextVisibleState;

            if (buttons != null) {
                if (toggleBtn.parentNode !== buttons) {
                    buttons.appendChild(toggleBtn);
                }
            } else if (toggleBtn.parentNode !== header) {
                header.appendChild(toggleBtn);
            }
        }

        function hideToggleRail(windowInstance) {
            if (windowInstance.div != null && windowInstance.div._mermaidToggleRail != null) {
                windowInstance.div._mermaidToggleRail.style.display = 'none';
            }
        }

        function hasPanelHeaderToggle(windowInstance) {
            return windowInstance != null &&
                windowInstance.title != null &&
                windowInstance.title.querySelector('[data-mermaid-role="panel-header-toggle"]') != null;
        }

        function hasToggleRailButton(windowInstance) {
            return windowInstance != null &&
                windowInstance.div != null &&
                isElement(windowInstance.div._mermaidToggleRail) &&
                isElement(windowInstance.div._mermaidToggleRail._mermaidToggleButton);
        }

        function syncMermaidChromeReady(editorUi) {
            syncGlobalMermaidChromeReady(editorUi);
        }

        function updateEditorUiLayout(editorUi) {
            if (editorUi == null || editorUi.diagramContainer == null) {
                return;
            }

            var layoutState = getMermaidLayoutState();
            var reserveLeft = 0;
            var reserveRight = 0;
            var shapesWindow = editorUi.sidebarWindow != null ? editorUi.sidebarWindow.window : null;
            var formatWindow = editorUi.formatWindow != null ? editorUi.formatWindow.window : null;

            if (
                shapesWindow != null &&
                shapesWindow.div != null &&
                getManagedPanelRole(shapesWindow) === 'shapes' &&
                getDockTarget(shapesWindow) === 'left' &&
                shapesWindow.isVisible()
            ) {
                reserveLeft = layoutState.safeInsetLeft + getManagedWindowWidth(shapesWindow, 212);
            }

            if (
                formatWindow != null &&
                formatWindow.div != null &&
                getManagedPanelRole(formatWindow) === 'format' &&
                getDockTarget(formatWindow) === 'right'
            ) {
                reserveRight = formatWindow.isVisible()
                    ? layoutState.safeInsetRight + getManagedWindowWidth(formatWindow, 240)
                    : layoutState.safeInsetRight + layoutState.railWidth;
            }

            var nextMarginLeft = reserveLeft > 0 ? reserveLeft + 'px' : '';
            var nextMarginRight = reserveRight > 0 ? reserveRight + 'px' : '';
            var didChange = false;

            if (editorUi.diagramContainer.style.marginLeft !== nextMarginLeft) {
                editorUi.diagramContainer.style.marginLeft = nextMarginLeft;
                didChange = true;
            }

            if (editorUi.diagramContainer.style.marginRight !== nextMarginRight) {
                editorUi.diagramContainer.style.marginRight = nextMarginRight;
                didChange = true;
            }

            if (didChange && editorUi.editor != null && editorUi.editor.graph != null) {
                editorUi.editor.graph.sizeDidChange();
            }
        }

        function clearDockAnimation(windowInstance) {
            if (windowInstance == null || windowInstance.div == null) {
                return;
            }

            if (windowInstance.div._mermaidVisibilityAnimationFrame != null) {
                global.cancelAnimationFrame(windowInstance.div._mermaidVisibilityAnimationFrame);
                windowInstance.div._mermaidVisibilityAnimationFrame = null;
            }

            if (windowInstance.div._mermaidVisibilityTimer != null) {
                global.clearTimeout(windowInstance.div._mermaidVisibilityTimer);
                windowInstance.div._mermaidVisibilityTimer = null;
            }
        }

        function updateToggleRail(windowInstance, dockTarget, visibleState) {
            if (
                windowInstance.div == null ||
                windowInstance.div._mermaidToggleRail == null ||
                getManagedPanelRole(windowInstance) == null
            ) {
                return;
            }

            var rail = windowInstance.div._mermaidToggleRail;
            var railButton = rail._mermaidToggleButton || null;
            var isVisible = visibleState != null ? visibleState : windowInstance.isVisible();
            var layoutState = getMermaidLayoutState();
            var railWidth = layoutState.railWidth;
            var collapsedRailHitWidth = Math.max(railWidth, railButtonInset * 2 + railButtonSize);
            var panelWidth = getManagedWindowWidth(windowInstance, dockTarget === 'right' ? 240 : 212);
            var panelRole = getManagedPanelRole(windowInstance);

            if (dockTarget == null) {
                rail.style.display = 'none';
                return;
            }

            rail.style.display = 'block';
            rail.dataset.role = panelRole;
            rail.dataset.side = dockTarget;
            rail.dataset.state = isVisible ? 'expanded' : 'collapsed';
            rail.dataset.nested = (
                (dockTarget === 'left' && layoutState.safeInsetLeft > 0) ||
                (dockTarget === 'right' && layoutState.safeInsetRight > 0)
            ) ? 'true' : 'false';
            rail.title = isVisible ? getPanelToggleLabel(panelRole, true) : '';
            rail.setAttribute('aria-label', rail.title);
            rail.tabIndex = isVisible ? 0 : -1;
            rail.style.top = dockedToolbarTop + 'px';
            rail.style.height = Math.max(0, global.innerHeight - dockedToolbarTop) + 'px';
            rail.style.width = (isVisible ? railWidth : collapsedRailHitWidth) + 'px';

            if (isElement(railButton)) {
                railButton.hidden = isVisible;
                railButton.disabled = isVisible;
                railButton.dataset.panelRole = panelRole;
                railButton.dataset.side = dockTarget;
                railButton.title = getPanelToggleLabel(panelRole, false);
                railButton.setAttribute('aria-label', railButton.title);
                railButton.tabIndex = isVisible ? -1 : 0;
            }

            if (isVisible) {
                rail.style.left = (
                    dockTarget === 'right'
                        ? getDockedWindowX(dockTarget, panelWidth)
                        : getDockedWindowX(dockTarget, panelWidth) + Math.max(0, panelWidth - railWidth)
                ) + 'px';
                return;
            }

            rail.style.display = 'block';
            rail.style.left = (
                dockTarget === 'right'
                    ? getCollapsedDockX(dockTarget, layoutState) - Math.max(0, collapsedRailHitWidth - railWidth)
                    : getCollapsedDockX(dockTarget, layoutState)
            ) + 'px';
        }

        function ensureToggleRail(windowInstance) {
            if (
                windowInstance.div == null ||
                windowInstance.div._mermaidToggleRail != null ||
                getManagedPanelRole(windowInstance) == null
            ) {
                return;
            }

            var toggleRail = document.createElement('div');
            toggleRail.className = 'mermaid-sidebar-toggle';
            toggleRail.title = '收缩面板';
            toggleRail.tabIndex = 0;
            toggleRail.setAttribute('role', 'button');
            toggleRail.setAttribute('aria-label', '收缩面板');
            toggleRail.setAttribute('data-mermaid-role', 'panel-toggle-rail');

            toggleRail.addEventListener('mousedown', function(e) {
                if (isManagedPanelRailButtonEvent(toggleRail, e)) {
                    return;
                }

                consumePanelToggleEvent(e);
            }, true);
            toggleRail.addEventListener('click', function(e) {
                activateManagedPanelRail(windowInstance, e);
            }, true);
            toggleRail.addEventListener('touchstart', function(e) {
                if (isManagedPanelRailButtonEvent(toggleRail, e)) {
                    return;
                }

                activateManagedPanelRail(windowInstance, e);
            }, { passive: false, capture: true });
            toggleRail.addEventListener('keydown', function(e) {
                if (isKeyboardToggleEvent(e)) {
                    activateManagedPanelRail(windowInstance, e);
                }
            });

            var toggleButton = document.createElement('button');
            toggleButton.className = 'mermaid-sidebar-toggle__button';
            toggleButton.setAttribute('type', 'button');
            toggleButton.setAttribute('data-mermaid-role', 'panel-toggle-button');
            toggleButton.addEventListener('mousedown', function(e) {
                consumePanelToggleEvent(e);
            }, true);
            toggleButton.addEventListener('click', function(e) {
                toggleManagedPanelVisibility(windowInstance, e);
            }, true);
            toggleButton.addEventListener('touchstart', function(e) {
                toggleManagedPanelVisibility(windowInstance, e);
            }, { passive: false, capture: true });

            toggleRail.appendChild(toggleButton);
            toggleRail._mermaidToggleButton = toggleButton;

            document.body.appendChild(toggleRail);
            windowInstance.div._mermaidToggleRail = toggleRail;
        }

        function getPanelToggleLabel(panelRole, visibleState) {
            var panelLabel = panelRole === 'format'
                ? getLocalizedLabel('format', 'Format')
                : getLocalizedLabel('shapes', 'Shapes');
            var language = getCurrentDrawioLanguage();

            if (language === 'zh') {
                return (visibleState ? '收起' : '展开') + panelLabel + '面板';
            }

            return (visibleState ? 'Collapse ' : 'Expand ') + panelLabel + ' panel';
        }

        function applyDockedWindowState(windowInstance, dockTarget, visibleState) {
            if (getManagedPanelRole(windowInstance) == null) {
                hideToggleRail(windowInstance);
                return;
            }

            ensureToggleRail(windowInstance);
            visibleState = visibleState != null ? visibleState : windowInstance.isVisible();

            if (dockTarget != null) {
                var layoutState = getMermaidLayoutState();
                var expandedWidth = getManagedWindowWidth(windowInstance, dockTarget === 'right' ? 240 : 212);
                var targetWidth = visibleState ? expandedWidth : layoutState.railWidth;
                var targetX = visibleState
                    ? getDockedWindowX(dockTarget, expandedWidth)
                    : getCollapsedDockX(dockTarget, layoutState);

                windowInstance.div.classList.add('mermaid-docked');

                if (dockTarget === 'left') {
                    windowInstance.div.classList.add('mermaid-docked-left');
                    windowInstance.div.classList.remove('mermaid-docked-right');
                } else {
                    windowInstance.div.classList.add('mermaid-docked-right');
                    windowInstance.div.classList.remove('mermaid-docked-left');
                }

                setWindowWidth(windowInstance, targetWidth);
                if (visibleState) {
                    rememberManagedWindowWidth(windowInstance, expandedWidth);
                }
                oldSetLoc.apply(windowInstance, [targetX, dockedToolbarTop]);
                windowInstance.div.classList.toggle('mermaid-docked-collapsed', !visibleState);
                windowInstance.div.setAttribute('data-mermaid-panel-dock', dockTarget);
                windowInstance.div.setAttribute('data-mermaid-panel-state', visibleState ? 'expanded' : 'collapsed');

                if (windowInstance.resize != null) {
                    windowInstance.resize.style.display = visibleState ? 'inline' : 'none';
                }

                ensurePanelHeaderToggle(windowInstance, dockTarget, visibleState);
                updateToggleRail(windowInstance, dockTarget, visibleState);
            } else {
                setWindowWidth(windowInstance, getManagedWindowWidth(windowInstance));
                windowInstance.div.classList.remove('mermaid-docked', 'mermaid-docked-left', 'mermaid-docked-right', 'mermaid-docked-collapsed');
                windowInstance.div.removeAttribute('data-mermaid-panel-dock');
                windowInstance.div.removeAttribute('data-mermaid-panel-state');

                if (windowInstance.resize != null) {
                    windowInstance.resize.style.display = windowInstance.isVisible() ? 'inline' : 'none';
                }

                ensurePanelHeaderToggle(windowInstance, null, false);
                hideToggleRail(windowInstance);
            }

            updateEditorUiLayout(windowInstance._mermaidEditorUi || null);
            syncMermaidChromeReady(windowInstance._mermaidEditorUi || null);
        }

        function refreshMermaidDockLayout(editorUi) {
            if (editorUi == null) {
                return;
            }

            var shapesWindow = editorUi.sidebarWindow != null ? editorUi.sidebarWindow.window : null;
            var formatWindow = editorUi.formatWindow != null ? editorUi.formatWindow.window : null;

            if (shapesWindow != null && getManagedPanelRole(shapesWindow) === 'shapes') {
                applyDockedWindowState(shapesWindow, 'left');
            }

            if (formatWindow != null && getManagedPanelRole(formatWindow) === 'format') {
                applyDockedWindowState(formatWindow, 'right');
            }

            updateEditorUiLayout(editorUi);
            syncMermaidChromeReady(editorUi);
        }

        var mermaidDockLayoutRefreshFrame = null;
        var mermaidMenuCommandRegistry = {};
        var mermaidMenuCommandSequence = 0;

        function scheduleMermaidDockLayoutRefresh() {
            if (mermaidDockLayoutRefreshFrame != null) {
                return;
            }

            mermaidDockLayoutRefreshFrame = global.requestAnimationFrame(function() {
                mermaidDockLayoutRefreshFrame = null;
                refreshMermaidDockLayout(global.__MERMAID_ACTIVE_EDITOR_UI__ || null);
            });
        }

        function postMermaidHostMessage(message) {
            if (global.parent != null && typeof global.parent.postMessage === 'function') {
                global.parent.postMessage(JSON.stringify(message), '*');
            }
        }

        function resetMermaidMenuCommandRegistry() {
            mermaidMenuCommandRegistry = {};
        }

        function registerMermaidMenuCommand(funct) {
            if (typeof funct !== 'function') {
                return null;
            }

            mermaidMenuCommandSequence += 1;
            var commandId = 'mermaid-menu-' + mermaidMenuCommandSequence;
            mermaidMenuCommandRegistry[commandId] = funct;

            return commandId;
        }

        function collectMermaidMenuModel(editorUi, menuId) {
            if (editorUi == null || editorUi.menus == null || typeof mxPopupMenu === 'undefined') {
                return [];
            }

            var normalizedMenuId = normalizeText(menuId);

            if (normalizedMenuId.length === 0 || editorUi.menus.get(normalizedMenuId) == null) {
                return [];
            }

            resetMermaidMenuCommandRegistry();
            editorUi.hideCurrentMenu();

            var popupMenu = new mxPopupMenu(function() {});
            popupMenu.smartSeparators = true;
            popupMenu.showDisabled = true;
            popupMenu.autoExpand = true;

            var popupAddItem = popupMenu.addItem;
            popupMenu.addItem = function(title, image, funct, parent, iconCls, enabled) {
                var item = popupAddItem.apply(this, arguments);
                item._mermaidMenuEnabled = enabled !== false;
                item._mermaidMenuCommandId = enabled !== false ? registerMermaidMenuCommand(funct) : null;
                item._mermaidMenuChecked = false;

                return item;
            };

            var popupAddCheckmark = popupMenu.addCheckmark;
            popupMenu.addCheckmark = function(item) {
                if (item != null) {
                    item._mermaidMenuChecked = true;
                }

                return popupAddCheckmark.apply(this, arguments);
            };

            editorUi.menus.addMenu(normalizedMenuId, popupMenu, null);

            var items = serializeMermaidPopupRows(popupMenu.tbody);
            popupMenu.destroy();

            return items;
        }

        function serializeMermaidPopupRows(tbody) {
            if (tbody == null) {
                return [];
            }

            var items = [];
            var rows = tbody.children;

            for (var i = 0; i < rows.length; i++) {
                var row = rows[i];

                if (row == null) {
                    continue;
                }

                if (row.getElementsByTagName != null && row.getElementsByTagName('hr').length > 0) {
                    items.push({
                        kind: 'separator'
                    });
                    continue;
                }

                if (row.className !== 'mxPopupMenuItem') {
                    continue;
                }

                var cells = row.children || [];
                var labelCell = cells.length > 1 ? cells[1] : null;
                var shortcutCell = cells.length > 2 ? cells[2] : null;
                var label = normalizeText(labelCell != null ? labelCell.textContent : '');
                var shortcut = normalizeText(shortcutCell != null ? shortcutCell.textContent : '');
                var children = serializeMermaidPopupRows(row.tbody || null);

                if (label.length === 0) {
                    continue;
                }

                if (children.length > 0) {
                    items.push({
                        kind: 'submenu',
                        label: label,
                        enabled: row._mermaidMenuEnabled !== false,
                        shortcut: shortcut.length > 0 ? shortcut : null,
                        children: children
                    });
                    continue;
                }

                items.push({
                    kind: 'item',
                    label: label,
                    commandId: row._mermaidMenuCommandId || null,
                    enabled: row._mermaidMenuEnabled !== false,
                    checked: row._mermaidMenuChecked === true,
                    shortcut: shortcut.length > 0 ? shortcut : null
                });
            }

            return items;
        }

        function invokeMermaidMenuCommand(editorUi, commandId) {
            if (editorUi == null) {
                return;
            }

            var normalizedCommandId = normalizeText(commandId);
            var command = mermaidMenuCommandRegistry[normalizedCommandId];

            if (typeof command !== 'function') {
                return;
            }

            editorUi.hideCurrentMenu();

            try {
                command();
                scheduleMermaidDockLayoutRefresh();
            } catch (e) {
                if (typeof editorUi.handleError === 'function') {
                    editorUi.handleError(e);
                }
            }
        }

        function parseMermaidMessage(rawValue, actionName) {
            if (rawValue == null) {
                return null;
            }

            var parsedValue = rawValue;

            if (typeof rawValue === 'string') {
                if (rawValue.charAt(0) !== '{') {
                    return null;
                }

                try {
                    parsedValue = JSON.parse(rawValue);
                } catch (e) {
                    return null;
                }
            }

            if (parsedValue == null || typeof parsedValue !== 'object' || parsedValue.action !== actionName) {
                return null;
            }

            return parsedValue;
        }

        function executeMermaidCommand(editorUi, command) {
            if (editorUi == null) {
                return;
            }

            var action = null;

        if (command === 'zoomIn') {
            action = editorUi.actions != null ? editorUi.actions.get('zoomIn') : null;
        } else if (command === 'zoomOut') {
            action = editorUi.actions != null ? editorUi.actions.get('zoomOut') : null;
        } else if (command === 'fit') {
            action = editorUi.actions != null ? editorUi.actions.get('smartFit') : null;
        } else if (command === 'toggleShapes') {
            action = editorUi.actions != null ? editorUi.actions.get('toggleShapes') : null;
        } else if (command === 'toggleFormat') {
            action = editorUi.actions != null ? editorUi.actions.get('format') : null;
        } else if (command === 'menu') {
            triggerToolbarButton(editorUi, '.geMenubarButton--menu', 'diagram', 'Diagram');
            return;
        } else if (command === 'insert') {
            triggerToolbarButton(editorUi, '.geMenubarButton--insert', 'insert', 'Insert');
                return;
            }

            if (action != null && typeof action.funct === 'function') {
                action.funct();
                scheduleMermaidDockLayoutRefresh();
            }
        }

        applyMermaidLayoutState(defaultLayoutState);

        global.addEventListener('message', function(event) {
            var layoutMessage = parseMermaidMessage(event.data, 'mermaidLayout');

            if (layoutMessage == null) {
                return;
            }

            applyMermaidLayoutState(layoutMessage);
            scheduleMermaidDockLayoutRefresh();
        });

        global.addEventListener('message', function(event) {
            var commandMessage = parseMermaidMessage(event.data, 'mermaidCommand');

            if (commandMessage == null) {
                return;
            }

            executeMermaidCommand(global.__MERMAID_ACTIVE_EDITOR_UI__ || null, commandMessage.command);
        });

        global.addEventListener('message', function(event) {
            var requestMessage = parseMermaidMessage(event.data, 'mermaidMenuRequest');

            if (requestMessage == null) {
                return;
            }

            var editorUi = global.__MERMAID_ACTIVE_EDITOR_UI__ || null;

            postMermaidHostMessage({
                event: 'mermaidMenuModel',
                requestId: normalizeText(requestMessage.requestId),
                menuId: normalizeText(requestMessage.menuId),
                items: collectMermaidMenuModel(editorUi, requestMessage.menuId)
            });
        });

        global.addEventListener('message', function(event) {
            var invokeMessage = parseMermaidMessage(event.data, 'mermaidMenuInvoke');

            if (invokeMessage == null) {
                return;
            }

            invokeMermaidMenuCommand(global.__MERMAID_ACTIVE_EDITOR_UI__ || null, invokeMessage.commandId);
        });

        global.addEventListener('message', function(event) {
            var languageMessage = parseMermaidMessage(event.data, 'mermaidLanguage');

            if (languageMessage == null) {
                return;
            }

            applyHostLanguage(global.__MERMAID_ACTIVE_EDITOR_UI__ || null, languageMessage.language);
        });

        global.addEventListener('resize', scheduleMermaidDockLayoutRefresh);

        mxWindow.prototype.setLocation = function(x, y) {
            var isDockable = this.title != null && getManagedPanelRole(this) != null;

            if (y < dockedToolbarTop) {
                y = dockedToolbarTop;
            }

            if (isDockable) {
                var layoutState = getMermaidLayoutState();

                if (!this.div._mermaidToggleInit) {
                    this.div._mermaidToggleInit = true;
                    rememberManagedWindowWidth(this, parseInt(this.div.style.width, 10));
                    if (!getValidManagedWindowWidth(this.div._mermaidExpandedWidth)) {
                        this.div._mermaidExpandedWidth = getDefaultManagedWindowWidth(this);
                    }
                    this.div._mermaidInitialDockPending = true;
                    ensureToggleRail(this);
                }

                var currentInlineWidth = parseInt(this.div.style.width, 10);

                if (this.isVisible()) {
                    rememberManagedWindowWidth(this, currentInlineWidth);
                }

                var snapThreshold = 30;
                var edgeRight = getMermaidViewportWidth() - layoutState.safeInsetRight;
                var width = this.div._mermaidExpandedWidth;
                var dockTarget = null;
                var panelRole = getManagedPanelRole(this);

                if (this.div._mermaidInitialDockPending) {
                    dockTarget = panelRole === 'format' ? 'right' : 'left';
                    x = getDockedWindowX(dockTarget, width);
                    y = dockedToolbarTop;
                    this.div._mermaidInitialDockPending = false;
                    this.div._mermaidDidInitialDock = true;
                } else if (x < layoutState.safeInsetLeft + snapThreshold) {
                    x = getDockedWindowX('left', width);
                    dockTarget = 'left';
                } else if (x + width > edgeRight - snapThreshold) {
                    x = getDockedWindowX('right', width);
                    dockTarget = 'right';
                }

                if (dockTarget) {
                    y = dockedToolbarTop;
                    oldSetLoc.apply(this, [x, y]);
                    applyDockedWindowState(this, dockTarget);
                    return;
                }

                applyDockedWindowState(this, null);
            }

            oldSetLoc.apply(this, [x, y]);
        };

        mxWindow.prototype.show = function() {
            clearDockAnimation(this);
            oldShow.apply(this, arguments);

            if (this.div != null && getManagedPanelRole(this) != null) {
                if (this.div._mermaidDidInitialDock !== true) {
                    this.div._mermaidInitialDockPending = true;
                    this.setLocation(this.getX(), this.getY());
                } else {
                    var dockTarget = getDockTarget(this);

                    if (dockTarget != null) {
                        applyDockedWindowState(this, dockTarget, false);
                        this.div.getBoundingClientRect();
                        this.div._mermaidVisibilityAnimationFrame = global.requestAnimationFrame(mxUtils.bind(this, function() {
                            this.div._mermaidVisibilityAnimationFrame = null;
                            applyDockedWindowState(this, dockTarget, true);
                        }));
                    } else {
                        applyDockedWindowState(this, dockTarget);
                    }
                }
            }
        };

        mxWindow.prototype.hide = function() {
            clearDockAnimation(this);

            if (this.div != null && getManagedPanelRole(this) != null) {
                var dockTarget = getDockTarget(this);

                if (dockTarget != null) {
                    applyDockedWindowState(this, dockTarget, true);
                    this.div.getBoundingClientRect();
                    applyDockedWindowState(this, dockTarget, false);
                    this.div._mermaidVisibilityTimer = global.setTimeout(mxUtils.bind(this, function() {
                        this.div._mermaidVisibilityTimer = null;
                        oldHide.call(this);
                        applyDockedWindowState(this, dockTarget, false);
                    }), dockedPanelTransitionMs);
                    return;
                }
            }

            oldHide.apply(this, arguments);

            if (this.div != null && getManagedPanelRole(this) != null) {
                applyDockedWindowState(this, getDockTarget(this));
            }
        };

        mxWindow.prototype.setSize = function(width, height) {
            oldSetSize.apply(this, arguments);

            if (this.div != null && getManagedPanelRole(this) != null) {
                rememberManagedWindowWidth(this, width);

                applyDockedWindowState(this, getDockTarget(this));
            }
        };

        mxWindow.prototype.destroy = function() {
            var editorUi = this._mermaidEditorUi || null;

            clearDockAnimation(this);

            if (this.div != null && this.div._mermaidToggleRail != null) {
                this.div._mermaidToggleRail.parentNode.removeChild(this.div._mermaidToggleRail);
                this.div._mermaidToggleRail = null;
            }

            oldDestroy.apply(this, arguments);
            updateEditorUiLayout(editorUi);
        };

        mxWindow.prototype.setTitle = function(title) {
            oldSetTitle.apply(this, arguments);
            this._mermaidPanelTitleText = title != null ? String(title) : '';
            var panelRole = getManagedPanelRole(this);

            if (this.div != null && panelRole != null) {
                ensureToggleRail(this);
                ensurePanelHeaderToggle(this, getDockTarget(this), this.isVisible());

                if (this.div._mermaidDidInitialDock !== true) {
                    this.div._mermaidInitialDockPending = true;
                }

                this.setLocation(this.getX(), this.getY());
            }
        };
    }

    function initWrapperWindowOverride() {
        if (typeof WrapperWindow === 'undefined') {
            global.setTimeout(initWrapperWindowOverride, 50);
            return;
        }

        if (WrapperWindow.prototype != null && WrapperWindow.prototype._mermaidShellWrapperOverrideApplied) {
            return;
        }

        var oldWrapperWindow = WrapperWindow;

        WrapperWindow = function(editorUi, title, x, y, w, h, fn, div) {
            oldWrapperWindow.apply(this, arguments);

            if (this.window != null) {
                this.window._mermaidEditorUi = editorUi;
                global.__MERMAID_ACTIVE_EDITOR_UI__ = editorUi;
            }
        };

        WrapperWindow.prototype = oldWrapperWindow.prototype;
        WrapperWindow.prototype.constructor = WrapperWindow;
        WrapperWindow.prototype._mermaidShellWrapperOverrideApplied = true;
    }

    function initChromeOverrides() {
        if (typeof EditorUi === 'undefined' || EditorUi.prototype == null || typeof EditorUi.prototype.init !== 'function') {
            global.setTimeout(initChromeOverrides, 50);
            return;
        }

        if (EditorUi.prototype._mermaidShellChromeOverrideApplied) {
            return;
        }

        EditorUi.prototype._mermaidShellChromeOverrideApplied = true;

        function syncEditorUiShell(editorUi) {
            if (editorUi == null) {
                return;
            }

            global.__MERMAID_ACTIVE_EDITOR_UI__ = editorUi;
            applyActiveLanguageAttributes(document, getCurrentDrawioLanguage());
            applyToolbarSemantics(editorUi);
            syncGlobalMermaidChromeReady(editorUi);
        }

        function scheduleShellSync(editorUi) {
            if (editorUi == null || editorUi._mermaidShellSyncFrame != null) {
                return;
            }

            editorUi._mermaidShellSyncFrame = global.requestAnimationFrame(function() {
                editorUi._mermaidShellSyncFrame = null;
                syncEditorUiShell(editorUi);
            });
        }

        function ensureShellObserver(editorUi) {
            var chromeRoot = getChromeRoot(editorUi);

            if (chromeRoot == null || editorUi == null || editorUi._mermaidShellObserver != null) {
                scheduleShellSync(editorUi);
                return;
            }

            var observer = new MutationObserver(function() {
                scheduleShellSync(editorUi);
            });

            observer.observe(chromeRoot, {
                childList: true,
                subtree: true
            });

            editorUi._mermaidShellObserver = observer;
            scheduleShellSync(editorUi);
        }

        var oldInit = EditorUi.prototype.init;
        var oldDestroy = EditorUi.prototype.destroy;

        EditorUi.prototype.init = function() {
            applyEmbedAttributes(document);
            oldInit.apply(this, arguments);
            this._mermaidChromeReady = false;
            this._mermaidChromeReadyNotified = false;
            applyActiveLanguageAttributes(document, getCurrentDrawioLanguage());
            syncGlobalMermaidChromeReady(this);

            if (!this._mermaidLanguageSyncBound) {
                this._mermaidLanguageSyncBound = true;
                this.addListener('languageChanged', mxUtils.bind(this, function() {
                    applyActiveLanguageAttributes(document, getCurrentDrawioLanguage());
                    scheduleShellSync(this);
                }));
            }

            applyHostLanguage(this, getEmbedConfig().language);
            ensureShellObserver(this);
        };

        EditorUi.prototype.destroy = function() {
            if (this._mermaidShellObserver != null) {
                this._mermaidShellObserver.disconnect();
                this._mermaidShellObserver = null;
            }

            if (this._mermaidShellSyncFrame != null) {
                global.cancelAnimationFrame(this._mermaidShellSyncFrame);
                this._mermaidShellSyncFrame = null;
            }

            syncGlobalMermaidChromeReady(null);

            oldDestroy.apply(this, arguments);
        };
    }

    function init() {
        if (global.__MERMAID_DRAWIO_SHELL_ADAPTER_INITIALIZED) {
            return;
        }

        global.__MERMAID_DRAWIO_SHELL_ADAPTER_INITIALIZED = true;
        applyEmbedAttributes(document);
        initLayoutOverrides();
        initWrapperWindowOverride();
        initChromeOverrides();
    }

    global.__MERMAID_DRAWIO_SHELL_ADAPTER__ = {
        init: init,
        getEmbedConfig: getEmbedConfig,
        applyEmbedAttributes: applyEmbedAttributes
    };
})(window);
