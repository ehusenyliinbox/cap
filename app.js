(function () {
  "use strict";

  const cfg = window.CAP_CONFIG || {};
  const SUPABASE_URL = (cfg.SUPABASE_URL || "").replace(/\/+$/, "");
  const SUPABASE_ANON_KEY = cfg.SUPABASE_ANON_KEY || "";
  const BUCKET_NAME = cfg.BUCKET_NAME || "print-files";
  const TABLE_NAME = cfg.TABLE_NAME || "print_uploads";
  const MAX_FILE_SIZE_MB = Number(cfg.MAX_FILE_SIZE_MB || 25);
  const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
  const MAX_FILES = Number(cfg.MAX_FILES_PER_SUBMIT || 10);
  const ALLOWED_EXTENSIONS = Array.isArray(cfg.ALLOWED_EXTENSIONS)
    ? cfg.ALLOWED_EXTENSIONS.map((e) => String(e).toLowerCase())
    : [".pdf", ".jpg", ".jpeg", ".png", ".docx"];

  const el = {
    shopTitle: document.getElementById("shopTitle"),
    configWarning: document.getElementById("configWarning"),
    errorAlert: document.getElementById("errorAlert"),
    uploadSection: document.getElementById("uploadSection"),
    successSection: document.getElementById("successSection"),
    dropzone: document.getElementById("dropzone"),
    fileInput: document.getElementById("fileInput"),
    photoInput: document.getElementById("photoInput"),
    limitsInfo: document.getElementById("limitsInfo"),
    fileList: document.getElementById("fileList"),
    filesSummary: document.getElementById("filesSummary"),
    filesCountText: document.getElementById("filesCountText"),
    filesTotalSizeText: document.getElementById("filesTotalSizeText"),
    customerName: document.getElementById("customerName"),
    printNote: document.getElementById("printNote"),
    progressBox: document.getElementById("progressBox"),
    progressLabel: document.getElementById("progressLabel"),
    progressPercent: document.getElementById("progressPercent"),
    progressFill: document.getElementById("progressFill"),
    submitBtn: document.getElementById("submitBtn"),
    successCode: document.getElementById("successCode"),
    successDetails: document.getElementById("successDetails"),
    resetBtn: document.getElementById("resetBtn"),
    directUrlText: document.getElementById("directUrlText"),
    copyUrlBtn: document.getElementById("copyUrlBtn"),
    shareUrlBtn: document.getElementById("shareUrlBtn"),
    installAppBtn: document.getElementById("installAppBtn"),
    supportPhoneItem: document.getElementById("supportPhoneItem"),
    supportPhoneText: document.getElementById("supportPhoneText")
  };

  let selectedFiles = [];
  let isUploading = false;
  let deferredInstallPrompt = null;
  let presetCode = "";

  function isConfigured() {
    return (
      SUPABASE_URL.startsWith("https://") &&
      !SUPABASE_URL.includes("YOUR_PROJECT_ID") &&
      SUPABASE_ANON_KEY.length > 20 &&
      !SUPABASE_ANON_KEY.includes("YOUR_SUPABASE_ANON_KEY")
    );
  }

  function showError(msg) {
    el.errorAlert.textContent = msg;
    el.errorAlert.classList.remove("hidden");
  }

  function clearError() {
    el.errorAlert.textContent = "";
    el.errorAlert.classList.add("hidden");
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function getExtension(filename) {
    const idx = filename.lastIndexOf(".");
    return idx >= 0 ? filename.slice(idx).toLowerCase() : "";
  }

  function transliterateForStorage(name) {
    const map = {
      "ə": "e", "Ə": "E",
      "ş": "s", "Ş": "S",
      "ç": "c", "Ç": "C",
      "ğ": "g", "Ğ": "G",
      "ö": "o", "Ö": "O",
      "ü": "u", "Ü": "U",
      "ı": "i", "İ": "I"
    };
    const replaced = name
      .split("")
      .map((ch) => map[ch] || ch)
      .join("")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

    const cleaned = replaced
      .replace(/[^a-zA-Z0-9._-]+/g, "_")
      .replace(/^_+|_+$/g, "");

    return cleaned || "fayl";
  }

  function generateUuid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function generateUploadCode() {
    if (presetCode) return presetCode;
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    for (let i = 0; i < 4; i++) {
      code += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    return code;
  }

  function renderFileList() {
    el.fileList.innerHTML = "";
    if (selectedFiles.length === 0) {
      el.fileList.classList.add("hidden");
      el.filesSummary.classList.add("hidden");
      el.submitBtn.disabled = true;
      return;
    }

    el.fileList.classList.remove("hidden");
    el.filesSummary.classList.remove("hidden");

    let totalBytes = 0;
    selectedFiles.forEach((file, index) => {
      totalBytes += file.size;
      const li = document.createElement("li");
      li.className = "file-item";

      const meta = document.createElement("div");
      meta.className = "file-meta";

      const nameDiv = document.createElement("div");
      nameDiv.className = "file-name";
      nameDiv.textContent = file.name;

      const sizeDiv = document.createElement("div");
      sizeDiv.className = "file-size";
      sizeDiv.textContent = formatBytes(file.size);

      meta.appendChild(nameDiv);
      meta.appendChild(sizeDiv);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "btn-remove";
      removeBtn.setAttribute("aria-label", `${file.name} faylını sil`);
      removeBtn.textContent = "×";
      removeBtn.disabled = isUploading;
      removeBtn.addEventListener("click", () => {
        selectedFiles.splice(index, 1);
        renderFileList();
      });

      li.appendChild(meta);
      li.appendChild(removeBtn);
      el.fileList.appendChild(li);
    });

    el.filesCountText.textContent = `Seçilmiş fayl: ${selectedFiles.length} ədəd`;
    el.filesTotalSizeText.textContent = `Cəmi: ${formatBytes(totalBytes)}`;
    el.submitBtn.disabled = isUploading || !isConfigured();
  }

  function addFiles(fileListObj) {
    clearError();
    const incoming = Array.from(fileListObj || []);
    if (incoming.length === 0) return;

    const rejected = [];
    for (const file of incoming) {
      if (selectedFiles.length >= MAX_FILES) {
        rejected.push(`Maksimum ${MAX_FILES} fayl seçmək olar.`);
        break;
      }
      const ext = getExtension(file.name);
      if (ALLOWED_EXTENSIONS.length > 0 && !ALLOWED_EXTENSIONS.includes(ext)) {
        rejected.push(`"${file.name}" icazə verilən formatda deyil.`);
        continue;
      }
      if (file.size <= 0) {
        rejected.push(`"${file.name}" boş fayldır.`);
        continue;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        rejected.push(`"${file.name}" maksimum ${MAX_FILE_SIZE_MB} MB limitini aşır.`);
        continue;
      }
      const duplicate = selectedFiles.some(
        (f) => f.name === file.name && f.size === file.size
      );
      if (!duplicate) {
        selectedFiles.push(file);
      }
    }

    if (rejected.length > 0) {
      showError(rejected.join(" "));
    }
    renderFileList();
  }

  function uploadFileWithProgress(file, storagePath, onProgress) {
    return new Promise((resolve, reject) => {
      const encodedPath = storagePath
        .split("/")
        .map((seg) => encodeURIComponent(seg))
        .join("/");
      const url = `${SUPABASE_URL}/storage/v1/object/${encodeURIComponent(BUCKET_NAME)}/${encodedPath}`;

      const xhr = new XMLHttpRequest();
      xhr.open("POST", url, true);
      xhr.setRequestHeader("apikey", SUPABASE_ANON_KEY);
      xhr.setRequestHeader("Authorization", `Bearer ${SUPABASE_ANON_KEY}`);
      xhr.setRequestHeader("x-upsert", "false");
      xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && typeof onProgress === "function") {
          onProgress(evt.loaded, evt.total);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
        } else {
          reject(new Error(`Storage xətası (${xhr.status}): ${xhr.responseText || "Yükləmə uğursuz oldu"}`));
        }
      };

      xhr.onerror = () => {
        reject(new Error("Şəbəkə xətası: İnternet bağlantınızı yoxlayın."));
      };

      xhr.send(file);
    });
  }

  async function insertMetadataRecord(record) {
    const url = `${SUPABASE_URL}/rest/v1/${encodeURIComponent(TABLE_NAME)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
        "Content-Type": "application/json",
        "Prefer": "return=minimal"
      },
      body: JSON.stringify(record)
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Qeyd xətası (${res.status}): ${text || "Məlumat yazıla bilmədi"}`);
    }
  }

  async function handleSubmit() {
    if (isUploading || selectedFiles.length === 0) return;
    if (!isConfigured()) {
      showError("Sistem hələ konfiqurasiya edilməyib (web/config.js).");
      return;
    }

    clearError();
    isUploading = true;
    renderFileList();
    el.submitBtn.disabled = true;
    el.submitBtn.textContent = "Göndərilir...";
    el.progressBox.classList.remove("hidden");

    const uploadCode = generateUploadCode();
    const customerName = el.customerName.value.trim() || null;
    const note = el.printNote.value.trim() || null;
    const totalBytes = selectedFiles.reduce((acc, f) => acc + f.size, 0);
    const todayPrefix = new Date().toISOString().slice(0, 10);

    let completedBytes = 0;

    try {
      for (let i = 0; i < selectedFiles.length; i++) {
        const file = selectedFiles[i];
        const safeAsciiName = transliterateForStorage(file.name);
        const storagePath = `${todayPrefix}/${generateUuid()}_${safeAsciiName}`;

        el.progressLabel.textContent = `Göndərilir (${i + 1}/${selectedFiles.length}): ${file.name}`;

        await uploadFileWithProgress(file, storagePath, (loaded) => {
          const overall = Math.min(100, Math.round(((completedBytes + loaded) / totalBytes) * 100));
          el.progressPercent.textContent = `${overall}%`;
          el.progressFill.style.width = `${overall}%`;
        });

        await insertMetadataRecord({
          upload_code: uploadCode,
          customer_name: customerName,
          note: note,
          original_filename: file.name,
          storage_path: storagePath,
          file_size: file.size,
          mime_type: file.type || "application/octet-stream"
        });

        completedBytes += file.size;
        const pct = Math.min(100, Math.round((completedBytes / totalBytes) * 100));
        el.progressPercent.textContent = `${pct}%`;
        el.progressFill.style.width = `${pct}%`;
      }

      el.successCode.textContent = `#${uploadCode}`;
      el.successDetails.textContent = `${selectedFiles.length} fayl (${formatBytes(totalBytes)}) mağazaya göndərildi.`;
      el.uploadSection.classList.add("hidden");
      el.successSection.classList.remove("hidden");
    } catch (err) {
      showError(err instanceof Error ? err.message : "Fayl göndərilərkən xəta baş verdi.");
    } finally {
      isUploading = false;
      el.submitBtn.textContent = "Göndər";
      el.progressBox.classList.add("hidden");
      el.progressFill.style.width = "0%";
      renderFileList();
    }
  }

  function init() {
    el.shopTitle.textContent = cfg.SHOP_NAME || "Çap Mərkəzi";
    document.title = `${cfg.SHOP_NAME || "Çap Qəbul"} — Fayl Göndər`;

    if (!isConfigured()) {
      el.configWarning.classList.remove("hidden");
    }

    el.limitsInfo.textContent = `İcazə verilən formatlar: ${ALLOWED_EXTENSIONS.join(", ")} • Maksimum ölçü: ${MAX_FILE_SIZE_MB} MB`;

    const directUrl = (window.location.protocol === "http:" || window.location.protocol === "https:")
      ? new URL("./", window.location.href).href
      : `https://${cfg.SHORT_DISPLAY_URL || "ehusenyliinbox.github.io/cap"}/`;
    el.directUrlText.textContent = directUrl;

    if (cfg.SUPPORT_PHONE) {
      el.supportPhoneText.textContent = cfg.SUPPORT_PHONE;
      el.supportPhoneItem.classList.remove("hidden");
    }

    // URL parametrlərindən (məs: ?kod=MASA1&qeyd=Rəngli) avtomatik doldurma
    const params = new URLSearchParams(window.location.search);
    const paramCode = (params.get("kod") || "").trim().toUpperCase();
    const paramNote = (params.get("qeyd") || "").trim();
    if (paramCode) {
      presetCode = paramCode.slice(0, 12);
    }
    if (paramNote) {
      el.printNote.value = paramNote;
    }

    // Dropzone & File input
    el.dropzone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        el.fileInput.click();
      }
    });

    el.fileInput.addEventListener("change", (e) => {
      addFiles(e.target.files);
      el.fileInput.value = "";
    });

    if (el.photoInput) {
      el.photoInput.addEventListener("change", (e) => {
        addFiles(e.target.files);
        el.photoInput.value = "";
      });
    }

    el.dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      el.dropzone.classList.add("dragover");
    });

    el.dropzone.addEventListener("dragleave", () => {
      el.dropzone.classList.remove("dragover");
    });

    el.dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      el.dropzone.classList.remove("dragover");
      addFiles(e.dataTransfer.files);
    });

    // Quick note chips
    document.querySelectorAll(".chip[data-note]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const addition = btn.getAttribute("data-note");
        const current = el.printNote.value.trim();
        if (!current) {
          el.printNote.value = addition;
        } else if (!current.toLowerCase().includes(addition.toLowerCase())) {
          el.printNote.value = `${current}, ${addition}`;
        }
      });
    });

    el.submitBtn.addEventListener("click", handleSubmit);

    el.resetBtn.addEventListener("click", () => {
      selectedFiles = [];
      el.printNote.value = "";
      clearError();
      el.successSection.classList.add("hidden");
      el.uploadSection.classList.remove("hidden");
      renderFileList();
    });

    // Copy & Share & Install PWA
    el.copyUrlBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(directUrl);
        el.copyUrlBtn.textContent = "Kopyalandı ✓";
        setTimeout(() => {
          el.copyUrlBtn.textContent = "Linki Kopyala";
        }, 2000);
      } catch {
        showError(`Ünvanı əl ilə kopyalayın: ${directUrl}`);
      }
    });

    if (navigator.share) {
      el.shareUrlBtn.classList.remove("hidden");
      el.shareUrlBtn.addEventListener("click", () => {
        navigator.share({
          title: cfg.SHOP_NAME || "Çap Qəbul",
          text: "Çap üçün fayl göndərmə səhifəsi:",
          url: directUrl
        }).catch(() => {});
      });
    }

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      el.installAppBtn.classList.remove("hidden");
    });

    el.installAppBtn.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      el.installAppBtn.classList.add("hidden");
    });

    renderFileList();
  }

  init();
})();
