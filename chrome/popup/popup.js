(function popupController() {
  "use strict";

  var openSidebarBtn = document.getElementById("open-sidebar-btn");
  var openFullTabBtn = document.getElementById("open-fulltab-btn");
  var message = document.getElementById("message");
  var windowId;

  // Resolve the window before the click. sidePanel.open needs the click's
  // user activation, which is lost if the click handler waits for an API call.
  openSidebarBtn.disabled = true;
  browser.windows.getCurrent().then(function(current) {
    if (!Number.isInteger(current.id) || !browser.sidePanel || !browser.sidePanel.open) {
      throw new Error("The side panel is unavailable. You can still use the full tab.");
    }
    windowId = current.id;
    openSidebarBtn.disabled = false;
  }).catch(function(error) {
    setMessage(error.message);
  });

  function setMessage(text) {
    message.textContent = text || "";
  }

  async function openSidebar() {
    setMessage("Opening side panel...");
    try {
      await browser.sidePanel.open({ windowId: windowId });
      window.close();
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
