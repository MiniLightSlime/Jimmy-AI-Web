import assert from "node:assert/strict";
import { renderAssistantMarkdown } from "../src/markdown-renderer.js";

class FakeNode {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.attributes = {};
    this.style = {};
    this.className = "";
    this._textContent = "";
  }
  set textContent(value) {
    this._textContent = String(value ?? "");
    this.children = [];
  }
  get textContent() {
    return this._textContent + this.children.map(child => child.textContent).join("");
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = [...nodes]; this._textContent = ""; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener() {}
}

globalThis.document = {
  createElement: tagName => new FakeNode(tagName),
  createTextNode: value => {
    const node = new FakeNode("#text");
    node.textContent = value;
    return node;
  }
};

function findNodes(root, tagName) {
  return [
    ...(root.tagName === tagName ? [root] : []),
    ...root.children.flatMap(child => findNodes(child, tagName))
  ];
}

const message = new FakeNode("div");
renderAssistantMarkdown(message,
  "Read [the docs](https://example.com/docs), [email](mailto:test@example.com), and [unsafe](javascript:alert(1)).\n\n" +
  "| Model | Status |\n| --- | --- |\n| **Jimmy** | ready |\n| Other | running |"
);

const links = findNodes(message, "a");
assert.equal(links.length, 2, "Only HTTP(S) and mailto links should become clickable anchors.");
assert.equal(links[0].href, "https://example.com/docs");
assert.equal(links[0].target, "_blank");
assert.equal(links[0].rel, "noopener noreferrer");
assert.equal(links[1].href, "mailto:test@example.com");
assert.match(message.textContent, /javascript:alert\(1\)/,
  "Unsafe link protocols should remain inert visible text.");

const tables = findNodes(message, "table");
assert.equal(tables.length, 1, "Markdown pipe tables should render as semantic tables.");
assert.equal(findNodes(tables[0], "th").length, 2);
assert.equal(findNodes(tables[0], "td").length, 4);
assert.match(tables[0].textContent, /Jimmy/);
assert.match(tables[0].textContent, /running/);

console.log("Markdown links, safe URL handling, and table rendering tests passed.");
