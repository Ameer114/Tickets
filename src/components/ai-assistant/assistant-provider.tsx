"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  approveAiAction,
  cancelAiAction,
  createAiConversation,
  deleteAiConversation,
  getAiConversation,
  listAiConversations,
  streamAiChat,
  type AiApprovalRecord,
  type AiConversationSummary,
  type AiMessageRecord,
  type AiToolCard,
} from "@/lib/api/ai.api";

type AssistantContextValue = {
  isOpen: boolean;
  openAssistant: () => void;
  closeAssistant: () => void;
  toggleAssistant: () => void;
  conversations: AiConversationSummary[];
  activeConversationId: string | null;
  activeTitle: string;
  messages: AiMessageRecord[];
  approvals: AiApprovalRecord[];
  loadingConversations: boolean;
  loadingMessages: boolean;
  streaming: boolean;
  streamBuffer: string;
  streamCards: AiToolCard[];
  statusText: string | null;
  toolStatuses: Array<{ toolName: string; status: "running" | "done" }>;
  approvalBusy: boolean;
  error: string | null;
  selectConversation: (id: string) => Promise<void>;
  startNewConversation: () => void;
  removeConversation: (id: string) => Promise<void>;
  sendMessage: (text: string) => Promise<void>;
  retryLastMessage: () => Promise<void>;
  stopStreaming: () => void;
  confirmApproval: (approvalId: string) => Promise<void>;
  cancelApproval: (approvalId: string) => Promise<void>;
};

const AssistantContext = createContext<AssistantContextValue | null>(null);

