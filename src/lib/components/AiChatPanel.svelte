<script lang="ts">
  import { onMount, tick } from "svelte";
  import {
    Sparkles,
    Send,
    Mic,
    MicOff,
    CheckCircle2,
    AlertTriangle,
    AlertCircle,
    ArrowRight,
    Pencil,
    Undo2,
    Trash2,
    Copy,
    Share2,
    Download,
    BarChart3,
    RefreshCw,
    ShieldCheck,
    Maximize2,
    X,
    SlidersHorizontal,
    ArrowLeftRight,
    ReceiptText,
    ShoppingCart,
    Wallet,
    Zap,
  } from "lucide-svelte";
  import { API_URL, getStoredToken } from "$lib/api";
  import { auth } from "$lib/stores/auth.svelte";
  import { branch } from "$lib/stores/branch.svelte";
  import { ui } from "$lib/stores/ui.svelte";
  import { alertError, alertSuccess, Swal } from "$lib/swal";

  interface Props {
    mode?: "page" | "drawer";
    onClose?: () => void;
    onDataMutated?: () => void;
  }

  let { mode = "page", onClose, onDataMutated }: Props = $props();

  let messages = $state<any[]>([]);
  let inputText = $state("");
  let isSending = $state(false);
  let isLoadingHistory = $state(true);
  let committingId = $state<string | null>(null);
  let voidingId = $state<string | null>(null);
  let editingMessageId = $state<number | null>(null);
  let updatingPreviewId = $state<number | null>(null);

  // Runtime AI status & live account list for inline editing
  let engineLabel = $state("AI Built-in (Gratis)");
  let llmActive = $state(false);
  let autoConfirm = $state(false);
  let accounts = $state<any[]>([]);
  let allAccounts = $state<any[]>([]);
  let quickPrompts = $state<Array<{ label: string; prompt: string }>>([
    { label: "Beli DANA 100rb untung 5rb", prompt: "orang beli dana 100rb untung 5rb, dana julia" },
    { label: "Tarik tunai 200rb admin 5rb", prompt: "tarik tunai 200rb admin 5rb dana julia" },
    { label: "Pengeluaran 25rb", prompt: "pengeluaran beli makan kasir 25rb" },
    { label: "Laporan Hari Ini", prompt: "laporan keuangan hari ini" },
    { label: "Cek Saldo & Selisih", prompt: "cek selisih dan saldo semua rekening" },
  ]);

  // Multi-turn clarification slot (for incomplete messages like "orang beli dana 10 ribu untung, dana julia")
  let activePendingSlot = $state<any>(null);

  // Voice input (Web Speech API id-ID)
  let speechSupported = $state(false);
  let isListening = $state(false);
  let recognition: any = null;

  let chatScrollEl = $state<HTMLDivElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);

  let sessionId = $derived(
    auth.user ? `pos-ai-${auth.user.id}` : "pos-ai-guest"
  );

  function authHeaders(): Record<string, string> {
    const token = getStoredToken();
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (token) h["authorization"] = `Bearer ${token}`;
    return h;
  }

  function formatRp(val: number): string {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(Math.round(val || 0));
  }

  function formatSignedRp(val: number): string {
    const n = Math.round(val || 0);
    if (n === 0) return "Rp 0";
    return `${n > 0 ? "+" : "-"}${formatRp(Math.abs(n))}`;
  }

  function formatClock(iso: string): string {
    try {
      return new Intl.DateTimeFormat("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso));
    } catch {
      return "";
    }
  }

  function renderRichText(text: string): string {
    const escaped = (text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    return escaped
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/`(.+?)`/g, "<code>$1</code>")
      .replace(/\n/g, "<br />");
  }

  async function scrollToBottom() {
    await tick();
    if (chatScrollEl) {
      chatScrollEl.scrollTop = chatScrollEl.scrollHeight;
    }
  }

  async function loadStatus() {
    try {
      const bParam = branch.activeBranchId ? `?branchId=${encodeURIComponent(branch.activeBranchId)}` : "";
      const res = await fetch(`${API_URL}/api/v1/ai/status${bParam}`, { headers: authHeaders() });
      const json = await res.json();
      if (json?.success && json.data) {
        llmActive = Boolean(json.data.llmActive);
        engineLabel = llmActive
          ? `${String(json.data.provider || "LLM").toUpperCase()} (${json.data.model})`
          : "AI Built-in POS (Gratis)";
        autoConfirm = Boolean(json.data.autoConfirm);
        accounts = json.data.accounts || [];
        allAccounts = json.data.allAccounts || [];
        if (Array.isArray(json.data.quickPrompts) && json.data.quickPrompts.length > 0) {
          quickPrompts = json.data.quickPrompts;
        }
      }
    } catch (err) {
      console.error("Gagal memuat status AI:", err);
    }
  }

  async function loadHistory() {
    isLoadingHistory = true;
    try {
      const res = await fetch(
        `${API_URL}/api/v1/ai/history?sessionId=${encodeURIComponent(sessionId)}&limit=50`,
        { headers: authHeaders() }
      );
      const json = await res.json();
      if (json?.success && Array.isArray(json.data)) {
        messages = json.data;
        // Restore pending clarification slot if the last assistant message was a clarify card
        const lastMsg = messages[messages.length - 1];
        if (lastMsg?.role === "assistant" && lastMsg.payload?.kind === "clarify") {
          activePendingSlot = lastMsg.payload.clarify?.partialIntent || null;
        } else {
          activePendingSlot = null;
        }
      }
    } catch (err) {
      console.error("Gagal memuat riwayat AI:", err);
    } finally {
      isLoadingHistory = false;
      await scrollToBottom();
    }
  }

  async function sendMessage(customText?: string) {
    const text = (customText ?? inputText).trim();
    if (!text || isSending) return;

    if (!customText) inputText = "";
    isSending = true;

    const optimisticUserMsg = {
      id: -Date.now(),
      role: "user",
      content:
        text === "__use_fee_as_principal__"
          ? `Nominal beli Rp ${Number(activePendingSlot?.adminFee || 10000).toLocaleString("id-ID")} (+ admin otomatis)`
          : text,
      payload: null,
      created_at: new Date().toISOString(),
    };
    messages = [...messages, optimisticUserMsg];
    await scrollToBottom();

    try {
      const res = await fetch(`${API_URL}/api/v1/ai/chat`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          message: text,
          sessionId,
          branchId: branch.activeBranchId || "all",
          pendingSlot: activePendingSlot,
          autoConfirm,
        }),
      });
      const json = await res.json();
      if (json?.success && json.data) {
        const { userMessage, assistantMessage } = json.data;
        messages = [
          ...messages.filter((m) => m.id !== optimisticUserMsg.id),
          userMessage,
          assistantMessage,
        ];

        if (assistantMessage?.payload?.kind === "clarify") {
          activePendingSlot = assistantMessage.payload.clarify?.partialIntent || null;
        } else {
          activePendingSlot = null;
        }

        // If auto-confirm committed immediately, refresh global balances & accounts!
        if (assistantMessage?.payload?.draft?.status === "committed") {
          ui.notifyDataChanged();
          onDataMutated?.();
          await loadStatus();
        }
      } else {
        messages = [
          ...messages,
          {
            id: -Date.now() - 1,
            role: "assistant",
            content: json?.error?.message || "Maaf, terjadi gangguan saat memproses pesan.",
            payload: { kind: "error" },
            created_at: new Date().toISOString(),
          },
        ];
      }
    } catch (err: any) {
      messages = [
        ...messages,
        {
          id: -Date.now() - 2,
          role: "assistant",
          content: `Gagal menghubungi server AI: ${err.message || "Cek koneksi internet Anda."}`,
          payload: { kind: "error" },
          created_at: new Date().toISOString(),
        },
      ];
    } finally {
      isSending = false;
      await scrollToBottom();
      inputEl?.focus();
    }
  }

  async function recomputeDraft(msg: any, patch: Record<string, any>) {
    const currentDraft = msg.payload?.draft;
    if (!currentDraft) return;
    updatingPreviewId = msg.id;

    try {
      const payloadBody = {
        draftId: currentDraft.draftId,
        kind: currentDraft.kind,
        principalAmount: patch.principalAmount ?? currentDraft.principalAmount,
        adminFee: patch.adminFee ?? currentDraft.adminFee,
        feeExplicit: true,
        feeSettlement: patch.feeSettlement ?? currentDraft.feeSettlement,
        digitalAccountId: patch.digitalAccountId !== undefined ? patch.digitalAccountId : currentDraft.digitalAccountId,
        cashAccountId: patch.cashAccountId !== undefined ? patch.cashAccountId : currentDraft.cashAccountId,
        fromAccountId: patch.fromAccountId !== undefined ? patch.fromAccountId : currentDraft.fromAccountId,
        toAccountId: patch.toAccountId !== undefined ? patch.toAccountId : currentDraft.toAccountId,
        accountId: patch.accountId !== undefined ? patch.accountId : currentDraft.accountId,
        category: patch.category ?? currentDraft.category,
        customerName: patch.customerName ?? currentDraft.customerName,
        note: patch.note ?? currentDraft.note,
        branchId: currentDraft.branchId || branch.activeBranchId || "all",
      };

      const res = await fetch(`${API_URL}/api/v1/ai/preview`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payloadBody),
      });
      const json = await res.json();
      if (json?.success && json.data) {
        messages = messages.map((m) =>
          m.id === msg.id ? { ...m, payload: { ...m.payload, draft: json.data } } : m
        );
      }
    } catch (err) {
      console.error("Gagal hitung ulang preview:", err);
    } finally {
      updatingPreviewId = null;
    }
  }

  async function commitDraft(msg: any) {
    const draft = msg.payload?.draft;
    if (!draft || !draft.canCommit || committingId) return;
    committingId = draft.draftId;

    try {
      const res = await fetch(`${API_URL}/api/v1/ai/commit`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          draft,
          messageId: msg.id > 0 ? msg.id : undefined,
        }),
      });
      const json = await res.json();
      if (json?.success && json.data?.draft) {
        messages = messages.map((m) =>
          m.id === msg.id
            ? {
                ...m,
                payload: { ...m.payload, draft: json.data.draft },
              }
            : m
        );
        if (editingMessageId === msg.id) editingMessageId = null;
        ui.notifyDataChanged();
        onDataMutated?.();
        await loadStatus();
      } else {
        if (json?.data?.draft) {
          messages = messages.map((m) =>
            m.id === msg.id ? { ...m, payload: { ...m.payload, draft: json.data.draft } } : m
          );
        }
        alertError("Gagal Menyimpan", json?.error?.message || "Validasi saldo gagal.");
      }
    } catch (err: any) {
      alertError("Kesalahan Jaringan", err.message || "Gagal menyimpan transaksi.");
    } finally {
      committingId = null;
    }
  }

  function dismissDraft(msg: any) {
    messages = messages.map((m) =>
      m.id === msg.id
        ? {
            ...m,
            payload: {
              ...m.payload,
              draft: { ...m.payload.draft, status: "voided" },
            },
          }
        : m
    );
  }

  async function voidCommittedDraft(msg: any) {
    const draft = msg.payload?.draft;
    const committed = draft?.committedResult;
    if (!committed?.recordId || !committed?.recordType || voidingId) return;

    const { value: reason, isConfirmed } = await Swal.fire({
      title: "Batalkan (VOID) Transaksi Ini?",
      text: "Saldo semua rekening dan catatan laba/pengeluaran akan dikembalikan tepat seperti semula (Selisih Rp 0).",
      input: "text",
      inputValue: "Salah input via Chat AI",
      inputPlaceholder: "Alasan pembatalan (min. 3 karakter)...",
      showCancelButton: true,
      confirmButtonColor: "#dc2626",
      confirmButtonText: "Ya, Batalkan (VOID)",
      cancelButtonText: "Tutup",
      background: "var(--modal-bg, #221a1a)",
      color: "var(--text-main, #fdf6f2)",
      inputValidator: (v) => (!v || v.trim().length < 3 ? "Isi alasan minimal 3 karakter" : undefined),
    });

    if (!isConfirmed || !reason) return;
    voidingId = draft.draftId;

    try {
      const res = await fetch(`${API_URL}/api/v1/ai/void`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          recordType: committed.recordType,
          recordId: committed.recordId,
          reason: reason.trim(),
          messageId: msg.id > 0 ? msg.id : undefined,
          draft,
        }),
      });
      const json = await res.json();
      if (json?.success) {
        messages = messages.map((m) =>
          m.id === msg.id
            ? { ...m, payload: { ...m.payload, draft: { ...draft, status: "voided" } } }
            : m
        );
        ui.notifyDataChanged();
        onDataMutated?.();
        await loadStatus();
        alertSuccess("Berhasil Dibatalkan", json.message || "Saldo telah dikembalikan.");
      } else {
        alertError("Gagal VOID", json?.error?.message || "Tidak dapat membatalkan transaksi.");
      }
    } catch (err: any) {
      alertError("Kesalahan", err.message);
    } finally {
      voidingId = null;
    }
  }

  async function clearHistory() {
    const confirmed = await Swal.fire({
      title: "Bersihkan Riwayat Chat?",
      text: "Data transaksi di database TIDAK terhapus, hanya tampilan percakapan chat ini yang dibersihkan.",
      icon: "question",
      showCancelButton: true,
      confirmButtonColor: "#da6556",
      confirmButtonText: "Ya, Bersihkan",
      cancelButtonText: "Batal",
      background: "var(--modal-bg, #221a1a)",
      color: "var(--text-main, #fdf6f2)",
    });
    if (!confirmed.isConfirmed) return;

    await fetch(`${API_URL}/api/v1/ai/history?sessionId=${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
      headers: authHeaders(),
    });
    messages = [];
    activePendingSlot = null;
  }

  function copyText(text: string) {
    navigator.clipboard?.writeText(text).then(() => {
      alertSuccess("Disalin!", "Ringkasan laporan berhasil disalin ke clipboard.");
    });
  }

  function shareWhatsApp(text: string) {
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank");
  }

  function exportReportCsv(report: any) {
    const rows: string[][] = [
      ["Laporan", report.title],
      ["Periode", report.periodLabel],
      ["Cabang", report.branchLabel],
      ["Status Audit", report.auditStatus?.message || ""],
      [],
      ["Metrik KPI", "Nilai"],
      ...(report.kpis || []).map((k: any) => [k.label, String(k.value)]),
    ];

    if (report.accounts && report.accounts.length > 0) {
      rows.push([], ["Rekening", "Cabang", "Saldo Saat Ini", "Masuk Hari Ini", "Keluar Hari Ini", "Saldo Buku Mutasi", "Selisih"]);
      for (const a of report.accounts) {
        rows.push([
          a.name,
          a.branchName,
          String(a.balance),
          String(a.todayIn),
          String(a.todayOut),
          String(a.ledgerBalance),
          String(a.discrepancy),
        ]);
      }
    }

    const csv = rows
      .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `laporan-pos-annisa-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function shareReceiptWa(draft: any) {
    const refNo = draft.committedResult?.referenceNo || "-";
    const lines = [
      `*BUKTI TRANSAKSI - POS ANNISA*`,
      `No. Ref: ${refNo}`,
      `Transaksi: ${draft.title}`,
      `Nominal: ${formatRp(draft.principalAmount)}`,
      ...(draft.adminFee > 0 ? [`Biaya Admin: ${formatRp(draft.adminFee)}`] : []),
      ...(draft.customerName ? [`Pelanggan: ${draft.customerName}`] : []),
      `Status: ✅ Lunas & Tercatat (Selisih Rp 0)`,
    ];
    shareWhatsApp(lines.join("\n"));
  }

  function toggleVoiceInput() {
    if (!speechSupported) return;
    if (isListening) {
      recognition?.stop();
      isListening = false;
      return;
    }

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    recognition = new SpeechRecognition();
    recognition.lang = "id-ID";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      isListening = true;
    };
    recognition.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript) {
        inputText = inputText ? `${inputText} ${transcript}` : transcript;
      }
    };
    recognition.onerror = () => {
      isListening = false;
    };
    recognition.onend = () => {
      isListening = false;
    };
    recognition.start();
  }

  function isCashName(name: string): boolean {
    const l = (name || "").toLowerCase();
    return l.includes("kas") || l.includes("tunai") || l.includes("laci") || l.includes("cash");
  }

  let digitalAccountChoices = $derived(allAccounts.filter((a) => !isCashName(a.account_name)));
  let cashAccountChoices = $derived(allAccounts.filter((a) => isCashName(a.account_name)));

  $effect(() => {
    const _b = branch.activeBranchId;
    const _v = ui.dataVersion;
    loadStatus();
  });

  onMount(() => {
    speechSupported =
      typeof window !== "undefined" &&
      Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
    loadStatus();
    loadHistory();
  });
