"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowCounterClockwise } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { PaperPlaneTilt } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { Sparkle } from "@phosphor-icons/react/dist/csr/Sparkle";
import { X } from "@phosphor-icons/react/dist/csr/X";
import { SITE_CONTACT } from "@/lib/content/contact";
import s from "./support-chat-widget.module.css";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}

const WELCOME_MESSAGE: ChatMessage = {
  id: "welcome",
  role: "assistant",
  content: "Chào bạn! Mình là **Trợ lý DealHoàn**.",
};

const QUICK_PROMPTS = [
  "Cách mua nhận hoàn tiền?",
  "Bao nhiêu tiền được rút?",
  "Đơn chờ duyệt bao lâu?",
  "Giới thiệu bạn bè nhận gì?",
];

function createMessageId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Safely renders inline markdown (bold, italic, inline code, https links, hotline phone)
 * as pure React nodes without using dangerouslySetInnerHTML.
 */
function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const tokenRe =
    /(\*\*[^*\n]+?\*\*|`[^`\n]+?`|https?:\/\/[^\s)<>]+|(?:www\.)?(?:facebook\.com\/dealhoan|dealhoan\.com(?:\/[^\s)<>.,;!?]*)?)|\*[^*\n]+?\*|0975\s?139\s?624)/gi;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(<strong key={key}>{renderInline(token.slice(2, -2), `${key}-b`)}</strong>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code key={key} className={s.mdCode}>
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    } else if (/^https?:\/\//i.test(token)) {
      const cleanedUrl = token.replace(/[.,;!?]+$/, "");
      const trailing = token.slice(cleanedUrl.length);
      nodes.push(
        <a
          key={key}
          href={cleanedUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={s.mdLink}
        >
          {cleanedUrl.replace(/^https?:\/\/(www\.)?/i, "")}
        </a>
      );
      if (trailing) nodes.push(trailing);
    } else if (/^(?:www\.)?(?:facebook\.com\/dealhoan|dealhoan\.com)/i.test(token)) {
      const cleaned = token.replace(/[.,;!?]+$/, "");
      const trailing = token.slice(cleaned.length);
      const href = `https://${cleaned.replace(/^www\./i, "")}`;
      nodes.push(
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={s.mdLink}
        >
          {cleaned.replace(/^www\./i, "")}
        </a>
      );
      if (trailing) nodes.push(trailing);
    } else if (/^0975\s?139\s?624$/.test(token)) {
      nodes.push(
        <a key={key} href={SITE_CONTACT.hotlineHref} className={`${s.mdLink} ${s.mdPhoneLink}`}>
          {SITE_CONTACT.hotlineDisplay}
        </a>
      );
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function prepareStreamingText(raw: string): string {
  const lines = raw.split(/\r?\n/);
  while (lines.length > 0) {
    const trimmed = lines[lines.length - 1].trim();
    if (!trimmed) {
      lines.pop();
      continue;
    }
    // Hide lone markdown line prefixes (e.g. "-", "1.", "##", ">") until first word arrives
    if (/^(?:#{1,4}|[-•*]|\d+[.)]|>)$/.test(trimmed)) {
      lines.pop();
      continue;
    }
    break;
  }

  if (lines.length === 0) return "";

  let last = lines[lines.length - 1];

  // Smooth incomplete **bold** markers so text renders bold without flashing raw asterisks
  const boldMarkers = last.match(/\*\*/g)?.length ?? 0;
  if (boldMarkers % 2 === 1) {
    if (last.endsWith("**")) {
      last = last.slice(0, -2);
    } else if (last.endsWith("*")) {
      last = `${last}*`;
    } else {
      last = `${last}**`;
    }
  } else if (/(?:^|[\s(])\*{1}$/.test(last)) {
    last = last.slice(0, -1);
  }

  // Smooth incomplete `code` markers
  const codeMarkers = last.match(/`/g)?.length ?? 0;
  if (codeMarkers % 2 === 1) {
    if (last.endsWith("`")) {
      last = last.slice(0, -1);
    } else {
      last = `${last}\``;
    }
  }

  lines[lines.length - 1] = last;
  return lines.join("\n");
}

function renderMessageContent(content: string, showCursor = false): React.ReactNode {
  const rawLines = content.split(/\r?\n/);
  let lastNonEmptyLine = -1;
  for (let i = rawLines.length - 1; i >= 0; i--) {
    if (rawLines[i].trim()) {
      lastNonEmptyLine = i;
      break;
    }
  }
  const cursorNode = showCursor ? (
    <span className={s.streamCursor} aria-hidden="true" />
  ) : null;

  const blocks: React.ReactNode[] = [];
  let listType: "ul" | "ol" | null = null;
  let listItems: React.ReactNode[] = [];

  const flushList = (key: string) => {
    if (!listType || listItems.length === 0) return;
    if (listType === "ul") {
      blocks.push(
        <ul key={key} className={s.mdList}>
          {listItems}
        </ul>
      );
    } else {
      blocks.push(
        <ol key={key} className={s.mdOrdered}>
          {listItems}
        </ol>
      );
    }
    listType = null;
    listItems = [];
  };

  rawLines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`list-end-${index}`);
      return;
    }
    const trailingCursor = index === lastNonEmptyLine ? cursorNode : null;

    if (/^[-*_]{3,}$/.test(line)) {
      flushList(`list-before-hr-${index}`);
      blocks.push(<hr key={`hr-${index}`} className={s.mdHr} />);
      return;
    }

    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      flushList(`list-before-h-${index}`);
      blocks.push(
        <p key={`h-${index}`} className={s.mdHeading}>
          {renderInline(headingMatch[1], `h-${index}`)}
          {trailingCursor}
        </p>
      );
      return;
    }

    const quoteMatch = line.match(/^>\s*(.+)$/);
    if (quoteMatch) {
      flushList(`list-before-q-${index}`);
      blocks.push(
        <div key={`q-${index}`} className={s.mdQuote}>
          {renderInline(quoteMatch[1], `q-${index}`)}
          {trailingCursor}
        </div>
      );
      return;
    }

    const ulMatch = line.match(/^[-•*]\s+(.+)$/);
    if (ulMatch) {
      if (listType !== "ul") {
        flushList(`list-switch-${index}`);
        listType = "ul";
      }
      listItems.push(
        <li key={`li-${index}`}>
          {renderInline(ulMatch[1], `ul-${index}`)}
          {trailingCursor}
        </li>
      );
      return;
    }

    const olMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      if (listType !== "ol") {
        flushList(`list-switch-${index}`);
        listType = "ol";
      }
      listItems.push(
        <li key={`li-${index}`}>
          {renderInline(olMatch[1], `ol-${index}`)}
          {trailingCursor}
        </li>
      );
      return;
    }

    flushList(`list-before-p-${index}`);
    blocks.push(
      <p key={`p-${index}`} className={s.mdP}>
        {renderInline(line, `p-${index}`)}
        {trailingCursor}
      </p>
    );
  });

  flushList("list-final");

  return <div className={s.mdBlock}>{blocks}</div>;
}

