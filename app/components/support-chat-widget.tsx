"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ChatCircleDots } from "@phosphor-icons/react/dist/csr/ChatCircleDots";
import { PaperPlaneTilt } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { Sparkle } from "@phosphor-icons/react/dist/csr/Sparkle";
import { ArrowCounterClockwise } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { X } from "@phosphor-icons/react/dist/csr/X";
import { PhoneCall } from "@phosphor-icons/react/dist/csr/PhoneCall";
import { FacebookLogo } from "@phosphor-icons/react/dist/csr/FacebookLogo";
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
  content:
    "Chào bạn! Mình là **Trợ lý AI DealHoàn**.\nMình có thể giải đáp cách mua nhận hoàn tiền, điều kiện rút tiền (từ **10.000đ**), trạng thái đơn hàng hoặc chương trình giới thiệu bạn bè. Bạn cần hỏi gì cứ nhắn nhé!",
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

function renderMessageContent(content: string): React.ReactNode {
  const lines = content.split(/\r?\n/);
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

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`list-end-${index}`);
      return;
    }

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
        <li key={`li-${index}`}>{renderInline(ulMatch[1], `ul-${index}`)}</li>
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
        <li key={`li-${index}`}>{renderInline(olMatch[1], `ol-${index}`)}</li>
      );
      return;
    }

    flushList(`list-before-p-${index}`);
    blocks.push(
      <p key={`p-${index}`} className={s.mdP}>
        {renderInline(line, `p-${index}`)}
      </p>
    );
  });

  flushList("list-final");

  return <div className={s.mdBlock}>{blocks}</div>;
}

export default function SupportChatWidget() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const messagesRef = useRef<ChatMessage[]>(messages);
  const isStreamingRef = useRef(isStreaming);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    isStreamingRef.current = isStreaming;
  }, [isStreaming]);

  const scrollToBottom = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  useEffect(() => {
    if (open) {
      scrollToBottom();
    }
  }, [open, messages, isStreaming, scrollToBottom]);

  useEffect(() => {
    if (open) {
      const id = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(id);
    }
  }, [open]);

  // Escape key closes chat
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  // Cleanup active fetch on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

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

    setMessages((prev) => [...prev, userMsg, placeholderAssistant]);
    isStreamingRef.current = true;
    setIsStreaming(true);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    let accumulated = "";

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
        accumulated = data.answer || data.delta || "";
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: accumulated } : m))
        );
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
              accumulated += parsed.delta;
              const snapshot = accumulated;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, content: snapshot } : m
                )
              );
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
      }
    } catch (err) {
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
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      isStreamingRef.current = false;
      setIsStreaming(false);
    }
  }, []);

  // Allow any page/button to open the AI chat widget via custom window event
  useEffect(() => {
    const onOpenEvent = (event: Event) => {
      setOpen(true);
      const detail = (event as CustomEvent<{ prompt?: string }>).detail;
      if (detail?.prompt && typeof detail.prompt === "string") {
        void sendMessage(detail.prompt);
      }
    };
    window.addEventListener("dealhoan:open-support-chat", onOpenEvent);
    return () => {
      window.removeEventListener("dealhoan:open-support-chat", onOpenEvent);
    };
  }, [sendMessage]);

  const handleReset = () => {
    abortRef.current?.abort();
    isStreamingRef.current = false;
    setIsStreaming(false);
    setErrorText(null);
    setMessages([WELCOME_MESSAGE]);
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

  // Hide on admin routes
  if (pathname?.startsWith("/admin")) {
    return null;
  }

  const hasUserMessages = messages.some((m) => m.role === "user");

  return (
    <div className={`support-chat-root ${s.root}`}>
      {open && (
        <>
          <div
            className={s.backdrop}
            aria-hidden="true"
            onClick={() => setOpen(false)}
          />
          <section
            className={s.panel}
            role="dialog"
            aria-label="Trợ lý AI DealHoàn"
            aria-modal="false"
          >
            <header className={s.header}>
              <div className={s.headerLeft}>
                <span className={s.avatarBadge} aria-hidden="true">
                  <Sparkle size={18} weight="fill" />
                </span>
                <div className={s.headerMeta}>
                  <span className={s.headerTitle}>Trợ lý AI DealHoàn</span>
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
                  onClick={() => setOpen(false)}
                  aria-label="Đóng cửa sổ chat"
                  title="Đóng"
                >
                  <X size={18} weight="bold" />
                </button>
              </div>
            </header>

            <div className={s.messages} ref={listRef} aria-live="polite">
              {messages.map((msg) => {
                const isEmptyStreaming =
                  msg.role === "assistant" && !msg.content.trim() && isStreaming;
                return (
                  <div
                    key={msg.id}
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
                        renderMessageContent(msg.content)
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
              <div className={s.contactBar}>
                <span>Cần hỗ trợ trực tiếp?</span>
                <div className={s.contactLinks}>
                  <a href={SITE_CONTACT.hotlineHref} className={s.contactLink}>
                    <PhoneCall size={13} weight="bold" aria-hidden="true" />
                    {SITE_CONTACT.hotlineDisplay}
                  </a>
                  <a
                    href={SITE_CONTACT.facebookUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={s.contactLink}
                  >
                    <FacebookLogo size={13} weight="fill" aria-hidden="true" />
                    Fanpage
                  </a>
                </div>
              </div>
            </div>
          </section>
        </>
      )}

      <button
        type="button"
        className={`${s.launcher} ${open ? `${s.launcherOpen} ${s.launcherHiddenMobile}` : ""}`}
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={open ? "Đóng trợ lý AI DealHoàn" : "Mở trợ lý AI DealHoàn"}
        title={open ? "Đóng trợ lý AI" : "Hỏi trợ lý AI DealHoàn"}
      >
        {open ? (
          <X size={20} weight="bold" aria-hidden="true" />
        ) : (
          <>
            <span className={s.launcherIconWrap} aria-hidden="true">
              <ChatCircleDots size={22} weight="fill" />
              <span className={s.launcherPulse} />
            </span>
            <span className={s.launcherLabel}>Hỏi AI</span>
          </>
        )}
      </button>
    </div>
  );
}
