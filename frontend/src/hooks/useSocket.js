import { useEffect, useState, useCallback } from 'react';
import socketService from '../services/socketService';

export const useSocket = (autoConnect = true) => {
  const [isConnected, setIsConnected] = useState(() => socketService.isSocketConnected());
  const [connectionError, setConnectionError] = useState(null);
  const [reconnectAttempts, setReconnectAttempts] = useState(() => socketService.reconnectAttempts);

  const connect = useCallback(async (token = null) => {
    try {
      setConnectionError(null);
      await socketService.connect(token);
      setIsConnected(true);
    } catch (error) {
      setConnectionError(error.message);
      setIsConnected(false);
    }
  }, []);

  const disconnect = useCallback(() => {
    socketService.disconnect();
    setIsConnected(false);
    setConnectionError(null);
    setReconnectAttempts(0);
  }, []);

  useEffect(() => {
    const handleConnect = () => {
      setIsConnected(true);
      setConnectionError(null);
      setReconnectAttempts(0);
    };

    const handleDisconnect = () => {
      setIsConnected(false);
    };

    const handleConnectError = (error) => {
      setConnectionError(error.message);
      setIsConnected(false);
      setReconnectAttempts(socketService.getConnectionStatus().reconnectAttempts);
    };

    // Register listeners first (socketService queues them until socket is created)
    socketService.on('connect', handleConnect);
    socketService.on('disconnect', handleDisconnect);
    socketService.on('connect_error', handleConnectError);

    if (autoConnect && !socketService.isSocketConnected() && localStorage.getItem('token')) {
      connect();
    }

    return () => {
      socketService.off('connect', handleConnect);
      socketService.off('disconnect', handleDisconnect);
      socketService.off('connect_error', handleConnectError);
    };
  }, [autoConnect, connect]);

  return {
    isConnected,
    connectionError,
    reconnectAttempts,
    connect,
    disconnect,
    socket: socketService
  };
};

export default useSocket;