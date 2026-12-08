import React from 'react';
import { MessageSquare, Plus, Trash2, X } from 'lucide-react';

function formatTimestamp(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('en-IN', {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export default function AiChatSidebar({
  conversations = [],
  activeConversationId,
  loading = false,
  isOpen = false,
  onClose,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
}) {
  return (
    <>
      {isOpen && (
        <div
          className="ai-drawer-backdrop"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        className={`ai-sidebar ${isOpen ? 'ai-sidebar-open' : ''}`}
        aria-label="Conversation history"
      >
        <div className="ai-sidebar-header">
          <button
            type="button"
            className="btn btn-primary btn-sm ai-new-chat-btn"
            onClick={() => {
              onNewChat();
              if (onClose) onClose();
            }}
          >
            <Plus size={16} aria-hidden="true" />
            <span>New Chat</span>
          </button>
          <button
            type="button"
            className="ai-drawer-close"
            onClick={onClose}
            aria-label="Close conversation sidebar"
          >
            <X size={18} />
          </button>
        </div>

        <div className="ai-sidebar-list">
          {loading ? (
            <div className="ai-sidebar-empty">Loading chats...</div>
          ) : conversations.length === 0 ? (
            <div className="ai-sidebar-empty">
              No previous chats yet. Start a conversation to get care navigation guidance.
            </div>
          ) : (
            conversations.map((conv) => {
              const isActive = String(conv._id) === String(activeConversationId);
              return (
                <div
                  key={conv._id}
                  className={`ai-conv-item ${isActive ? 'ai-conv-item-active' : ''}`}
                >
                  <button
                    type="button"
                    className="ai-conv-select"
                    onClick={() => {
                      onSelectConversation(conv._id);
                      if (onClose) onClose();
                    }}
                  >
                    <MessageSquare size={15} className="ai-conv-icon" aria-hidden="true" />
                    <div className="ai-conv-meta">
                      <span className="ai-conv-title">{conv.title || 'Health Navigation Chat'}</span>
                      <span className="ai-conv-date">{formatTimestamp(conv.updatedAt)}</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="ai-conv-delete"
                    onClick={() => onDeleteConversation(conv._id)}
                    aria-label={`Delete ${conv.title || 'conversation'}`}
                    title="Delete conversation"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </>
  );
}