interface SmoothStreamState {
  activeId: string | null;
  targetText: string;
  revealedFloat: number;
  revealedInt: number;
  networkDone: boolean;
  lastFrameAt: number;
  rafId: number | null;
  resolveDrain: (() => void) | null;
}

const STREAM_BASE_CHARS_PER_SEC = 52;
const STREAM_MAX_EXTRA_CHARS_PER_SEC = 88;
const STREAM_RAMP_THRESHOLD = 45;
const STREAM_RAMP_FACTOR = 0.32;

function clampRevealIndex(text: string, index: number): number {
  const clamped = Math.min(text.length, Math.max(0, index));
  if (clamped > 0 && clamped < text.length) {
    const code = text.charCodeAt(clamped - 1);
    // Avoid splitting UTF-16 surrogate pairs (e.g. emojis)
    if (code >= 0xd800 && code <= 0xdbff) {
      return Math.min(text.length, clamped + 1);
    }
  }
  return clamped;
}

export default function SupportChatWidget() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement | null>(null);
  const spacerRef = useRef<HTMLDivElement | null>(null);
  const messageRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const messagesRef = useRef<ChatMessage[]>(messages);
  const isStreamingRef = useRef(isStreaming);
  const anchoredUserMsgIdRef = useRef<string | null>(null);
  const pendingScrollToAnchorRef = useRef(false);
  const prevOpenRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);

  const openPanel = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setClosing(false);
    setOpen(true);
  }, []);

  const closePanel = useCallback(() => {
    if (closeTimerRef.current !== null) return;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      setClosing(false);
      setOpen(false);
      return;
    }
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
      setClosing(false);
    }, 260);
  }, []);
  const streamRef = useRef<SmoothStreamState>({
    activeId: null,
    targetText: "",
    revealedFloat: 0,
    revealedInt: 0,
    networkDone: false,
    lastFrameAt: 0,
    rafId: null,
    resolveDrain: null,
  });

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    isStreamingRef.current = isStreaming;
  }, [isStreaming]);

  const stopSmoothReveal = useCallback(() => {
    const st = streamRef.current;
    if (st.rafId !== null) {
      window.cancelAnimationFrame(st.rafId);
      st.rafId = null;
    }
    st.activeId = null;
    st.targetText = "";
    st.revealedFloat = 0;
    st.revealedInt = 0;
    st.networkDone = false;
    st.lastFrameAt = 0;
    const resolver = st.resolveDrain;
    st.resolveDrain = null;
    resolver?.();
  }, []);

  const commitRevealedText = useCallback((id: string, text: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, content: text } : m))
    );
  }, []);

  const scheduleRevealFrame = useCallback(() => {
    const st = streamRef.current;
    if (st.rafId !== null || !st.activeId) return;

    const tick = (now: number) => {
      st.rafId = null;
      const activeId = st.activeId;
      if (!activeId) return;

      const total = st.targetText.length;
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (reducedMotion || (st.networkDone && typeof document !== "undefined" && document.hidden)) {
        if (st.revealedInt < total) {
          st.revealedFloat = total;
          st.revealedInt = total;
          commitRevealedText(activeId, st.targetText);
        }
        if (st.networkDone) {
          const resolver = st.resolveDrain;
          st.resolveDrain = null;
          resolver?.();
        }
        return;
      }

      if (st.revealedInt < total) {
        const dt = st.lastFrameAt === 0 ? 18 : Math.min(48, Math.max(0, now - st.lastFrameAt));
        st.lastFrameAt = now;

        const backlog = total - st.revealedFloat;
        const speed =
          STREAM_BASE_CHARS_PER_SEC +
          Math.min(
            STREAM_MAX_EXTRA_CHARS_PER_SEC,
            Math.max(0, backlog - STREAM_RAMP_THRESHOLD) * STREAM_RAMP_FACTOR
          );

        st.revealedFloat = Math.min(total, st.revealedFloat + (dt * speed) / 1000);
        const nextInt = clampRevealIndex(
          st.targetText,
          Math.max(st.revealedInt + (st.revealedInt === 0 ? 1 : 0), Math.floor(st.revealedFloat))
        );

        if (nextInt > st.revealedInt) {
          st.revealedInt = nextInt;
          commitRevealedText(activeId, st.targetText.slice(0, nextInt));
        }

        if (st.revealedInt < total) {
          st.rafId = window.requestAnimationFrame(tick);
          return;
        }
      } else {
        st.lastFrameAt = 0;
      }

      if (st.networkDone && st.revealedInt >= st.targetText.length) {
        const resolver = st.resolveDrain;
        st.resolveDrain = null;
        resolver?.();
      }
    };

    st.rafId = window.requestAnimationFrame(tick);
  }, [commitRevealedText]);

  const syncAnchorSpacerAndScroll = useCallback((scrollToAnchor: boolean, smooth: boolean) => {
    const listEl = listRef.current;
    const spacerEl = spacerRef.current;
    if (!listEl || !spacerEl) return;

    const anchorId = anchoredUserMsgIdRef.current;
    const userEl = anchorId ? messageRowRefs.current.get(anchorId) : undefined;
    if (!anchorId || !userEl) {
      spacerEl.style.display = "none";
      spacerEl.style.marginTop = "0px";
      spacerEl.style.height = "0px";
      return;
    }

    const cs = window.getComputedStyle(listEl);
    const paddingTop = parseFloat(cs.paddingTop) || 14;
    const paddingBottom = parseFloat(cs.paddingBottom) || 12;
    const rowGap = parseFloat(cs.rowGap) || 10;
    const viewportHeight = listEl.clientHeight;

    const lastContentEl = spacerEl.previousElementSibling as HTMLElement | null;
    const lastContentBottom = lastContentEl
      ? lastContentEl.offsetTop + lastContentEl.offsetHeight
      : userEl.offsetTop + userEl.offsetHeight;
    const turnContentHeight = Math.max(0, lastContentBottom - userEl.offsetTop);

    const deficit = viewportHeight - paddingTop - paddingBottom - turnContentHeight;
    if (deficit > 1) {
      spacerEl.style.display = "block";
      spacerEl.style.marginTop = `-${rowGap}px`;
      spacerEl.style.height = `${Math.ceil(deficit)}px`;
    } else {
      spacerEl.style.display = "none";
      spacerEl.style.marginTop = "0px";
      spacerEl.style.height = "0px";
    }

    if (scrollToAnchor) {
      const targetTop = Math.max(0, userEl.offsetTop - paddingTop);
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      listEl.scrollTo({
        top: targetTop,
        behavior: smooth && !reducedMotion ? "smooth" : "auto",
      });
    }
  }, []);

  useLayoutEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;

    if (!open) {
      if (!isStreamingRef.current) {
        anchoredUserMsgIdRef.current = null;
      }
      return;
    }

    if (pendingScrollToAnchorRef.current) {
      pendingScrollToAnchorRef.current = false;
      syncAnchorSpacerAndScroll(true, !justOpened);
      return;
    }

    if (justOpened) {
      if (anchoredUserMsgIdRef.current) {
        syncAnchorSpacerAndScroll(true, false);
      } else {
        syncAnchorSpacerAndScroll(false, false);
        const listEl = listRef.current;
        if (listEl) {
          listEl.scrollTop = listEl.scrollHeight;
        }
      }
      return;
    }

    if (anchoredUserMsgIdRef.current) {
      // Keep bottom spacer shrinking in lockstep as AI response streams in
      syncAnchorSpacerAndScroll(false, false);
    } else {
      syncAnchorSpacerAndScroll(false, false);
    }
  }, [open, messages, errorText, syncAnchorSpacerAndScroll]);

  // Keep spacer accurate if the chat viewport resizes (e.g. mobile keyboard open/close)
  useEffect(() => {
    if (!open || typeof ResizeObserver === "undefined") return;
    const listEl = listRef.current;
    if (!listEl) return;
    const ro = new ResizeObserver(() => {
      if (anchoredUserMsgIdRef.current) {
        syncAnchorSpacerAndScroll(false, false);
      }
    });
    ro.observe(listEl);
    return () => ro.disconnect();
  }, [open, syncAnchorSpacerAndScroll]);

  useEffect(() => {
    if (open) {
      const id = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(id);
    }
  }, [open]);

  // Flush completed stream immediately if tab becomes hidden so it never stalls
  useEffect(() => {
    const onVisibility = () => {
      const st = streamRef.current;
      if (document.hidden && st.activeId && st.networkDone) {
        if (st.revealedInt < st.targetText.length) {
          st.revealedFloat = st.targetText.length;
          st.revealedInt = st.targetText.length;
          commitRevealedText(st.activeId, st.targetText);
        }
        const resolver = st.resolveDrain;
        st.resolveDrain = null;
        resolver?.();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [commitRevealedText]);

  // Escape key closes chat
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closePanel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, closePanel]);

  // Cleanup active fetch, reveal loop, and close timer on unmount
  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      abortRef.current?.abort();
      stopSmoothReveal();
    };
  }, [stopSmoothReveal]);

  const sendMessage = useCallback(async (rawText: string) => {
    const text = rawText.trim();
    if (!text || isStreamingRef.current) return;

    setErrorText(null);
    setInput("");
    if (inputRef.current) {
      inputRef.current.style.height = "auto";
    }

    const userMsg: ChatMessage = {
      id: createMessageId("u"),
      role: "user",
      content: text,
    };
    const assistantId = createMessageId("a");
    const placeholderAssistant: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
    };

    const historyForApi = [
      ...messagesRef.current
        .filter((m) => m.id !== "welcome" && m.content.trim().length > 0)
        .map((m) => ({ role: m.role, content: m.content })),
      { role: "user" as const, content: text },
    ].slice(-10);

    const hadPriorHistory = messagesRef.current.some((m) => m.role === "user");
    if (hadPriorHistory) {
      anchoredUserMsgIdRef.current = userMsg.id;
      pendingScrollToAnchorRef.current = true;
    } else {
      anchoredUserMsgIdRef.current = null;
      pendingScrollToAnchorRef.current = false;
    }
    setMessages((prev) => [...prev, userMsg, placeholderAssistant]);
    isStreamingRef.current = true;
    setIsStreaming(true);
    setStreamingMessageId(assistantId);

    abortRef.current?.abort();
    stopSmoothReveal();
    const controller = new AbortController();
    abortRef.current = controller;

    streamRef.current.activeId = assistantId;
    let accumulated = "";

    const pushDelta = (piece: string) => {
      if (!piece || streamRef.current.activeId !== assistantId) return;
      accumulated += piece;
      streamRef.current.targetText = accumulated;
      scheduleRevealFrame();
    };

    try {
      const response = await fetch("/api/support/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream, application/json",
        },
        signal: controller.signal,
        body: JSON.stringify({ messages: historyForApi }),
      });

      if (!response.ok) {
        const errJson = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(
          errJson?.error ||
            "Không thể kết nối trợ lý AI lúc này. Bạn vui lòng thử lại sau ít giây nhé."
        );
      }

      const contentType = response.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        const data = (await response.json()) as { answer?: string; delta?: string };
        pushDelta(data.answer || data.delta || "");
      } else if (response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let buffer = "";

        const handleSseLine = (rawLine: string) => {
          const line = rawLine.trim();
          if (!line || !line.startsWith("data:")) return;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") return;
          try {
            const parsed = JSON.parse(payload) as { delta?: string; error?: string };
            if (typeof parsed.delta === "string" && parsed.delta.length > 0) {
              pushDelta(parsed.delta);
            }
          } catch {
            // Ignore malformed SSE lines
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            handleSseLine(line);
          }
        }

        buffer += decoder.decode();
        if (buffer.trim()) {
          handleSseLine(buffer);
        }
      }

      if (!accumulated.trim()) {
        stopSmoothReveal();
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content:
                    "Mình chưa nhận được phản hồi đầy đủ. Bạn thử gửi lại câu hỏi hoặc liên hệ Hotline **0975 139 624** nhé.",
                }
              : m
          )
        );
      } else if (streamRef.current.activeId === assistantId) {
        streamRef.current.networkDone = true;
        if (typeof document !== "undefined" && document.hidden) {
          streamRef.current.revealedFloat = accumulated.length;
          streamRef.current.revealedInt = accumulated.length;
          commitRevealedText(assistantId, accumulated);
        } else if (streamRef.current.revealedInt < streamRef.current.targetText.length) {
          await new Promise<void>((resolve) => {
            streamRef.current.resolveDrain = resolve;
            scheduleRevealFrame();
          });
        }
        // Ensure final committed content matches exact full response
        if (streamRef.current.activeId === assistantId) {
          commitRevealedText(assistantId, accumulated);
        }
      }
    } catch (err) {
      stopSmoothReveal();
      if ((err as { name?: string })?.name === "AbortError") {
        setMessages((prev) =>
          prev.filter((m) => !(m.id === assistantId && !m.content.trim()))
        );
      } else {
        setMessages((prev) =>
          prev.filter((m) => !(m.id === assistantId && !m.content.trim()))
        );
        setErrorText(
          err instanceof Error
            ? err.message
            : "Kết nối bị gián đoạn. Bạn vui lòng thử gửi lại nhé."
        );
      }
    } finally {
      if (streamRef.current.activeId === assistantId) {
        stopSmoothReveal();
      }
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      isStreamingRef.current = false;
      setIsStreaming(false);
      setStreamingMessageId((prev) => (prev === assistantId ? null : prev));
    }
  }, [commitRevealedText, scheduleRevealFrame, stopSmoothReveal]);

  // Allow any page/button to open the AI chat widget via custom window event
  useEffect(() => {
    const onOpenEvent = (event: Event) => {
      openPanel();
      const detail = (event as CustomEvent<{ prompt?: string }>).detail;
      if (detail?.prompt && typeof detail.prompt === "string") {
        void sendMessage(detail.prompt);
      }
    };
    window.addEventListener("dealhoan:open-support-chat", onOpenEvent);
    return () => {
      window.removeEventListener("dealhoan:open-support-chat", onOpenEvent);
    };
  }, [openPanel, sendMessage]);

  const handleReset = () => {
    abortRef.current?.abort();
    stopSmoothReveal();
    isStreamingRef.current = false;
    setIsStreaming(false);
    setStreamingMessageId(null);
    setErrorText(null);
    anchoredUserMsgIdRef.current = null;
    pendingScrollToAnchorRef.current = false;
    setMessages([WELCOME_MESSAGE]);
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
    inputRef.current?.focus();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    const el = e.target;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 88)}px`;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  // Hide on admin routes and dedicated /tro-ly-ai page
  if (!pathname || pathname.startsWith("/admin") || pathname.startsWith("/tro-ly-ai")) {
    return null;
  }

  const hasUserMessages = messages.some((m) => m.role === "user");

  return (
    <div className={`support-chat-root ${s.root}`}>
      {open && (
        <>
          <div
            className={`${s.backdrop} ${closing ? s.backdropClosing : ""}`}
            aria-hidden="true"
            onClick={closePanel}
          />
          <section
            className={`${s.panel} ${closing ? s.panelClosing : ""}`}
            role="dialog"
            aria-label="Trợ lý DealHoàn"
            aria-modal="false"
          >
            <header className={s.header}>
              <div className={s.headerLeft}>
                <span className={s.avatarBadge} aria-hidden="true">
                  <Sparkle size={18} weight="fill" />
                </span>
                <div className={s.headerMeta}>
                  <span className={s.headerTitle}>Trợ lý DealHoàn</span>
                  <span className={s.headerSub}>
                    <span className={s.statusDot} aria-hidden="true" />
                    Hỗ trợ 24/7
                  </span>
                </div>
              </div>
              <div className={s.headerActions}>
                {hasUserMessages && (
                  <button
                    type="button"
                    className={s.iconBtn}
                    onClick={handleReset}
                    aria-label="Bắt đầu cuộc trò chuyện mới"
                    title="Cuộc trò chuyện mới"
                  >
                    <ArrowCounterClockwise size={17} weight="bold" />
                  </button>
                )}
                <button
                  type="button"
                  className={s.iconBtn}
                  onClick={closePanel}
                  aria-label="Đóng cửa sổ chat"
                  title="Đóng"
                >
                  <X size={18} weight="bold" />
                </button>
              </div>
            </header>

            <div
              className={s.messages}
              ref={listRef}
              aria-live="polite"
            >
              {messages.map((msg) => {
                const isActivelyStreaming =
                  msg.role === "assistant" && msg.id === streamingMessageId && isStreaming;
                const displayContent = isActivelyStreaming
                  ? prepareStreamingText(msg.content)
                  : msg.content;
                const isEmptyStreaming =
                  isActivelyStreaming && !displayContent.trim();
                return (
                  <div
                    key={msg.id}
                    data-msg-id={msg.id}
                    ref={(node) => {
                      if (node) {
                        messageRowRefs.current.set(msg.id, node);
                      } else {
                        messageRowRefs.current.delete(msg.id);
                      }
                    }}
                    className={`${s.row} ${
                      msg.role === "user" ? s.rowUser : s.rowAssistant
                    }`}
                  >
                    <div
                      className={`${s.bubble} ${
                        msg.role === "user" ? s.bubbleUser : s.bubbleAssistant
                      }`}
                    >
                      {isEmptyStreaming ? (
                        <div className={s.typingDots} aria-label="Đang trả lời">
                          <span />
                          <span />
                          <span />
                        </div>
                      ) : msg.role === "user" ? (
                        msg.content
                      ) : (
                        renderMessageContent(displayContent, isActivelyStreaming)
                      )}
                    </div>
                  </div>
                );
              })}

              {!hasUserMessages && (
                <div className={s.chipsWrap} aria-label="Câu hỏi gợi ý">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className={s.chip}
                      disabled={isStreaming}
                      onClick={() => void sendMessage(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}

              {errorText && (
                <div className={s.errorBox} role="alert">
                  {errorText}
                </div>
              )}

              <div ref={spacerRef} className={s.scrollSpacer} aria-hidden="true" />
            </div>

            <div className={s.footer}>
              <form className={s.composer} onSubmit={handleSubmit}>
                <textarea
                  ref={inputRef}
                  className={s.textarea}
                  rows={1}
                  maxLength={1000}
                  value={input}
                  onChange={handleInputChange}
                  onKeyDown={handleKeyDown}
                  placeholder="Nhập câu hỏi về hoàn tiền, rút tiền..."
                  aria-label="Nhập câu hỏi cho trợ lý AI"
                  disabled={isStreaming}
                />
                <button
                  type="submit"
                  className={s.sendBtn}
                  disabled={isStreaming || !input.trim()}
                  aria-label="Gửi tin nhắn"
                  title="Gửi"
                >
                  <PaperPlaneTilt size={17} weight="fill" />
                </button>
              </form>
            </div>
          </section>
        </>
      )}

      <button
        type="button"
        className={`${s.launcher} ${open && !closing ? `${s.launcherOpen} ${s.launcherHiddenMobile}` : ""}`}
        onClick={() => (open && !closing ? closePanel() : openPanel())}
        aria-expanded={open && !closing}
        aria-label={open && !closing ? "Đóng Trợ lý DealHoàn" : "Mở Trợ lý DealHoàn"}
        title={open && !closing ? "Đóng Trợ lý DealHoàn" : "Trợ lý DealHoàn"}
      >
        {open && !closing ? (
          <X size={20} weight="bold" aria-hidden="true" />
        ) : (
          <>
            <span className={s.launcherSonar} aria-hidden="true" />
            <span className={s.launcherOrbClip} aria-hidden="true">
              <span className={s.launcherShimmer} />
            </span>
            <span className={s.launcherIconWrap} aria-hidden="true">
              <Sparkle size={22} weight="fill" />
            </span>
            <span className={s.launcherAiBadge} aria-hidden="true">
              AI
            </span>
          </>
        )}
      </button>
    </div>
  );
}
