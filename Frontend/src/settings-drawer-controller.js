export function createSettingsDrawerController(options) {
  const {
    appElement,
    headerElement,
    settingsDrawer,
    settingsToggle,
    settingsPanel
  } = options;
  const windowObject = options.windowObject || window;
  const documentObject = options.documentObject || document;
  const sidebarMediaQuery = windowObject.matchMedia?.("(min-width: 761px)") || null;
  const hasPersistentSidebar = () => sidebarMediaQuery?.matches === true;
  let persistentAtLastCheck = hasPersistentSidebar();

  function syncSettingsDrawerOffset() {
    appElement.style.setProperty("--settings-drawer-top", headerElement.getBoundingClientRect().height + "px");
  }

  function setSettingsOpen(open) {
    const wasOpen = settingsDrawer.dataset.open === "true";
    const isOpen = hasPersistentSidebar() || Boolean(open);
    appElement.dataset.settingsOpen = String(isOpen);
    settingsDrawer.dataset.open = String(isOpen);
    settingsToggle.setAttribute("aria-expanded", String(isOpen));
    settingsToggle.setAttribute("aria-label", isOpen ? "Close chats and settings" : "Open chats and settings");
    settingsToggle.textContent = isOpen ? "‹" : "›";
    settingsPanel.inert = !isOpen;
    settingsPanel.setAttribute("aria-hidden", String(!isOpen));
    if (isOpen && Boolean(open) && !wasOpen) {
      settingsPanel.querySelector(".sidebar-workspace-button, summary, select, input, button")?.focus();
    } else if (!isOpen) {
      settingsToggle.focus();
    }
  }

  const onToggle = () => setSettingsOpen(settingsDrawer.dataset.open !== "true");
  const onBreakpointChange = event => {
    const isPersistent = typeof event?.matches === "boolean" ? event.matches : hasPersistentSidebar();
    if (isPersistent) setSettingsOpen(true);
    else if (persistentAtLastCheck) setSettingsOpen(false);
    persistentAtLastCheck = isPersistent;
  };
  const onKeydown = event => {
    if (event.key === "Escape" && settingsDrawer.dataset.open === "true" && !hasPersistentSidebar()) setSettingsOpen(false);
  };

  syncSettingsDrawerOffset();
  let resizeObserver = null;
  let resizeHandler = null;
  if (typeof windowObject.ResizeObserver === "function") {
    resizeObserver = new windowObject.ResizeObserver(syncSettingsDrawerOffset);
    resizeObserver.observe(headerElement);
  } else {
    resizeHandler = syncSettingsDrawerOffset;
    windowObject.addEventListener("resize", resizeHandler);
  }

  const initiallyOpen = hasPersistentSidebar() || settingsDrawer.dataset.open === "true";
  settingsDrawer.dataset.open = String(initiallyOpen);
  appElement.dataset.settingsOpen = String(initiallyOpen);
  settingsToggle.setAttribute("aria-expanded", String(initiallyOpen));
  settingsToggle.setAttribute("aria-label", initiallyOpen ? "Close chats and settings" : "Open chats and settings");
  settingsToggle.textContent = initiallyOpen ? "‹" : "›";
  settingsPanel.inert = !initiallyOpen;
  settingsPanel.setAttribute("aria-hidden", String(!initiallyOpen));

  settingsToggle.addEventListener("click", onToggle);
  documentObject.addEventListener("keydown", onKeydown);
  sidebarMediaQuery?.addEventListener?.("change", onBreakpointChange);

  return {
    setOpen: setSettingsOpen,
    syncOffset: syncSettingsDrawerOffset,
    destroy() {
      resizeObserver?.disconnect();
      if (resizeHandler) windowObject.removeEventListener("resize", resizeHandler);
      settingsToggle.removeEventListener("click", onToggle);
      documentObject.removeEventListener("keydown", onKeydown);
      sidebarMediaQuery?.removeEventListener?.("change", onBreakpointChange);
    }
  };
}
