function appendInlineMarkdown(target, text) {
  const pattern = /(`+)(.+?)\1|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|\*(?!\s)(.+?)(?<!\s)\*/g;
  let cursor = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) target.append(document.createTextNode(text.slice(cursor, match.index)));
    let node;
    if (match[1]) {
      node = document.createElement("code");
      node.className = "inline-code";
      node.textContent = match[2];
    } else if (match[3] || match[4]) {
      node = document.createElement("strong");
      node.textContent = match[3] || match[4];
    } else if (match[5]) {
      node = document.createElement("del");
      node.textContent = match[5];
    } else {
      node = document.createElement("em");
      node.textContent = match[6];
    }
    target.append(node);
    cursor = pattern.lastIndex;
  }
  if (cursor < text.length) target.append(document.createTextNode(text.slice(cursor)));
}

export function renderAssistantMarkdown(message, markdown) {
  const lines = String(markdown ?? "").replace(/\r\n?/g, "\n").split("\n");
  message.replaceChildren();
  let index = 0;

  const isBlockStart = (line) =>
    /^\s{0,3}(`{3,}|~{3,})/.test(line) ||
    /^\s{0,3}#{1,6}\s+/.test(line) ||
    /^\s{0,3}>/.test(line) ||
    /^\s*(?:[-+*]|\d+[.)])\s+/.test(line) ||
    /^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line);

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const language = (fenceMatch[2].trim().split(/\s+/, 1)[0] || "Code")
        .replace(/[^a-zA-Z0-9_+#.-]/g, "").slice(0, 24) || "Code";
      const codeLines = [];
      index += 1;
      while (index < lines.length) {
        const candidate = lines[index].trim();
        if (candidate.length >= fence.length &&
            candidate[0] === fence[0] &&
            [...candidate].every(character => character === fence[0])) {
          index += 1;
          break;
        }
        codeLines.push(lines[index]);
        index += 1;
      }

      const block = document.createElement("div");
      block.className = "code-block";
      const toolbar = document.createElement("div");
      toolbar.className = "code-block-toolbar";
      const label = document.createElement("span");
      label.className = "code-block-language";
      label.textContent = language;
      const copyButton = document.createElement("button");
      copyButton.className = "code-copy-button";
      copyButton.type = "button";
      copyButton.textContent = "Copy";
      copyButton.setAttribute("aria-label", "Copy " + language + " code");
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = codeLines.join("\n");
      code.className = "language-" + language.toLowerCase();
      pre.append(code);
      toolbar.append(label, copyButton);
      block.append(toolbar, pre);
      copyButton.addEventListener("click", async () => {
        const value = code.textContent || "";
        try {
          if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
          await navigator.clipboard.writeText(value);
          copyButton.textContent = "Copied";
        } catch {
          const fallback = document.createElement("textarea");
          fallback.value = value;
          fallback.setAttribute("readonly", "");
          fallback.style.position = "fixed";
          fallback.style.opacity = "0";
          document.body.append(fallback);
          fallback.select();
          let copied = false;
          try { copied = document.execCommand("copy"); } catch {}
          fallback.remove();
          copyButton.textContent = copied ? "Copied" : "Copy failed";
        }
      });
      message.append(block);
      continue;
    }

    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      const level = heading[1].length;
      const element = document.createElement(level === 1 ? "h3" : level === 2 ? "h4" : "h5");
      appendInlineMarkdown(element, heading[2]);
      message.append(element);
      index += 1;
      continue;
    }

    if (/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line)) {
      message.append(document.createElement("hr"));
      index += 1;
      continue;
    }

    if (/^\s{0,3}>/.test(line)) {
      const quotedLines = [];
      while (index < lines.length && /^\s{0,3}>/.test(lines[index])) {
        quotedLines.push(lines[index].replace(/^\s{0,3}>\s?/, ""));
        index += 1;
      }
      const quote = document.createElement("blockquote");
      const paragraph = document.createElement("p");
      appendInlineMarkdown(paragraph, quotedLines.join("\n"));
      quote.append(paragraph);
      message.append(quote);
      continue;
    }

    const listMarker = line.match(/^\s*(?:([-+*])|(\d+)[.)])\s+(.*)$/);
    if (listMarker) {
      const ordered = Boolean(listMarker[2]);
      const list = document.createElement(ordered ? "ol" : "ul");
      if (ordered && Number(listMarker[2]) > 1) list.start = Number(listMarker[2]);
      while (index < lines.length) {
        const itemMatch = lines[index].match(/^\s*(?:([-+*])|(\d+)[.)])\s+(.*)$/);
        if (!itemMatch || Boolean(itemMatch[2]) !== ordered) break;
        const item = document.createElement("li");
        appendInlineMarkdown(item, itemMatch[3]);
        list.append(item);
        index += 1;
      }
      message.append(list);
      continue;
    }

    const paragraphLines = [];
    while (index < lines.length && lines[index].trim() && !isBlockStart(lines[index])) {
      paragraphLines.push(lines[index]);
      index += 1;
    }
    if (!paragraphLines.length) {
      paragraphLines.push(lines[index]);
      index += 1;
    }
    const paragraph = document.createElement("p");
    appendInlineMarkdown(paragraph, paragraphLines.join("\n"));
    message.append(paragraph);
  }
}
