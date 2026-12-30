import { useState, useEffect, useCallback, useRef } from 'react';
import chatService from '../services/chatService';
import { useSocket } from './useSocket';

const getSenderId = (message) => message?.senderId?._id || message?.senderId;

export const useChat = (providerId, serviceId = null, enabled = true) => {
  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [isTyping, setIsTyping] = useState(false);
  const [typingUsers, setTypingUsers] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState(new Set());

  const { isConnected, connectionError, reconnectAttempts } = useSocket(enabled);
  const typingTimeoutRef = useRef(null);
  const currentUserId = chatService.getCurrentUserId();

  const initializeConversation = useCallback(async () => {
    if (!enabled || !providerId || !serviceId || !isConnected) return;

    setIsLoading(true);
    setError(null);

    try {
      const conv = await chatService.createConversation(providerId, serviceId);
      if (!conv?._id) {
        throw new Error('Could not initialize conversation');
      }
      setConversation(conv);
      chatService.joinConversation(conv._id);

      const historyData = await chatService.getConversationHistory(conv._id);
      setMessages(historyData.messages || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  }, [enabled, providerId, serviceId, isConnected]);

  const sendMessage = useCallback(async (content, messageType = 'text') => {
    if (!conversation?._id || !content.trim()) return null;

    try {
      setError(null);
      const message = await chatService.sendMessage(
        conversation._id,
        content.trim(),
        messageType
      );

      if (message) {
        setMessages((prev) => {
          if (prev.some((m) => m._id === message._id)) return prev;
          return [...prev, message];
        });
      }

      return message;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  }, [conversation]);

  const sendTyping = useCallback((isTypingNow) => {
    if (!conversation?._id) return;

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }

    if (isTypingNow) {
      chatService.sendTyping(conversation._id, true);
      setIsTyping(true);
      typingTimeoutRef.current = setTimeout(() => {
        chatService.sendTyping(conversation._id, false);
        setIsTyping(false);
      }, 3000);
    } else {
      chatService.sendTyping(conversation._id, false);
      setIsTyping(false);
    }
  }, [conversation]);

  const markAsRead = useCallback(async (messageIds) => {
    if (!conversation?._id || !messageIds.length) return;

    try {
      await chatService.markMessagesAsRead(conversation._id, messageIds);
      setMessages((prev) =>
        prev.map((msg) => (messageIds.includes(msg._id) ? { ...msg, status: 'read' } : msg))
      );
    } catch (err) {
      console.error('Failed to mark messages as read:', err);
    }
  }, [conversation]);

  useEffect(() => {
    if (!conversation?._id) return;

    const handleNewMessage = ({ conversationId, message }) => {
      if (conversationId !== conversation._id || !message) return;
      setMessages((prev) => {
        if (prev.some((m) => m._id === message._id)) return prev;
        return [...prev, message];
      });
    };

    const handleMessageStatusUpdate = ({ conversationId, update }) => {
      if (conversationId !== conversation._id) return;
      setMessages((prev) =>
        prev.map((msg) => (msg._id === update.messageId ? { ...msg, status: update.status } : msg))
      );
    };

    const handleTyping = ({ conversationId, userId, userName, isTyping: userIsTyping }) => {
      if (conversationId !== conversation._id) return;
      setTypingUsers((prev) => {
        const filtered = prev.filter((user) => user.userId !== userId);
        return userIsTyping ? [...filtered, { userId, userName }] : filtered;
      });
    };

    const handleUserStatusUpdate = ({ conversationId, userId, isOnline }) => {
      if (conversationId !== conversation._id) return;
      setOnlineUsers((prev) => {
        const next = new Set(prev);
        if (isOnline) {
          next.add(userId);
        } else {
          next.delete(userId);
        }
        return next;
      });
    };

    chatService.addEventListener('newMessage', handleNewMessage);
    chatService.addEventListener('messageStatusUpdate', handleMessageStatusUpdate);
    chatService.addEventListener('typing', handleTyping);
    chatService.addEventListener('userStatusUpdate', handleUserStatusUpdate);

    return () => {
      chatService.removeEventListener('newMessage', handleNewMessage);
      chatService.removeEventListener('messageStatusUpdate', handleMessageStatusUpdate);
      chatService.removeEventListener('typing', handleTyping);
      chatService.removeEventListener('userStatusUpdate', handleUserStatusUpdate);
    };
  }, [conversation]);

  useEffect(() => {
    if (enabled && isConnected && providerId && serviceId) {
      initializeConversation();
    }
  }, [enabled, isConnected, providerId, serviceId, initializeConversation]);

  useEffect(() => {
    return () => {
      if (conversation?._id) {
        chatService.leaveConversation(conversation._id);
      }
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
    };
  }, [conversation]);

  return {
    conversation,
    messages,
    isLoading,
    error,
    isTyping,
    typingUsers,
    onlineUsers,
    isConnected,
    connectionError,
    reconnectAttempts,
    currentUserId,

    sendMessage,
    sendTyping,
    markAsRead,
    initializeConversation,

    isProviderOnline: onlineUsers.has(providerId),
    hasUnreadMessages: messages.some(
      (msg) => getSenderId(msg) !== currentUserId && msg.status !== 'read'
    )
  };
};

export default useChat;