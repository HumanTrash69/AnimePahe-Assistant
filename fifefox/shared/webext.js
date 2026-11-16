(function initWebExtCompat(globalScope) {
  "use strict";

  if (globalScope.browser && globalScope.browser.runtime) {
    return;
  }

  var chromeApi = globalScope.chrome;
  if (!chromeApi || !chromeApi.runtime) {
    return;
  }

  function lastErrorMessage() {
    return chromeApi.runtime && chromeApi.runtime.lastError
      ? (chromeApi.runtime.lastError.message || String(chromeApi.runtime.lastError))
      : "";
  }

  function wrapAsync(apiObject, methodName) {
    if (!apiObject || typeof apiObject[methodName] !== "function") {
      return undefined;
    }
    return function wrappedMethod() {
      var args = Array.prototype.slice.call(arguments);
      return new Promise(function(resolve, reject) {
        args.push(function callback(result) {
          var err = lastErrorMessage();
          if (err) {
            reject(new Error(err));
            return;
          }
          resolve(result);
        });

        try {
          apiObject[methodName].apply(apiObject, args);
        } catch (error) {
          reject(error);
        }
      });
    };
  }

  function wrapEvent(eventObject) {
    if (!eventObject || typeof eventObject.addListener !== "function") {
      return {
        addListener: function() {},
        removeListener: function() {}
      };
    }
    return {
      addListener: function(listener) {
        eventObject.addListener(listener);
      },
      removeListener: function(listener) {
        if (eventObject.removeListener) {
          eventObject.removeListener(listener);
        }
      }
    };
  }

  function normalizeOnMessageListener(listener) {
    return function(message, sender, sendResponse) {
      try {
        var result = listener(message, sender);
        if (result && typeof result.then === "function") {
          result.then(function(resolved) {
            sendResponse(resolved);
          }).catch(function(error) {
            sendResponse({
              ok: false,
              error: error && error.message ? error.message : String(error)
            });
          });
          return true;
        }
        sendResponse(result);
      } catch (error) {
        sendResponse({
          ok: false,
          error: error && error.message ? error.message : String(error)
        });
      }
      return false;
    };
  }

  var browserApi = {
    runtime: {
      getURL: chromeApi.runtime.getURL.bind(chromeApi.runtime),
      sendMessage: wrapAsync(chromeApi.runtime, "sendMessage"),
      onMessage: {
        addListener: function(listener) {
          chromeApi.runtime.onMessage.addListener(normalizeOnMessageListener(listener));
        }
      }
    },
    storage: {
      local: {
        get: wrapAsync(chromeApi.storage.local, "get"),
        set: wrapAsync(chromeApi.storage.local, "set")
      }
    },
    tabs: {
      get: wrapAsync(chromeApi.tabs, "get"),
      create: wrapAsync(chromeApi.tabs, "create"),
      update: wrapAsync(chromeApi.tabs, "update"),
      remove: wrapAsync(chromeApi.tabs, "remove"),
      query: wrapAsync(chromeApi.tabs, "query"),
      sendMessage: wrapAsync(chromeApi.tabs, "sendMessage"),
      onRemoved: wrapEvent(chromeApi.tabs && chromeApi.tabs.onRemoved)
    },
    downloads: {
      search: wrapAsync(chromeApi.downloads, "search")
    }
  };

  if (chromeApi.sidebarAction) {
    browserApi.sidebarAction = {
      open: wrapAsync(chromeApi.sidebarAction, "open")
    };
  }

  if (chromeApi.sidePanel) {
    browserApi.sidePanel = {
      open: wrapAsync(chromeApi.sidePanel, "open"),
      setOptions: wrapAsync(chromeApi.sidePanel, "setOptions")
    };
  }

  globalScope.browser = browserApi;
})(typeof window !== "undefined" ? window : self);
