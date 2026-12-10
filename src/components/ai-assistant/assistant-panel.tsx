"use client";

import React, { useState } from "react";
import { useAssistant } from "./assistant-provider";
import { ChatWindow } from "./chat-window";
import { ConversationSidebar } from "./conversation-sidebar";

export function AssistantPanel() {
  const {
    isOpen,
    closeAssistant,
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
  } = useAssistant();

  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-end bg-black/30 p-0 backdrop-blur-[1px] sm:p-4"
      onClick={closeAssistant}
    >
      <div
        className="flex h-full w-full overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl sm:h-[min(680px,88vh)] sm:w-[min(860px,94vw)] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <ConversationSidebar
          conversations={conversations}
          activeId={activeConversationId}
          loading={loadingConversations}
          openMobile={mobileHistoryOpen}
          onCloseMobile={() => setMobileHistoryOpen(false)}
          onSelect={(id) => {
            void selectConversation(id);
          }}
          onNew={startNewConversation}
          onDelete={(id) => {
            void removeConversation(id);
          }}
        />
        <ChatWindow
          title={activeTitle}
          messages={messages}
          approvals={approvals}
          streaming={streaming}
          streamBuffer={streamBuffer}
          streamCards={streamCards}
          statusText={statusText}
          toolStatuses={toolStatuses}
          loadingMessages={loadingMessages}
          approvalBusy={approvalBusy}
          error={error}
          onOpenHistory={() => setMobileHistoryOpen(true)}
          onClosePanel={closeAssistant}
          onSend={(text) => {
            void sendMessage(text);
          }}
          onStop={stopStreaming}
          onRetryLast={() => {
            void retryLastMessage();
          }}
          onConfirmApproval={(id) => {
            void confirmApproval(id);
          }}
          onCancelApproval={(id) => {
            void cancelApproval(id);
          }}
        />
      </div>
    </div>
  );
}
