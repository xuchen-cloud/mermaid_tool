/**
 * Copyright (c) 2006-2024, JGraph Holdings Ltd
 * Copyright (c) 2006-2024, draw.io AG
 */
// Overrides of global vars need to be pre-loaded
window.DRAWIO_PUBLIC_BUILD = true;
window.EXPORT_URL = 'REPLACE_WITH_YOUR_IMAGE_SERVER';
window.PLANT_URL = 'REPLACE_WITH_YOUR_PLANTUML_SERVER';
window.DRAWIO_BASE_URL = null; // Replace with path to base of deployment, e.g. https://www.example.com/folder
window.DRAWIO_VIEWER_URL = null; // Replace your path to the viewer js, e.g. https://www.example.com/js/viewer.min.js
window.DRAWIO_LIGHTBOX_URL = null; // Replace with your lightbox URL, eg. https://www.example.com
window.DRAW_MATH_URL = 'math4/es5';
window.DRAWIO_CONFIG = null; // Replace with your custom draw.io configurations. For more details, https://www.drawio.com/doc/faq/configure-diagram-editor
urlParams['sync'] = 'manual';
(function initMermaidEmbedConfig() {
    function normalizeMermaidEmbedLanguage(value) {
        var normalizedValue = String(value || '').toLowerCase();
        return normalizedValue === 'zh' || normalizedValue === 'zh-cn' ? 'zh' : 'en';
    }

    function syncDrawioLanguagePreference(language) {
        if (typeof localStorage === 'undefined') {
            return;
        }

        try
        {
            var configKey = '.drawio-config';
            var savedConfig = localStorage.getItem(configKey);
            var parsedConfig = savedConfig != null ? JSON.parse(savedConfig) : {};

            if (parsedConfig == null || typeof parsedConfig !== 'object') {
                parsedConfig = {};
            }

            parsedConfig.language = language;
            localStorage.setItem(configKey, JSON.stringify(parsedConfig));
        }
        catch (e)
        {
            // draw.io falls back to navigator language when local storage is
            // unavailable, so a failed preference write should never block boot.
        }
    }

    var rawConfig = window.__MERMAID_DRAWIO_EMBED__ || {};
    var normalizedConfig = {
        profile: urlParams['embedProfile'] || rawConfig.profile || 'mermaid-shell-v1',
        rev: urlParams['embedRev'] || urlParams['rev'] || rawConfig.rev || 'dev',
        chromePolicy: urlParams['embedChromePolicy'] || rawConfig.chromePolicy || 'outer-zoom-only',
        language: normalizeMermaidEmbedLanguage(urlParams['embedLanguage'] || rawConfig.language || window.mxLanguage)
    };

    window.__MERMAID_DRAWIO_EMBED__ = normalizedConfig;
    window.mxLanguage = normalizedConfig.language;
    syncDrawioLanguagePreference(normalizedConfig.language);

    if (document != null && document.documentElement != null) {
        document.documentElement.setAttribute('data-mermaid-embed-profile', normalizedConfig.profile);
        document.documentElement.setAttribute('data-mermaid-embed-rev', normalizedConfig.rev);
        document.documentElement.setAttribute('data-mermaid-chrome-policy', normalizedConfig.chromePolicy);
        document.documentElement.setAttribute('data-mermaid-embed-language', normalizedConfig.language);
        document.documentElement.lang = normalizedConfig.language;
    }
})();
