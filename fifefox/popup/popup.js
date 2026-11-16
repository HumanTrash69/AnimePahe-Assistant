(function popupController() {
  "use strict";

  var openSidebarBtn = document.getElementById("open-sidebar-btn");
  var openFullTabBtn = document.getElementById("open-fulltab-btn");
  var message = document.getElementById("message");

  function setMessage(text) {
    message.textContent = text || "";
  }

  async function openSidebar() {
    setMessage("Opening sidebar...");
    try {
      if (browser.sidebarAction && typeof browser.sidebarAction.open === "function") {
        await browser.sidebarAction.open();
        window.close();
        return;
      }

      if (browser.sidePanel && typeof browser.sidePanel.open === "function") {
        var tabs = await browser.tabs.query({
          active: true,
          currentWindow: true
        });
        var activeTab = tabs && tabs.length ? tabs[0] : null;
        var options = {};
        if (activeTab && activeTab.windowId) {
          options.windowId = activeTab.windowId;
        }
        await browser.sidePanel.open(options);
        window.close();
        return;
      }

      throw new Error("Sidebar/side panel API is unavailable in this browser.");
    } catch (error) {
      setMessage(error && error.message ? error.message : String(error));
    }
  }

  async function openFullTab() {
    setMessage("Opening full tab...");
    try {
      await browser.tabs.create({
        url: browser.runtime.getURL("fullpage/index.html")
      });
      window.close();
    } catch (error) {
      setMessage(error && error.message ? error.message : String(error));
    }
  }

  openSidebarBtn.addEventListener("click", openSidebar);
  openFullTabBtn.addEventListener("click", openFullTab);
})();