export function AssistantProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [conversations, setConversations] = useState<AiConversationSummary[]>(
    []
  );
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(null);
  const [messages, setMessages] = useState<AiMessageRecord[]>([]);
  const [approvals, setApprovals] = useState<AiApprovalRecord[]>([]);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [streamBuffer, setStreamBuffer] = useState("");
  const [streamCards, setStreamCards] = useState<AiToolCard[]>([]);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [toolStatuses, setToolStatuses] = useState<
    Array<{ toolName: string; status: "running" | "done" }>
  >([]);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const refreshConversations = useCallback(async () => {
    setLoadingConversations(true);
    try {
      const res = await listAiConversations();
      setConversations(res.conversations);
    } catch {
      // Silently ignore background list failure until user interacts
    } finally {
      setLoadingConversations(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    listAiConversations()
      .then((res) => {
        if (!cancelled) {
          setConversations(res.conversations);
        }
      })
      .catch(() => {
        // Ignore fetch errors when opening
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const selectConversation = useCallback(async (id: string) => {
    setError(null);
    setActiveConversationId(id);
    setLoadingMessages(true);
    try {
      const res = await getAiConversation(id);
      setMessages(res.conversation.messages);
      setApprovals(res.conversation.approvals);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load conversation."
      );
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  const startNewConversation = useCallback(() => {
    abortRef.current?.abort();
    setError(null);
    setActiveConversationId(null);
    setMessages([]);
    setApprovals([]);
    setStreamBuffer("");
    setStreamCards([]);
    setToolStatuses([]);
    setStatusText(null);
  }, []);

  const removeConversation = useCallback(
    async (id: string) => {
      try {
        await deleteAiConversation(id);
        setConversations((prev) => prev.filter((c) => c.id !== id));
        if (activeConversationId === id) {
          startNewConversation();
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to delete conversation."
        );
      }
    },
    [activeConversationId, startNewConversation]
  );

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setStatusText(null);
  }, []);

  const sendMessage = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean || streaming) return;

      setError(null);
      setStreaming(true);
      setStreamBuffer("");
      setStreamCards([]);
      setToolStatuses([]);
      setStatusText("Connecting...");

      let targetConvoId = activeConversationId;
      if (!targetConvoId) {
        try {
          const created = await createAiConversation();
          targetConvoId = created.conversation.id;
          setActiveConversationId(targetConvoId);
        } catch (err) {
          setStreaming(false);
          setStatusText(null);
          setError(
            err instanceof Error
              ? err.message
              : "Failed to initialize conversation."
          );
          return;
        }
      }

      const optimisticUserMsg: AiMessageRecord = {
        id: `local-${Date.now()}`,
        conversationId: targetConvoId,
        role: "USER",
        content: clean,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUserMsg]);

      const controller = new AbortController();
      abortRef.current = controller;

      let resolvedConvoId = targetConvoId;
      let pendingApprovalFromStream: AiApprovalRecord | undefined;

      try {
        await streamAiChat({
          conversationId: targetConvoId,
          message: clean,
          signal: controller.signal,
          onEvent: (ev) => {
            switch (ev.type) {
              case "meta":
                resolvedConvoId = ev.conversationId;
                setActiveConversationId(ev.conversationId);
                break;
              case "status":
                setStatusText(ev.text);
                break;
              case "tool_status":
                setToolStatuses((prev) => {
                  const next = prev.filter((t) => t.toolName !== ev.toolName);
                  return [...next, { toolName: ev.toolName, status: ev.status }];
                });
                setStatusText(`Running ${ev.toolName.replaceAll("_", " ")}...`);
                break;
              case "token":
                setStatusText(null);
                setStreamBuffer((prev) => prev + ev.text);
                break;
              case "cards":
                setStreamCards(ev.cards);
                setToolStatuses((prev) =>
                  prev.map((t) => ({ ...t, status: "done" }))
                );
                break;
              case "approval":
                pendingApprovalFromStream = ev.approval;
                setApprovals((prev) => [ev.approval, ...prev]);
                break;
              case "done": {
                const assistantMsg: AiMessageRecord = {
                  id: ev.messageId,
                  conversationId: resolvedConvoId,
                  role: "ASSISTANT",
                  content: ev.content,
                  structuredData: {
                    cards: ev.cards,
                    ...(pendingApprovalFromStream
                      ? { pendingApproval: pendingApprovalFromStream }
                      : {}),
                  },
                  createdAt: new Date().toISOString(),
                };
                setMessages((prev) => [...prev, assistantMsg]);
                setStreamBuffer("");
                setStreamCards([]);
                setToolStatuses([]);
                setStatusText(null);
                break;
              }
              case "error":
                setError(ev.message);
                break;
            }
          },
        });

        await refreshConversations();
      } catch (err) {
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          setError(
            err instanceof Error ? err.message : "Failed to get AI response."
          );
        }
      } finally {
        abortRef.current = null;
        setStreaming(false);
        setStatusText(null);
      }
    },
    [activeConversationId, refreshConversations, streaming]
  );

  const retryLastMessage = useCallback(async () => {
    const lastUser = [...messages].reverse().find((m) => m.role === "USER");
    if (!lastUser) return;
    await sendMessage(lastUser.content);
  }, [messages, sendMessage]);

  const confirmApproval = useCallback(
    async (approvalId: string) => {
      if (approvalBusy) return;
      setError(null);
      setApprovalBusy(true);
      try {
        const res = await approveAiAction(
          approvalId,
          activeConversationId ?? undefined
        );
        if (activeConversationId) {
          const detail = await getAiConversation(activeConversationId);
          setMessages(detail.conversation.messages);
          setApprovals(detail.conversation.approvals);
        }
        if (!res.ok && res.message) {
          setError(res.message);
        }
        await refreshConversations();
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to confirm action."
        );
      } finally {
        setApprovalBusy(false);
      }
    },
    [activeConversationId, approvalBusy, refreshConversations]
  );

  const cancelApproval = useCallback(
    async (approvalId: string) => {
      if (approvalBusy) return;
      setError(null);
      setApprovalBusy(true);
      try {
        await cancelAiAction(approvalId, activeConversationId ?? undefined);
        if (activeConversationId) {
          const detail = await getAiConversation(activeConversationId);
          setMessages(detail.conversation.messages);
          setApprovals(detail.conversation.approvals);
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to cancel action."
        );
      } finally {
        setApprovalBusy(false);
      }
    },
    [activeConversationId, approvalBusy]
  );

  const activeTitle =
    conversations.find((c) => c.id === activeConversationId)?.title ??
    "New Conversation";

  return (
    <AssistantContext.Provider
      value={{
        isOpen,
        openAssistant: () => setIsOpen(true),
        closeAssistant: () => setIsOpen(false),
        toggleAssistant: () => setIsOpen((prev) => !prev),
        conversations,
        activeConversationId,
        activeTitle,
        messages,
        approvals,
        loadingConversations,
        loadingMessages,
        streaming,
        streamBuffer,
        streamCards,
        statusText,
        toolStatuses,
        approvalBusy,
        error,
        selectConversation,
        startNewConversation,
        removeConversation,
        sendMessage,
        retryLastMessage,
        stopStreaming,
        confirmApproval,
        cancelApproval,
      }}
    >
      {children}
    </AssistantContext.Provider>
  );
}

export function useAssistant() {
  const ctx = useContext(AssistantContext);
  if (!ctx) {
    throw new Error("useAssistant must be used inside AssistantProvider");
  }
  return ctx;
}
