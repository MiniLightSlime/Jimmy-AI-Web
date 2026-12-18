import assert from "node:assert/strict";
import { createSettingsDrawerController } from "../src/settings-drawer-controller.js";

class FakeElement {
  constructor(height = 0) {
    this.height = height;
    this.dataset = {};
    this.attributes = {};
    this.listeners = new Map();
    this.style = { values: new Map(), setProperty: (name, value) => this.style.values.set(name, value) };
    this.textContent = "";
    this.inert = false;
    this.focusCount = 0;
    this.focusTarget = { focusCount: 0, focus() { this.focusCount += 1; } };
  }
  addEventListener(type, listener) { this.listeners.set(type, listener); }
  removeEventListener(type, listener) { if (this.listeners.get(type) === listener) this.listeners.delete(type); }
  setAttribute(name, value) { this.attributes[name] = value; }
  getBoundingClientRect() { return { height: this.height }; }
  querySelector() { return this.focusTarget; }
  focus() { this.focusCount += 1; }
}

const appElement = new FakeElement();
const headerElement = new FakeElement(72);
const settingsDrawer = new FakeElement();
settingsDrawer.dataset.open = "false";
const settingsToggle = new FakeElement();
const settingsPanel = new FakeElement();
const documentObject = new FakeElement();
let resizeCallback = null;
let observerDisconnected = false;
class FakeResizeObserver {
  constructor(callback) { resizeCallback = callback; }
  observe(element) { this.observed = element; }
  disconnect() { observerDisconnected = true; }
}
const windowObject = { ResizeObserver: FakeResizeObserver };

const controller = createSettingsDrawerController({
  appElement,
  headerElement,
  settingsDrawer,
  settingsToggle,
  settingsPanel,
  windowObject,
  documentObject
});

assert.equal(appElement.style.values.get("--settings-drawer-top"), "72px");
assert.equal(settingsPanel.inert, true);
assert.equal(settingsPanel.attributes["aria-hidden"], "true");
assert.equal(settingsToggle.attributes["aria-expanded"], "false");
assert.equal(settingsToggle.textContent, "›");

settingsToggle.listeners.get("click")();
assert.equal(settingsDrawer.dataset.open, "true");
assert.equal(appElement.dataset.settingsOpen, "true");
assert.equal(settingsPanel.inert, false);
assert.equal(settingsPanel.attributes["aria-hidden"], "false");
assert.equal(settingsToggle.attributes["aria-expanded"], "true");
assert.equal(settingsToggle.attributes["aria-label"], "Close chats and settings");
assert.equal(settingsToggle.textContent, "‹");
assert.equal(settingsPanel.focusTarget.focusCount, 1,
  "Opening the drawer should focus the first visible settings control.");

documentObject.listeners.get("keydown")({ key: "Escape" });
assert.equal(settingsDrawer.dataset.open, "false");
assert.equal(settingsPanel.inert, true);
assert.equal(settingsPanel.attributes["aria-hidden"], "true");
assert.equal(settingsToggle.attributes["aria-expanded"], "false");
assert.equal(settingsToggle.attributes["aria-label"], "Open chats and settings");
assert.equal(settingsToggle.textContent, "›");
assert.equal(settingsToggle.focusCount, 1,
  "Closing the drawer should return focus to its toggle.");

headerElement.height = 84;
resizeCallback();
assert.equal(appElement.style.values.get("--settings-drawer-top"), "84px",
  "The drawer offset should track header resizing.");

controller.destroy();
assert.equal(observerDisconnected, true);
assert.equal(settingsToggle.listeners.has("click"), false);
assert.equal(documentObject.listeners.has("keydown"), false);

const desktopApp = new FakeElement();
const desktopHeader = new FakeElement(72);
const desktopDrawer = new FakeElement();
desktopDrawer.dataset.open = "false";
const desktopToggle = new FakeElement();
const desktopPanel = new FakeElement();
const desktopDocument = new FakeElement();
const desktopController = createSettingsDrawerController({
  appElement: desktopApp,
  headerElement: desktopHeader,
  settingsDrawer: desktopDrawer,
  settingsToggle: desktopToggle,
  settingsPanel: desktopPanel,
  windowObject: { matchMedia: () => ({ matches: true }), ResizeObserver: FakeResizeObserver },
  documentObject: desktopDocument
});
assert.equal(desktopDrawer.dataset.open, "true",
  "The workspace sidebar should open persistently on desktop.");
desktopToggle.listeners.get("click")();
assert.equal(desktopDrawer.dataset.open, "true",
  "The desktop sidebar should not collapse when its drawer toggle is invoked.");
desktopDocument.listeners.get("keydown")({ key: "Escape" });
assert.equal(desktopDrawer.dataset.open, "true",
  "Escape should not hide the persistent desktop navigation.");
assert.equal(desktopPanel.inert, false);
desktopController.destroy();

console.log("Settings drawer controller behavior tests passed.");
