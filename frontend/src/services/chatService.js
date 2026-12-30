import socketService from './socketService';
import { apiService } from '../config/api.js';

const getUserIdFromToken = () => {
  const token = localStorage.getItem('token');
  if (!token) return null;
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    return payload.id || null;
  } catch {
    return null;
  }
};

class ChatService {
  constructor() {
    this.conversations = new Map();
    this.messageListeners = new Map();
    this.eventListeners = new Map();
  }

  getAuthToken() {
    return localStorage.getItem('token') || null;
  }

  getCurrentUserId() {
    return getUserIdFromToken();
  }

  async createConversation(providerId, serviceId) {
    const response = await apiService.chat.createOrGetConversation(providerId, serviceId);
    const conversation = response.data?.data?.conversation;
    if (conversation?._id) {
      this.conversations.set(conversation._id, conversation);
    }
    return conversation;
  }

  async getConversationHistory(conversationId, page = 1, limit = 50) {
    const response = await apiService.chat.getMessages(conversationId, { page, limit });
    return response.data?.data || { messages: [], pagination: { page, limit, hasMore: false } };
  }

  async sendMessage(conversationId, content, messageType = 'text') {
    return socketService.sendMessage({
      conversationId,
      content,
      messageType,
    });
  }

  joinConversation(conversationId) {
    socketService.joinConversation(conversationId);
    if (!this.messageListeners.has(conversationId)) {
      this.setupMessageListeners(conversationId);
    }
  }

  leaveConversation(conversationId) {
    socketService.leaveConversation(conversationId);
    this.removeMessageListeners(conversationId);
  }

  setupMessageListeners(conversationId) {
    const listeners = {
      onNewMessage: (payload) => {
        const message = payload?.message || payload;
        const msgConversationId = payload?.conversationId || message?.conversationId || conversationId;
        if (msgConversationId === conversationId && message) {
          this.handleNewMessage(conversationId, message);
        }
      },

      onMessageDelivered: (payload) => {
        if (payload?.messageId) {
          this.notifyListeners('messageStatusUpdate', {
            conversationId,
            update: { messageId: payload.messageId, status: 'delivered' }
          });
        }
      },

      onMessagesRead: (payload) => {
        if (payload?.conversationId !== conversationId) return;
        const ids = Array.isArray(payload.messageIds) ? payload.messageIds : [];
        for (const messageId of ids) {
          this.notifyListeners('messageStatusUpdate', {
            conversationId,
            update: { messageId, status: 'read' }
          });
        }
      },

      onUserTyping: (data) => {
        if (data?.conversationId === conversationId) {
          this.notifyListeners('typing', data);
        }
      },

      onUserPresence: (data) => {
        if (data?.userId) {
          this.notifyListeners('userStatusUpdate', { conversationId, ...data });
        }
      }
    };

    socketService.on('new_message', listeners.onNewMessage);
    socketService.on('message_delivered', listeners.onMessageDelivered);
    socketService.on('messages_read', listeners.onMessagesRead);
    socketService.on('user_typing', listeners.onUserTyping);
    socketService.on('user_online', listeners.onUserPresence);
    socketService.on('user_offline', listeners.onUserPresence);

    this.messageListeners.set(conversationId, listeners);
  }

  removeMessageListeners(conversationId) {
    const listeners = this.messageListeners.get(conversationId);
    if (!listeners) return;
    socketService.off('new_message', listeners.onNewMessage);
    socketService.off('message_delivered', listeners.onMessageDelivered);
    socketService.off('messages_read', listeners.onMessagesRead);
    socketService.off('user_typing', listeners.onUserTyping);
    socketService.off('user_online', listeners.onUserPresence);
    socketService.off('user_offline', listeners.onUserPresence);
    this.messageListeners.delete(conversationId);
  }

  handleNewMessage(conversationId, message) {
    const conversation = this.conversations.get(conversationId);
    if (conversation) {
      conversation.messages = conversation.messages || [];
      conversation.messages.push(message);
      conversation.lastMessage = message;
    }
    this.notifyListeners('newMessage', { conversationId, message });
  }

  sendTyping(conversationId, isTyping) {
    socketService.sendTyping(conversationId, isTyping);
  }

  async markMessagesAsRead(conversationId, messageIds) {
    const response = await apiService.chat.markAsRead(conversationId, messageIds);
    return response.data;
  }

  addEventListener(event, callback) {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, []);
    }
    this.eventListeners.get(event).push(callback);
  }

  removeEventListener(event, callback) {
    const callbacks = this.eventListeners.get(event);
    if (!callbacks) return;
    const index = callbacks.indexOf(callback);
    if (index > -1) {
      callbacks.splice(index, 1);
    }
  }

  notifyListeners(event, data) {
    const callbacks = this.eventListeners.get(event);
    if (!callbacks) return;
    callbacks.forEach(callback => {
      try {
        callback(data);
      } catch (error) {
        console.error('Error in event listener:', error);
      }
    });
  }

  getConversation(conversationId) {
    return this.conversations.get(conversationId);
  }

  setConversation(conversationId, conversation) {
    this.conversations.set(conversationId, conversation);
  }

  cleanup() {
    for (const conversationId of this.messageListeners.keys()) {
      this.removeMessageListeners(conversationId);
    }
    this.conversations.clear();
    this.eventListeners.clear();
  }
}

const chatService = new ChatService();

export default chatService;