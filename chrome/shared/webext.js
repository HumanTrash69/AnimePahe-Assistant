(function initChromeCompat(globalScope) {
  "use strict";

  if (globalScope.animePaheChromeApi) {
    return;
  }

  // Chrome's APIs are promise-based. Keep the shared message handlers portable
  // by adapting promise responses to Chrome's callback channel.
  var api = Object.create(chrome);
  var runtime = Object.create(chrome.runtime);
  Object.defineProperty(runtime, "onMessage", { value: {
    addListener: function(listener) {
      chrome.runtime.onMessage.addListener(function(message, sender, sendResponse) {
        var result;
        try {
          result = listener(message, sender);
          if (!result || typeof result.then !== "function") {
            if (result !== undefined) {
              sendResponse(result);
            }
            return false;
          }
        } catch (error) {
          sendResponse({ ok: false, error: error.message || String(error) });
          return false;
        }
        result.then(sendResponse, function(error) {
          sendResponse({ ok: false, error: error.message || String(error) });
        });
        return true;
      });
    }
  } });
  Object.defineProperty(api, "runtime", { value: runtime });
  globalScope.animePaheChromeApi = api;
  globalScope.browser = api;
})(globalThis);