</script>

<div class="ai-chat-shell" class:is-drawer={mode === "drawer"}>
  <!-- HEADER -->
  <div class="ai-header">
    <div class="ai-header-left">
      <div class="ai-avatar-glow">
        <Sparkles size={18} />
      </div>
      <div class="ai-header-titles">
        <div class="ai-title-row">
          <h3>Asisten AI Kasir</h3>
          <span class="engine-pill" class:llm-on={llmActive}>
            {engineLabel}
          </span>
        </div>
        <span class="ai-subtitle">
          Catat transaksi & minta laporan pakai chat • <strong>Validasi Selisih Rp 0</strong>
        </span>
      </div>
    </div>

    <div class="ai-header-actions">
      <button
        type="button"
        class="mode-toggle-btn"
        class:active={autoConfirm}
        onclick={() => (autoConfirm = !autoConfirm)}
        title="Jika aktif, transaksi yang sudah lengkap & lolos validasi anti-selisih langsung disimpan otomatis"
      >
        <Zap size={13} />
        <span>{autoConfirm ? "Auto-Simpan: ON" : "Konfirmasi 1-Klik"}</span>
      </button>

      <button
        type="button"
        class="icon-action-btn"
        onclick={clearHistory}
        title="Bersihkan tampilan chat"
      >
        <Trash2 size={15} />
      </button>

      {#if mode === "drawer"}
        <a
          href="/ai-assistant"
          class="icon-action-btn"
          onclick={() => onClose?.()}
          title="Buka Layar Penuh"
        >
          <Maximize2 size={15} />
        </a>
        <button type="button" class="icon-action-btn" onclick={() => onClose?.()} title="Tutup Panel AI">
          <X size={16} />
        </button>
      {/if}
    </div>
  </div>

  <!-- MANUAL SHORTCUTS BAR (Always keep manual input 1 click away!) -->
  <div class="manual-shortcuts-bar">
    <span class="shortcuts-label">Input Manual:</span>
    <a href="/exchanges" class="shortcut-chip" onclick={() => onClose?.()}>
      <ArrowLeftRight size={12} /> Tukar Saldo
    </a>
    <a href="/expenses" class="shortcut-chip" onclick={() => onClose?.()}>
      <ReceiptText size={12} /> Pengeluaran
    </a>
    <a href="/transfers" class="shortcut-chip" onclick={() => onClose?.()}>
      <Wallet size={12} /> Transfer
    </a>
    <a href="/pos" class="shortcut-chip" onclick={() => onClose?.()}>
      <ShoppingCart size={12} /> Kasir POS
    </a>
    {#if auth.isOwner || auth.isAdmin}
      <a href="/reports" class="shortcut-chip" onclick={() => onClose?.()}>
        <BarChart3 size={12} /> Laporan
      </a>
    {/if}
  </div>

  <!-- CHAT MESSAGES STREAM -->
  <div class="ai-messages-area" bind:this={chatScrollEl}>
    {#if isLoadingHistory}
      <div class="ai-empty-state">
        <RefreshCw size={22} class="spin-icon" />
        <p>Memuat percakapan...</p>
      </div>
    {:else if messages.length === 0}
      <div class="ai-welcome-box">
        <div class="welcome-badge">
          <ShieldCheck size={14} /> DOUBLE-ENTRY ANTI-SELISIH
        </div>
        <h4>Cukup ketik seperti chat biasa, beres tanpa selisih!</h4>
        <p>
          Setiap transaksi dicek <strong>saldo sebelum → sesudah</strong> dan diverifikasi agar
          <strong>Selisih = Rp 0</strong> sebelum masuk pembukuan.
        </p>

        <div class="welcome-examples-grid">
          <button
            type="button"
            class="example-card"
            onclick={() => sendMessage("orang beli dana 100rb untung 10rb, dana julia")}
          >
            <span class="ex-tag ex-tag-coral">Beli Saldo (Cash)</span>
            <strong>"orang beli dana 100rb untung 10rb, dana julia"</strong>
            <small>Dana Julia -100rb, Kas Tunai +110rb, Untung +10rb</small>
          </button>

          <button
            type="button"
            class="example-card"
            onclick={() => sendMessage("tarik tunai 200rb admin 5rb dana julia")}
          >
            <span class="ex-tag ex-tag-peach">Tarik Tunai</span>
            <strong>"tarik tunai 200rb admin 5rb dana julia"</strong>
            <small>Dana Julia +200rb, Kas -195rb, Untung +5rb</small>
          </button>

          <button
            type="button"
            class="example-card"
            onclick={() => sendMessage("laporan keuangan hari ini")}
          >
            <span class="ex-tag ex-tag-green">Laporan Keuangan</span>
            <strong>"laporan keuangan hari ini"</strong>
            <small>Omzet, laba bersih, saldo rekening & status selisih</small>
          </button>

          <button
            type="button"
            class="example-card"
            onclick={() => sendMessage("cek selisih dan saldo semua rekening")}
          >
            <span class="ex-tag ex-tag-amber">Audit Anti-Selisih</span>
            <strong>"cek selisih dan saldo semua rekening"</strong>
            <small>Cocokkan saldo real vs buku mutasi semua akun</small>
          </button>
        </div>
      </div>
    {:else}
      {#each messages as msg (msg.id)}
        <div class="msg-row" class:msg-user={msg.role === "user"} class:msg-assistant={msg.role === "assistant"}>
          {#if msg.role === "assistant"}
            <div class="msg-avatar">
              <Sparkles size={14} />
            </div>
          {/if}

          <div class="msg-content-col">
            <div class="msg-bubble" class:bubble-user={msg.role === "user"} class:bubble-assistant={msg.role === "assistant"}>
              <div class="msg-text">{@html renderRichText(msg.content)}</div>
              <div class="msg-meta-footer">
                {#if msg.role === "assistant" && msg.payload?.engine === "llm"}
                  <span class="msg-engine-tag">⚡ {msg.payload.modelUsed || "LLM"}</span>
                {/if}
                <span class="msg-time">{formatClock(msg.created_at)}</span>
              </div>
              {#if msg.payload?.llmWarning && msg.payload?.kind !== "error"}
                <div class="msg-llm-warn">⚠️ {msg.payload.llmWarning} (dialihkan ke AI Built-in)</div>
              {/if}
            </div>

            <!-- 1. CLARIFICATION CARD -->
            {#if msg.payload?.kind === "clarify" && msg.payload.clarify}
              <div class="rich-card clarify-card">
                <div class="clarify-header">
                  <AlertCircle size={15} />
                  <span>Pilih nominal cepat atau ketik langsung di bawah:</span>
                </div>
                <div class="quick-reply-wrap">
                  {#each msg.payload.clarify.quickReplies as qr}
                    <button
                      type="button"
                      class="quick-reply-btn"
                      disabled={isSending}
                      onclick={() => sendMessage(qr.value)}
                    >
                      {qr.label}
                    </button>
                  {/each}
                </div>
              </div>
            {/if}

            <!-- 2. HELP QUICK PROMPTS -->
            {#if msg.payload?.kind === "help" && msg.payload.quickPrompts}
              <div class="quick-reply-wrap" style="margin-top: 0.4rem;">
                {#each msg.payload.quickPrompts as qp}
                  <button
                    type="button"
                    class="quick-reply-btn"
                    disabled={isSending}
                    onclick={() => sendMessage(qp.prompt)}
                  >
                    {qp.label}
                  </button>
                {/each}
              </div>
            {/if}

            <!-- 3. TRANSACTION DRAFT / COMMITTED CARD -->
            {#if msg.payload?.kind === "draft" && msg.payload.draft}
              {@const draft = msg.payload.draft}
              <div
                class="rich-card draft-card"
                class:draft-committed={draft.status === "committed"}
                class:draft-voided={draft.status === "voided"}
              >
                <div class="draft-top-bar">
                  <div>
                    <div class="draft-title">{draft.title}</div>
                    <div class="draft-subtitle">{draft.subtitle}</div>
                  </div>
                  {#if draft.status === "committed"}
                    <span class="status-pill pill-success">
                      <CheckCircle2 size={12} /> TERSIMPAN
                    </span>
                  {:else if draft.status === "voided"}
                    <span class="status-pill pill-muted">DIBATALKAN</span>
                  {:else if draft.isBalanced && draft.canCommit}
                    <span class="status-pill pill-success">
                      <ShieldCheck size={12} /> Selisih Rp 0
                    </span>
                  {:else}
                    <span class="status-pill pill-danger">
                      <AlertTriangle size={12} /> Perlu Dicek
                    </span>
                  {/if}
                </div>

                <!-- BEFORE -> AFTER ACCOUNT IMPACTS -->
                <div class="impacts-list">
                  {#each draft.impacts as imp}
                    <div class="impact-row">
                      <div class="impact-acc">
                        <span class="impact-name">{imp.accountName}</span>
                        {#if imp.willCreate}
                          <span class="mini-tag mini-tag-info">Akan dibuat otomatis</span>
                        {:else if imp.willReactivate}
                          <span class="mini-tag mini-tag-info">Akan diaktifkan</span>
                        {/if}
                      </div>
                      <div class="impact-math font-mono">
                        <span class="math-before">{formatRp(imp.before)}</span>
                        <ArrowRight size={12} class="math-arrow" />
                        <strong class="math-after" class:text-danger={imp.after < 0}>{formatRp(imp.after)}</strong>
                        <span class="math-delta" class:delta-in={imp.delta > 0} class:delta-out={imp.delta < 0}>
                          ({formatSignedRp(imp.delta)})
                        </span>
                      </div>
                    </div>
                  {/each}

                  <!-- Profit / Net Check Row -->
                  <div class="impact-summary-row">
                    <span>
                      {#if draft.profitImpact > 0}
                        Untung / Laba Toko: <strong class="text-success font-mono">+{formatRp(draft.profitImpact)}</strong>
                      {:else if draft.profitImpact < 0}
                        Beban / Pengeluaran: <strong class="text-danger font-mono">{formatRp(Math.abs(draft.profitImpact))}</strong>
                      {:else}
                        Mutasi Internal / Modal: <strong class="font-mono">Laba Rp 0</strong>
                      {/if}
                    </span>
                    <span class="font-mono" class:text-success={draft.selisih === 0} class:text-danger={draft.selisih !== 0}>
                      Selisih: <strong>{formatRp(draft.selisih)}</strong>
                    </span>
                  </div>
                </div>

                <!-- WARNINGS & ERRORS -->
                {#if draft.errors && draft.errors.length > 0 && draft.status === "draft"}
                  <div class="draft-alert draft-alert-error">
                    <AlertTriangle size={14} />
                    <div>
                      {#each draft.errors as e}
                        <div>{e}</div>
                      {/each}
                    </div>
                  </div>
                {/if}
                {#if draft.warnings && draft.warnings.length > 0 && draft.status === "draft"}
                  <div class="draft-alert draft-alert-warn">
                    <AlertCircle size={14} />
                    <div>
                      {#each draft.warnings as w}
                        <div>{w}</div>
                      {/each}
                    </div>
                  </div>
                {/if}

                <!-- INLINE EDIT FORM (Live Zero-Selisih recalculation!) -->
                {#if editingMessageId === msg.id && draft.status === "draft"}
                  <div class="inline-edit-box">
                    <div class="inline-edit-grid">
                      <label class="edit-field">
                        <span>Nominal Pokok (Rp)</span>
                        <input
                          type="number"
                          min="0"
                          step="1000"
                          class="input input-sm font-mono"
                          value={draft.principalAmount}
                          onchange={(e) =>
                            recomputeDraft(msg, { principalAmount: Number((e.target as HTMLInputElement).value) })}
                        />
                      </label>

                      {#if draft.kind === "exchange_cash_to_digital" || draft.kind === "exchange_digital_to_cash" || draft.kind === "transfer"}
                        <label class="edit-field">
                          <span>{draft.kind === "transfer" ? "Biaya Transfer (Rp)" : "Untung / Admin (Rp)"}</span>
                          <input
                            type="number"
                            min="0"
                            step="500"
                            class="input input-sm font-mono"
                            value={draft.adminFee}
                            onchange={(e) =>
                              recomputeDraft(msg, { adminFee: Number((e.target as HTMLInputElement).value) })}
                          />
                        </label>
                      {/if}

                      {#if draft.kind === "exchange_cash_to_digital" || draft.kind === "exchange_digital_to_cash"}
                        <label class="edit-field">
                          <span>Rekening Digital</span>
                          <select
                            class="select select-sm"
                            value={draft.digitalAccountId || ""}
                            onchange={(e) =>
                              recomputeDraft(msg, { digitalAccountId: Number((e.target as HTMLSelectElement).value) })}
                          >
                            {#each digitalAccountChoices as acc}
                              <option value={acc.id}>{acc.account_name} ({formatRp(acc.balance)})</option>
                            {/each}
                          </select>
                        </label>

                        <label class="edit-field">
                          <span>Rekening Kas Tunai (Laci)</span>
                          <select
                            class="select select-sm"
                            value={draft.cashAccountId || ""}
                            onchange={(e) =>
                              recomputeDraft(msg, {
                                cashAccountId: (e.target as HTMLSelectElement).value
                                  ? Number((e.target as HTMLSelectElement).value)
                                  : null,
                              })}
                          >
                            {#if draft.autoCreateCashAccount && !draft.cashAccountId}
                              <option value="">✨ Buat Otomatis: {draft.proposedCashAccountName || "Kas Tunai"}</option>
                            {/if}
                            {#each cashAccountChoices as acc}
                              <option value={acc.id}>{acc.account_name} ({formatRp(acc.balance)}){acc.is_active ? "" : " [Nonaktif]"}</option>
                            {/each}
                          </select>
                        </label>
                      {/if}

                      {#if draft.kind === "exchange_digital_to_cash"}
                        <label class="edit-field edit-field-full">
                          <span>Metode Biaya Admin Tarik Tunai</span>
                          <select
                            class="select select-sm"
                            value={draft.feeSettlement || "deduct_cash"}
                            onchange={(e) =>
                              recomputeDraft(msg, { feeSettlement: (e.target as HTMLSelectElement).value })}
                          >
                            <option value="deduct_cash">Potong Tunai / Bayar Admin Cash (Digital +{formatRp(draft.principalAmount)}, Kas -{formatRp(Math.max(0, draft.principalAmount - draft.adminFee))})</option>
                            <option value="add_digital">Tambah ke Transfer Digital (Digital +{formatRp(draft.principalAmount + draft.adminFee)}, Kas -{formatRp(draft.principalAmount)})</option>
                          </select>
                        </label>
                      {/if}

                      {#if draft.kind === "transfer"}
                        <label class="edit-field">
                          <span>Rekening Asal</span>
                          <select
                            class="select select-sm"
                            value={draft.fromAccountId || ""}
                            onchange={(e) =>
                              recomputeDraft(msg, { fromAccountId: Number((e.target as HTMLSelectElement).value) })}
                          >
                            {#each accounts as acc}
                              <option value={acc.id}>{acc.account_name} ({formatRp(acc.balance)})</option>
                            {/each}
                          </select>
                        </label>
                        <label class="edit-field">
                          <span>Rekening Tujuan</span>
                          <select
                            class="select select-sm"
                            value={draft.toAccountId || ""}
                            onchange={(e) =>
                              recomputeDraft(msg, { toAccountId: Number((e.target as HTMLSelectElement).value) })}
                          >
                            {#each accounts as acc}
                              <option value={acc.id}>{acc.account_name} ({formatRp(acc.balance)})</option>
                            {/each}
                          </select>
                        </label>
                      {/if}

                      {#if draft.kind === "expense" || draft.kind === "cash_in_income" || draft.kind === "cash_in_capital"}
                        <label class="edit-field">
                          <span>Rekening</span>
                          <select
                            class="select select-sm"
                            value={draft.accountId || ""}
                            onchange={(e) =>
                              recomputeDraft(msg, { accountId: Number((e.target as HTMLSelectElement).value) })}
                          >
                            {#each accounts as acc}
                              <option value={acc.id}>{acc.account_name} ({formatRp(acc.balance)})</option>
                            {/each}
                          </select>
                        </label>
                      {/if}

                      {#if draft.kind === "expense"}
                        <label class="edit-field">
                          <span>Kategori</span>
                          <select
                            class="select select-sm"
                            value={draft.category || "Operasional Toko"}
                            onchange={(e) =>
                              recomputeDraft(msg, { category: (e.target as HTMLSelectElement).value })}
                          >
                            <option value="Operasional Toko">Operasional Toko</option>
                            <option value="Listrik & Internet">Listrik & Internet</option>
                            <option value="Makan Kasir">Makan Kasir</option>
                            <option value="Sewa Tempat">Sewa Tempat</option>
                            <option value="Belanja Stok">Belanja Stok</option>
                            <option value="Biaya Transfer Antar Bank">Biaya Transfer Antar Bank</option>
                            <option value="Lainnya">Lainnya</option>
                          </select>
                        </label>
                      {/if}

                      <label class="edit-field edit-field-full">
                        <span>Catatan</span>
                        <input
                          type="text"
                          class="input input-sm"
                          value={draft.note || ""}
                          onchange={(e) =>
                            recomputeDraft(msg, { note: (e.target as HTMLInputElement).value })}
                        />
                      </label>
                    </div>
                  </div>
                {/if}

                <!-- ACTIONS FOOTER -->
                <div class="draft-actions">
                  {#if draft.status === "draft"}
                    <button
                      type="button"
                      class="btn btn-primary btn-sm"
                      disabled={!draft.canCommit || committingId === draft.draftId || updatingPreviewId === msg.id}
                      onclick={() => commitDraft(msg)}
                    >
                      <CheckCircle2 size={14} />
                      {committingId === draft.draftId ? "Menyimpan..." : "Konfirmasi & Simpan"}
                    </button>

                    <button
                      type="button"
                      class="btn btn-outline btn-sm"
                      onclick={() => (editingMessageId = editingMessageId === msg.id ? null : msg.id)}
                    >
                      <Pencil size={13} />
                      {editingMessageId === msg.id ? "Tutup Edit" : "Ubah"}
                    </button>

                    <button
                      type="button"
                      class="btn btn-ghost btn-sm"
                      onclick={() => dismissDraft(msg)}
                    >
                      Batal
                    </button>
                  {:else if draft.status === "committed"}
                    <span class="committed-ref font-mono">
                      Ref: {draft.committedResult?.referenceNo || "-"}
                    </span>
                    <div style="display: flex; gap: 0.4rem; margin-left: auto;">
                      <button
                        type="button"
                        class="btn btn-outline btn-sm"
                        onclick={() => shareReceiptWa(draft)}
                      >
                        <Share2 size={13} /> WA
                      </button>
                      {#if draft.committedResult?.recordType === "exchange" || draft.committedResult?.recordType === "expense"}
                        <button
                          type="button"
                          class="btn btn-danger-outline btn-sm"
                          disabled={voidingId === draft.draftId}
                          onclick={() => voidCommittedDraft(msg)}
                        >
                          <Undo2 size={13} />
                          {voidingId === draft.draftId ? "Membalikkan..." : "Batalkan (VOID)"}
                        </button>
                      {/if}
                    </div>
                  {/if}
                </div>
              </div>
            {/if}

            <!-- 4. FINANCIAL REPORT CARD -->
            {#if msg.payload?.kind === "report" && msg.payload.report}
              {@const rpt = msg.payload.report}
              <div class="rich-card report-card">
                <div class="report-card-head">
                  <div>
                    <div class="report-title">{rpt.title}</div>
                    <div class="report-meta">{rpt.branchLabel} • {rpt.periodLabel}</div>
                  </div>
                  <span
                    class="status-pill"
                    class:pill-success={rpt.auditStatus?.isBalanced}
                    class:pill-warn={!rpt.auditStatus?.isBalanced}
                  >
                    <ShieldCheck size={12} />
                    {rpt.auditStatus?.isBalanced ? "Selisih Rp 0" : `Selisih ${formatRp(rpt.auditStatus?.totalDiscrepancy || 0)}`}
                  </span>
                </div>

                {#if rpt.kpis && rpt.kpis.length > 0}
                  <div class="report-kpi-grid">
                    {#each rpt.kpis as kpi}
                      <div class="report-kpi-box">
                        <span class="rk-label">{kpi.label}</span>
                        <strong
                          class="rk-val font-mono"
                          class:text-success={kpi.tone === "success"}
                          class:text-danger={kpi.tone === "danger"}
                          class:text-primary={kpi.tone === "primary"}
                        >
                          {kpi.display}
                        </strong>
                        {#if kpi.sub}
                          <span class="rk-sub">{kpi.sub}</span>
                        {/if}
                      </div>
                    {/each}
                  </div>
                {/if}

                {#if rpt.accounts && rpt.accounts.length > 0}
                  <div class="report-section">
                    <div class="report-sec-title">Saldo & Audit Rekening</div>
                    <div class="report-mini-table-wrap">
                      <table class="report-mini-table">
                        <thead>
                          <tr>
                            <th>Rekening</th>
                            <th class="text-right">Saldo</th>
                            <th class="text-right">Audit</th>
                          </tr>
                        </thead>
                        <tbody>
                          {#each rpt.accounts as a}
                            <tr>
                              <td>
                                <strong>{a.name}</strong>
                                <div class="text-xs text-muted">{a.branchName}</div>
                              </td>
                              <td class="text-right font-mono font-bold">{formatRp(a.balance)}</td>
                              <td class="text-right font-mono">
                                {#if a.isBalanced}
                                  <span class="text-success">✅ Rp 0</span>
                                {:else}
                                  <span class="text-danger">⚠️ {formatSignedRp(a.discrepancy)}</span>
                                {/if}
                              </td>
                            </tr>
                          {/each}
                        </tbody>
                      </table>
                    </div>
                  </div>
                {/if}

                {#if rpt.breakdown && rpt.breakdown.length > 0}
                  <div class="report-section">
                    <div class="report-sec-title">Rincian Arus Keuangan</div>
                    <div class="breakdown-rows">
                      {#each rpt.breakdown as b}
                        <div class="bd-row">
                          <span>{b.label} {#if b.count !== undefined}<small class="text-muted">({b.count}x)</small>{/if}</span>
                          <strong
                            class="font-mono"
                            class:text-success={b.type === "in"}
                            class:text-danger={b.type === "out"}
                          >
                            {b.type === "out" ? "-" : b.type === "in" ? "+" : ""}{formatRp(b.amount)}
                          </strong>
                        </div>
                      {/each}
                    </div>
                  </div>
                {/if}

                {#if rpt.recentItems && rpt.recentItems.length > 0}
                  <div class="report-section">
                    <div class="report-sec-title">Aktivitas Terbaru</div>
                    <div class="recent-rows">
                      {#each rpt.recentItems.slice(0, 6) as item}
                        <div class="rc-row">
                          <div class="rc-left">
                            <span class="rc-title">{item.title}</span>
                            <span class="rc-sub">{item.time} • {item.subtitle}</span>
                          </div>
                          <strong
                            class="font-mono rc-amt"
                            class:text-success={item.direction === "in"}
                            class:text-danger={item.direction === "out"}
                          >
                            {item.direction === "in" ? "+" : item.direction === "out" ? "-" : ""}{formatRp(item.amount)}
                          </strong>
                        </div>
                      {/each}
                    </div>
                  </div>
                {/if}

                <div class="report-actions">
                  <button type="button" class="btn btn-outline btn-sm" onclick={() => copyText(rpt.whatsappText)}>
                    <Copy size={13} /> Salin
                  </button>
                  <button type="button" class="btn btn-outline btn-sm" onclick={() => shareWhatsApp(rpt.whatsappText)}>
                    <Share2 size={13} /> WhatsApp
                  </button>
                  <button type="button" class="btn btn-outline btn-sm" onclick={() => exportReportCsv(rpt)}>
                    <Download size={13} /> CSV
                  </button>
                  {#if auth.isOwner || auth.isAdmin}
                    <a href="/reports" class="btn btn-primary btn-sm" style="margin-left: auto;" onclick={() => onClose?.()}>
                      <BarChart3 size={13} /> Detail Audit
                    </a>
                  {/if}
                </div>
              </div>
            {/if}
          </div>
        </div>
      {/each}

      {#if isSending}
        <div class="msg-row msg-assistant">
          <div class="msg-avatar">
            <Sparkles size={14} />
          </div>
          <div class="msg-bubble bubble-assistant typing-bubble">
            <span class="dot"></span><span class="dot"></span><span class="dot"></span>
          </div>
        </div>
      {/if}
    {/if}
  </div>

  <!-- COMPOSER FOOTER -->
  <div class="ai-composer-footer">
    <div class="quick-prompts-strip">
      {#each quickPrompts as qp}
        <button
          type="button"
          class="prompt-chip"
          disabled={isSending}
          onclick={() => sendMessage(qp.prompt)}
        >
          {qp.label}
        </button>
      {/each}
    </div>

    <form
      class="composer-form"
      onsubmit={(e) => {
        e.preventDefault();
        sendMessage();
      }}
    >
      {#if speechSupported}
        <button
          type="button"
          class="voice-btn"
          class:listening={isListening}
          onclick={toggleVoiceInput}
          title={isListening ? "Berhenti merekam suara" : "Input suara (Bahasa Indonesia)"}
        >
          {#if isListening}
            <MicOff size={17} />
          {:else}
            <Mic size={17} />
          {/if}
        </button>
      {/if}

      <input
        bind:this={inputEl}
        bind:value={inputText}
        type="text"
        class="composer-input"
        placeholder={activePendingSlot
          ? "Ketik nominal pokoknya (misal: 100rb) atau 'batal'..."
          : "Ketik transaksi / laporan (misal: orang beli dana 100rb untung 10rb, dana julia)..."}
        disabled={isSending}
      />

      <button type="submit" class="send-btn" disabled={isSending || !inputText.trim()}>
        <Send size={16} />
      </button>
    </form>
  </div>
</div>

<style>
  .ai-chat-shell {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    height: calc(100vh - var(--navbar-height) - 2.7rem);
    height: calc(100dvh - var(--navbar-height) - 2.7rem);
    min-height: 460px;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-raised);
    overflow: hidden;
  }

  .ai-chat-shell.is-drawer {
    height: 100%;
    min-height: 0;
    border: none;
    border-radius: 0;
    box-shadow: none;
  }

  .ai-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.55rem 0.75rem;
    padding: 0.75rem 1rem;
    background: var(--bg-card);
    border-bottom: 1px solid var(--border-subtle);
    flex-wrap: wrap;
    width: 100%;
    max-width: 100%;
    min-width: 0;
  }

  .ai-header-left {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
    flex: 1 1 200px;
  }

  .ai-avatar-glow {
    width: 36px;
    height: 36px;
    border-radius: 11px;
    background: linear-gradient(135deg, var(--palette-coral), var(--palette-peach));
    color: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 4px 14px rgba(218, 101, 86, 0.35);
    flex-shrink: 0;
  }

  .ai-header-titles {
    min-width: 0;
    flex: 1;
  }

  .ai-title-row {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
  }

  .ai-title-row h3 {
    font-size: 0.95rem;
    font-weight: 800;
    color: var(--text-main);
    margin: 0;
  }

  .engine-pill {
    font-size: 0.64rem;
    font-weight: 800;
    padding: 0.12rem 0.48rem;
    border-radius: 999px;
    background: rgba(218, 101, 86, 0.14);
    color: var(--palette-coral);
    border: 1px solid rgba(218, 101, 86, 0.3);
    white-space: nowrap;
  }

  .engine-pill.llm-on {
    background: rgba(16, 185, 129, 0.15);
    color: var(--success);
    border-color: rgba(16, 185, 129, 0.35);
  }

  .ai-subtitle {
    display: block;
    font-size: 0.71rem;
    color: var(--text-muted);
    margin-top: 0.1rem;
    line-height: 1.3;
    word-break: break-word;
  }

  .ai-header-actions {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-shrink: 0;
  }

  .mode-toggle-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.35rem 0.65rem;
    border-radius: 999px;
    border: 1px solid var(--border-subtle);
    background: var(--bg-input);
    color: var(--text-muted);
    font-size: 0.7rem;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.2s ease;
  }

  .mode-toggle-btn.active {
    background: rgba(16, 185, 129, 0.16);
    border-color: rgba(16, 185, 129, 0.4);
    color: var(--success);
  }

  .icon-action-btn {
    width: 32px;
    height: 32px;
    border-radius: 9px;
    border: 1px solid var(--border-subtle);
    background: var(--bg-input);
    color: var(--text-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    text-decoration: none;
    transition: all 0.15s ease;
  }

  .icon-action-btn:hover {
    color: var(--palette-coral);
    border-color: var(--palette-coral);
  }

  .manual-shortcuts-bar {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.45rem 0.85rem;
    background: var(--bg-surface);
    border-bottom: 1px solid var(--border-subtle);
    width: 100%;
    max-width: 100%;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    flex-shrink: 0;
  }

  .manual-shortcuts-bar::-webkit-scrollbar,
  .quick-prompts-strip::-webkit-scrollbar {
    display: none;
  }

  .shortcuts-label {
    font-size: 0.68rem;
    font-weight: 800;
    color: var(--text-subtle);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    white-space: nowrap;
  }

  .shortcut-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.24rem 0.6rem;
    border-radius: 999px;
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    color: var(--text-muted);
    font-size: 0.72rem;
    font-weight: 600;
    text-decoration: none;
    white-space: nowrap;
    transition: all 0.15s ease;
  }

  .shortcut-chip:hover {
    color: var(--palette-coral);
    border-color: var(--palette-coral);
  }

  .ai-messages-area {
    flex: 1;
    min-height: 0;
    width: 100%;
    max-width: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 0.9rem 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
  }

  .ai-empty-state {
    margin: auto;
    text-align: center;
    color: var(--text-muted);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
  }

  .ai-welcome-box {
    margin: auto 0;
    text-align: center;
    padding: 1.25rem 0.5rem;
  }

  .welcome-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.25rem 0.7rem;
    border-radius: 999px;
    background: rgba(16, 185, 129, 0.14);
    color: var(--success);
    border: 1px solid rgba(16, 185, 129, 0.3);
    font-size: 0.68rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    margin-bottom: 0.65rem;
  }

  .ai-welcome-box h4 {
    font-size: 1.15rem;
    font-weight: 800;
    color: var(--text-main);
    margin: 0 0 0.35rem 0;
  }

  .ai-welcome-box p {
    font-size: 0.82rem;
    color: var(--text-muted);
    max-width: 520px;
    margin: 0 auto 1.15rem auto;
  }

  .welcome-examples-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 215px), 1fr));
    gap: 0.65rem;
    text-align: left;
  }

  .example-card {
    display: flex;
    flex-direction: column;
    gap: 0.28rem;
    padding: 0.8rem;
    border-radius: var(--radius-md);
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    cursor: pointer;
    text-align: left;
    transition: all 0.18s ease;
    box-shadow: var(--shadow-raised);
    min-width: 0;
    width: 100%;
  }

  .example-card:hover {
    border-color: var(--palette-coral);
    transform: translateY(-2px);
  }

  .example-card strong {
    font-size: 0.8rem;
    color: var(--text-main);
    line-height: 1.35;
    overflow-wrap: anywhere;
    word-break: break-word;
  }

  .example-card small {
    font-size: 0.7rem;
    color: var(--text-muted);
    overflow-wrap: anywhere;
    word-break: break-word;
  }

  .ex-tag {
    align-self: flex-start;
    font-size: 0.63rem;
    font-weight: 800;
    padding: 0.12rem 0.45rem;
    border-radius: 5px;
  }

  .ex-tag-coral { background: rgba(218, 101, 86, 0.16); color: var(--palette-coral); }
  .ex-tag-peach { background: rgba(235, 137, 91, 0.18); color: var(--palette-peach); }
  .ex-tag-green { background: rgba(16, 185, 129, 0.16); color: var(--success); }
  .ex-tag-amber { background: rgba(253, 183, 115, 0.2); color: #d97706; }

  .msg-row {
    display: flex;
    gap: 0.5rem;
    align-items: flex-start;
    width: 100%;
    max-width: 100%;
    min-width: 0;
  }

  .msg-row.msg-user {
    justify-content: flex-end;
  }

  .msg-avatar {
    width: 28px;
    height: 28px;
    border-radius: 9px;
    background: linear-gradient(135deg, var(--palette-coral), var(--palette-peach));
    color: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin-top: 2px;
  }

  .msg-content-col {
    flex: 1 1 auto;
    min-width: 0;
    max-width: min(88%, 680px);
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }

  .msg-user .msg-content-col {
    flex: 0 1 auto;
    align-items: flex-end;
    max-width: 85%;
  }

  .msg-bubble {
    padding: 0.65rem 0.9rem;
    border-radius: 14px;
    font-size: 0.84rem;
    line-height: 1.48;
    position: relative;
    max-width: 100%;
    overflow-wrap: anywhere;
    word-break: break-word;
  }

  .bubble-user {
    background: linear-gradient(135deg, var(--palette-coral), var(--palette-peach));
    color: #fff;
    border-bottom-right-radius: 4px;
    box-shadow: 0 4px 12px rgba(218, 101, 86, 0.28);
  }

  .bubble-assistant {
    background: var(--bg-card);
    color: var(--text-main);
    border: 1px solid var(--border-subtle);
    border-bottom-left-radius: 4px;
  }

  .msg-text :global(code) {
    background: rgba(218, 101, 86, 0.14);
    color: var(--palette-coral);
    padding: 0.08rem 0.35rem;
    border-radius: 5px;
    font-family: var(--font-mono);
    font-size: 0.78rem;
  }

  .msg-meta-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.45rem;
    margin-top: 0.25rem;
  }

  .msg-engine-tag {
    font-size: 0.6rem;
    font-weight: 700;
    color: var(--success);
    opacity: 0.85;
  }

  .msg-llm-warn {
    margin-top: 0.35rem;
    padding: 0.3rem 0.5rem;
    border-radius: 6px;
    background: rgba(245, 158, 11, 0.12);
    color: #d97706;
    font-size: 0.68rem;
    line-height: 1.35;
  }

  .msg-time {
    display: block;
    font-size: 0.63rem;
    opacity: 0.72;
    text-align: right;
  }

  /* RICH CARDS (Draft, Clarify, Report) */
  .rich-card {
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-md);
    padding: 0.85rem;
    box-shadow: var(--shadow-raised);
    width: 100%;
    max-width: 100%;
    min-width: 0;
    overflow: visible;
  }

  .draft-card.draft-committed {
    border-color: rgba(16, 185, 129, 0.45);
    background: linear-gradient(135deg, rgba(16, 185, 129, 0.06), var(--bg-card));
  }

  .draft-card.draft-voided {
    opacity: 0.68;
    border-style: dashed;
  }

  .draft-top-bar, .report-card-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 0.5rem;
    margin-bottom: 0.65rem;
    flex-wrap: wrap;
  }

  .draft-top-bar > div,
  .report-card-head > div {
    min-width: 0;
    flex: 1 1 180px;
  }

  .draft-title, .report-title {
    font-size: 0.88rem;
    font-weight: 800;
    color: var(--text-main);
    word-break: break-word;
  }

  .draft-subtitle, .report-meta {
    font-size: 0.73rem;
    color: var(--text-muted);
    margin-top: 0.14rem;
    line-height: 1.38;
    word-break: break-word;
  }

  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
    padding: 0.2rem 0.55rem;
    border-radius: 999px;
    font-size: 0.67rem;
    font-weight: 800;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .pill-success { background: rgba(16, 185, 129, 0.16); color: var(--success); border: 1px solid rgba(16, 185, 129, 0.35); }
  .pill-danger { background: rgba(239, 68, 68, 0.15); color: var(--danger); border: 1px solid rgba(239, 68, 68, 0.35); }
  .pill-warn { background: rgba(245, 158, 11, 0.16); color: #d97706; border: 1px solid rgba(245, 158, 11, 0.35); }
  .pill-muted { background: var(--bg-input); color: var(--text-muted); border: 1px solid var(--border-subtle); }

  .impacts-list {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    padding: 0.65rem 0.75rem;
    border-radius: var(--radius-sm);
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    margin-bottom: 0.65rem;
  }

  .impact-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    font-size: 0.77rem;
  }

  .impact-acc {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .impact-name {
    font-weight: 700;
    color: var(--text-main);
  }

  .mini-tag {
    font-size: 0.62rem;
    font-weight: 700;
    padding: 0.08rem 0.4rem;
    border-radius: 4px;
  }

  .mini-tag-info {
    background: rgba(59, 130, 246, 0.15);
    color: #3b82f6;
  }

  .impact-math {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.75rem;
    flex-wrap: wrap;
  }

  .math-before { color: var(--text-muted); }
  .math-after { color: var(--text-main); }
  .delta-in { color: var(--success); font-weight: 700; }
  .delta-out { color: var(--danger); font-weight: 700; }

  .impact-summary-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    border-top: 1px dashed var(--border-subtle);
    padding-top: 0.45rem;
    margin-top: 0.15rem;
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .draft-alert {
    display: flex;
    gap: 0.45rem;
    align-items: flex-start;
    padding: 0.55rem 0.7rem;
    border-radius: 8px;
    font-size: 0.74rem;
    margin-bottom: 0.65rem;
    line-height: 1.4;
  }

  .draft-alert-error {
    background: rgba(239, 68, 68, 0.12);
    border: 1px solid rgba(239, 68, 68, 0.35);
    color: var(--danger);
  }

  .draft-alert-warn {
    background: rgba(235, 137, 91, 0.13);
    border: 1px solid rgba(235, 137, 91, 0.35);
    color: var(--text-main);
  }

  .inline-edit-box {
    padding: 0.7rem;
    border-radius: 10px;
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
    margin-bottom: 0.7rem;
  }

  .inline-edit-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.55rem;
  }

  .edit-field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--text-muted);
  }

  .edit-field-full {
    grid-column: 1 / -1;
  }

  .input-sm, .select-sm {
    padding: 0.4rem 0.55rem !important;
    font-size: 0.78rem !important;
  }

  .draft-actions, .report-actions {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
    padding-top: 0.45rem;
    border-top: 1px solid var(--border-subtle);
  }

  .committed-ref {
    font-size: 0.72rem;
    color: var(--success);
    font-weight: 700;
    min-width: 0;
    word-break: break-all;
  }

  .btn-ghost {
    background: transparent;
    border: 1px solid transparent;
    color: var(--text-muted);
    cursor: pointer;
    border-radius: var(--radius-sm);
    padding: 0.35rem 0.6rem;
    font-size: 0.75rem;
    font-weight: 600;
  }

  .btn-ghost:hover {
    color: var(--text-main);
    background: var(--bg-input);
  }

  .btn-danger-outline {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.35rem 0.65rem;
    border-radius: var(--radius-sm);
    border: 1px solid rgba(239, 68, 68, 0.4);
    background: rgba(239, 68, 68, 0.08);
    color: var(--danger);
    font-size: 0.74rem;
    font-weight: 700;
    cursor: pointer;
  }

  .btn-danger-outline:hover {
    background: rgba(239, 68, 68, 0.16);
  }

  /* CLARIFY CARD */
  .clarify-header {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.76rem;
    font-weight: 700;
    color: var(--palette-coral);
    margin-bottom: 0.55rem;
  }

  .quick-reply-wrap {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .quick-reply-btn {
    padding: 0.35rem 0.7rem;
    border-radius: 999px;
    border: 1px solid rgba(218, 101, 86, 0.35);
    background: rgba(218, 101, 86, 0.1);
    color: var(--text-main);
    font-size: 0.75rem;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .quick-reply-btn:hover:not(:disabled) {
    background: var(--palette-coral);
    color: #fff;
    border-color: var(--palette-coral);
  }

  /* REPORT CARD */
  .report-kpi-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
    gap: 0.5rem;
    margin-bottom: 0.75rem;
  }

  .report-kpi-box {
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    border-radius: 10px;
    padding: 0.55rem 0.65rem;
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 0;
  }

  .rk-label {
    font-size: 0.64rem;
    font-weight: 700;
    color: var(--text-muted);
    text-transform: uppercase;
    overflow-wrap: anywhere;
  }

  .rk-val {
    font-size: 0.88rem;
    font-weight: 800;
    color: var(--text-main);
    overflow-wrap: anywhere;
    word-break: break-word;
  }

  .rk-sub {
    font-size: 0.64rem;
    color: var(--text-subtle);
    overflow-wrap: anywhere;
  }

  .report-section {
    margin-bottom: 0.7rem;
  }

  .report-sec-title {
    font-size: 0.72rem;
    font-weight: 800;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin-bottom: 0.35rem;
  }

  .report-mini-table-wrap {
    overflow-x: auto;
    border-radius: 8px;
    border: 1px solid var(--border-subtle);
  }

  .report-mini-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.75rem;
  }

  .report-mini-table th, .report-mini-table td {
    padding: 0.42rem 0.5rem;
    border-bottom: 1px solid var(--border-subtle);
    text-align: left;
    word-break: break-word;
  }

  .report-mini-table th {
    background: var(--bg-input);
    font-size: 0.67rem;
    color: var(--text-muted);
    font-weight: 800;
    text-transform: uppercase;
  }

  .report-mini-table tbody tr:last-child td {
    border-bottom: none;
  }

  .breakdown-rows, .recent-rows {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    border-radius: 8px;
    padding: 0.55rem 0.7rem;
  }

  .bd-row, .rc-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 0.35rem 0.5rem;
    flex-wrap: wrap;
    font-size: 0.75rem;
  }

  .rc-left {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1 1 150px;
  }

  .rc-title {
    font-weight: 700;
    color: var(--text-main);
    overflow-wrap: anywhere;
  }

  .rc-sub {
    font-size: 0.68rem;
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }

  .rc-amt {
    white-space: nowrap;
    flex-shrink: 0;
  }

  /* COMPOSER */
  .ai-composer-footer {
    padding: 0.55rem 0.85rem 0.75rem 0.85rem;
    background: var(--bg-card);
    border-top: 1px solid var(--border-subtle);
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    flex-shrink: 0;
  }

  .quick-prompts-strip {
    display: flex;
    gap: 0.4rem;
    width: 100%;
    max-width: 100%;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    padding-bottom: 0.1rem;
  }

  .prompt-chip {
    padding: 0.26rem 0.65rem;
    border-radius: 999px;
    border: 1px solid var(--border-subtle);
    background: var(--bg-input);
    color: var(--text-muted);
    font-size: 0.71rem;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    transition: all 0.15s ease;
    flex-shrink: 0;
  }

  .prompt-chip:hover:not(:disabled) {
    border-color: var(--palette-coral);
    color: var(--palette-coral);
  }

  .composer-form {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    width: 100%;
    max-width: 100%;
    min-width: 0;
  }

  .voice-btn {
    width: 40px;
    height: 40px;
    border-radius: 11px;
    border: 1px solid var(--border-subtle);
    background: var(--bg-input);
    color: var(--text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: all 0.2s ease;
  }

  .voice-btn.listening {
    background: rgba(239, 68, 68, 0.16);
    border-color: var(--danger);
    color: var(--danger);
    animation: pulse-ring 1.2s infinite;
  }

  .composer-input {
    flex: 1 1 auto;
    min-width: 0;
    width: 100%;
    height: 42px;
    padding: 0 0.85rem;
    border-radius: 12px;
    border: 1px solid var(--border-subtle);
    background: var(--bg-input);
    color: var(--text-main);
    font-size: 0.86rem;
    font-family: inherit;
    outline: none;
    box-shadow: var(--shadow-sunken);
  }

  .composer-input:focus {
    border-color: var(--palette-coral);
  }

  .send-btn {
    width: 42px;
    height: 42px;
    border-radius: 12px;
    border: none;
    background: var(--primary-gradient);
    color: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: var(--shadow-btn);
    flex-shrink: 0;
    transition: transform 0.15s ease;
  }

  .send-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .send-btn:not(:disabled):hover {
    transform: translateY(-1px);
  }

  .typing-bubble {
    display: flex;
    gap: 5px;
    padding: 0.7rem 1rem;
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--palette-coral);
    animation: bounce-dot 1.2s infinite ease-in-out;
  }

  .dot:nth-child(2) { animation-delay: 0.18s; }
  .dot:nth-child(3) { animation-delay: 0.36s; }

  :global(.spin-icon) {
    animation: spin-rot 1s linear infinite;
  }

  @keyframes bounce-dot {
    0%, 80%, 100% { transform: scale(0.6); opacity: 0.4; }
    40% { transform: scale(1); opacity: 1; }
  }

  @keyframes pulse-ring {
    0% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.35); }
    70% { box-shadow: 0 0 0 8px rgba(239, 68, 68, 0); }
    100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0); }
  }

  @keyframes spin-rot {
    to { transform: rotate(360deg); }
  }

  @media (max-width: 768px) {
    .ai-chat-shell:not(.is-drawer) {
      height: calc(100vh - var(--navbar-height) - 1.25rem);
      height: calc(100dvh - var(--navbar-height) - 1.25rem);
      min-height: 400px;
      border-radius: var(--radius-md);
    }
  }

  @media (max-width: 640px) {
    .ai-header {
      padding: 0.65rem 0.75rem;
      gap: 0.5rem;
    }

    .ai-avatar-glow {
      width: 32px;
      height: 32px;
      border-radius: 9px;
    }

    .ai-title-row h3 {
      font-size: 0.88rem;
    }

    .ai-header-actions {
      width: 100%;
      justify-content: space-between;
      padding-top: 0.35rem;
      border-top: 1px dashed var(--border-subtle);
    }

    .manual-shortcuts-bar {
      padding: 0.4rem 0.65rem;
    }

    .ai-messages-area {
      padding: 0.7rem 0.65rem;
      gap: 0.7rem;
    }

    .msg-avatar {
      display: none;
    }

    .msg-content-col {
      max-width: 100%;
      width: 100%;
    }

    .msg-user .msg-content-col {
      max-width: 92%;
      width: auto;
    }

    .msg-bubble {
      padding: 0.55rem 0.75rem;
      font-size: 0.82rem;
    }

    .rich-card {
      padding: 0.7rem;
    }

    .draft-actions,
    .report-actions {
      gap: 0.38rem;
    }

    .committed-ref {
      width: 100%;
    }

    .impact-row {
      flex-direction: column;
      align-items: flex-start;
      gap: 0.18rem;
      padding-bottom: 0.35rem;
      border-bottom: 1px solid rgba(218, 101, 86, 0.08);
    }

    .impact-row:last-of-type {
      border-bottom: none;
      padding-bottom: 0;
    }

    .impact-math {
      font-size: 0.71rem;
      gap: 0.22rem;
      max-width: 100%;
    }

    .inline-edit-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .report-kpi-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.4rem;
    }

    .rk-val {
      font-size: 0.8rem;
    }

    .report-mini-table {
      font-size: 0.7rem;
    }

    .report-mini-table th,
    .report-mini-table td {
      padding: 0.36rem 0.38rem;
    }

    .ai-composer-footer {
      padding: 0.45rem 0.55rem 0.6rem 0.55rem;
    }

    .composer-input {
      height: 40px;
      font-size: 16px;
      padding: 0 0.7rem;
    }

    .voice-btn, .send-btn {
      width: 40px;
      height: 40px;
    }
  }

  @media (max-width: 380px) {
    .report-kpi-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  /* Compact layout for short landscape phones (e.g. Pixel 6 Pro 892x412) */
  @media (max-height: 520px) {
    .ai-chat-shell:not(.is-drawer) {
      height: calc(100vh - var(--navbar-height) - 0.75rem);
      height: calc(100dvh - var(--navbar-height) - 0.75rem);
      min-height: 260px;
    }

    .ai-header {
      padding: 0.4rem 0.75rem;
      flex-wrap: nowrap;
    }

    .ai-subtitle {
      display: none;
    }

    .ai-avatar-glow {
      width: 28px;
      height: 28px;
      border-radius: 8px;
    }

    .manual-shortcuts-bar {
      padding: 0.28rem 0.75rem;
    }

    .ai-messages-area {
      padding: 0.55rem 0.75rem;
      gap: 0.55rem;
    }

    .ai-composer-footer {
      padding: 0.35rem 0.75rem 0.45rem 0.75rem;
      gap: 0.3rem;
    }

    .composer-input {
      height: 36px;
      font-size: 0.84rem;
    }

    .voice-btn, .send-btn {
      width: 36px;
      height: 36px;
    }
  }
</style>
