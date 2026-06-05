document.addEventListener("DOMContentLoaded", () => {
  const dropZone = document.getElementById("dropZone");
  const fileInput = document.getElementById("fileInput");
  const fileNameDisplay = document.getElementById("fileName");
  const statusBadge = document.getElementById("statusBadge");
  const statusText = document.getElementById("statusText");
  const output = document.getElementById("output");
  const themeToggle = document.getElementById("themeToggle");
  
  // Buttons
  const formatBtn = document.getElementById("formatBtn");
  const copyBtn = document.getElementById("copyBtn");
  const downloadBtn = document.getElementById("downloadBtn");
  const clearBtn = document.getElementById("clearBtn");

  let rawXmlContent = "";
  let formattedXmlContent = "";
  let currentFile = null;

  // --- Dark Mode Persistence ---
  if (localStorage.getItem("theme") === "dark") {
    document.body.classList.add("dark-mode");
    if(themeToggle) themeToggle.textContent = "☀️";
  }

  if(themeToggle) {
    themeToggle.addEventListener("click", () => {
      document.body.classList.toggle("dark-mode");
      if (document.body.classList.contains("dark-mode")) {
        localStorage.setItem("theme", "dark");
        themeToggle.textContent = "☀️";
        showToast("🌙 Dark Mode Enabled");
      } else {
        localStorage.setItem("theme", "light");
        themeToggle.textContent = "🌙";
        showToast("☀️ Light Mode Enabled");
      }
    });
  }

  // --- ATM XML LOGIC (From your specific rules) ---
  function normalizeBrokenTags(text) {
    return String(text || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      // Fix cases like <ENTRYdate="..."time="..."type="...">
      .replace(/<(EVENT|ENTRY|COMMAND)(?=(date|time|type)=)/gi, '<$1 ')
      .replace(/"(?=(date|time|type)=)/gi, '" ')
      // Put adjacent tags on separate lines before parsing as text
      .replace(/>\s*</g, '><')
      .replace(/></g, '>\n<')
      .replace(/[ \t]+\n/g, '\n')
      .trim();
  }

  function getType(openTag) {
    const match = openTag.match(/type\s*=\s*"([^"]+)"/i);
    return match ? match[1].toUpperCase() : '';
  }

  function splitStdv(body) {
    const cleanBody = String(body || '').replace(/\s+/g, '').trim();
    if (!cleanBody) return [];
    const scleMatch = cleanBody.match(/SCLE=[^,;]*(?:,)?/i);
    if (scleMatch) {
      const cut = scleMatch.index + scleMatch[0].length;
      const firstLine = cleanBody.slice(0, cut);
      const secondLine = cleanBody.slice(cut).replace(/^,/, '');
      return [firstLine, secondLine].filter(Boolean);
    }
    const sresIndex = cleanBody.indexOf('SRES=');
    if (sresIndex !== -1) {
      return [cleanBody.slice(0, sresIndex), cleanBody.slice(sresIndex)].filter(Boolean);
    }
    return [cleanBody];
  }

  function splitStcs(body) {
    const cleanBody = String(body || '').replace(/\s+/g, '').trim();
    if (!cleanBody) return [];
    const markers = ['1STA=', '2STA=', '3STA=', '4STA=', '5STA=', '6STA='];
    const positions = markers
      .map(marker => ({ marker, index: cleanBody.indexOf(marker) }))
      .filter(item => item.index !== -1)
      .sort((a, b) => a.index - b.index);

    if (!positions.length) return [cleanBody];

    const lines = [];
    const header = cleanBody.slice(0, positions[0].index);
    if (header) lines.push(header);

    for (let i = 0; i < positions.length; i++) {
      const start = positions[i].index;
      const end = i + 1 < positions.length ? positions[i + 1].index : cleanBody.length;
      const line = cleanBody.slice(start, end);
      if (line) lines.push(line);
    }
    return lines;
  }

  function splitBodyByType(openTag, body) {
    const type = getType(openTag);
    const cleanBody = String(body || '').replace(/\s+/g, '').trim();

    if (!cleanBody) return [];
    if (type === 'STCS') return splitStcs(cleanBody);
    if (type === 'STDV') return splitStdv(cleanBody);

    return [cleanBody];
  }

  function findNextOpen(text, fromIndex = 0) {
    const regex = /<(EVENT|ENTRY|COMMAND)\b[^>]*>/gi;
    regex.lastIndex = fromIndex;
    return regex.exec(text);
  }

  function formatSegment(segment) {
    const text = normalizeBrokenTags(segment);
    const lines = [];
    let cursor = 0;

    while (cursor < text.length) {
      const openMatch = findNextOpen(text, cursor);

      if (!openMatch) {
        const tail = text.slice(cursor).trim();
        if (tail) lines.push(tail);
        break;
      }

      const before = text.slice(cursor, openMatch.index).trim();
      if (before) lines.push(before);

      const tagName = openMatch[1].toUpperCase();
      const openTag = openMatch[0];
      const bodyStart = openMatch.index + openTag.length;
      const closeRegex = new RegExp(`</${tagName}>`, 'i');
      const rest = text.slice(bodyStart);
      const closeMatch = rest.match(closeRegex);

      if (!closeMatch) {
        lines.push(openTag);
        cursor = bodyStart;
        continue;
      }

      const bodyEnd = bodyStart + closeMatch.index;
      const closeTag = `</${tagName}>`;
      const body = text.slice(bodyStart, bodyEnd);

      if (lines.length && lines[lines.length - 1] !== '') lines.push('');
      lines.push(openTag);

      if (tagName === 'COMMAND') {
        const innerLines = formatSegment(body);
        if (innerLines.length) lines.push(...innerLines);
      } else {
        lines.push(...splitBodyByType(openTag, body));
      }

      lines.push(closeTag);
      cursor = bodyEnd + closeMatch[0].length;
    }

    return lines.filter((line, index, arr) => !(line === '' && arr[index - 1] === ''));
  }

  function formatFile(text) {
    const lines = formatSegment(text);
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // --- Premium Syntax Highlighting ---
  function highlightXML(xmlString) {
    let escaped = xmlString
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
      
    // Highlight XML Tags
    escaped = escaped.replace(/(&lt;\/?[a-zA-Z0-9_:-]+)(\s|>|&gt;)/g, '<span class="xml-tag">$1</span>$2');
    // Highlight Attributes
    escaped = escaped.replace(/(\s[a-zA-Z0-9_:-]+=)/g, '<span class="xml-attr">$1</span>');
    // Highlight Values inside quotes
    escaped = escaped.replace(/(&quot;.*?&quot;)/g, '<span class="xml-val">$1</span>');
    escaped = escaped.replace(/(&#39;.*?&#39;)/g, '<span class="xml-val">$1</span>');
    
    return escaped;
  }


  // --- Drag & Drop Handlers ---
  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("drag-over");
  });

  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));

  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("drag-over");
    if (e.dataTransfer.files.length > 0) handleFile(e.dataTransfer.files[0]);
  });

  dropZone.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", (e) => {
    if (e.target.files.length > 0) handleFile(e.target.files[0]);
  });

  function handleFile(file) {
    if (!file) return;
    currentFile = file;

    fileNameDisplay.textContent = `${file.name} (${(file.size / 1024).toFixed(2)} KB)`;
    updateStatus("success", "File ready");
    showToast("✨ File uploaded successfully!");
    
    formatBtn.disabled = false;
    clearBtn.disabled = false;
    copyBtn.disabled = true;
    downloadBtn.disabled = true;

    const reader = new FileReader();
    reader.onload = (e) => {
      rawText = e.target.result || '';
      rawXmlContent = rawText;
      formattedXmlContent = "";
      output.textContent = 'File loaded. Click Format XML.';
    };
    reader.onerror = () => {
      updateStatus("error", "Read error");
      showToast("❌ Could not read the file");
    };
    reader.readAsText(file);
  }


  // --- Action Buttons ---
  formatBtn.addEventListener("click", () => {
    if (!rawXmlContent) {
      showToast("⚠️ Please choose XML/TXT file first");
      return;
    }

    // Trigger Premium Skeleton Loader
    output.classList.add("skeleton");
    updateStatus("waiting", "Formatting nodes...");

    setTimeout(() => {
      try {
        // Core Logic integration
        formattedXmlContent = formatFile(rawXmlContent);
        
        // Output with syntax highlighting
        output.innerHTML = highlightXML(formattedXmlContent);
        
        output.classList.remove("skeleton");
        updateStatus("success", "Formatted successfully!");
        showToast("⚡ ATM XML Restructured Perfectly!");
        
        copyBtn.disabled = false;
        downloadBtn.disabled = false;
      } catch (err) {
        output.classList.remove("skeleton");
        output.textContent = "Error parsing ATM XML structure.";
        updateStatus("error", "Format error");
        console.error(err);
      }
    }, 50); // faster preview
  });

  copyBtn.addEventListener("click", async () => {
    if (!formattedXmlContent) return;
    try {
      await navigator.clipboard.writeText(formattedXmlContent);
      showToast("📋 Copied to Clipboard!");
      updateStatus("success", "Copied!");
    } catch (err) {
      showToast("❌ Failed to copy");
    }
  });

  downloadBtn.addEventListener("click", () => {
    if (!formattedXmlContent) return;
    
    // Download as .txt format based on your logic to avoid XML errors
    const blob = new Blob([formattedXmlContent], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const originalName = currentFile ? currentFile.name : "ATM";
    
    link.href = url;
    link.download = originalName.replace(/\.(xml|txt|log)$/i, '') + '-formatted.txt';
    
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast("💾 File Downloaded as TXT!");
  });

  clearBtn.addEventListener("click", () => {
    currentFile = null;
    fileInput.value = "";
    rawXmlContent = "";
    formattedXmlContent = "";
    
    fileNameDisplay.textContent = "No file selected";
    output.textContent = "Result will appear here...";
    updateStatus("waiting", "Waiting for file");
    
    formatBtn.disabled = true;
    copyBtn.disabled = true;
    downloadBtn.disabled = true;
    clearBtn.disabled = true;
    showToast("🧹 Workspace Cleared");
  });

  // --- UI Helpers ---
  function updateStatus(type, message) {
    if(statusBadge) statusBadge.className = `badge ${type}`;
    if(statusText) statusText.textContent = message;
  }

  function showToast(message) {
    let container = document.querySelector(".toast-container");
    if (!container) {
      container = document.createElement("div");
      container.className = "toast-container";
      document.body.appendChild(container);
    }
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
      toast.classList.add("hide");
      toast.addEventListener("animationend", () => {
        toast.remove();
        if (container.children.length === 0) container.remove();
      });
    }, 2500);
  }
});