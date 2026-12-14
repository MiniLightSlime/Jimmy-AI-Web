function appendInlineMarkdown(target, text) {
  const pattern = /\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)|(\`+)(.+?)\3|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|\*(?!\s)(.+?)(?<!\s)\*/g;
  let cursor = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) target.append(document.createTextNode(text.slice(cursor, match.index)));
    let node;
    if (match[1]) {
      let parsedUrl = null;
      try { parsedUrl = new URL(match[2]); } catch {}
      if (!parsedUrl || !["http:", "https:", "mailto:"].includes(parsedUrl.protocol)) {
        target.append(document.createTextNode(match[0]));
        cursor = pattern.lastIndex;
        continue;
      }
      node = document.createElement("a");
      node.href = parsedUrl.href;
      node.textContent = match[1];
      if (parsedUrl.protocol !== "mailto:") {
        node.target = "_blank";
        node.rel = "noopener noreferrer";
      }
    } else if (match[3]) {
      node = document.createElement("code");
      node.className = "inline-code";
      node.textContent = match[4];
    } else if (match[5] || match[6]) {
      node = document.createElement("strong");
      node.textContent = match[5] || match[6];
    } else if (match[7]) {
      node = document.createElement("del");
      node.textContent = match[7];
    } else {
      node = document.createElement("em");
      node.textContent = match[8];
    }
    target.append(node);
    cursor = pattern.lastIndex;
  }
  if (cursor < text.length) target.append(document.createTextNode(text.slice(cursor)));
}

function splitTableRow(line) {
  const source = String(line).trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells = [];
  let value = "";
  let inCode = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === "\\" && source[index + 1] === "|") {
      value += "|";
      index += 1;
    } else if (character === "`") {
      inCode = !inCode;
      value += character;
    } else if (character === "|" && !inCode) {
      cells.push(value.trim());
      value = "";
    } else {
      value += character;
    }
  }
  cells.push(value.trim());
  return cells;
}

export function renderAssistantMarkdown(message, markdown) {
  const lines = String(markdown ?? "").replace(/\r\n?/g, "\n").split("\n");
  message.replaceChildren();
  let index = 0;

  const isTableStart = lineIndex =>
    lineIndex + 1 < lines.length &&
    lines[lineIndex].includes("|") &&
    /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[lineIndex + 1]);
  const isBlockStart = (line, lineIndex = index) =>
    isTableStart(lineIndex) ||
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

    if (isTableStart(index)) {
      const headers = splitTableRow(lines[index]);
      const table = document.createElement("table");
      const thead = document.createElement("thead");
      const headerRow = document.createElement("tr");
      for (const value of headers) {
        const cell = document.createElement("th");
        appendInlineMarkdown(cell, value);
        headerRow.append(cell);
      }
      thead.append(headerRow);
      table.append(thead);
      const tbody = document.createElement("tbody");
      index += 2;
      while (index < lines.length && lines[index].trim() && lines[index].includes("|")) {
        const values = splitTableRow(lines[index]);
        const row = document.createElement("tr");
        for (let column = 0; column < headers.length; column += 1) {
          const cell = document.createElement("td");
          appendInlineMarkdown(cell, values[column] || "");
          row.append(cell);
        }
        tbody.append(row);
        index += 1;
      }
      table.append(tbody);
      message.append(table);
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
    while (index < lines.length && lines[index].trim() && !isBlockStart(lines[index], index)) {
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
