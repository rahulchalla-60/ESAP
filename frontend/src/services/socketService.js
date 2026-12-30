import { io } from 'socket.io-client';
import { API_BASE_URL } from '../config/api.js';

class SocketService {
  constructor() {
    this.socket = null;
    this.isConnected = false;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.listeners = new Map();
    this.connectPromise = null;
  }

  // Initialize socket connection (reuses single connection and reads token from localStorage by default)
  connect(token = null) {
    if (this.socket?.connected) {
      return Promise.resolve();
    }

    if (this.connectPromise) {
      return this.connectPromise;
    }

    const authToken = token || localStorage.getItem('token');
    if (!authToken) {
      return Promise.reject(new Error('No authentication token available'));
    }

    this.connectPromise = new Promise((resolve, reject) => {
      let settled = false;
      const settle = (fn, value) => {
        if (settled) return;
        settled = true;
        this.connectPromise = null;
        fn(value);
      };

      const socket = io(API_BASE_URL, {
        auth: { token: authToken },
        transports: ['websocket', 'polling'],
        timeout: 10000,
        reconnection: true,
        reconnectionAttempts: this.maxReconnectAttempts,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 30000,
      });

      this.socket = socket;

      // Re-attach any listeners registered before connect() was called
      for (const [event, callbacks] of this.listeners.entries()) {
        for (const callback of callbacks) {
          socket.on(event, callback);
        }
      }

      socket.on('connect', () => {
        this.isConnected = true;
        this.reconnectAttempts = 0;
        settle(resolve);
      });

      socket.on('disconnect', () => {
        this.isConnected = false;
      });

      socket.on('connect_error', (error) => {
        this.isConnected = false;
        this.reconnectAttempts += 1;
        settle(reject, error);
      });

      socket.on('error', (error) => {
        console.error('Socket error:', error);
      });
    });

    return this.connectPromise;
  }

  // Disconnect socket and clear connection state
  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.isConnected = false;
    this.reconnectAttempts = 0;
    this.connectPromise = null;
  }

  // Join a conversation room
  joinConversation(conversationId) {
    if (this.socket?.connected) {
      this.socket.emit('join_conversation', { conversationId });
    }
  }

  // Leave a conversation room
  leaveConversation(conversationId) {
    if (this.socket?.connected) {
      this.socket.emit('leave_conversation', { conversationId });
    }
  }

  // Send a message and resolve when the server acknowledges persistence
  sendMessage(messageData) {
    return new Promise((resolve, reject) => {
      if (!this.socket?.connected) {
        reject(new Error('Socket not connected'));
        return;
      }

      const timeoutId = setTimeout(() => {
        reject(new Error('Message send timed out'));
      }, 10000);

      this.socket.emit('send_message', messageData, (response) => {
        clearTimeout(timeoutId);
        if (response?.success) {
          resolve(response.message);
        } else {
          reject(new Error(response?.error || 'Failed to send message'));
        }
      });
    });
  }

  // Send typing indicator matching backend events
  sendTyping(conversationId, isTyping) {
    if (this.socket?.connected) {
      this.socket.emit(isTyping ? 'typing_start' : 'typing_stop', { conversationId });
    }
  }

  // Queue-safe event listener registration
  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    const callbacks = this.listeners.get(event);
    if (!callbacks.includes(callback)) {
      callbacks.push(callback);
      this.socket?.on(event, callback);
    }
  }

  // Remove event listener
  off(event, callback) {
    this.socket?.off(event, callback);
    const callbacks = this.listeners.get(event);
    if (!callbacks) return;
    const index = callbacks.indexOf(callback);
    if (index > -1) {
      callbacks.splice(index, 1);
    }
    if (callbacks.length === 0) {
      this.listeners.delete(event);
    }
  }

  // Remove all listeners for an event
  removeAllListeners(event) {
    this.socket?.removeAllListeners(event);
    this.listeners.delete(event);
  }

  getConnectionStatus() {
    return {
      isConnected: this.isConnected,
      socketId: this.socket?.id || null,
      reconnectAttempts: this.reconnectAttempts
    };
  }

  isSocketConnected() {
    return Boolean(this.socket?.connected);
  }
}

const socketService = new SocketService();

export default socketService;